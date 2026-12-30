-- Extend the disposable B9 fixture; never production data.
ALTER TABLE public.products ADD COLUMN is_manufactured boolean NOT NULL DEFAULT false, ADD COLUMN is_intermediate boolean NOT NULL DEFAULT false;
CREATE TABLE public.production_facts(id uuid PRIMARY KEY,product_id uuid,variant_id uuid,quantity numeric,occurred_at timestamptz,created_at timestamptz,status text,output_unit_snapshot text,reversal_of_id uuid,correction_of_id uuid);
CREATE TABLE public.production_fact_consumptions(id uuid PRIMARY KEY,production_fact_id uuid,component_id uuid,variant_id uuid,quantity_consumed numeric,quantity_applied numeric,adjustment_status text,unit_snapshot text,created_at timestamptz);
CREATE TABLE public.production_fact_process_entries(id uuid PRIMARY KEY,production_fact_id uuid,process_id uuid,quantity numeric,value_per_unit_snapshot numeric,total_value numeric,created_at timestamptz);
CREATE TABLE public.product_processes(product_id uuid,process_id uuid,is_active boolean);
CREATE TABLE public.inventory_movements(id uuid PRIMARY KEY,reference_type text,reference_id uuid,movement_type text,product_id uuid,variant_id uuid,quantity numeric,event_key text,created_at timestamptz);
INSERT INTO public.products(id,name,unit,cost,is_active,deleted_at,is_manufactured,is_intermediate) VALUES
 ('12300000-0000-4000-8000-000000000001','Fabricado','un',null,true,null,true,false),
 ('12300000-0000-4000-8000-000000000002','Intermediário','un',10,true,null,true,true);
INSERT INTO public.product_processes VALUES('12300000-0000-4000-8000-000000000001','12300000-0000-4000-8000-000000000003',true);
CREATE FUNCTION public.b9_test_id(prefix int,n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('12300000-0000-4000-'||lpad(prefix::text,4,'0')||'-'||lpad(n::text,12,'0'))::uuid $$;
INSERT INTO public.product_variants
SELECT b9_test_id(8100,n),'12300000-0000-4000-8000-000000000001','V'||n,'un',CASE WHEN n=10 THEN 4 ELSE NULL END,true FROM generate_series(1,10) n;
INSERT INTO public.inventory
SELECT b9_test_id(8200,n),'12300000-0000-4000-8000-000000000001',b9_test_id(8100,n),3,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Fábrica' FROM generate_series(1,10) n;
-- 1 and 2 valid (2 legacy unit); 3 pending, 4 intermediary, 5 bad unit, 6 missing output, 7 mismatch and 8 missing process. 9 no fact, 10 existing catalog.
INSERT INTO public.production_facts
SELECT b9_test_id(8300,n),'12300000-0000-4000-8000-000000000001',b9_test_id(8100,n),10,now()-interval '2 hours',now()-interval '2 hours','confirmed',CASE WHEN n=2 THEN NULL WHEN n=5 THEN 'g' ELSE 'un' END,NULL,NULL FROM generate_series(1,10) n WHERE n<>9;
INSERT INTO public.production_fact_consumptions
SELECT b9_test_id(8400,n),b9_test_id(8300,n),CASE WHEN n=4 THEN '12300000-0000-4000-8000-000000000002'::uuid ELSE 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid END,NULL,20,CASE WHEN n=3 THEN 0 ELSE 20 END,CASE WHEN n=3 THEN 'pending' ELSE 'applied' END,'un',now()-interval '2 hours' FROM generate_series(1,10) n WHERE n<>9;
INSERT INTO public.inventory_movements
SELECT b9_test_id(8500,n),'production_fact',b9_test_id(8300,n),'in','12300000-0000-4000-8000-000000000001',b9_test_id(8100,n),10,'production_fact:'||b9_test_id(8300,n)||':finished:fixture',now()-interval '2 hours' FROM generate_series(1,10) n WHERE n NOT IN(6,9)
UNION ALL
SELECT b9_test_id(8600,n),'production_fact',b9_test_id(8300,n),'consume',CASE WHEN n=4 THEN '12300000-0000-4000-8000-000000000002'::uuid ELSE 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid END,NULL,CASE WHEN n=7 THEN 19 ELSE 20 END,'production_fact:'||b9_test_id(8300,n)||':consume:fixture',now()-interval '2 hours' FROM generate_series(1,10) n WHERE n<>9;
INSERT INTO public.production_fact_process_entries
SELECT b9_test_id(8700,n),b9_test_id(8300,n),'12300000-0000-4000-8000-000000000003',10,2,20,now()-interval '2 hours' FROM generate_series(1,10) n WHERE n NOT IN(8,9);
-- Historical day protected against capture; no backfill.
INSERT INTO ope_economic_private.b9_capital_snapshots VALUES ((now() AT TIME ZONE 'America/Sao_Paulo')::date-1,now()-interval '1 day','{"historical":true}','[]');
