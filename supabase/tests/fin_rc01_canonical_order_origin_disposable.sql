\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY, platform_id uuid);
CREATE TABLE public.orders(id uuid PRIMARY KEY,channel text,channel_account_id uuid,marketplace_account text);
CREATE TABLE public.financial_entries(id integer PRIMARY KEY,context_id uuid DEFAULT '10000000-0000-4000-8000-000000000001',type text DEFAULT 'receber',order_id uuid,sales_channel text,channel_account_id uuid,platform_id uuid,marketplace_account text,value numeric,value_paid numeric DEFAULT 0);
CREATE OR REPLACE FUNCTION public.inherit_financial_channel_references()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ DECLARE v_channel_account_id uuid; v_platform_id uuid; v_channel text; v_marketplace_account text; BEGIN IF NEW.order_id IS NULL THEN RETURN NEW; END IF; SELECT o.channel_account_id, o.channel, o.marketplace_account, ca.platform_id INTO v_channel_account_id, v_channel, v_marketplace_account, v_platform_id FROM public.orders o LEFT JOIN public.channel_accounts ca ON ca.id = o.channel_account_id WHERE o.id = NEW.order_id; IF v_channel_account_id IS NOT NULL THEN NEW.channel_account_id := COALESCE(NEW.channel_account_id, v_channel_account_id); NEW.platform_id := COALESCE(NEW.platform_id, v_platform_id); END IF; NEW.sales_channel := COALESCE(NEW.sales_channel, v_channel); NEW.marketplace_account := COALESCE(NEW.marketplace_account, v_marketplace_account); RETURN NEW; END; $function$
;
CREATE TRIGGER trg_inherit_financial_channel_references BEFORE INSERT OR UPDATE OF order_id ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION public.inherit_financial_channel_references();
INSERT INTO public.channel_accounts VALUES ('10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000020');
INSERT INTO public.orders VALUES ('10000000-0000-4000-8000-000000000030','direto',NULL,NULL),('10000000-0000-4000-8000-000000000031','mercado_livre','10000000-0000-4000-8000-000000000010','Loja oficial');
INSERT INTO public.financial_entries(id,order_id,sales_channel,value,value_paid) VALUES(1,'10000000-0000-4000-8000-000000000030','whatsapp',20,20);
\ir ../../drizzle/migrations/0133_fin_rc01_canonical_order_origin.sql
\ir ../../drizzle/migrations/0133_fin_rc01_canonical_order_origin.sql
INSERT INTO public.financial_entries(id,order_id,sales_channel,channel_account_id,platform_id,marketplace_account,value) VALUES
(2,'10000000-0000-4000-8000-000000000030','whatsapp','10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000020','Loja errada',50),
(3,'10000000-0000-4000-8000-000000000031','marketplace',NULL,NULL,'Nome digitado',70),
(4,NULL,'whatsapp',NULL,NULL,NULL,10);
UPDATE public.financial_entries SET value_paid=20 WHERE id=1;
UPDATE public.financial_entries SET sales_channel='shopee',marketplace_account='Outro' WHERE id=3;
DO $test$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=1 AND sales_channel='whatsapp' AND value=20 AND value_paid=20) THEN RAISE EXCEPTION 'historical data changed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=2 AND sales_channel='direto' AND channel_account_id IS NULL AND platform_id IS NULL AND marketplace_account IS NULL AND value=50 AND value_paid=0) THEN RAISE EXCEPTION 'wrong direct projection'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=3 AND sales_channel='mercado_livre' AND channel_account_id='10000000-0000-4000-8000-000000000010' AND platform_id='10000000-0000-4000-8000-000000000020' AND marketplace_account='Loja oficial' AND value=70 AND value_paid=0) THEN RAISE EXCEPTION 'wrong marketplace projection'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=4 AND sales_channel='whatsapp' AND order_id IS NULL AND value=10) THEN RAISE EXCEPTION 'standalone changed'; END IF;
END $test$;
ROLLBACK;
