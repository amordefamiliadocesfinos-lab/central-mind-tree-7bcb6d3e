-- G3.4 UNAPPLIED candidate. Administrative observability only; no runtime grant.
-- Durable business events and receipts are never deleted by these functions.
CREATE FUNCTION shopee_push_private.monitor_snapshot()
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE t timestamptz:=statement_timestamp(); shops jsonb; ledger jsonb;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' THEN
  RAISE EXCEPTION 'push_monitor_admin_required' USING ERRCODE='42501'; END IF;
 WITH keys AS (
  SELECT account_id,shop_id FROM shopee_push_private.accept_scope
  UNION SELECT account_id,shop_id FROM shopee_push_private.inbox
 ), rows AS (
  SELECT i.account_id,i.shop_id,i.event_key,i.received_at,o.dispatch_state,o.available_at,
   o.lease_until AS dispatch_lease,o.dispatched_at,w.status AS worker_status,w.lease_until AS worker_lease,w.observed_at,w.result_code,
   CASE WHEN o.dispatch_state IS DISTINCT FROM 'dispatched' OR w.status IS DISTINCT FROM 'completed'
        THEN NOT shopee_push_private.event_in_live_scope(i.event_key) ELSE false END AS scope_divergent
  FROM shopee_push_private.inbox i
  LEFT JOIN shopee_push_private.outbox o USING(event_key)
  LEFT JOIN shopee_push_private.shadow_work w USING(event_key)
 ), aggregates AS (
 SELECT account_id,shop_id,
  count(*) AS received_total,
  count(*) FILTER(WHERE received_at>=t-interval '24 hours') AS received_24h,
  count(*) FILTER(WHERE dispatch_state IS NULL) AS missing_outbox,
  count(*) FILTER(WHERE dispatch_state='pending') AS pending,
  count(*) FILTER(WHERE dispatch_state='pending' AND available_at<=t) AS pending_due,
  count(*) FILTER(WHERE dispatch_state='leased') AS leased,
  count(*) FILTER(WHERE dispatch_state='leased' AND dispatch_lease<=t) AS dispatch_expired,
  count(*) FILTER(WHERE dispatch_state='review') AS dispatch_review,
  count(*) FILTER(WHERE dispatch_state='dispatched' AND worker_status IS NULL) AS worker_missing,
  count(*) FILTER(WHERE dispatch_state='dispatched' AND worker_status IS NULL AND dispatched_at<=t-interval '5 minutes') AS worker_missing_overdue,
  count(*) FILTER(WHERE worker_status='running') AS worker_running,
  count(*) FILTER(WHERE worker_status='running' AND worker_lease<=t) AS worker_expired,
  count(*) FILTER(WHERE worker_status='review') AS worker_review,
  count(*) FILTER(WHERE worker_status='completed') AS shadow_completed,
  count(*) FILTER(WHERE worker_status='completed' AND result_code='shadow_would_request_core_selection') AS would_select,
  count(*) FILTER(WHERE worker_status='completed' AND result_code='shadow_not_admitted') AS not_admitted,
  count(*) FILTER(WHERE scope_divergent) AS scope_divergent,
  greatest(0,floor(extract(epoch FROM t-min(received_at) FILTER(WHERE dispatch_state IS DISTINCT FROM 'dispatched' OR worker_status IS DISTINCT FROM 'completed'))))::bigint AS oldest_unfinished_seconds,
  percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM dispatched_at-received_at))
   FILTER(WHERE dispatched_at>=t-interval '24 hours' AND dispatched_at>=received_at) AS p95_receive_dispatch_seconds_24h,
  percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM observed_at-received_at))
   FILTER(WHERE worker_status='completed' AND observed_at>=t-interval '24 hours' AND observed_at>=received_at) AS p95_receive_shadow_seconds_24h
 FROM rows GROUP BY account_id,shop_id
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object(
 'accountId',k.account_id,'shopId',k.shop_id,'allowlisted',s.account_id IS NOT NULL,
 'receivedTotal',coalesce(a.received_total,0),'received24h',coalesce(a.received_24h,0),
 'missingOutbox',coalesce(a.missing_outbox,0),'pending',coalesce(a.pending,0),'pendingDue',coalesce(a.pending_due,0),
 'leased',coalesce(a.leased,0),'dispatchExpired',coalesce(a.dispatch_expired,0),'dispatchReview',coalesce(a.dispatch_review,0),
 'workerMissing',coalesce(a.worker_missing,0),'workerMissingOverdue',coalesce(a.worker_missing_overdue,0),
 'workerRunning',coalesce(a.worker_running,0),'workerExpired',coalesce(a.worker_expired,0),'workerReview',coalesce(a.worker_review,0),
 'shadowCompleted',coalesce(a.shadow_completed,0),'wouldSelect',coalesce(a.would_select,0),'notAdmitted',coalesce(a.not_admitted,0),
 'scopeDivergent',coalesce(a.scope_divergent,0),'oldestUnfinishedSeconds',CASE WHEN a.pending+a.leased+a.dispatch_review+a.missing_outbox+a.worker_missing+a.worker_running+a.worker_review>0 THEN a.oldest_unfinished_seconds ELSE NULL END,
 'p95ReceiveDispatchSeconds24h',a.p95_receive_dispatch_seconds_24h,'p95ReceiveShadowSeconds24h',a.p95_receive_shadow_seconds_24h
 ) ORDER BY k.shop_id,k.account_id),'[]'::jsonb) INTO shops
 FROM keys k LEFT JOIN aggregates a USING(account_id,shop_id)
 LEFT JOIN shopee_push_private.accept_scope s USING(account_id,shop_id);
 SELECT jsonb_build_object('total',count(*),'incomplete',count(*) FILTER(WHERE result IS NULL),
 'olderThan7d',count(*) FILTER(WHERE recorded_at<t-interval '7 days')) INTO ledger
 FROM shopee_push_private.runtime_request;
 RETURN jsonb_build_object('observedAt',t,'accounts',shops,'replayLedger',ledger);
