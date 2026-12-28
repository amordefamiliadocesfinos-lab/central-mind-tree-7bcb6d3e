CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION public.fin_mc_can_access(uuid,boolean) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL $$;
CREATE TABLE public.app_users(auth_user_id uuid,is_active boolean,role text);
INSERT INTO public.app_users VALUES('11111111-1111-1111-1111-111111111111',true,'Administrador'),('22222222-2222-2222-2222-222222222222',true,'VENDA');
CREATE TABLE public.financial_categories(id uuid PRIMARY KEY, name text, context_id uuid, type text,is_active boolean);
INSERT INTO public.financial_categories SELECT id::uuid,name,'10000000-0000-4000-8000-000000000001','pagar',true FROM (VALUES
('ff8bb33c-ac14-4da7-a509-1e003a12d258','Aluguel'),('e469af29-1de7-4ac7-b1dc-7cec4d57c481','CONTADOR'),('add63501-7bd7-41a7-ade8-0b7ba1df6fd2','MANUTENÇÃO E LIMPEZA'),('68202a84-20cd-403f-b1b8-b6ab872d5259','SOFTWARE'),('d88f74e0-c672-499b-a943-02717d826c76','Utilidades'),('968a3ee4-1f8e-46ca-8313-edebdfaf2021','Salários'),('99999999-9999-4999-8999-999999999999','Deslocamento para expedição')) t(id,name);
CREATE TABLE public.economic_rule_versions(id uuid PRIMARY KEY,engine_key text,engine_version text,rule_key text,rule_version text,marketplace text,effective_from date,effective_to date,status text,parameters jsonb,source_summary text,supersedes_rule_version_id uuid);
CREATE TABLE public.orders(id uuid PRIMARY KEY,channel text,channel_account_id uuid,order_number text,deleted_at timestamptz,status text,operational_status text);
CREATE TABLE public.order_items(id uuid DEFAULT gen_random_uuid(),order_id uuid,quantity numeric,unit_price numeric);
CREATE TABLE public.marketplace_raw_snapshots(id uuid PRIMARY KEY,source text,environment text,channel_account_id uuid,external_entity_type text,external_entity_id text,endpoint text,observed_at timestamptz,payload jsonb);
INSERT INTO public.orders VALUES('33333333-3333-4333-8333-333333333333','shopee','44444444-4444-4444-8444-444444444444','S1',null,'pendente','finalized'),('55555555-5555-4555-8555-555555555555','shopee','44444444-4444-4444-8444-444444444444','S2',null,'pendente','finalized');
INSERT INTO public.order_items(order_id,quantity,unit_price) VALUES('33333333-3333-4333-8333-333333333333',1000,.02999),('55555555-5555-4555-8555-555555555555',1,1);
INSERT INTO public.marketplace_raw_snapshots VALUES('66666666-6666-4666-8666-666666666666','shopee_open_platform','live','44444444-4444-4444-8444-444444444444','order','S1','/api/v2/order/get_order_detail',now(),'{"response":{"order_list":[{"order_sn":"S1","currency":"BRL","order_status":"SHIPPED","total_amount":50,"item_list":[{"model_discounted_price":29.99,"model_quantity_purchased":1}]}]}}'),
('77777777-7777-4777-8777-777777777777','shopee_open_platform','live','44444444-4444-4444-8444-444444444444','order','S2','/api/v2/order/get_order_detail',now(),'{"response":{"order_list":[{"order_sn":"S2","currency":"BRL","order_status":"SHIPPED","item_list":[{"model_discounted_price":30,"model_quantity_purchased":1}]}]}}');

CREATE TABLE public.production_closings(id uuid PRIMARY KEY,status text);
CREATE TABLE public.production_salary_assessments(closing_id uuid PRIMARY KEY,competence_start date,plan jsonb,complements jsonb DEFAULT '[]');
CREATE TABLE public.production_salary_contact_links(employee_user_id uuid,contact_id uuid);
CREATE TABLE public.production_closing_sources(id uuid DEFAULT gen_random_uuid(),closing_id uuid,employee_user_id uuid,total_value numeric);
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY,context_id uuid,contact_id uuid,lifecycle_status text,type text,value numeric,order_id uuid,purchase_order_id uuid,external_freight_purchase_order_id uuid);
CREATE TABLE public.production_closing_financial_entries(id uuid DEFAULT gen_random_uuid(),closing_id uuid,financial_entry_id uuid,salary_attributed_value numeric);
CREATE TABLE public.financial_order_links(financial_entry_id uuid);
CREATE TABLE public.economic_financial_attributions(financial_entry_id uuid);
CREATE TABLE public.economic_dispatch_route_sources(financial_entry_id uuid);
INSERT INTO public.production_closings VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','parcialmente_pago');
INSERT INTO public.production_salary_assessments(closing_id,competence_start,plan) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','2026-12-01',
 '{"rows":[{"contact_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","name":"Gestão","mode":"fixed","gross":1500},{"contact_id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","name":"Operações","mode":"fixed","gross":1500}]}');
INSERT INTO public.production_salary_contact_links VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
INSERT INTO public.production_closing_sources(closing_id,employee_user_id,total_value) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','dddddddd-dddd-4ddd-8ddd-dddddddddddd',420);
INSERT INTO public.financial_entries(id,context_id,contact_id,lifecycle_status,type,value) VALUES
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','10000000-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','active','pagar',1500),
 ('ffffffff-ffff-4fff-8fff-ffffffffffff','10000000-0000-4000-8000-000000000001','cccccccc-cccc-4ccc-8ccc-cccccccccccc','active','pagar',900),
 ('99999999-1111-4111-8111-999999999999','10000000-0000-4000-8000-000000000001','cccccccc-cccc-4ccc-8ccc-cccccccccccc','active','pagar',600);
INSERT INTO public.production_closing_financial_entries(closing_id,financial_entry_id,salary_attributed_value) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',1500),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','ffffffff-ffff-4fff-8fff-ffffffffffff',900),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','99999999-1111-4111-8111-999999999999',600);
