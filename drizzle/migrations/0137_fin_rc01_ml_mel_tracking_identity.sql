-- FIN-RC01 E4: recognize the observed official MEL transport tracking form.
-- Exact 11-digit shipment ID; no substring search, price or date inference.
-- Reuse the existing protected collection writer; no financial data mutation.
CREATE OR REPLACE FUNCTION fin_mc_private.rc01_ml_collection_matches(o public.orders,r jsonb)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT coalesce(
  (nullif(r->>'operation_id','') IS NOT NULL AND o.marketplace_metadata->'fin_op_marketplace_v1'->>'mp_operation_id'=r->>'operation_id')
  OR (nullif(r->>'order_id','') IS NOT NULL AND (
   o.marketplace_metadata->'fin_op_marketplace_v1'->>'mp_report_order_id'=r->>'order_id'
   OR o.marketplace_metadata->'fin_op_marketplace_v1'->>'sale_report_order_id'=r->>'order_id'
   OR o.order_number='ML-'||(r->>'order_id') OR o.order_number=r->>'order_id'))
  OR (nullif(r->>'external_reference','') IS NOT NULL AND (
   o.order_number='ML-ENV-'||(r->>'external_reference')
   OR o.operational_destination_details->'mercado_livre_pdf'->>'shipment_id'=r->>'external_reference'
   OR o.marketplace_metadata->'fin_op_marketplace_v1'->>'shipment_id'=r->>'external_reference'))
  OR (nullif(r->>'tracking_number','') IS NOT NULL AND (
   coalesce(o.operational_destination_details->'mercado_livre_pdf'->'item_identifiers','[]'::jsonb) ? (r->>'tracking_number')
   OR o.marketplace_metadata->'fin_op_marketplace_v1'->>'tracking_number'=r->>'tracking_number'
   OR o.order_number='ML-ENV-'||substring(r->>'tracking_number' from '^MEL([0-9]{11})[A-Z]{5}[0-9]{2}$')
   OR o.operational_destination_details->'mercado_livre_pdf'->>'shipment_id'=substring(r->>'tracking_number' from '^MEL([0-9]{11})[A-Z]{5}[0-9]{2}$'))),false);
$$;
REVOKE ALL ON FUNCTION fin_mc_private.rc01_ml_collection_matches(public.orders,jsonb) FROM PUBLIC,anon,authenticated,service_role;
