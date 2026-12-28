CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION public.fin_mc_can_access(uuid,boolean) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL $$;
CREATE TABLE public.app_users(auth_user_id uuid,is_active boolean,role text);
INSERT INTO app_users VALUES ('10000000-0000-4000-8000-000000000010',true,'Administrador');
CREATE TABLE public.digital_platforms(id uuid PRIMARY KEY,name text,is_active boolean DEFAULT true);
INSERT INTO digital_platforms VALUES ('e6a9e9cf-3c5b-4119-8d5c-7469201de95e','SHOPEE''S ( IA )  - SH',true),('d4c36799-b1cd-43e5-b9fa-0ab310e45b41','MERCADO LIVRE''S  ( IA ) - ML',true),('00000000-0000-4000-8000-000000000001','Outra',true);
CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,platform_id uuid,dispatch_default_mode text CONSTRAINT channel_accounts_dispatch_default_mode_check CHECK (dispatch_default_mode IN ('company_dropoff','carrier_pickup','unknown')));
INSERT INTO channel_accounts VALUES ('f81cb160-badf-4382-863e-b8fd78bdfe7a','e6a9e9cf-3c5b-4119-8d5c-7469201de95e','company_dropoff'),('8a8ad166-0317-4597-8be6-e43fb46b4d1b','e6a9e9cf-3c5b-4119-8d5c-7469201de95e','carrier_pickup');
CREATE TABLE public.economic_rule_versions(
 id uuid PRIMARY KEY,engine_key text,engine_version text,rule_key text,rule_version text,marketplace text,effective_from date,effective_to date,status text,parameters jsonb,source_summary text,supersedes_rule_version_id uuid
);
CREATE TABLE public.financial_categories(id uuid PRIMARY KEY,name text);
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY,order_id uuid,context_id uuid,type text,lifecycle_status text,category_id uuid,purchase_order_id uuid,external_freight_purchase_order_id uuid);
CREATE TABLE public.financial_order_links(financial_entry_id uuid);
CREATE TABLE public.economic_financial_attributions(financial_entry_id uuid);
CREATE TABLE public.delivery_routes(id uuid PRIMARY KEY,completed_at timestamptz);
CREATE TABLE public.delivery_stops(route_id uuid,order_id uuid,delivered_at timestamptz);
INSERT INTO financial_categories VALUES('00000000-0000-4000-8000-000000000002','Deslocamento para expedição');
INSERT INTO financial_entries VALUES('00000000-0000-4000-8000-000000000003',NULL,'10000000-0000-4000-8000-000000000001','pagar','active','00000000-0000-4000-8000-000000000002',NULL,NULL);
INSERT INTO delivery_routes VALUES('00000000-0000-4000-8000-000000000004',now()),('00000000-0000-4000-8000-000000000005',NULL);
INSERT INTO delivery_stops VALUES('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000006',now());
