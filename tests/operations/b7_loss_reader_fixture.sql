-- Extends disposable B8 fixture; emulate Core active-only RLS.
ALTER TABLE public.orders ADD COLUMN internal_order_number text,ADD COLUMN payment_status text,ADD COLUMN total_value numeric;
ALTER TABLE public.financial_entries ADD COLUMN value_paid numeric DEFAULT 0,ADD COLUMN value_supplier_credit numeric DEFAULT 0,ADD COLUMN value_historical_settlement numeric DEFAULT 0,ADD COLUMN cancelled_reason text,ADD COLUMN cancelled_at timestamptz,ADD COLUMN notes text;
ALTER TABLE public.financial_order_links ADD COLUMN order_id uuid;
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY,entry_id uuid,context_id uuid);
ALTER TABLE public.financial_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY active_only ON public.financial_entries FOR SELECT TO authenticated USING(lifecycle_status='active' AND context_id='10000000-0000-4000-8000-000000000001'::uuid);
GRANT SELECT ON public.financial_entries TO authenticated;
UPDATE public.orders SET internal_order_number='PED-LOSS',payment_status='pendente',total_value=498.29 WHERE id='33333333-3333-4333-8333-333333333333';
INSERT INTO public.financial_entries(id,context_id,type,lifecycle_status,value,order_id,cancelled_reason,cancelled_at,notes) VALUES
 ('11111111-aaaa-4111-8111-111111111111','10000000-0000-4000-8000-000000000001','receber','cancelled',498.29,'33333333-3333-4333-8333-333333333333','Perda comercial por avaria na entrega',now(),NULL),
 ('22222222-aaaa-4222-8222-222222222222','10000000-0000-4000-8000-000000000001','pagar','active',65.79,'33333333-3333-4333-8333-333333333333',NULL,NULL,'FIN-F17:order-logistics'),
 ('33333333-aaaa-4333-8333-333333333333','10000000-0000-4000-8000-000000000002','receber','cancelled',800,'55555555-5555-4555-8555-555555555555','Perda comercial por avaria',now(),NULL),
 ('44444444-aaaa-4444-8444-444444444444','10000000-0000-4000-8000-000000000001','receber','cancelled',99,'55555555-5555-4555-8555-555555555555','Cancelamento sem avaria comprovada',now(),NULL);
-- That last fixture deliberately contains the search word but must remain a candidate for manual review, not proven loss.
UPDATE public.financial_entries SET value_paid=65.79 WHERE id='22222222-aaaa-4222-8222-222222222222';
