\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE public.purchase_orders(id uuid PRIMARY KEY);
CREATE TABLE public.financial_entries(
 id uuid PRIMARY KEY, type text NOT NULL, value numeric NOT NULL,
 purchase_order_id uuid REFERENCES public.purchase_orders(id),
 purchase_installment_number integer, order_id uuid, lifecycle_status text DEFAULT 'active',
 CHECK ((purchase_order_id IS NULL AND purchase_installment_number IS NULL)
 OR (purchase_order_id IS NOT NULL AND purchase_installment_number>0))
);
INSERT INTO public.purchase_orders VALUES ('00000000-0000-0000-0000-000000000001');
INSERT INTO public.financial_entries(id,type,value,purchase_order_id,purchase_installment_number)
 VALUES ('00000000-0000-0000-0000-000000000002','pagar',1633.91,'00000000-0000-0000-0000-000000000001',1);
INSERT INTO public.financial_entries(id,type,value)
 VALUES ('00000000-0000-0000-0000-000000000003','pagar',188.68),
 ('00000000-0000-0000-0000-000000000004','receber',188.68);
\ir ../../drizzle/migrations/0041_ops_external_purchase_freight_link.sql
UPDATE public.financial_entries SET external_freight_purchase_order_id='00000000-0000-0000-0000-000000000001'
 WHERE id='00000000-0000-0000-0000-000000000003';
DO $test$
BEGIN
 IF (SELECT count(*) FROM public.financial_entries)<>3 OR
 (SELECT sum(value) FROM public.financial_entries WHERE purchase_order_id='00000000-0000-0000-0000-000000000001')<>1633.91 OR
 (SELECT sum(value) FROM public.financial_entries WHERE external_freight_purchase_order_id='00000000-0000-0000-0000-000000000001')<>188.68
 THEN RAISE EXCEPTION 'Existing payable or totals altered'; END IF;
 BEGIN
 UPDATE public.financial_entries SET external_freight_purchase_order_id='00000000-0000-0000-0000-000000000001' WHERE id='00000000-0000-0000-0000-000000000002';
 RAISE EXCEPTION 'Double attribution accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
 UPDATE public.financial_entries SET external_freight_purchase_order_id='00000000-0000-0000-0000-000000000001' WHERE id='00000000-0000-0000-0000-000000000004';
 RAISE EXCEPTION 'Receivable accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
 DELETE FROM public.purchase_orders WHERE id='00000000-0000-0000-0000-000000000001';
 RAISE EXCEPTION 'Delete accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END $test$;
ROLLBACK;