END; $$;

-- Bounded read-only recovery evidence; no task submission or state change.
CREATE FUNCTION shopee_push_private.monitor_recovery(p_limit integer)
RETURNS TABLE(event_key text,account_id uuid,shop_id bigint,reason text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' THEN
  RAISE EXCEPTION 'push_monitor_admin_required' USING ERRCODE='42501'; END IF;
 RETURN QUERY
 WITH candidates AS (
 SELECT i.event_key,i.account_id,i.shop_id,i.received_at,
 CASE
  WHEN NOT shopee_push_private.event_in_live_scope(i.event_key) THEN 'scope_divergence'
  WHEN o.event_key IS NULL THEN 'missing_outbox'
  WHEN o.dispatch_state='review' THEN 'dispatch_review'
  WHEN o.dispatch_state='leased' AND o.lease_until<=statement_timestamp() THEN 'dispatch_lease_expired'
  WHEN w.status='review' THEN 'worker_review'
  WHEN w.status='running' AND w.lease_until<=statement_timestamp() THEN 'worker_lease_expired'
  WHEN o.dispatch_state='dispatched' AND w.event_key IS NULL AND o.dispatched_at<=statement_timestamp()-interval '5 minutes' THEN 'worker_receipt_missing'
  ELSE NULL END AS why
 FROM shopee_push_private.inbox i LEFT JOIN shopee_push_private.outbox o USING(event_key)
 LEFT JOIN shopee_push_private.shadow_work w USING(event_key)
 WHERE o.dispatch_state IS DISTINCT FROM 'dispatched' OR w.status IS DISTINCT FROM 'completed'
 )
 SELECT c.event_key,c.account_id,c.shop_id,c.why FROM candidates c WHERE c.why IS NOT NULL
 ORDER BY c.received_at,c.event_key LIMIT greatest(0,least(coalesce(p_limit,0),20));
END; $$;

-- Explicit administrative maintenance only. Seven-day minimum retention, proposed.
-- Both signed timestamp and recorded_at must be old; incomplete/unresolved requests remain.
-- Only idle dispatch claims or receipts tied to a completed Shadow event are eligible.
CREATE FUNCTION shopee_push_private.prune_runtime_receipts(p_limit integer)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' THEN
  RAISE EXCEPTION 'push_monitor_admin_required' USING ERRCODE='42501'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'push_prune_limit_invalid'; END IF;
 WITH eligible AS (
  SELECT r.request_id FROM shopee_push_private.runtime_request r
  WHERE r.recorded_at<statement_timestamp()-interval '7 days'
   AND r.request_ts<floor(extract(epoch FROM statement_timestamp()-interval '7 days'))::bigint
   AND r.result IS NOT NULL
   AND ((r.caller_role='dispatch' AND r.action='claim' AND r.result='null'::jsonb)
    OR EXISTS(SELECT 1 FROM shopee_push_private.shadow_work w
       JOIN shopee_push_private.outbox o USING(event_key)
       WHERE w.status='completed' AND o.dispatch_state='dispatched'
       AND w.event_key=coalesce(r.args->>'key',r.result->>'eventKey')))
  ORDER BY r.recorded_at,r.request_id LIMIT p_limit FOR UPDATE OF r SKIP LOCKED
 )
 DELETE FROM shopee_push_private.runtime_request r USING eligible e WHERE r.request_id=e.request_id;
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n;
END; $$;
REVOKE ALL ON FUNCTION shopee_push_private.monitor_snapshot(),shopee_push_private.monitor_recovery(integer),
 shopee_push_private.prune_runtime_receipts(integer) FROM PUBLIC,anon,authenticated,service_role;
-- No scheduler, public RPC, automated retention or automatic redrive by this proposal.
