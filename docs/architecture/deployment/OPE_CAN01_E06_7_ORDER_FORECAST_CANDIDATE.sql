-- E06.7: candidate for the disposable proof. NOT a registered production migration.
-- Keep the original legacy writer, immutable triggers and policies untouched.
BEGIN;
-- Default-deny switch for the one-order pilot. For an explicitly authorized
-- deployment, review a separate administrative definition for the one new ID.
-- The UI flag alone never grants access. Tests replace this only in disposable DB.
CREATE FUNCTION public.ope_order_forecast_pilot_allows(p_order_id uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $pilot$ SELECT false $pilot$;

CREATE FUNCTION public.get_ope_order_forecast_revision(p_order_id uuid)
RETURNS TABLE (revision text, order_basis jsonb)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  WITH basis AS (
    SELECT jsonb_build_object(
      'orderId', o.id, 'channel', o.channel, 'channelAccountId', o.channel_account_id,
      'orderDate', o.order_date, 'deliveryDate', o.delivery_date,
      'total', trim_scale(o.total_value), 'discount', trim_scale(o.discount_amount),
      'shipping', trim_scale(o.shipping_amount), 'destination', o.operational_destination,
      'logisticsMode', o.logistics_mode, 'lines', x.lines
    ) AS doc
    FROM public.orders o
    CROSS JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
        'id', i.id, 'productId', i.product_id, 'variantId', i.variant_id,
        'physicalQuantity', i.quantity, 'physicalUnit', i.physical_unit_label,
        'unitPrice', trim_scale(i.unit_price), 'presentationId', i.commercial_presentation_id,
        'commercialQuantity', trim_scale(i.commercial_quantity),
        'conversionFactor', trim_scale(i.commercial_conversion_factor),
        'commercialUnit', i.commercial_unit_label, 'groupId', i.commercial_group_id
      ) ORDER BY i.id) AS lines
      FROM public.order_items i WHERE i.order_id = o.id
    ) x
    WHERE o.id = p_order_id AND o.deleted_at IS NULL
      AND public.ope_order_forecast_pilot_allows(o.id)
      AND nullif(btrim(o.channel), '') IS NOT NULL AND o.order_date IS NOT NULL
      AND lower(btrim(coalesce(o.status,''))) NOT IN ('cancelled','canceled','cancelado','cancelada')
      AND lower(btrim(coalesce(o.operational_status,''))) NOT IN ('cancelled','canceled','cancelado','cancelada')
      AND x.lines IS NOT NULL
  )
  SELECT encode(sha256(convert_to(doc::text,'UTF8')),'hex'), doc
  FROM basis WHERE auth.uid() IS NOT NULL;
$$;

CREATE FUNCTION public.freeze_ope_order_forecast(
  p_order_id uuid, p_expected_revision text,
  p_economic jsonb, p_evidence jsonb, p_pending jsonb
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_revision text;
  v_basis jsonb;
  v_key uuid;
  v_id uuid;
  v_found public.economic_prediction_snapshots%ROWTYPE;
  v_input jsonb;
  v_result jsonb;
  c_contract constant text := '1.0.0';
  c_schema constant text := '2.3.0';
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'OPE_FORECAST_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_expected_revision IS NULL OR p_expected_revision !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_economic) IS DISTINCT FROM 'object'
    OR p_economic->>'schemaVersion' IS DISTINCT FROM c_schema
    OR jsonb_typeof(p_economic->'components') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_economic->'blocks') IS DISTINCT FROM 'object'
    OR NOT (p_economic->'blocks' ?& ARRAY['B1','B2','B3','B4','B5','B6','B7','B8','B9'])
    OR jsonb_typeof(p_evidence) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_pending) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'OPE_FORECAST_INVALID_PAYLOAD' USING ERRCODE='22023';
  END IF;

  -- A single, RLS-filtered read supplies the basis and revision. Save only the
  -- revision used to prepare the preview, not whatever revision is now current.
  SELECT r.revision, r.order_basis INTO v_revision, v_basis
  FROM public.get_ope_order_forecast_revision(p_order_id) r;
  IF v_basis IS NULL THEN
    RAISE EXCEPTION 'OPE_FORECAST_ORDER_UNAVAILABLE' USING ERRCODE='22023';
  END IF;
  IF v_revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'OPE_FORECAST_STALE_REVISION' USING ERRCODE='22023';
  END IF;

  v_input := jsonb_build_object('basis','pedido_previsto','orderId',p_order_id,
    'orderRevision',v_revision,'contractVersion',c_contract,'order',v_basis);
  v_result := jsonb_build_object('economic',p_economic,'basis','pedido_previsto');
  -- No new table or uniqueness rule. The full identity and JSON are still
  -- checked on conflict: no existing row may be silently reused or changed.
  v_key := substr(encode(sha256(convert_to(jsonb_build_array(
    'ope-order-forecast',p_order_id,v_revision,c_contract)::text,'UTF8')),'hex'),1,32)::uuid;
  INSERT INTO public.economic_prediction_snapshots (
    snapshot_key,snapshot_schema_version,engine_key,engine_version,marketplace,
    channel_account_id,effective_at,confidence,input_snapshot,result_snapshot,evidence_snapshot,pending_snapshot
  ) VALUES (v_key,c_schema,'ope-order-forecast',c_contract,v_basis->>'channel',
    (v_basis->>'channelAccountId')::uuid,(v_basis->>'orderDate')::date,'low',
    v_input,v_result,p_evidence,p_pending)
  ON CONFLICT (snapshot_key) DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  SELECT s.* INTO v_found FROM public.economic_prediction_snapshots s WHERE s.snapshot_key=v_key;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPE_FORECAST_RETRY_TRANSACTION' USING ERRCODE='40001';
  END IF;
  IF v_found.engine_key IS DISTINCT FROM 'ope-order-forecast'
    OR v_found.engine_version IS DISTINCT FROM c_contract
    OR v_found.snapshot_schema_version IS DISTINCT FROM c_schema
    OR v_found.input_snapshot IS DISTINCT FROM v_input
    OR v_found.result_snapshot IS DISTINCT FROM v_result
    OR v_found.evidence_snapshot IS DISTINCT FROM p_evidence
    OR v_found.pending_snapshot IS DISTINCT FROM p_pending THEN
    RAISE EXCEPTION 'OPE_FORECAST_REVISION_ALREADY_FROZEN' USING ERRCODE='23505';
  END IF;
  RETURN v_found.id;
END;
$$;

-- Read access to new order-bound snapshots must not exceed the source order.
-- Existing scenario snapshots retain exactly their existing read policy.
CREATE POLICY "OPE forecast follows source order read access"
  ON public.economic_prediction_snapshots AS RESTRICTIVE FOR SELECT TO authenticated
  USING (engine_key <> 'ope-order-forecast' OR EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = CASE WHEN input_snapshot->>'orderId' ~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (input_snapshot->>'orderId')::uuid ELSE NULL END
  ));

REVOKE ALL ON FUNCTION public.ope_order_forecast_pilot_allows(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ope_order_forecast_pilot_allows(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.get_ope_order_forecast_revision(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.freeze_ope_order_forecast(uuid,text,jsonb,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ope_order_forecast_revision(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.freeze_ope_order_forecast(uuid,text,jsonb,jsonb,jsonb) TO authenticated;
COMMIT;
