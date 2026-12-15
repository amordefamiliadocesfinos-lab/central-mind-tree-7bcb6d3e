-- Additive. No historical update, claim release, effect authorization or scheduler change.
ALTER TABLE public.shopee_shipping_arrangement_attempts ADD COLUMN d11_evidence text
 CHECK (d11_evidence IN ('before_transport','transport_unknown','negative_response','acknowledged'));
ALTER TABLE public.shopee_shipping_document_attempts ADD COLUMN d11_evidence text
 CHECK (d11_evidence IN ('before_transport','transport_unknown','negative_response','acknowledged'));
ALTER TABLE public.shopee_cycle_orders ADD COLUMN recovery_lease uuid,
 ADD COLUMN recovered_at timestamptz, ADD COLUMN recovered_from text;

-- Resolve under the original binding, including after policy pause. A different
-- classification cannot overwrite the first committed observation.
CREATE FUNCTION public.resolve_shopee_d11_evidenced(p_account uuid,p_lease uuid,p_revision integer,
 p_observation uuid,p_effect text,p_attempt uuid,p_hash text,p_outcome text,p_evidence text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb; prior text;
BEGIN
 IF p_evidence IS NULL OR p_evidence NOT IN ('before_transport','transport_unknown','negative_response','acknowledged')
 OR (p_evidence='acknowledged') IS DISTINCT FROM (p_outcome='succeeded')
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 r:=public.resolve_shopee_d11_effect(p_account,p_lease,p_revision,p_observation,p_effect,p_attempt,p_hash,p_outcome);
 IF r->>'state' IS DISTINCT FROM p_outcome OR coalesce(r->>'status','') NOT IN ('resolved','already_resolved')
 THEN RETURN r; END IF;
 IF p_effect='ship' THEN
  SELECT d11_evidence INTO prior FROM public.shopee_shipping_arrangement_attempts WHERE id=p_attempt FOR UPDATE;
  IF r->>'status'='resolved' THEN
   UPDATE public.shopee_shipping_arrangement_attempts SET d11_evidence=p_evidence WHERE id=p_attempt;
  END IF;
 ELSE
  SELECT d11_evidence INTO prior FROM public.shopee_shipping_document_attempts WHERE id=p_attempt FOR UPDATE;
  IF r->>'status'='resolved' THEN
   UPDATE public.shopee_shipping_document_attempts SET d11_evidence=p_evidence WHERE id=p_attempt;
  END IF;
 END IF;
 IF r->>'status'='already_resolved' AND prior IS DISTINCT FROM p_evidence
 THEN RETURN jsonb_build_object('status','evidence_conflict'); END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.resolve_shopee_d11_evidenced(uuid,uuid,integer,uuid,text,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_shopee_d11_evidenced(uuid,uuid,integer,uuid,text,uuid,text,text,text) TO service_role;

ALTER TABLE public.shopee_cycle_orders ADD COLUMN confirmation_missing_attempt uuid,
 ADD COLUMN confirmation_missing_effect text, ADD COLUMN confirmation_missing_evidence text;

-- U03 owns mode, generation, policy and account lock. Requeue at most one
-- abandoned candidate for a FUTURE official observation, once per order.
CREATE FUNCTION public.acquire_shopee_engine_recovering(p_account uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE x jsonb; l uuid; rev integer; sn text;
BEGIN
 x:=public.acquire_shopee_engine_preflight(p_account);
 IF x->>'status' IS DISTINCT FROM 'acquired' THEN RETURN x; END IF;
 l:=(x->>'lease_id')::uuid;
 rev:=(x->>'policy_revision')::integer;
 SELECT q.order_sn INTO sn FROM public.shopee_cycle_orders q
 WHERE q.channel_account_id=p_account AND q.state='blocked'
 AND q.recovery_lease IS NULL
 AND q.order_sn IS DISTINCT FROM (x->>'candidate_order_sn')
 AND ((q.last_code='worker_lost_requires_review'
 AND NOT EXISTS (SELECT FROM public.shopee_shipping_arrangement_attempts a
  WHERE a.channel_account_id=p_account AND a.order_sn=q.order_sn)
 AND NOT EXISTS (SELECT FROM public.shopee_shipping_document_attempts a
  WHERE a.channel_account_id=p_account AND a.order_sn=q.order_sn)
 AND NOT EXISTS (SELECT FROM public.orders o WHERE o.channel_account_id=p_account
  AND o.order_number=q.order_sn))
 OR (q.last_code='d11_effect_requires_review' AND q.confirmation_missing_evidence='acknowledged'
  AND (SELECT count(*) FROM public.orders o WHERE o.channel_account_id=p_account AND o.order_number=q.order_sn)=1
  AND EXISTS(SELECT FROM public.orders o WHERE o.channel_account_id=p_account AND o.order_number=q.order_sn
   AND o.channel='shopee' AND o.sale_origin='shopee_open_platform' AND o.deleted_at IS NULL
   AND o.status NOT IN ('cancelado','finalizado') AND o.operational_status IN ('todo','preparing')
   AND NOT EXISTS(SELECT FROM public.order_documents d WHERE d.order_id=o.id AND d.document_type='shipping_label')
   AND EXISTS(
    SELECT FROM public.shopee_shipping_arrangement_attempts a WHERE q.confirmation_missing_effect='ship'
     AND a.channel_account_id=p_account AND a.order_id=o.id AND a.order_sn=q.order_sn
     AND a.id=q.confirmation_missing_attempt AND a.state='succeeded' AND a.d11_evidence='acknowledged'
    UNION ALL
    SELECT FROM public.shopee_shipping_document_attempts a WHERE q.confirmation_missing_effect='label'
     AND a.channel_account_id=p_account AND a.order_id=o.id AND a.order_sn=q.order_sn
     AND a.id=q.confirmation_missing_attempt AND a.state='succeeded' AND a.d11_evidence='acknowledged'))
  AND NOT EXISTS(SELECT FROM public.shopee_shipping_arrangement_attempts a
   WHERE a.channel_account_id=p_account AND a.order_sn=q.order_sn AND a.state<>'succeeded')
  AND NOT EXISTS(SELECT FROM public.shopee_shipping_document_attempts a
   WHERE a.channel_account_id=p_account AND a.order_sn=q.order_sn AND a.state<>'succeeded')))
 ORDER BY q.last_checked_at,q.order_sn LIMIT 1 FOR UPDATE OF q SKIP LOCKED;
 IF sn IS NOT NULL THEN
  IF public.check_shopee_cycle_policy_lease(p_account,l,rev,'intake') IS DISTINCT FROM true
  THEN RAISE EXCEPTION 'recovery fence lost' USING ERRCODE='40001'; END IF;
  UPDATE public.shopee_cycle_orders SET state='pending',recovered_from=last_code,
   recovery_lease=l,recovered_at=clock_timestamp(),last_code='d11_reobserve',last_checked_at=clock_timestamp()
  WHERE channel_account_id=p_account AND order_sn=sn AND state='blocked' AND recovery_lease IS NULL;
 END IF;
 RETURN x;
END $$;
REVOKE ALL ON FUNCTION public.acquire_shopee_engine_recovering(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_shopee_engine_recovering(uuid) TO service_role;

-- Last channel after the confirmation response is lost. Keep the attempt locked.

CREATE FUNCTION public.finish_shopee_d11_unconfirmed(p_account uuid,p_lease uuid,p_revision integer,
 p_candidate text,p_attempt uuid,p_effect text,p_evidence text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 IF p_evidence IS NULL OR p_evidence NOT IN ('before_transport','transport_unknown','negative_response','acknowledged')
 OR NOT EXISTS (
  SELECT FROM public.shopee_shipping_arrangement_attempts WHERE p_effect='ship' AND id=p_attempt
   AND channel_account_id=p_account AND d11_lease_id=p_lease AND d11_policy_revision=p_revision
   AND order_sn=p_candidate AND (d11_evidence IS NULL OR d11_evidence=p_evidence)
  UNION ALL
  SELECT FROM public.shopee_shipping_document_attempts WHERE p_effect='label' AND id=p_attempt
   AND channel_account_id=p_account AND d11_lease_id=p_lease AND d11_policy_revision=p_revision
   AND order_sn=p_candidate AND (d11_evidence IS NULL OR d11_evidence=p_evidence)
 ) THEN RETURN jsonb_build_object('status','binding_refused'); END IF;
 r:=public.finish_shopee_d11_preflight(p_account,p_lease,p_revision,p_candidate,'d11_effect_requires_review');
 IF r->>'status'='finished' THEN
  UPDATE public.shopee_cycle_orders SET confirmation_missing_attempt=p_attempt,
   confirmation_missing_effect=p_effect,confirmation_missing_evidence=p_evidence
  WHERE channel_account_id=p_account AND order_sn=p_candidate AND state='blocked';
  IF NOT FOUND THEN RAISE EXCEPTION 'missing quarantine'; END IF;
 END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.finish_shopee_d11_unconfirmed(uuid,uuid,integer,text,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_shopee_d11_unconfirmed(uuid,uuid,integer,text,uuid,text,text) TO service_role;

-- Preserve the 0061 page contract, bounding only the exhausted window.
CREATE OR REPLACE FUNCTION public.finish_shopee_d11_discovery(p_account uuid, p_lease uuid, p_revision integer, p_list_hash text, p_detail_hashes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_cycle_state%ROWTYPE; s jsonb; r public.marketplace_raw_snapshots%ROWTYPE;
 d public.marketplace_raw_snapshots%ROWTYPE; list jsonb; entry jsonb; o jsonb; sn text; window_id text;
 seen text[]:=ARRAY[]::text[]; eligible text[]:=ARRAY[]::text[]; terminal text[]:=ARRAY[]::text[]; next_cursor text; x jsonb;
BEGIN
 IF coalesce(p_list_hash,'') !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_detail_hashes) IS DISTINCT FROM 'object'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','stale_lease'); END IF;
 s:=public.read_shopee_d11_discovery_scope(p_account,p_lease,p_revision);
 IF s IS NULL THEN RETURN jsonb_build_object('status','discovery_scope_refused'); END IF;
 IF v.candidate_order_sn IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders
    WHERE channel_account_id=p_account AND order_sn=v.candidate_order_sn AND state='pending')
 THEN RETURN jsonb_build_object('status','discovery_candidate_refused'); END IF;
 window_id:='update_time:'||v.time_from||'-'||v.time_to||':cursor:'||coalesce(v.cursor,'root');
 SELECT * INTO r FROM public.marketplace_raw_snapshots WHERE channel_account_id=p_account
   AND source='shopee_open_platform' AND environment='live' AND external_entity_type='order_list'
   AND endpoint='/api/v2/order/get_order_list' AND external_entity_id=window_id AND payload_hash=p_list_hash;
 IF NOT FOUND OR r.observed_at IS NULL OR r.observed_at<v.updated_at OR r.observed_at>clock_timestamp()
   OR coalesce(r.payload->>'error','')<>'' OR jsonb_typeof(r.payload#>'{response,more}') IS DISTINCT FROM 'boolean'
   OR jsonb_typeof(r.payload#>'{response,order_list}') IS DISTINCT FROM 'array'
 THEN RETURN jsonb_build_object('status','discovery_list_refused'); END IF;
 list:=r.payload#>'{response,order_list}';
 IF jsonb_array_length(list)>(s->>'page_size')::integer THEN RETURN jsonb_build_object('status','discovery_list_refused'); END IF;
 IF (r.payload#>>'{response,more}')::boolean THEN
   next_cursor:=r.payload#>>'{response,next_cursor}';
   IF jsonb_typeof(r.payload#>'{response,next_cursor}') IS DISTINCT FROM 'string'
     OR coalesce(length(next_cursor),0) NOT BETWEEN 1 AND 2048 OR next_cursor IS NOT DISTINCT FROM v.cursor
   THEN RETURN jsonb_build_object('status','discovery_list_refused'); END IF;
 END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(list) LOOP
   sn:=entry->>'order_sn';
   IF coalesce(sn,'') !~ '^[A-Za-z0-9]{8,100}$' OR sn=ANY(seen)
     OR coalesce(p_detail_hashes->>sn,'') !~ '^[0-9a-f]{64}$'
   THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   seen:=array_append(seen,sn);
   SELECT * INTO d FROM public.marketplace_raw_snapshots WHERE channel_account_id=p_account
    AND source='shopee_open_platform' AND environment='live' AND external_entity_type='order'
    AND endpoint='/api/v2/order/get_order_detail' AND external_entity_id=sn AND payload_hash=p_detail_hashes->>sn;
   IF NOT FOUND OR d.observed_at IS NULL OR d.observed_at<v.updated_at OR d.observed_at>clock_timestamp()
     OR coalesce(d.payload->>'error','')<>'' OR jsonb_typeof(d.payload#>'{response,order_list}') IS DISTINCT FROM 'array'
   THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   IF jsonb_array_length(d.payload#>'{response,order_list}')<>1 THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   o:=d.payload#>'{response,order_list,0}';
   IF o->>'order_sn' IS DISTINCT FROM sn OR jsonb_typeof(o->'create_time') IS DISTINCT FROM 'number'
     OR coalesce(o->>'create_time','') !~ '^[0-9]{1,12}$' OR coalesce(o->>'order_status','')=''
     OR (o->>'create_time')::bigint>floor(extract(epoch FROM clock_timestamp()))
   THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   IF (o->>'create_time')::bigint>(s->>'history_cutoff')::bigint AND o->>'order_status' IN ('READY_TO_SHIP','PROCESSED')
   THEN eligible:=array_append(eligible,sn);
   ELSIF (o->>'create_time')::bigint>(s->>'history_cutoff')::bigint AND o->>'order_status' IN ('SHIPPED','TO_CONFIRM_RECEIVE','COMPLETED','CANCELLED')
   THEN terminal:=array_append(terminal,sn); END IF;
 END LOOP;
 IF (SELECT count(*) FROM jsonb_object_keys(p_detail_hashes))<>cardinality(seen)
   OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'discover')
 THEN RETURN jsonb_build_object('status','discovery_scope_refused'); END IF;
 x:=public.finish_shopee_cycle(p_account,p_lease,jsonb_build_object('order_sns',to_jsonb(eligible),'next_cursor',next_cursor),
   v.candidate_order_sn,'pending','d11_discovery_checkpointed');
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RETURN x; END IF;
 -- Only fresh, exact, account-scoped official details from this validated page.
 -- Do not alter commercial orders or reset blocked/completed queue entries.
 UPDATE public.shopee_cycle_orders SET state='complete',last_code='external_order_terminal',last_checked_at=clock_timestamp()
 WHERE channel_account_id=p_account AND state='pending' AND order_sn=ANY(terminal)
 AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=shopee_cycle_orders.order_sn AND z.state IN ('claimed','uncertain'))
 AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=shopee_cycle_orders.order_sn AND z.state IN ('claimed','uncertain'));
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false,
  -- A completed page may run faster than one turn per second. Do not
  -- manufacture future seconds. Retain the prior end and 300s overlap.
  time_to=CASE WHEN next_cursor IS NULL THEN
    greatest(v.time_to,least(time_to,floor(extract(epoch FROM clock_timestamp()))::bigint-30))
    ELSE time_to END
 WHERE channel_account_id=p_account;
 RETURN jsonb_build_object('status','finished','listed',cardinality(seen),'eligible',cardinality(eligible));
END $function$;
