-- A3: allow an authenticated PROCESSED notification to request a fresh official
-- read of an eligible quarantine; existing reconciler alone may admit label-only.
-- No change to claim, fiscal, writer, retry approvals, polling or runtime contracts.
ALTER TABLE shopee_push_private.inbox ADD COLUMN d11_reason text;
GRANT UPDATE(d11_reason) ON shopee_push_private.inbox TO service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.shopee_d11_push_event(p_operation text,p_key text,p_accounts uuid[],p_since timestamptz,p_lease uuid DEFAULT NULL,p_hash text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE e shopee_push_private.inbox%ROWTYPE; v public.shopee_cycle_state%ROWTYPE;
 p jsonb; x jsonb; s jsonb; l uuid; rev integer; r public.marketplace_raw_snapshots%ROWTYPE;
 o jsonb; phase text; old_turn boolean; was_blocked boolean; reason text;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_d11_authority_denied' USING ERRCODE='42501'; END IF;
 IF p_operation IS NULL OR p_operation NOT IN ('reserve','scope','finish_read','release_read','ack')
 OR coalesce(p_key,'') !~ '^[0-9a-f]{64}$' OR p_accounts IS NULL OR cardinality(p_accounts) NOT BETWEEN 1 AND 4
 OR p_since IS NULL OR p_since>clock_timestamp() OR (p_operation='reserve') IS DISTINCT FROM (p_lease IS NULL)
 OR (p_operation='finish_read' AND coalesce(p_hash,'') !~ '^[0-9a-f]{64}$')
 OR (p_operation<>'finish_read' AND p_hash IS NOT NULL)
 THEN RETURN jsonb_build_object('status','refused'); END IF;
 SELECT * INTO e FROM shopee_push_private.inbox WHERE event_key=p_key;
 IF NOT FOUND OR NOT coalesce(e.account_id=ANY(p_accounts),false) OR e.received_at<p_since
 THEN RETURN jsonb_build_object('status','ignored'); END IF;
 -- Same account exclusion boundary as scheduler.
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=e.account_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','retry'); END IF;
 SELECT * INTO e FROM shopee_push_private.inbox WHERE event_key=p_key FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','retry'); END IF;
 IF e.d11_phase IN ('done','ignored','fallback') THEN RETURN jsonb_build_object('status',e.d11_phase); END IF;
 IF NOT EXISTS(SELECT 1 FROM shopee_push_private.outbox b JOIN shopee_push_private.shadow_work w USING(event_key)
  WHERE b.event_key=p_key AND b.dispatch_state='dispatched' AND w.status='completed')
 THEN RETURN jsonb_build_object('status','retry'); END IF;
 -- A previous processing turn is not replayed by a notification. Its lease,
 -- claims and scheduler own recovery, even after lost HTTP acknowledgement.
 IF e.d11_phase='processing' THEN
  IF p_operation NOT IN ('reserve','ack') OR (p_operation='ack' AND p_lease IS DISTINCT FROM e.d11_lease_id)
  THEN RETURN jsonb_build_object('status','refused'); END IF;
  IF v.lease_id=e.d11_lease_id AND v.lease_expires_at>clock_timestamp() THEN RETURN jsonb_build_object('status','retry'); END IF;
  phase:=CASE WHEN EXISTS(SELECT 1 FROM public.shopee_cycle_observations c
    WHERE c.channel_account_id=e.account_id AND c.order_sn=e.order_sn AND c.lease_id=e.d11_lease_id)
    AND v.lease_id IS DISTINCT FROM e.d11_lease_id THEN 'done' ELSE 'fallback' END;
  UPDATE shopee_push_private.inbox SET d11_phase=phase,d11_recorded_at=clock_timestamp() WHERE event_key=p_key;
  RETURN jsonb_build_object('status',phase);
 END IF;
 IF p_operation='release_read' THEN
  IF e.d11_phase IS DISTINCT FROM 'reading' OR e.d11_lease_id IS DISTINCT FROM p_lease
   OR v.lease_id IS DISTINCT FROM p_lease OR v.candidate_order_sn IS NOT NULL THEN RETURN jsonb_build_object('status','refused'); END IF;
  x:=public.finish_shopee_cycle(e.account_id,p_lease,NULL,NULL,'pending','d11_push_read_deferred');
  IF x->>'status'='finished' THEN
   UPDATE shopee_push_private.inbox SET d11_phase=NULL,d11_lease_id=NULL,d11_recorded_at=clock_timestamp() WHERE event_key=p_key;
  END IF;
  RETURN jsonb_build_object('status','retry');
 END IF;
 IF NOT coalesce(shopee_push_private.event_in_live_scope(p_key),false) OR e.partner_id<>2047685
 OR coalesce(e.order_sn,'') !~ '^[A-Za-z0-9]{8,100}$' THEN RETURN jsonb_build_object('status','refused'); END IF;
 s:=public.read_shopee_engine_scope(e.account_id);
 p:=public.admit_shopee_cycle_policy(e.account_id,'discover');
 IF s->>'mode' IS DISTINCT FROM 'd11' OR p IS NULL OR (p->>'shop_id')::bigint IS DISTINCT FROM e.shop_id
 OR (p->>'partner_id')::bigint IS DISTINCT FROM e.partner_id OR v.halted_code IS NOT NULL
 OR public.admit_shopee_cycle_policy(e.account_id,'intake') IS NULL THEN RETURN jsonb_build_object('status','retry'); END IF;
 rev:=(p->>'revision')::integer;
 IF p_operation='reserve' THEN
  IF v.lease_expires_at>clock_timestamp() OR v.candidate_order_sn IS NOT NULL THEN RETURN jsonb_build_object('status','retry'); END IF;
  IF e.order_status NOT IN ('READY_TO_SHIP','PROCESSED') OR (e.d11_phase IS DISTINCT FROM 'ready' AND e.received_at<clock_timestamp()-interval '60 minutes')
  OR EXISTS(SELECT 1 FROM public.shopee_cycle_orders q WHERE q.channel_account_id=e.account_id AND q.order_sn=e.order_sn
   AND (q.state='complete' OR (q.state='blocked' AND NOT coalesce(
     e.order_status='PROCESSED' AND e.d11_phase IS DISTINCT FROM 'ready'
     AND q.last_code='d11_effect_requires_review' AND q.recovery_lease IS NULL
     AND q.d11_external_recovery_raw_id IS NULL,false)))) THEN
   reason:=CASE WHEN e.order_status NOT IN ('READY_TO_SHIP','PROCESSED') THEN 'status_not_actionable'
    WHEN e.d11_phase IS DISTINCT FROM 'ready' AND e.received_at<clock_timestamp()-interval '60 minutes' THEN 'event_expired'
    ELSE 'queue_not_admissible' END;
   UPDATE shopee_push_private.inbox SET d11_phase='ignored',d11_reason=reason,d11_recorded_at=clock_timestamp() WHERE event_key=p_key;
   RETURN jsonb_build_object('status','ignored');
  END IF;
  IF e.d11_phase='ready' AND NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders q
    WHERE q.channel_account_id=e.account_id AND q.order_sn=e.order_sn AND q.state='pending'
    AND (q.d11_next_check_at IS NULL OR q.d11_next_check_at<=clock_timestamp()
     OR (shopee_engine_private.d11_progress_evidence(q.channel_account_id,q.order_sn)->>'hash') IS DISTINCT FROM q.d11_progress_hash)
    AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts d WHERE d.channel_account_id=q.channel_account_id AND d.order_sn=q.order_sn
      AND d.state='succeeded' AND d.resolved_at>clock_timestamp()-interval '60 seconds'))
  THEN
   UPDATE shopee_push_private.inbox SET d11_phase='fallback',d11_reason='pending_round_not_due',d11_recorded_at=clock_timestamp() WHERE event_key=p_key;
   RETURN jsonb_build_object('status','fallback');
  END IF;
  -- Acquire a candidate-free U03 lease, restore the polling turn atomically.
  old_turn:=v.d11_next_discovery;
  UPDATE public.shopee_cycle_state SET d11_next_discovery=true WHERE channel_account_id=e.account_id;
  x:=public.acquire_shopee_engine_preflight(e.account_id);
  UPDATE public.shopee_cycle_state SET d11_next_discovery=old_turn WHERE channel_account_id=e.account_id;
  IF x->>'status' IS DISTINCT FROM 'acquired' THEN RETURN jsonb_build_object('status','retry'); END IF;
  IF x->>'candidate_order_sn' IS NOT NULL THEN RAISE EXCEPTION 'push_unexpected_candidate'; END IF;
  l:=(x->>'lease_id')::uuid;
  IF e.d11_phase='ready' THEN
   UPDATE public.shopee_cycle_orders SET last_checked_at=clock_timestamp() WHERE channel_account_id=e.account_id AND order_sn=e.order_sn AND state='pending';
   IF NOT FOUND THEN RAISE EXCEPTION 'push_candidate_lost'; END IF;
   UPDATE public.shopee_cycle_state SET candidate_order_sn=e.order_sn WHERE channel_account_id=e.account_id;
   UPDATE shopee_push_private.inbox SET d11_phase='processing',d11_lease_id=l,d11_recorded_at=clock_timestamp() WHERE event_key=p_key;
   RETURN x||jsonb_build_object('status','processing','candidate_order_sn',e.order_sn);
  END IF;
  UPDATE shopee_push_private.inbox SET d11_phase='reading',d11_lease_id=l,d11_recorded_at=clock_timestamp() WHERE event_key=p_key;
  p_lease:=l;
 ELSIF p_operation NOT IN ('scope','finish_read') OR e.d11_phase IS DISTINCT FROM 'reading' OR e.d11_lease_id IS DISTINCT FROM p_lease THEN
  RETURN jsonb_build_object('status','refused');
 END IF;
 s:=public.read_shopee_d11_discovery_scope(e.account_id,p_lease,rev);
 IF s IS NULL OR s->>'candidate_order_sn' IS NOT NULL THEN
  IF p_operation='reserve' THEN RAISE EXCEPTION 'push_scope_unconfirmed'; END IF;
  RETURN jsonb_build_object('status','refused');
 END IF;
 IF p_operation<>'finish_read' THEN
  RETURN s||jsonb_build_object('status','reading','order_sn',e.order_sn,'event_update_time',e.update_time,'event_status',e.order_status);
 END IF;
 SELECT * INTO r FROM public.marketplace_raw_snapshots z WHERE z.channel_account_id=e.account_id AND z.source='shopee_open_platform'
 AND z.environment='live' AND z.external_entity_type='order' AND z.endpoint='/api/v2/order/get_order_detail'
 AND z.external_entity_id=e.order_sn ORDER BY z.observed_at DESC,z.id DESC LIMIT 1;
 IF NOT FOUND OR r.payload_hash IS DISTINCT FROM p_hash OR r.observed_at<(s->>'lease_started_at')::timestamptz
 OR r.observed_at>clock_timestamp() OR r.observed_at<clock_timestamp()-interval '30 seconds'
 OR coalesce(r.payload->>'request_id','') !~ '^[A-Za-z0-9_.:-]{1,160}$'
 OR coalesce(r.payload->>'error','')<>'' OR jsonb_typeof(r.payload#>'{response,order_list}') IS DISTINCT FROM 'array'
 THEN RETURN jsonb_build_object('status','refused'); END IF;
 IF jsonb_array_length(r.payload#>'{response,order_list}')<>1 THEN RETURN jsonb_build_object('status','refused'); END IF;
 o:=r.payload#>'{response,order_list,0}';
 IF o->>'order_sn' IS DISTINCT FROM e.order_sn OR coalesce(o->>'create_time','') !~ '^[0-9]{1,12}$'
 OR coalesce(o->>'update_time','') !~ '^[0-9]{1,12}$' THEN RETURN jsonb_build_object('status','refused'); END IF;
 IF (o->>'create_time')::bigint<=(s->>'history_cutoff')::bigint OR (o->>'create_time')::bigint>floor(extract(epoch FROM clock_timestamp()))
 OR (o->>'update_time')::bigint<e.update_time OR (o->>'update_time')::bigint>floor(extract(epoch FROM clock_timestamp()))
 OR ((o->>'update_time')::bigint=e.update_time AND o->>'order_status' IS DISTINCT FROM e.order_status)
 THEN RETURN jsonb_build_object('status','refused'); END IF;
 phase:='ignored'; reason:='official_status_not_actionable';
 IF o->>'order_status' IN ('READY_TO_SHIP','PROCESSED') THEN
  SELECT EXISTS(SELECT 1 FROM public.shopee_cycle_orders q WHERE q.channel_account_id=e.account_id AND q.order_sn=e.order_sn AND q.state='blocked') INTO was_blocked;
  -- Only PROCESSED event AND fresh PROCESSED detail may invoke existing
  -- label-only reconciliation. Never invoke the READY retry arm from Push.
  IF was_blocked AND e.order_status='PROCESSED' AND o->>'order_status'='PROCESSED'
   AND EXISTS(SELECT 1 FROM public.shopee_cycle_orders q WHERE q.channel_account_id=e.account_id AND q.order_sn=e.order_sn
    AND q.state='blocked' AND q.last_code='d11_effect_requires_review') THEN
   PERFORM shopee_engine_private.reconcile_external_ship_proof(e.account_id,rev,ARRAY[e.order_sn],
    jsonb_build_object(e.order_sn,p_hash),(s->>'lease_started_at')::timestamptz);
  END IF;
  INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn) VALUES(e.account_id,e.order_sn) ON CONFLICT DO NOTHING;
  IF EXISTS(SELECT 1 FROM public.shopee_cycle_orders q WHERE q.channel_account_id=e.account_id AND q.order_sn=e.order_sn AND q.state='pending') THEN
   phase:='ready'; reason:=CASE WHEN was_blocked THEN 'external_ship_reconciled' ELSE 'official_read_admitted' END;
  ELSE reason:=CASE WHEN was_blocked THEN 'blocked_proof_not_eligible' ELSE 'queue_not_admissible' END;
  END IF;
 END IF;
 x:=public.finish_shopee_cycle(e.account_id,p_lease,NULL,NULL,'pending','d11_push_read_recorded');
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'push_read_release_failed'; END IF;
 UPDATE shopee_push_private.inbox SET d11_phase=phase,d11_reason=reason,d11_raw_id=r.id,d11_recorded_at=clock_timestamp() WHERE event_key=p_key;
 RETURN jsonb_build_object('status',phase);
END $$;
