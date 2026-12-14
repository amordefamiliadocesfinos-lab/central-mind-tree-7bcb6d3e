-- Candidate after B. Restrict existing commercial/production relations to the
-- company. Do not change existing FK names or PostgREST embeddings.
-- All newly scoped personal contacts/operations require their own later contract.
ALTER TABLE public.financial_entries ADD CONSTRAINT fin_mc_commercial_entry_context CHECK (
 context_id='10000000-0000-4000-8000-000000000001'::uuid OR (
 contact_id IS NULL AND order_id IS NULL AND purchase_order_id IS NULL
 AND external_freight_purchase_order_id IS NULL AND platform_id IS NULL
 AND channel_account_id IS NULL AND sales_channel IS NULL AND marketplace_account IS NULL
 )
);
CREATE FUNCTION fin_mc_private.require_business_financial_reference()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE target_id uuid;
BEGIN
 IF TG_NARGS<>2 OR TG_ARGV[0] NOT IN('account','entry') THEN RAISE EXCEPTION 'Invalid commercial reference guard'; END IF;
 target_id:=(to_jsonb(NEW)->>TG_ARGV[1])::uuid;
 IF target_id IS NULL THEN RETURN NEW; END IF;
 IF TG_ARGV[0]='account' THEN
  PERFORM 1 FROM public.financial_accounts WHERE id=target_id AND context_id='10000000-0000-4000-8000-000000000001'::uuid FOR SHARE;
 ELSE
  PERFORM 1 FROM public.financial_entries WHERE id=target_id AND context_id='10000000-0000-4000-8000-000000000001'::uuid FOR SHARE;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Referência financeira não empresarial' USING ERRCODE='23503'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION fin_mc_private.require_business_financial_reference() FROM PUBLIC,anon,authenticated;
DO $$
DECLARE r record; invalid boolean; target_table text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('orders','financial_account_id','account'),
 ('marketplace_settlements','financial_account_id','account'),
 ('financial_order_links','financial_entry_id','entry'),
 ('production_closing_financial_entries','financial_entry_id','entry'),
 ('production_salary_card_allocations','source_entry_id','entry'),
 ('production_salary_card_allocations','target_entry_id','entry'),
 ('economic_financial_attributions','financial_entry_id','entry'),
 ('economic_prediction_reconciliations','financial_entry_id','entry')
 ) x(relation,col,kind) LOOP
  target_table:=CASE r.kind WHEN 'account' THEN 'financial_accounts' ELSE 'financial_entries' END;
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I x WHERE x.%I IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.%I f WHERE f.id=x.%I AND f.context_id=%L::uuid))',
   r.relation,r.col,target_table,r.col,'10000000-0000-4000-8000-000000000001') INTO invalid;
  IF invalid THEN RAISE EXCEPTION 'Existing commercial reference out of scope: %.%',r.relation,r.col; END IF;
  EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I ON public.%I FOR EACH ROW EXECUTE FUNCTION fin_mc_private.require_business_financial_reference(%L,%L)',
   'fin_mc_'||r.col,r.col,r.relation,r.kind,r.col);
 END LOOP;
END $$;
-- Does not cover private G3/settlement relations, contextual observations,
-- contact models, or every privileged legacy function. Not deployable alone.
