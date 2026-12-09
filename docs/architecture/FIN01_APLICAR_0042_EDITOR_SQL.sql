-- FIN-01.1 | SQL Editor administrativo oficial; PR #1582 merge fe5f0d42955b9298881544d65245964538e360f3
-- Apply only the exact GitHub migration. No credit posting or financial operation in this script.
-- Run once as a single statement in the authorized Lovable SQL Editor.
DO $deploy_fin01$
DECLARE
 payload constant text := $fin01_payload$-- FIN-01.1: full remaining supplier-return credit; no cash posting or stock writer.
CREATE SCHEMA IF NOT EXISTS fin_settlement_private;
REVOKE ALL ON SCHEMA fin_settlement_private FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.financial_entries ADD COLUMN value_supplier_credit numeric(20,2) NOT NULL DEFAULT 0 CHECK(value_supplier_credit>=0);
CREATE TABLE fin_settlement_private.supplier_credits (
 source_event_id uuid PRIMARY KEY REFERENCES public.p2_four_sealed_events(id) ON DELETE RESTRICT,
 entry_id uuid NOT NULL UNIQUE REFERENCES public.financial_entries(id) ON DELETE RESTRICT,
 principal numeric(20,2) NOT NULL CHECK(principal>0),
 effective_date date NOT NULL,
 evidence text NOT NULL CHECK(btrim(evidence)<>''),
 recorded_by uuid NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE fin_settlement_private.supplier_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_settlement_private.supplier_credits FROM PUBLIC,anon,authenticated,service_role;
COMMENT ON COLUMN public.financial_entries.value_supplier_credit IS 'Noncash supplier return credit applied to principal. Cash remains value_paid; never include credit in cash movements.';
--> statement-breakpoint
CREATE FUNCTION public.guard_supplier_credit_entry() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE applied numeric;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.value_supplier_credit<>0 THEN RAISE EXCEPTION 'Use a rotina de compensação de fornecedor.'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.value_supplier_credit=0 AND NEW.value_supplier_credit=0 THEN RETURN NEW; END IF;
 SELECT coalesce(sum(principal),0) INTO applied FROM fin_settlement_private.supplier_credits WHERE entry_id=OLD.id;
 IF NEW.value_supplier_credit IS DISTINCT FROM applied OR NEW.value_supplier_credit<=0
 OR NEW.value IS DISTINCT FROM OLD.value OR NEW.value_paid IS DISTINCT FROM OLD.value_paid
 OR NEW.type IS DISTINCT FROM 'pagar' OR NEW.lifecycle_status IS DISTINCT FROM 'active'
 OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
 OR NEW.account_id IS DISTINCT FROM OLD.account_id OR NEW.payment_date IS DISTINCT FROM OLD.payment_date
 OR NEW.value_paid+NEW.value_supplier_credit IS DISTINCT FROM NEW.value THEN
  RAISE EXCEPTION 'Obrigação compensada: preserve crédito, principal e histórico de caixa; requer regularização específica.';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_supplier_credit_entry() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_supplier_credit_entry BEFORE INSERT OR UPDATE ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION public.guard_supplier_credit_entry();
--> statement-breakpoint
CREATE FUNCTION public.guard_supplier_credit_movement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE old_id uuid; new_id uuid; e record;
BEGIN
 IF TG_OP<>'INSERT' THEN old_id:=OLD.entry_id; END IF;
 IF TG_OP<>'DELETE' THEN new_id:=NEW.entry_id; END IF;
 -- Serialize against credit registration, including a movement already starting.
 FOR e IN SELECT id,value_supplier_credit FROM public.financial_entries
  WHERE id IN(old_id,new_id) AND purchase_order_id IS NOT NULL ORDER BY id FOR UPDATE
 LOOP
  IF e.value_supplier_credit>0 THEN
   IF TG_OP='UPDATE' THEN
    IF ROW(NEW.entry_id,NEW.value,NEW.account_id,NEW.movement_date) IS NOT DISTINCT FROM ROW(OLD.entry_id,OLD.value,OLD.account_id,OLD.movement_date) THEN CONTINUE; END IF;
   END IF;
   RAISE EXCEPTION 'Obrigação liquidada por crédito: não registre nem altere baixa de caixa.';
  END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_supplier_credit_movement() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_supplier_credit_movement BEFORE INSERT OR UPDATE OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.guard_supplier_credit_movement();
--> statement-breakpoint
CREATE FUNCTION public.register_supplier_credit(p_entry_id uuid,p_source_event_id uuid,p_value numeric,p_effective_date date,p_evidence text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); e public.financial_entries%ROWTYPE; ev public.p2_four_sealed_events%ROWTYPE;
 c fin_settlement_private.supplier_credits%ROWTYPE; actual_cash numeric;
BEGIN
 IF actor IS NULL OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required'; END IF;
 IF p_entry_id IS NULL OR p_source_event_id IS NULL OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity')
 OR p_value<=0 OR p_value<>round(p_value,2) OR p_value>=1000000000000000000
 OR p_effective_date IS NULL OR p_effective_date>current_date OR nullif(btrim(p_evidence),'') IS NULL THEN
  RAISE EXCEPTION 'Informe crédito, data e evidência válidos.';
 END IF;
 SELECT * INTO STRICT ev FROM public.p2_four_sealed_events WHERE id=p_source_event_id FOR UPDATE;
 SELECT * INTO STRICT e FROM public.financial_entries WHERE id=p_entry_id FOR UPDATE;
 SELECT * INTO c FROM fin_settlement_private.supplier_credits WHERE source_event_id=p_source_event_id;
 IF FOUND THEN
  IF ROW(c.entry_id,c.principal,c.effective_date,c.evidence) IS DISTINCT FROM ROW(p_entry_id,p_value,p_effective_date,btrim(p_evidence)) THEN
   RAISE EXCEPTION 'Crédito da devolução já utilizado.';
  END IF;
  IF e.value_supplier_credit IS DISTINCT FROM c.principal THEN RAISE EXCEPTION 'Projeção de crédito divergente.'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'source_event_id',c.source_event_id,'cash_paid',e.value_paid,'credit',c.principal,'remaining',0,'already_applied',true);
 END IF;
 IF e.type IS DISTINCT FROM 'pagar' OR e.lifecycle_status IS DISTINCT FROM 'active' OR e.purchase_order_id IS NULL
 OR e.value_supplier_credit<>0 OR ev.operation IS DISTINCT FROM 'dispatch' OR ev.reference_type IS DISTINCT FROM 'supplier_return'
 OR ev.reference_id IS DISTINCT FROM e.purchase_order_id OR ev.units IS NULL OR ev.units<=0
 OR ev.previous_balance-ev.new_balance IS DISTINCT FROM ev.units
 OR nullif(btrim(ev.physical_evidence_reference),'') IS NULL THEN RAISE EXCEPTION 'Devolução incompatível com a obrigação.'; END IF;
 SELECT coalesce(sum(value),0) INTO actual_cash FROM public.financial_movements WHERE entry_id=e.id;
 IF e.value_paid IS DISTINCT FROM actual_cash OR actual_cash<0 OR e.value IS NULL OR e.value<>round(e.value,2)
 OR actual_cash<>round(actual_cash,2) OR p_value IS DISTINCT FROM e.value-actual_cash THEN
  RAISE EXCEPTION 'O crédito confirmado deve liquidar exatamente o saldo restante, sem arredondamento.';
 END IF;
 INSERT INTO fin_settlement_private.supplier_credits(source_event_id,entry_id,principal,effective_date,evidence,recorded_by)
 VALUES(p_source_event_id,p_entry_id,p_value,p_effective_date,btrim(p_evidence),actor);
 UPDATE public.financial_entries SET value_supplier_credit=p_value,updated_at=now() WHERE id=e.id;
 RETURN jsonb_build_object('entry_id',e.id,'source_event_id',p_source_event_id,'cash_paid',actual_cash,'credit',p_value,'remaining',0,'already_applied',false);
