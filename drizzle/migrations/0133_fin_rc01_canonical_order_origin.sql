-- FIN-RC01-E3 canonical commercial origin on direct business receivables.
-- Replace the EXISTING inheritance trigger; no tables, backfill, cash or baixa.
-- Application only changes future inserts and deliberate identity edits.
DO $guard$
BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.inherit_financial_channel_references()')) IS DISTINCT FROM 'f309fd35a1d4b2e4559958c8bff938e7'
 AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.inherit_financial_channel_references()') AND prosrc LIKE '%FIN_RC01_CANONICAL_DIRECT_V1%')
 THEN RAISE EXCEPTION 'FIN-RC01: fonte de herança financeira diverge'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.inherit_financial_channel_references()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
 v_channel_account_id uuid;
 v_platform_id uuid;
 v_channel text;
 v_marketplace_account text;
BEGIN
 -- FIN_RC01_CANONICAL_DIRECT_V1
 IF NEW.order_id IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.order_id IS NOT DISTINCT FROM OLD.order_id
   AND NEW.type IS NOT DISTINCT FROM OLD.type
   AND NEW.sales_channel IS NOT DISTINCT FROM OLD.sales_channel
   AND NEW.channel_account_id IS NOT DISTINCT FROM OLD.channel_account_id
   AND NEW.platform_id IS NOT DISTINCT FROM OLD.platform_id
   AND NEW.marketplace_account IS NOT DISTINCT FROM OLD.marketplace_account
  THEN RETURN NEW; END IF;
 END IF;
 SELECT o.channel_account_id,o.channel,o.marketplace_account,ca.platform_id
 INTO v_channel_account_id,v_channel,v_marketplace_account,v_platform_id
 FROM public.orders o LEFT JOIN public.channel_accounts ca ON ca.id=o.channel_account_id
 WHERE o.id=NEW.order_id;
 IF NEW.context_id='10000000-0000-4000-8000-000000000001'::uuid
  AND NEW.type='receber' AND v_channel IN ('shopee','mercado_livre','whatsapp','direto','ecommerce','marketplace')
 THEN
  NEW.sales_channel:=v_channel;
  NEW.channel_account_id:=v_channel_account_id;
  NEW.platform_id:=v_platform_id;
  NEW.marketplace_account:=v_marketplace_account;
  RETURN NEW;
 END IF;
 -- Preserve the former inheritance contract for non-sales and legacy origins;
 -- the wider trigger does not change their unrelated identity-only edits.
 IF TG_OP='UPDATE' THEN
  IF NEW.order_id IS NOT DISTINCT FROM OLD.order_id THEN RETURN NEW; END IF;
 END IF;
 IF v_channel_account_id IS NOT NULL THEN
  NEW.channel_account_id:=COALESCE(NEW.channel_account_id,v_channel_account_id);
  NEW.platform_id:=COALESCE(NEW.platform_id,v_platform_id);
 END IF;
 NEW.sales_channel:=COALESCE(NEW.sales_channel,v_channel);
 NEW.marketplace_account:=COALESCE(NEW.marketplace_account,v_marketplace_account);
 RETURN NEW;
END;
$function$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_inherit_financial_channel_references ON public.financial_entries;
CREATE TRIGGER trg_inherit_financial_channel_references
 BEFORE INSERT OR UPDATE OF order_id,type,sales_channel,channel_account_id,platform_id,marketplace_account
 ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION public.inherit_financial_channel_references();
