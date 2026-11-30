\set ON_ERROR_STOP on
-- Separate disposable database; roles created by the D1 fixture are reused.
CREATE SCHEMA auth;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$SELECT NULL::text$$;
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,name text NOT NULL,type text NOT NULL,is_active boolean NOT NULL,current_balance numeric NOT NULL);
CREATE TABLE public.financial_entries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),type text NOT NULL CHECK(type IN('pagar','receber')),description text NOT NULL,
 value numeric NOT NULL,value_paid numeric NOT NULL DEFAULT 0,due_date date NOT NULL,payment_date date,original_due_date date,
 account_id uuid REFERENCES public.financial_accounts,category_id uuid,contact_id uuid,order_id uuid,notes text,
 lifecycle_status text NOT NULL DEFAULT 'active',is_conciliated boolean NOT NULL DEFAULT false,conciliated_at timestamptz,updated_at timestamptz DEFAULT now(),
 import_source text,import_file_name text,import_file_type text,imported_at timestamptz,import_hash text,import_external_id text
);
CREATE UNIQUE INDEX uniq_financial_entries_import_hash ON public.financial_entries(import_hash) WHERE import_hash IS NOT NULL;
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),entry_id uuid NOT NULL REFERENCES public.financial_entries,account_id uuid REFERENCES public.financial_accounts,value numeric NOT NULL,movement_date date NOT NULL,notes text);
CREATE FUNCTION public.fixture_movement_effect() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.value=13.37 AND (NEW.account_id='00000000-0000-0000-0000-000000000012' OR NEW.notes='Importado via extrato') THEN RAISE EXCEPTION 'injected movement failure'; END IF;
 UPDATE public.financial_entries SET value_paid=(SELECT sum(value) FROM public.financial_movements WHERE entry_id=NEW.entry_id) WHERE id=NEW.entry_id;
 UPDATE public.financial_accounts SET current_balance=current_balance+CASE WHEN (SELECT type FROM public.financial_entries WHERE id=NEW.entry_id)='receber' THEN NEW.value ELSE -NEW.value END WHERE id=NEW.account_id;
 RETURN NEW;
END $$;
CREATE TRIGGER fixture_movement_effect AFTER INSERT ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.fixture_movement_effect();
-- Reproduce the known missing version strictly in the lab, not the Cloud.
\ir ../migrations/20260812210000_imported_movement_reconciliation.sql
\ir ../../docs/architecture/proposals/FIN_E3_ATOMIC_WRITERS_CANDIDATE_NAO_APLICAR.sql
INSERT INTO public.financial_accounts VALUES
 ('00000000-0000-0000-0000-000000000011','Caixa','caixa',true,100.005),
 ('00000000-0000-0000-0000-000000000012','Banco','banco',true,200),
 ('00000000-0000-0000-0000-000000000013','Cartão','cartao',true,0),
 ('00000000-0000-0000-0000-000000000014','Inativo','banco',false,0);
DO $$
DECLARE a uuid:='00000000-0000-0000-0000-000000000011'; b uuid:='00000000-0000-0000-0000-000000000012'; card uuid:='00000000-0000-0000-0000-000000000013';
 k uuid:=gen_random_uuid(); d date:='2026-11-30'; first jsonb; retry jsonb; before_entries integer; before_movements integer;