END $$;
REVOKE ALL ON FUNCTION public.register_supplier_credit(uuid,uuid,numeric,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.register_supplier_credit(uuid,uuid,numeric,date,text) TO authenticated;
$fin01_payload$;
 expected_hash constant text := 'b1eb0ec8eecc926f4a858cb7a679a4a9e7ffd9ad6e4d584a4d0a0287835a1522';
 predecessor_hash constant text := '1d001a3b1e439b114d1ed45ceabf93777dc4b0ad5c12b985f7ea7e87be1b030d';
 entries_before text; movements_before text; balances_before text; physical_before text;
BEGIN
 IF encode(sha256(convert_to(payload,'UTF8')),'hex')<>expected_hash THEN RAISE EXCEPTION '0042 payload hash mismatch'; END IF;
 PERFORM set_config('lock_timeout','5s',true);
 LOCK TABLE drizzle.__drizzle_migrations IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1796776561952)=1
  AND EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1796776561952 AND hash=expected_hash) THEN
  RAISE NOTICE '0042 already recorded; verify separately, do not repeat.'; RETURN;
 END IF;
 IF (SELECT max(created_at) FROM drizzle.__drizzle_migrations) IS DISTINCT FROM 1796776561951::bigint
 OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1796776561951 AND hash=predecessor_hash)<>1
 OR EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1796776561952 OR hash=expected_hash)
 THEN RAISE EXCEPTION 'Ledger differs from expected 0041 predecessor; no application'; END IF;
 IF to_regclass('fin_settlement_private.supplier_credits') IS NOT NULL
 OR to_regprocedure('public.register_supplier_credit(uuid,uuid,numeric,date,text)') IS NOT NULL
 OR EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='financial_entries' AND column_name='value_supplier_credit')
 THEN RAISE EXCEPTION 'Credit schema unexpectedly exists; inspect before repeating'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.p2_four_sealed_events IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e) ORDER BY id),'[]'::jsonb)::text,'UTF8')),'hex') INTO entries_before FROM public.financial_entries e;
 SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(m) ORDER BY id),'[]'::jsonb)::text,'UTF8')),'hex') INTO movements_before FROM public.financial_movements m;
 SELECT encode(sha256(convert_to(coalesce(jsonb_object_agg(id,current_balance),'{}'::jsonb)::text,'UTF8')),'hex') INTO balances_before FROM public.financial_accounts;
 SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e) ORDER BY id),'[]'::jsonb)::text,'UTF8')),'hex') INTO physical_before FROM public.p2_four_sealed_events e;
 EXECUTE payload;
 IF to_regclass('fin_settlement_private.supplier_credits') IS NULL
 OR to_regprocedure('public.register_supplier_credit(uuid,uuid,numeric,date,text)') IS NULL
 OR has_function_privilege('anon','public.register_supplier_credit(uuid,uuid,numeric,date,text)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.register_supplier_credit(uuid,uuid,numeric,date,text)','EXECUTE')
 OR EXISTS(SELECT 1 FROM public.financial_entries WHERE value_supplier_credit<>0)
 OR EXISTS(SELECT 1 FROM fin_settlement_private.supplier_credits)
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.financial_entries'::regclass AND tgname='trg_guard_supplier_credit_entry' AND tgenabled<>'D')
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.financial_movements'::regclass AND tgname='trg_guard_supplier_credit_movement' AND tgenabled<>'D')
 OR entries_before IS DISTINCT FROM (SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e)-'value_supplier_credit' ORDER BY id),'[]'::jsonb)::text,'UTF8')),'hex') FROM public.financial_entries e)
 OR movements_before IS DISTINCT FROM (SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(m) ORDER BY id),'[]'::jsonb)::text,'UTF8')),'hex') FROM public.financial_movements m)
 OR balances_before IS DISTINCT FROM (SELECT encode(sha256(convert_to(coalesce(jsonb_object_agg(id,current_balance),'{}'::jsonb)::text,'UTF8')),'hex') FROM public.financial_accounts)
 OR physical_before IS DISTINCT FROM (SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e) ORDER BY id),'[]'::jsonb)::text,'UTF8')),'hex') FROM public.p2_four_sealed_events e)
 THEN RAISE EXCEPTION '0042 contraprova failed; transaction rolled back'; END IF;
 INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES(expected_hash,1796776561952);
 RAISE NOTICE 'FIN-01.1: 0042 registered atomically; obligations, movements, balances and physical history preserved. No compensation posted.';
END;
$deploy_fin01$;
