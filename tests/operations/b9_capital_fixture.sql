CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION public.fin_mc_can_access(uuid,boolean) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL $$;
CREATE SCHEMA ope_economic_private;
REVOKE ALL ON SCHEMA ope_economic_private FROM PUBLIC;
GRANT USAGE ON SCHEMA ope_economic_private TO authenticated;
CREATE TABLE public.app_users(auth_user_id uuid,is_active boolean,role text);
INSERT INTO public.app_users VALUES('11111111-1111-1111-1111-111111111111',true,'Administrador'),('22222222-2222-2222-2222-222222222222',true,'VENDA');
CREATE TABLE public.economic_rule_versions(id uuid PRIMARY KEY,engine_key text,engine_version text,rule_key text,rule_version text,marketplace text,effective_from date,effective_to date,status text,parameters jsonb,source_summary text,supersedes_rule_version_id uuid);
CREATE TABLE public.products(id uuid PRIMARY KEY,name text,unit text,cost numeric,is_active boolean,deleted_at timestamptz);
CREATE TABLE public.product_variants(id uuid PRIMARY KEY,product_id uuid,variant_name text,unit text,cost_override numeric,is_active boolean);
CREATE TABLE public.storage_locations(id uuid PRIMARY KEY,name text);
CREATE TABLE public.inventory(id uuid PRIMARY KEY,product_id uuid,variant_id uuid,quantity numeric,location_id uuid,location text);
CREATE TABLE public.amendoim_sealed_stock(storage_location_id uuid,sacks int);
CREATE TABLE public.glucodry_sealed_stock(storage_location_id uuid,sacks int);
CREATE TABLE public.maltodextrina_sealed_stock(storage_location_id uuid,sacks int);
CREATE TABLE public.chocolate_sealed_stock(variant_id uuid,storage_location_id uuid,sacks int);
CREATE TABLE public.trufa_pack_sealed_stock(variant_id uuid,storage_location_id uuid,packs int);
CREATE TABLE public.p2_four_sealed_stock(product_id uuid,storage_location_id uuid,physical_state text,units int);
CREATE TABLE public.purchase_orders(id uuid PRIMARY KEY,status text,billing_status text,billed_at timestamptz);
CREATE TABLE public.purchase_order_items(id uuid PRIMARY KEY,purchase_order_id uuid,product_id uuid,variant_id uuid,stock_unit_label text,unit_price numeric,conversion_factor numeric,ordered_purchase_qty numeric,presentation_snapshot jsonb);
CREATE TABLE public.purchase_receipts(id uuid PRIMARY KEY,status text,confirmed_at timestamptz);
CREATE TABLE public.purchase_receipt_items(purchase_order_item_id uuid,purchase_receipt_id uuid,received_purchase_qty numeric);
CREATE TABLE public.orders(id uuid PRIMARY KEY,status text,deleted_at timestamptz);
CREATE TABLE public.financial_categories(id uuid PRIMARY KEY,name text);
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY,context_id uuid,lifecycle_status text,type text,order_id uuid,purchase_order_id uuid,category_id uuid,value numeric,value_paid numeric,value_supplier_credit numeric,value_historical_settlement numeric);
INSERT INTO public.storage_locations VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Fábrica');
INSERT INTO public.products VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Material','un',12,true,null),('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Embalagem','un',0.4,true,null),('dddddddd-dddd-4ddd-8ddd-dddddddddddd','Sem custo','g',0,true,null);
INSERT INTO public.product_variants VALUES('11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cccccccc-cccc-4ccc-8ccc-cccccccccccc','Trufa','un',0.5,true);
INSERT INTO public.inventory VALUES
 ('00000000-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null,10,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Fábrica'),
 ('00000000-0000-4000-8000-000000000002','cccccccc-cccc-4ccc-8ccc-cccccccccccc','11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa',20,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Fábrica'),
 ('00000000-0000-4000-8000-000000000003','dddddddd-dddd-4ddd-8ddd-dddddddddddd',null,10,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Fábrica');
INSERT INTO public.trufa_pack_sealed_stock VALUES('11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',2);
INSERT INTO public.purchase_orders VALUES('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','recebido','invoiced',now()-interval '1 day'),('ffffffff-ffff-4fff-8fff-ffffffffffff','recebido','invoiced',now());
INSERT INTO public.purchase_order_items VALUES
 ('00000000-1111-4111-8111-000000000001','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null,'un',20,2,5,'{"is_approximate":false}'),
 ('00000000-1111-4111-8111-000000000002','ffffffff-ffff-4fff-8fff-ffffffffffff','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null,'un',2000,2,5,'{"is_approximate":false}');
INSERT INTO public.purchase_receipts VALUES('00000000-2222-4222-8222-000000000001','confirmed',now()-interval '1 day');
INSERT INTO public.purchase_receipt_items VALUES('00000000-1111-4111-8111-000000000001','00000000-2222-4222-8222-000000000001',5);
INSERT INTO public.orders VALUES('00000000-3333-4333-8333-000000000001','pendente',null);
INSERT INTO public.financial_categories VALUES('00000000-4444-4444-8444-000000000001','Fornecedores');
INSERT INTO public.financial_entries VALUES
 ('00000000-5555-4555-8555-000000000001','10000000-0000-4000-8000-000000000001','active','receber','00000000-3333-4333-8333-000000000001',null,null,100,20,0,0),
 ('00000000-5555-4555-8555-000000000002','10000000-0000-4000-8000-000000000001','active','pagar',null,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','00000000-4444-4444-8444-000000000001',50,10,5,0),
 ('00000000-5555-4555-8555-000000000003','10000000-0000-4000-8000-000000000001','active','pagar',null,null,'00000000-4444-4444-8444-000000000001',10,0,0,0),
 ('00000000-5555-4555-8555-000000000004','20000000-0000-4000-8000-000000000001','active','receber','00000000-3333-4333-8333-000000000001',null,null,10000,0,0,0);
