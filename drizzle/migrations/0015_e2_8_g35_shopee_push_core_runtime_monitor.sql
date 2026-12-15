-- G3.2 UNAPPLIED candidate; trust boundary is the existing Core backend.
-- Apply only through versioned migration after approval and isolated proof.
-- No new login, no SECURITY DEFINER, no grant to the Cloud Run runtime.
-- Pause/drain ingress and consumers before any administrative scope change.

CREATE FUNCTION shopee_push_private.event_in_live_scope(p_key text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(EXISTS (
  SELECT 1 FROM shopee_push_private.inbox i
  JOIN shopee_push_private.accept_scope s ON s.account_id=i.account_id AND s.shop_id=i.shop_id
  JOIN public.channel_accounts c ON c.id=i.account_id AND c.is_active
  WHERE i.event_key=p_key AND i.partner_id=2047685
   AND (SELECT count(*) FROM public.shopee_oauth_connections o
        WHERE o.environment='live' AND o.channel_account_id=i.account_id)=1
   AND (SELECT count(*) FROM public.shopee_oauth_connections o
        JOIN public.channel_accounts a ON a.id=o.channel_account_id AND a.is_active
        WHERE o.environment='live' AND o.partner_id=i.partner_id AND o.shop_id=i.shop_id)=1
   AND EXISTS(SELECT 1 FROM public.shopee_oauth_connections o
        WHERE o.environment='live' AND o.channel_account_id=i.account_id AND o.shop_id=i.shop_id AND o.partner_id=i.partner_id)
 ),false)
$$;

-- Only Push bookkeeping columns. No changes to existing D11/commercial grants or RLS.
GRANT SELECT ON shopee_push_private.dispatch_account,shopee_push_private.shadow_work TO service_role;
GRANT INSERT(account_id),UPDATE(next_dispatch_at,last_dispatch_at) ON shopee_push_private.dispatch_account TO service_role;
GRANT UPDATE(dispatch_state,available_at,attempt_count,generation,lease_until,dispatched_at) ON shopee_push_private.outbox TO service_role;
GRANT INSERT(event_key,generation,status,observed_at,lease_until),
 UPDATE(generation,status,observed_at,lease_until,result_code) ON shopee_push_private.shadow_work TO service_role;
GRANT EXECUTE ON FUNCTION shopee_push_private.claim_dispatch(),shopee_push_private.finish_dispatch(text,bigint,text),
 shopee_push_private.claim_shadow_work(text),shopee_push_private.finish_shadow_work(text,bigint,text),
 shopee_push_private.read_shadow_event(text),shopee_push_private.read_shadow_admission(text) TO service_role;

CREATE FUNCTION public.shopee_push_dispatch_claim()
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 -- Fail closed for any unadmitted backlog. Scope changes require drain/reconciliation;
 -- do not silently discard or skip old records; G3.4 must surface this condition.
 IF EXISTS(SELECT 1 FROM shopee_push_private.outbox o
  WHERE o.dispatch_state IN ('pending','leased') AND NOT shopee_push_private.event_in_live_scope(o.event_key))
 THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 r:=shopee_push_private.claim_dispatch();
 IF r IS NOT NULL AND NOT shopee_push_private.event_in_live_scope(r->>'eventKey')
 THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 RETURN r;
END; $$;

CREATE FUNCTION public.shopee_push_dispatch_finish(p_key text,p_generation bigint,p_outcome text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r boolean;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF p_key IS NULL OR p_key !~ '^[0-9a-f]{64}$' OR p_generation IS NULL OR p_generation<=0
 OR p_outcome IS NULL OR p_outcome NOT IN ('accepted','retry','review') THEN RETURN false; END IF;
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 r:=shopee_push_private.finish_dispatch(p_key,p_generation,p_outcome);
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 RETURN r;
END; $$;

CREATE FUNCTION public.shopee_push_worker_claim(p_key text)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r bigint;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RETURN NULL; END IF;
 r:=shopee_push_private.claim_shadow_work(p_key);
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 RETURN r;
END; $$;

CREATE FUNCTION public.shopee_push_worker_event(p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RETURN NULL; END IF;
 RETURN shopee_push_private.read_shadow_event(p_key);
END; $$;
CREATE FUNCTION public.shopee_push_worker_admission(p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RETURN NULL; END IF;
 RETURN shopee_push_private.read_shadow_admission(p_key);
END; $$;
CREATE FUNCTION public.shopee_push_worker_finish(p_key text,p_generation bigint,p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r boolean;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF p_generation IS NULL OR p_generation<=0 OR NOT shopee_push_private.event_in_live_scope(p_key) THEN RETURN false; END IF;
 r:=shopee_push_private.finish_shadow_work(p_key,p_generation,p_code);
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 RETURN r;
END; $$;
CREATE FUNCTION public.shopee_push_worker_receipt(p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('eventKey',w.event_key,'status',w.status)
 INTO r FROM shopee_push_private.shadow_work w
 JOIN shopee_push_private.outbox o USING(event_key)
 WHERE w.event_key=p_key AND o.dispatch_state='dispatched';
 RETURN r;
END; $$;

REVOKE ALL ON FUNCTION shopee_push_private.event_in_live_scope(text),
 public.shopee_push_dispatch_claim(),public.shopee_push_dispatch_finish(text,bigint,text),
 public.shopee_push_worker_claim(text),public.shopee_push_worker_event(text),
 public.shopee_push_worker_admission(text),public.shopee_push_worker_finish(text,bigint,text),
 public.shopee_push_worker_receipt(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION shopee_push_private.event_in_live_scope(text),
 public.shopee_push_dispatch_claim(),public.shopee_push_dispatch_finish(text,bigint,text),
 public.shopee_push_worker_claim(text),public.shopee_push_worker_event(text),
 public.shopee_push_worker_admission(text),public.shopee_push_worker_finish(text,bigint,text),
 public.shopee_push_worker_receipt(text) TO service_role;
-- No recovery/redrive grant. No authorization to call commercial writers.
-- G3.3 candidate: atomic replay ledger for mutations; never apply ad hoc.
CREATE TABLE shopee_push_private.runtime_request (
 request_id uuid PRIMARY KEY,
 caller_role text NOT NULL CHECK(caller_role IN ('dispatch','worker')),
 request_ts bigint NOT NULL,
 action text NOT NULL CHECK(action IN ('claim','finish')),
 args jsonb NOT NULL,
 result jsonb,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE shopee_push_private.runtime_request ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_push_private.runtime_request FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT(request_id,caller_role,request_ts,action,args),UPDATE(result) ON shopee_push_private.runtime_request TO service_role;
CREATE INDEX push_runtime_request_recorded ON shopee_push_private.runtime_request(recorded_at);
CREATE FUNCTION public.shopee_push_runtime_call(p_role text,p_request uuid,p_timestamp bigint,p_action text,p_args jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb; prev shopee_push_private.runtime_request%ROWTYPE; n integer; expected text[]; actual text[];
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF p_role IS NULL OR p_action IS NULL OR p_request IS NULL OR p_timestamp IS NULL OR
 p_timestamp NOT BETWEEN floor(extract(epoch FROM clock_timestamp()))::bigint-60 AND floor(extract(epoch FROM clock_timestamp()))::bigint+60
 OR p_args IS NULL OR jsonb_typeof(p_args)<>'object' THEN RAISE EXCEPTION 'push_runtime_invalid'; END IF;
 expected:=CASE
 WHEN p_role='dispatch' AND p_action='claim' THEN ARRAY[]::text[]
 WHEN p_role='dispatch' AND p_action='finish' THEN ARRAY['generation','key','outcome']
 WHEN p_role='worker' AND p_action IN ('claim','event','admission','receipt') THEN ARRAY['key']
 WHEN p_role='worker' AND p_action='finish' THEN ARRAY['code','generation','key']
 ELSE NULL END;
 SELECT coalesce(array_agg(k ORDER BY k),ARRAY[]::text[]) INTO actual FROM jsonb_object_keys(p_args) k;
 IF expected IS NULL OR actual IS DISTINCT FROM expected OR
 (p_args?'key' AND coalesce(jsonb_typeof(p_args->'key')<>'string' OR p_args->>'key' !~ '^[0-9a-f]{64}$',true)) OR
 (p_args?'generation' AND coalesce(jsonb_typeof(p_args->'generation')<>'number' OR p_args->>'generation' !~ '^[1-9][0-9]{0,15}$',true)) OR
 (p_args?'outcome' AND coalesce(p_args->>'outcome' NOT IN ('accepted','retry','review'),true)) OR
 (p_args?'code' AND coalesce(p_args->>'code' NOT IN ('shadow_would_request_core_selection','shadow_not_admitted','shadow_busy','shadow_policy_unconfirmed','shadow_scope_mismatch','shadow_scope_changed','shadow_event_refused'),true))
 THEN RAISE EXCEPTION 'push_runtime_invalid'; END IF;
 IF p_action IN ('claim','finish') THEN
  INSERT INTO shopee_push_private.runtime_request(request_id,caller_role,request_ts,action,args)
  VALUES(p_request,p_role,p_timestamp,p_action,p_args) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n=0 THEN
   SELECT * INTO STRICT prev FROM shopee_push_private.runtime_request WHERE request_id=p_request;
   IF ROW(prev.caller_role,prev.request_ts,prev.action,prev.args) IS DISTINCT FROM ROW(p_role,p_timestamp,p_action,p_args) OR prev.result IS NULL
   THEN RAISE EXCEPTION 'push_runtime_replay_conflict'; END IF;
   RETURN prev.result;
  END IF;
 END IF;
 IF p_role='dispatch' AND p_action='claim' THEN r:=public.shopee_push_dispatch_claim();
 ELSIF p_role='dispatch' AND p_action='finish' THEN r:=to_jsonb(public.shopee_push_dispatch_finish(p_args->>'key',(p_args->>'generation')::bigint,p_args->>'outcome'));
 ELSIF p_action='claim' THEN r:=to_jsonb(public.shopee_push_worker_claim(p_args->>'key'));
 ELSIF p_action='finish' THEN r:=to_jsonb(public.shopee_push_worker_finish(p_args->>'key',(p_args->>'generation')::bigint,p_args->>'code'));
 ELSIF p_action='event' THEN r:=public.shopee_push_worker_event(p_args->>'key');
 ELSIF p_action='admission' THEN r:=public.shopee_push_worker_admission(p_args->>'key');
 ELSIF p_action='receipt' THEN r:=public.shopee_push_worker_receipt(p_args->>'key');
 ELSE RAISE EXCEPTION 'push_runtime_invalid'; END IF;
 r:=coalesce(r,'null'::jsonb);
 IF p_action IN ('claim','finish') THEN UPDATE shopee_push_private.runtime_request SET result=r WHERE request_id=p_request; END IF;
 RETURN r;
END; $$;
REVOKE ALL ON FUNCTION public.shopee_push_runtime_call(text,uuid,bigint,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.shopee_push_runtime_call(text,uuid,bigint,text,jsonb) TO service_role;
-- G3.4: bounded retention after replay horizon and operational review; no runtime DELETE.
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
