-- SHO-CAN01 V2: proposed replacement of existing finish_shopee_d11_discovery.
-- Based on exact deployed Core function read 2026-12-21; review drift before merge.
-- Dependency: SHO_CAN01_V2_HELPER_CANDIDATO_20261221.sql
-- Preserves lease, candidate and reconciliation flows; only adds a validated cancelled detail handoff.
CREATE OR REPLACE FUNCTION public.finish_shopee_d11_discovery(p_account uuid, p_lease uuid, p_revision integer, p_list_hash text, p_detail_hashes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_cycle_state%ROWTYPE; s jsonb; r public.marketplace_raw_snapshots%ROWTYPE;
 d public.marketplace_raw_snapshots%ROWTYPE; list jsonb; entry jsonb; o jsonb; sn text; window_id text;
 seen text[]:=ARRAY[]::text[]; eligible text[]:=ARRAY[]::text[]; terminal text[]:=ARRAY[]::text[]; next_cursor text; x jsonb;
 cancelled_details jsonb:='[]'::jsonb;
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
   -- Preserve validated CANCELLED detail even if the D11 queue is already complete.
   IF o->>'order_status'='CANCELLED' THEN
     cancelled_details:=cancelled_details||jsonb_build_array(jsonb_build_object('sn',sn,'snapshot_id',d.id));
   END IF;
 END LOOP;
 IF (SELECT count(*) FROM jsonb_object_keys(p_detail_hashes))<>cardinality(seen)
   OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'discover')
 THEN RETURN jsonb_build_object('status','discovery_scope_refused'); END IF;
 x:=public.finish_shopee_cycle(p_account,p_lease,jsonb_build_object('order_sns',to_jsonb(eligible),'next_cursor',next_cursor),
   v.candidate_order_sn,'pending','d11_discovery_checkpointed');
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RETURN x; END IF;
 -- Same transaction as verified discovery. Do not create duplicate Core records;
 -- on reconciliation refusal the original D11 checkpoint remains valid.
 FOR entry IN SELECT value FROM jsonb_array_elements(cancelled_details) LOOP
   BEGIN
     PERFORM shopee_engine_private.reconcile_cancelled_core_from_discovery_v1(
       p_account,entry->>'sn',(entry->>'snapshot_id')::uuid);
   EXCEPTION WHEN OTHERS THEN
     -- Fail open for discovery, fail closed for Core cancellation; no write survives
     -- the failed subtransaction. Log SQLSTATE only, never buyer data.
     RAISE LOG 'sho_can01_reconciliation_error sqlstate=%',SQLSTATE;
   END;
 END LOOP;
 -- Only fresh, exact, account-scoped official details from this validated page.
 -- Terminal closure does not reset blocked/completed queue entries.
 UPDATE public.shopee_cycle_orders SET state='complete',last_code='external_order_terminal',last_checked_at=clock_timestamp()
 WHERE channel_account_id=p_account AND state='pending' AND order_sn=ANY(terminal)
 AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=shopee_cycle_orders.order_sn AND z.state IN ('claimed','uncertain'))
 AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=shopee_cycle_orders.order_sn AND z.state IN ('claimed','uncertain'));
 -- F06.3: one automatic continuation per order from a successfully validated
 -- discovery page. Keep the original claim and unknown transport evidence.
 -- The marker permanently forbids any new D11 ship claim; label still needs
 -- an independent live receipt, canonical/fiscal checks and its own claim.
 PERFORM shopee_engine_private.reconcile_external_ship_proof(p_account,p_revision,eligible,p_detail_hashes,v.updated_at);
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false,
  -- A completed page may run faster than one turn per second. Do not
  -- manufacture future seconds. Retain the prior end and 300s overlap.
  time_to=CASE WHEN next_cursor IS NULL THEN
    greatest(v.time_to,least(time_to,floor(extract(epoch FROM clock_timestamp()))::bigint-30))
    ELSE time_to END
 WHERE channel_account_id=p_account;
 RETURN jsonb_build_object('status','finished','listed',cardinality(seen),'eligible',cardinality(eligible));
END $function$
;
