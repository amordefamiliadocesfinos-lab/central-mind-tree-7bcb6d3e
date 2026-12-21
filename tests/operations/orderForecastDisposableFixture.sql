-- Disposable test only. The snapshot table itself comes from the existing production migration.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon;

CREATE TABLE public.economic_rule_versions (id uuid PRIMARY KEY);
CREATE TABLE public.channel_accounts (id uuid PRIMARY KEY);
CREATE TABLE public.marketplace_product_mappings (id uuid PRIMARY KEY);
CREATE TABLE public.products (id uuid PRIMARY KEY);
CREATE TABLE public.product_variants (id uuid PRIMARY KEY);
CREATE TABLE public.commercial_presentations (id uuid PRIMARY KEY);

CREATE TABLE public.orders (
 id uuid PRIMARY KEY, channel text NOT NULL, channel_account_id uuid, status text,
 operational_status text, order_date date, delivery_date date, deleted_at timestamptz,
 total_value numeric, discount_amount numeric, shipping_amount numeric,
 operational_destination text, logistics_mode text
);
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.orders TO authenticated;
CREATE POLICY operational_read ON public.orders FOR SELECT TO authenticated
 USING (current_setting('test.app_role', true) IN ('Administrador','VENDA','LIDER PRODUÇÃO'));

CREATE TABLE public.order_items (
 id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES public.orders(id),
 product_id uuid, variant_id uuid, quantity integer, unit_price numeric,
 commercial_presentation_id uuid, commercial_conversion_factor numeric, commercial_quantity numeric,
 commercial_unit_label text, physical_unit_label text, commercial_group_id uuid
);
GRANT SELECT ON public.order_items TO authenticated;

INSERT INTO public.orders(id,channel,status,operational_status,order_date,total_value) VALUES
 ('00000000-0000-4000-a000-000000000001','whatsapp','pendente','separado','2026-12-21',108),
 ('00000000-0000-4000-a000-000000000002','whatsapp','pendente','separado','2026-12-21',108),
 ('00000000-0000-4000-a000-000000000003','shopee','cancelado',null,'2026-12-21',108),
 ('00000000-0000-4000-a000-000000000004','shopee','pendente','cancelled','2026-12-21',108);
INSERT INTO public.order_items (id,order_id,product_id,variant_id,quantity,unit_price,commercial_quantity,
 commercial_conversion_factor,commercial_unit_label,physical_unit_label,commercial_group_id)
SELECT gen_random_uuid(),o.id,'00000000-0000-4000-b000-000000000010'::uuid,v.id,72,0.75,8,9,'bandeja','un',
 '00000000-0000-4000-c000-000000000001'
FROM public.orders o CROSS JOIN (VALUES
 ('00000000-0000-4000-b000-000000000011'::uuid),('00000000-0000-4000-b000-000000000012'::uuid)) v(id);
