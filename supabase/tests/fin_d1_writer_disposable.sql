\set ON_ERROR_STOP on
-- Extend the already-tested disposable compatibility fixture, not production.
ALTER TABLE public.financial_entries ADD COLUMN type text NOT NULL DEFAULT 'receber', ADD COLUMN lifecycle_status text NOT NULL DEFAULT 'active', ADD COLUMN is_conciliated boolean NOT NULL DEFAULT false;
ALTER TABLE public.financial_accounts ADD COLUMN is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.financial_movements ALTER COLUMN id SET DEFAULT gen_random_uuid(), ADD COLUMN notes text, ADD COLUMN created_by text;
-- Representative INSERT effects only; not the complete production trigger graph.
CREATE FUNCTION public.fixture_movement_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE public.financial_entries SET value_paid=(SELECT sum(value) FROM public.financial_movements WHERE entry_id=NEW.entry_id) WHERE id=NEW.entry_id;
 UPDATE public.financial_accounts SET current_balance=current_balance+CASE WHEN (SELECT type FROM public.financial_entries WHERE id=NEW.entry_id)='receber' THEN NEW.value ELSE -NEW.value END WHERE id=NEW.account_id;
 RETURN NEW;
END $$;
CREATE TRIGGER fixture_movement_insert AFTER INSERT ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.fixture_movement_insert();
\ir ../../docs/architecture/proposals/FIN_D1_WRITER_CANDIDATE_NAO_APLICAR.sql
DO $$
DECLARE e uuid:='00000000-0000-0000-0000-000000000002'; a uuid:='00000000-0000-0000-0000-000000000004'; actor uuid:=gen_random_uuid(); k uuid:=gen_random_uuid(); mid uuid; replay uuid; r record;
BEGIN
 mid:=fin_settlement_private.record_settlement(k,e,a,100,0,0,5,5,0,'2026-11-27',actor,'fixture');
 replay:=fin_settlement_private.record_settlement(k,e,a,100,0,0,5,5,0,'2026-11-27',actor,'fixture');
 IF mid IS DISTINCT FROM replay THEN RAISE EXCEPTION 'replay mismatch'; END IF;
 SELECT * INTO STRICT r FROM fin_settlement_private.obligation_comparison WHERE entry_id=e;
 IF r.legacy_paid<>90 OR r.explicit_principal<>100 OR r.explicit_remaining_principal<>100 OR r.effective_cash<>90 OR (SELECT current_balance FROM public.financial_accounts WHERE id=a)<>280 OR (SELECT count(*) FROM public.financial_movements WHERE entry_id=e)<>1 THEN RAISE EXCEPTION 'readback mismatch'; END IF;
 BEGIN PERFORM fin_settlement_private.record_settlement(k,e,a,101,0,0,5,5,0,'2026-11-27',actor,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'request collision' THEN RAISE; END IF; END;
 BEGIN PERFORM fin_settlement_private.record_settlement(gen_random_uuid(),e,a,1.001,0,0,0,0,0,'2026-11-27',actor,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid payload' THEN RAISE; END IF; END;
 BEGIN PERFORM fin_settlement_private.record_settlement(gen_random_uuid(),e,a,101,0,0,0,0,0,'2026-11-27',actor,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'unknown or insufficient principal' THEN RAISE; END IF; END;
 BEGIN PERFORM fin_settlement_private.record_settlement(gen_random_uuid(),'00000000-0000-0000-0000-000000000001',a,1,0,0,0,0,0,'2026-11-27',actor,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'unknown or insufficient principal' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) r(role_name) WHERE has_function_privilege(role_name,'fin_settlement_private.record_settlement(uuid,uuid,uuid,numeric,numeric,numeric,numeric,numeric,numeric,date,uuid,text)','EXECUTE')) THEN RAISE EXCEPTION 'execute leak'; END IF;
 RAISE NOTICE 'PASS writer: trigger readback, exact precision, replay, collision, principal cap, legacy ambiguity, ACL';
END $$;
CREATE FUNCTION fin_settlement_private.fixture_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$;
CREATE TRIGGER fixture_fail BEFORE INSERT ON fin_settlement_private.settlements FOR EACH ROW EXECUTE FUNCTION fin_settlement_private.fixture_fail();
DO $$
DECLARE e uuid:='00000000-0000-0000-0000-000000000002'; a uuid:='00000000-0000-0000-0000-000000000004';
BEGIN
 BEGIN PERFORM fin_settlement_private.record_settlement(gen_random_uuid(),e,a,50,0,0,0,0,0,'2026-11-27',gen_random_uuid(),'rollback'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'injected failure' THEN RAISE; END IF; END;
 IF (SELECT value_paid FROM public.financial_entries WHERE id=e)<>90 OR (SELECT current_balance FROM public.financial_accounts WHERE id=a)<>280 OR (SELECT count(*) FROM public.financial_movements WHERE entry_id=e)<>1 THEN RAISE EXCEPTION 'trigger rollback mismatch'; END IF;
 RAISE NOTICE 'PASS rollback of legacy trigger effects';
END $$;

-- Isolated production-closing consumer fixture. Roll back before later shared-fixture tests.
BEGIN;
ALTER TABLE fin_settlement_private.settlements DISABLE TRIGGER fixture_fail;
CREATE TABLE public.production_closing_financial_entries(closing_id uuid NOT NULL,financial_entry_id uuid NOT NULL REFERENCES public.financial_entries);
\ir ../../docs/architecture/proposals/FIN_D1_PRODUCTION_CLOSING_CONSUMER_NAO_APLICAR.sql
DO $$
DECLARE a uuid:='00000000-0000-0000-0000-000000000004'; actor uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); c2 uuid:=gen_random_uuid(); p1 uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); p3 uuid:=gen_random_uuid(); r record;
BEGIN
 INSERT INTO public.financial_entries(id,value,type) VALUES(p1,100,'pagar'),(p2,100,'pagar'),(p3,100,'pagar');
 INSERT INTO public.production_closing_financial_entries VALUES(c,p1),(c,p2),(c2,p3);
 PERFORM fin_settlement_private.record_settlement(gen_random_uuid(),p1,a,100,0,0,10,0,0,'2026-11-27',actor,'fixture production discount');
 PERFORM fin_settlement_private.record_settlement(gen_random_uuid(),p2,a,50,0,0,0,70,0,'2026-11-27',actor,'fixture production fee');
 SELECT * INTO STRICT r FROM fin_settlement_private.production_closing_comparison WHERE closing_id=c;
 IF r.legacy_status<>'pago' OR r.candidate_status<>'parcialmente_pago' OR r.explicit_remaining_principal<>50 OR r.fully_settled_count<>1 THEN RAISE EXCEPTION 'production individual obligations mismatch'; END IF;
 PERFORM fin_settlement_private.record_settlement(gen_random_uuid(),p2,a,50,0,0,0,0,0,'2026-11-27',actor,'fixture final principal');
 SELECT * INTO STRICT r FROM fin_settlement_private.production_closing_comparison WHERE closing_id=c;
 IF r.candidate_status<>'pago' OR r.explicit_remaining_principal<>0 OR r.fully_settled_count<>2 THEN RAISE EXCEPTION 'production principal completion mismatch'; END IF;
 INSERT INTO public.financial_movements(entry_id,account_id,movement_date,value) VALUES(p3,a,'2026-11-27',100);
 SELECT * INTO STRICT r FROM fin_settlement_private.production_closing_comparison WHERE closing_id=c2;
 IF r.legacy_status<>'pago' OR r.candidate_status<>'revisao_financeira' OR r.explicit_remaining_principal IS NOT NULL THEN RAISE EXCEPTION 'unknown production principal inferred'; END IF;
 UPDATE public.financial_entries SET lifecycle_status='cancelled' WHERE id=p3;
 SELECT * INTO STRICT r FROM fin_settlement_private.production_closing_comparison WHERE closing_id=c2;
 IF r.candidate_status<>'revisao_financeira' THEN RAISE EXCEPTION 'cancelled closing promoted'; END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) r(role_name) WHERE has_table_privilege(role_name,'fin_settlement_private.production_closing_comparison','SELECT')) THEN RAISE EXCEPTION 'production view ACL leak'; END IF;
 RAISE NOTICE 'PASS D1 production comparison: every linked obligation, explicit principal, unknown and cancelled not promoted, no closing updates';
END $$;
ROLLBACK;
