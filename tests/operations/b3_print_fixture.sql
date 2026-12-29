-- Minimal print-specific supplement to disposable B8 fixtures.
CREATE SCHEMA ope_economic_private;
GRANT USAGE ON SCHEMA ope_economic_private TO authenticated;
CREATE TABLE public.products(id uuid PRIMARY KEY,is_active boolean,deleted_at timestamptz);
CREATE TABLE public.product_variants(id uuid PRIMARY KEY,product_id uuid,is_active boolean,cost_override numeric);
INSERT INTO public.products VALUES('dc0156f5-56d2-4f8f-94b3-f433649c313e',true,null);
INSERT INTO public.product_variants VALUES('e07e3f52-05ee-4d76-96eb-b440d8befacb','dc0156f5-56d2-4f8f-94b3-f433649c313e',true,.03);
