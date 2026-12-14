-- Candidate only. Requires A and B in disposable database. Preserve original authority and guards.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_import_statement_batch_v1' AND md5(pg_get_functiondef(p.oid))='06fad455d37ee098be24ce661fb5e900') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_import_statement_batch_v1'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.fin_e3_import_statement_batch_v1(p_account uuid, p_file_name text, p_file_type text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
 IF fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'proprietário autorizado requerido' USING ERRCODE='42501'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_account AND context_id='10000000-0000-4000-8000-000000000001'::uuid) THEN RAISE EXCEPTION 'business account required' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) r(hash text,movement_id uuid) WHERE EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_rows e WHERE e.hash=r.hash) OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements e WHERE e.movement_id=r.movement_id)) THEN RAISE EXCEPTION 'movimento ou documento já associado; releia o extrato'; END IF;
 RETURN public.fin_e3_import_statement_batch_legacy_v1(p_account,p_file_name,p_file_type,p_rows);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_historical_purchase_movement' AND md5(pg_get_functiondef(p.oid))='d900d02df46bfa554a15386af8804c55') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_historical_purchase_movement'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.guard_historical_purchase_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE ids uuid[];
BEGIN
 IF TG_OP='INSERT' THEN ids:=ARRAY[NEW.entry_id];
 ELSIF TG_OP='DELETE' THEN ids:=ARRAY[OLD.entry_id];
 ELSE
  IF ROW(NEW.entry_id,NEW.account_id,NEW.value,NEW.movement_date) IS NOT DISTINCT FROM ROW(OLD.entry_id,OLD.account_id,OLD.value,OLD.movement_date) THEN RETURN NEW; END IF;
  ids:=ARRAY[OLD.entry_id,NEW.entry_id];
 END IF;
 PERFORM 1 FROM public.financial_entries WHERE context_id=CASE WHEN TG_OP='DELETE' THEN OLD.context_id ELSE NEW.context_id END AND id=ANY(ids) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM fin_settlement_private.historical_purchase_settlements WHERE reversed_at IS NULL AND (entry_id=ANY(ids) OR source_entry_id=ANY(ids))) THEN
  RAISE EXCEPTION 'Quitação histórica vinculada: não criar nem alterar movimento. Reverta a regularização primeiro.';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_salary_advance_movement' AND md5(pg_get_functiondef(p.oid))='cea173d97322d8820051d4aeecc9350b') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_salary_advance_movement'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.guard_salary_advance_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE ids uuid[];
BEGIN
 ids:=CASE TG_OP WHEN 'INSERT' THEN ARRAY[NEW.entry_id] WHEN 'DELETE' THEN ARRAY[OLD.entry_id] ELSE ARRAY[OLD.entry_id,NEW.entry_id] END;
 PERFORM 1 FROM financial_entries WHERE context_id=CASE WHEN TG_OP='DELETE' THEN OLD.context_id ELSE NEW.context_id END AND id=ANY(ids) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM production_salary_card_allocations x WHERE x.source_entry_id=ANY(ids) AND x.source_kind<>'card' AND x.reversed_at IS NULL) THEN
 RAISE EXCEPTION 'salary_advance_movement_allocated: desvincule a atribuição antes de corrigir a baixa';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END; $function$;