BEGIN
 first:=public.fin_e3_transfer_candidate(k,a,b,10.29,d,'fixture');
 retry:=public.fin_e3_transfer_candidate(k,a,b,10.29,d,'fixture');
 IF (retry->>'replayed')::boolean IS DISTINCT FROM true OR first->>'debit'<>retry->>'debit' OR (SELECT count(*) FROM public.financial_movements)<>2
 OR (SELECT current_balance FROM public.financial_accounts WHERE id=a)<>89.715 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>210.29 THEN RAISE EXCEPTION 'transfer replay/readback mismatch'; END IF;
 BEGIN PERFORM public.fin_e3_transfer_candidate(k,a,b,11,d,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'transfer replay conflict' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_transfer_candidate(gen_random_uuid(),a,b,13.37,d,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'injected movement failure' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM public.financial_entries)<>2 OR (SELECT count(*) FROM public.financial_movements)<>2 OR (SELECT current_balance FROM public.financial_accounts WHERE id=a)<>89.715 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>210.29 THEN RAISE EXCEPTION 'transfer rollback mismatch'; END IF;
 BEGIN PERFORM public.fin_e3_transfer_candidate(gen_random_uuid(),a,card,1,d,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid transfer accounts' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_transfer_candidate(gen_random_uuid(),a,b,0.001,d,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid transfer' THEN RAISE; END IF; END;
 first:=public.fin_e3_import_new_candidate(b,'receber',25.10,d,repeat('a',64),'Crédito confirmado',NULL,NULL,'FITID-1','fixture.ofx','ofx');
 retry:=public.fin_e3_import_new_candidate(b,'receber',25.10,d,repeat('a',64),'Crédito confirmado',NULL,NULL,'FITID-1','another.ofx','ofx');
 IF (retry->>'replayed')::boolean IS DISTINCT FROM true OR first->>'entry_id'<>retry->>'entry_id' OR first->>'movement_id'<>retry->>'movement_id' OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>235.39 THEN RAISE EXCEPTION 'bank import replay mismatch'; END IF;
 BEGIN PERFORM public.fin_e3_import_new_candidate(b,'receber',25.11,d,repeat('a',64),'Crédito confirmado',NULL,NULL,'FITID-1','fixture.ofx','ofx'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'import replay conflict' THEN RAISE; END IF; END;
 first:=public.fin_e3_import_new_candidate(card,'pagar',30,d,repeat('b',64),'Compra cartão',NULL,NULL,NULL,'fixture.csv','csv');
 retry:=public.fin_e3_import_new_candidate(card,'pagar',30,d,repeat('b',64),'Compra cartão',NULL,NULL,NULL,'fixture.csv','csv');
 IF (retry->>'replayed')::boolean IS DISTINCT FROM true OR first->>'movement_id' IS NOT NULL OR (SELECT value_paid FROM public.financial_entries WHERE id=(first->>'entry_id')::uuid)<>0 OR (SELECT current_balance FROM public.financial_accounts WHERE id=card)<>0 THEN RAISE EXCEPTION 'card import is not open obligation'; END IF;
 SELECT count(*) INTO before_entries FROM public.financial_entries;SELECT count(*) INTO before_movements FROM public.financial_movements;
 BEGIN PERFORM public.fin_e3_import_new_candidate(b,'pagar',13.37,d,repeat('c',64),'Falha',NULL,NULL,NULL,'fixture.csv','csv'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'injected movement failure' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM public.financial_entries)<>before_entries OR (SELECT count(*) FROM public.financial_movements)<>before_movements OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>235.39 THEN RAISE EXCEPTION 'bank import rollback mismatch'; END IF;
 -- A legacy obligation without its corresponding movement must not be auto-repaired on replay.
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,import_hash,import_source) VALUES('receber','Órfão',10,d,b,repeat('d',64),'extrato_arquivo');
 BEGIN PERFORM public.fin_e3_import_new_candidate(b,'receber',10,d,repeat('d',64),'Órfão',NULL,NULL,NULL,'fixture.csv','csv'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'import replay conflict' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) r(role_name) WHERE has_function_privilege(role_name,'public.fin_e3_transfer_candidate(uuid,uuid,uuid,numeric,date,text)','EXECUTE') OR has_function_privilege(role_name,'public.fin_e3_import_new_candidate(uuid,text,numeric,date,text,text,uuid,uuid,text,text,text)','EXECUTE')) THEN RAISE EXCEPTION 'candidate execute leak'; END IF;
 RAISE NOTICE 'PASS E3 candidates: exact transfer, replay, collisions, rollback, bank and card semantics, orphan rejection and no API execution';
END $$;
