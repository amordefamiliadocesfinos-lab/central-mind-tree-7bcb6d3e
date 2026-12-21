-- SHO-CAN01 V2 / 21-12-2026: cancellation on verified D11 discovery.
-- Idempotent: no new tables, no RLS, no artificial orders/stock/receivables.
-- This migration intentionally replaces only the discovery function and adds a
-- scoped helper; old discovery function grants remain intact.
-- OPE-SHO-CAN01 V2: candidate. The caller supplies a detail snapshot
-- from an authenticated, scope-validated D11 discovery page, not an arbitrary
-- user-provided order status. No new orders, events, stock or financial rows.
CREATE OR REPLACE FUNCTION shopee_engine_private.reconcile_cancelled_core_from_discovery_v1(
  p_account uuid, p_order_sn text, p_snapshot_id uuid
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog, public, pg_temp
AS $fn$
DECLARE v_snapshot record; v_latest record; v_order public.orders%ROWTYPE;
 v_sep public.order_separation%ROWTYPE; v_fin record; v_n integer;
BEGIN
 IF p_account IS NULL OR p_order_sn IS NULL OR p_snapshot_id IS NULL
    THEN RETURN 'invalid_input'; END IF;
 SELECT r.observed_at,r.payload INTO v_snapshot
 FROM public.marketplace_raw_snapshots r
 WHERE r.id=p_snapshot_id AND r.channel_account_id=p_account
   AND r.external_entity_id=p_order_sn AND r.source='shopee_open_platform'
   AND r.environment='live' AND r.external_entity_type='order'
   AND r.endpoint='/api/v2/order/get_order_detail'
   AND r.payload #>> '{response,order_list,0,order_sn}'=p_order_sn;
 IF NOT FOUND OR v_snapshot.payload #>> '{response,order_list,0,order_status}' <> 'CANCELLED'
   THEN RETURN 'not_official_cancelled'; END IF;
 -- Never replay a cancellation contradicted by a newer official detail.
 SELECT r.observed_at, r.payload#>>'{response,order_list,0,order_status}' AS status
 INTO v_latest FROM public.marketplace_raw_snapshots r
 WHERE r.channel_account_id=p_account AND r.external_entity_id=p_order_sn
   AND r.source='shopee_open_platform' AND r.environment='live'
   AND r.endpoint='/api/v2/order/get_order_detail'
 ORDER BY r.observed_at DESC,r.id DESC LIMIT 1;
 IF v_latest.status IS DISTINCT FROM 'CANCELLED'
   THEN RETURN 'newer_status_requires_review'; END IF;

 SELECT * INTO v_order FROM public.orders
 WHERE channel='shopee' AND sale_origin='shopee_open_platform'
 AND channel_account_id=p_account AND order_number=p_order_sn AND deleted_at IS NULL
 FOR UPDATE;
 IF NOT FOUND THEN RETURN 'no_core_order'; END IF;
 IF v_order.status='cancelado' AND v_order.operational_status='cancelled'
   THEN RETURN 'already_cancelled'; END IF;
 IF v_order.status <> 'pendente' OR v_order.operational_status <> 'todo'
   OR v_order.payment_status IN ('pago','recebido')
   THEN RETURN 'operational_review_required'; END IF;
 SELECT * INTO v_sep FROM public.order_separation WHERE order_id=v_order.id FOR UPDATE;
 IF NOT FOUND OR v_sep.separation_status <> 'todo'
   OR v_sep.finalized_at IS NOT NULL OR v_sep.first_printed_at IS NOT NULL
   OR coalesce(v_sep.print_count,0)>0
   THEN RETURN 'physical_review_required'; END IF;
 IF EXISTS (SELECT 1 FROM public.inventory_movements WHERE reference_id=v_order.id)
   OR EXISTS (SELECT 1 FROM public.chocolate_sealed_events WHERE reference_type='order_stock_event' AND reference_id=v_order.id)
   OR EXISTS (SELECT 1 FROM public.glucodry_sealed_events WHERE reference_type='order_stock_event' AND reference_id=v_order.id)
   OR EXISTS (SELECT 1 FROM public.maltodextrina_sealed_events WHERE reference_type='order_stock_event' AND reference_id=v_order.id)
   OR EXISTS (SELECT 1 FROM public.amendoim_sealed_events WHERE reference_type='order_stock_event' AND reference_id=v_order.id)
   OR EXISTS (SELECT 1 FROM public.p2_four_sealed_events WHERE reference_type='order_stock_event' AND reference_id=v_order.id)
   OR EXISTS (SELECT 1 FROM public.trufa_pack_sealed_events WHERE reference_id=v_order.id AND direction='ship')
   OR EXISTS (SELECT 1 FROM public.production_orders WHERE source_order_id=v_order.id AND status NOT IN ('cancelado'))
   OR EXISTS (SELECT 1 FROM fin_settlement_private.historical_marketplace_settlements WHERE order_id=v_order.id AND reversed_at IS NULL)
   OR EXISTS (SELECT 1 FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=p_account AND order_sn=p_order_sn AND state IN ('claimed','uncertain'))
   OR EXISTS (SELECT 1 FROM public.shopee_shipping_document_attempts WHERE channel_account_id=p_account AND order_sn=p_order_sn AND state IN ('claimed','uncertain'))
   THEN RETURN 'external_effect_review_required'; END IF;
 -- FIN ownership boundary: only untouched RC01-C forecast can be cancelled.
 SELECT count(*) INTO v_n FROM public.financial_entries WHERE order_id=v_order.id;
 IF v_n>1 THEN RETURN 'financial_review_required'; END IF;
 IF v_n=1 THEN
   SELECT f.id,f.lifecycle_status,f.type,f.value_paid,f.is_conciliated,
          f.payment_date,f.import_source INTO v_fin
   FROM public.financial_entries f WHERE f.order_id=v_order.id FOR UPDATE;
   IF v_fin.import_source IS DISTINCT FROM 'fin_rc01_c_shopee_new_order'
     OR v_fin.type IS DISTINCT FROM 'receber'
     OR (v_fin.lifecycle_status NOT IN ('active','cancelled'))
     OR coalesce(v_fin.value_paid,0)<>0
     OR coalesce(v_fin.is_conciliated,false)
     OR v_fin.payment_date IS NOT NULL
     THEN RETURN 'financial_review_required'; END IF;
 END IF;
 UPDATE public.orders SET status='cancelado',operational_status='cancelled',
 updated_at=clock_timestamp() WHERE id=v_order.id;
 IF v_n=1 AND v_fin.lifecycle_status='active' THEN
   UPDATE public.financial_entries SET lifecycle_status='cancelled',
   cancelled_at=clock_timestamp(),
   cancelled_reason='Shopee CANCELLED confirmado no D11, pedido '||p_order_sn,
   updated_at=clock_timestamp() WHERE id=v_fin.id;
 END IF;
 -- Keep order_separation record unchanged. UI filters cancelled orders.
 RETURN 'cancelled';
END $fn$;

-- SECURITY DEFINER is necessary: service_role lacks USAGE on\n-- fin_settlement_private. Function is in non-exposed private schema and EXECUTE\n-- is restricted to service_role only. No new RLS/policies or broad grants.\n-- Only the authorized D11 service role may call this private helper.
REVOKE ALL ON FUNCTION shopee_engine_private.reconcile_cancelled_core_from_discovery_v1(uuid,text,uuid)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION shopee_engine_private.reconcile_cancelled_core_from_discovery_v1(uuid,text,uuid)
TO service_role;

--> statement-breakpoint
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

