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
