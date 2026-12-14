-- Candidate B extension. Existing G3 and documentary/historical relations
-- remain enterprise-only. New-context evidence has its own scoped receipts.
-- Requires the canonical composite relationships and immutable context.
CREATE FUNCTION fin_mc_private.require_legacy_business_reference()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE target_id uuid; target_table text; valid boolean;
BEGIN
 IF TG_NARGS<>2 OR TG_ARGV[0] NOT IN('account','entry','movement') THEN RAISE EXCEPTION 'Invalid legacy financial reference guard'; END IF;
 target_id:=(to_jsonb(NEW)->>TG_ARGV[1])::uuid;
 IF target_id IS NULL THEN RETURN NEW; END IF;
 target_table:=CASE TG_ARGV[0] WHEN 'account' THEN 'financial_accounts' WHEN 'entry' THEN 'financial_entries' ELSE 'financial_movements' END;
 EXECUTE format('SELECT true FROM public.%I WHERE id=$1 AND context_id=$2 FOR SHARE',target_table) INTO valid
 USING target_id,'10000000-0000-4000-8000-000000000001'::uuid;
 IF valid IS DISTINCT FROM true THEN RAISE EXCEPTION 'Referência financeira legada fora do contexto empresarial' USING ERRCODE='23503'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION fin_mc_private.require_legacy_business_reference() FROM PUBLIC,anon,authenticated;
DO $$
DECLARE r record; invalid boolean; target_table text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('fin_e3_card_private','authorization_requests','account_id','account'),
 ('fin_e3_card_private','authorizations','account_id','account'),
 ('fin_e3_card_private','reviewed_residuals','account_id','account'),
 ('fin_settlement_private','historical_purchase_settlements','entry_id','entry'),
 ('fin_settlement_private','historical_purchase_settlements','source_entry_id','entry'),
 ('fin_settlement_private','supplier_credits','entry_id','entry'),
 ('public','fin_bank_account_observations','account_id','account'),
 ('public','fin_credit_card_observations','account_id','account'),
 ('public','fin_bank_statement_evidence_groups','account_id','account'),
 ('public','fin_bank_statement_evidence_movements','movement_id','movement')
 ) x(schema_name,relation,col,kind) LOOP
  target_table:=CASE r.kind WHEN 'account' THEN 'financial_accounts' WHEN 'entry' THEN 'financial_entries' ELSE 'financial_movements' END;
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I x WHERE x.%I IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.%I f WHERE f.id=x.%I AND f.context_id=%L::uuid))',
   r.schema_name,r.relation,r.col,target_table,r.col,'10000000-0000-4000-8000-000000000001') INTO invalid;
  IF invalid THEN RAISE EXCEPTION 'Existing legacy reference out of scope: %.%.%',r.schema_name,r.relation,r.col; END IF;
  EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I ON %I.%I FOR EACH ROW EXECUTE FUNCTION fin_mc_private.require_legacy_business_reference(%L,%L)',
   'fin_mc_legacy_'||r.col,r.col,r.schema_name,r.relation,r.kind,r.col);
 END LOOP;
END $$;
-- Not a replacement for authorization or evidence validation. Preserve all
-- original foreign keys, evidence hashes, account constraints and G3 rules.
