-- OPE B7-R1: narrow managerial evidence reader for cancelled loss receivables.
-- The general active-only financial_entries RLS remains unchanged.
CREATE OR REPLACE FUNCTION ope_economic_private.b7_loss_sources()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $loss_read$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,false)
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador')
 THEN RAISE EXCEPTION 'Consulta disponível à gestão empresarial'; END IF;
 WITH candidates AS (
  SELECT id,order_id FROM public.financial_entries
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND type='receber' AND lifecycle_status='cancelled' AND cancelled_reason ILIKE '%avaria%'
 ), scoped_orders AS (
  SELECT DISTINCT order_id FROM candidates WHERE order_id IS NOT NULL
 ), receipts AS (
  SELECT f.id,f.order_id,f.value::text value,f.value_paid::text value_paid,f.value_supplier_credit::text value_supplier_credit,
   f.value_historical_settlement::text value_historical_settlement,f.lifecycle_status,
   CASE WHEN EXISTS(SELECT 1 FROM candidates c WHERE c.id=f.id) THEN f.cancelled_reason END cancelled_reason,
   f.cancelled_at
  FROM public.financial_entries f
  WHERE f.context_id='10000000-0000-4000-8000-000000000001'::uuid AND f.type='receber'
  AND (EXISTS(SELECT 1 FROM candidates c WHERE c.id=f.id) OR EXISTS(SELECT 1 FROM scoped_orders s WHERE s.order_id=f.order_id))
 ), order_rows AS (
  SELECT o.id,coalesce(o.internal_order_number,o.order_number,o.id::text) reference,o.channel,o.payment_status "paymentStatus",o.status,o.deleted_at "deletedAt",o.total_value::text "totalValue"
  FROM public.orders o JOIN scoped_orders s ON s.order_id=o.id
 ), freight AS (
  SELECT f.id,f.order_id,f.value::text value,f.value_paid::text value_paid FROM public.financial_entries f JOIN scoped_orders s ON s.order_id=f.order_id
  WHERE f.context_id='10000000-0000-4000-8000-000000000001'::uuid AND f.type='pagar' AND f.lifecycle_status='active' AND f.notes ILIKE '%FIN-F17:order-logistics%'
 ), linked AS (
  -- A linked receipt on the same order is a conflict indicator only; never expose the other entry.
  SELECT DISTINCT x.order_id FROM public.financial_order_links x JOIN scoped_orders s ON s.order_id=x.order_id
 ), movements AS (
  SELECT DISTINCT m.entry_id FROM public.financial_movements m JOIN receipts r ON r.id=m.entry_id
  WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid
 )
 SELECT jsonb_build_object(
  'orders',coalesce((SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM order_rows o),'[]'::jsonb),
  'receipts',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM receipts r),'[]'::jsonb),
  'linkedOrderIds',coalesce((SELECT jsonb_agg(l.order_id ORDER BY l.order_id) FROM linked l),'[]'::jsonb),
  'receiptMovementIds',coalesce((SELECT jsonb_agg(m.entry_id ORDER BY m.entry_id) FROM movements m),'[]'::jsonb),
  'freight',coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.id) FROM freight f),'[]'::jsonb)
 ) INTO result;
 RETURN result;
END $loss_read$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.b7_loss_sources() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ope_economic_private.b7_loss_sources() TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_b7_loss_sources()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $wrapper$
 SELECT ope_economic_private.b7_loss_sources()
$wrapper$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ope_b7_loss_sources() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ope_b7_loss_sources() TO authenticated;
