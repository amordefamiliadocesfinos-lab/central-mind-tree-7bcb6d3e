-- FIN-01.1 migration test against an isolated PostgreSQL DB.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('fixture.actor',true),'')::uuid $$;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('fixture.role',true) $$;
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY,type text NOT NULL,lifecycle_status text NOT NULL,purchase_order_id uuid,value numeric NOT NULL,value_paid numeric NOT NULL,is_conciliated boolean NOT NULL,account_id uuid,payment_date date,updated_at timestamptz DEFAULT now());
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,current_balance numeric NOT NULL);
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY,entry_id uuid NOT NULL REFERENCES public.financial_entries(id),account_id uuid NOT NULL REFERENCES public.financial_accounts(id),value numeric NOT NULL CHECK(value>0),movement_date date NOT NULL);
CREATE TABLE public.p2_four_sealed_events(id uuid PRIMARY KEY,operation text,reference_type text,reference_id uuid,units integer,previous_balance integer,new_balance integer,physical_evidence_reference text);
INSERT INTO public.financial_entries(id,type,lifecycle_status,purchase_order_id,value,value_paid,is_conciliated,account_id) VALUES
 ('00000000-0000-0000-0000-000000000001','pagar','active','00000000-0000-0000-0000-000000000010',1471.60,962.20,true,'00000000-0000-0000-0000-000000000030'),
 ('00000000-0000-0000-0000-000000000002','pagar','active','00000000-0000-0000-0000-000000000020',100,0,false,'00000000-0000-0000-0000-000000000030');
INSERT INTO public.financial_accounts VALUES('00000000-0000-0000-0000-000000000030',5000);
INSERT INTO public.financial_movements VALUES('00000000-0000-0000-0000-000000000040','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000030',962.20,'2026-12-08');
INSERT INTO public.p2_four_sealed_events VALUES
 ('00000000-0000-0000-0000-000000000050','dispatch','supplier_return','00000000-0000-0000-0000-000000000010',6,24,18,'confirmed six units'),
 ('00000000-0000-0000-0000-000000000051','dispatch','supplier_return','00000000-0000-0000-0000-000000000020',1,5,4,'other return');
\ir ../../drizzle/migrations/0042_fin01_supplier_credit.sql
DO $test$
DECLARE e uuid:='00000000-0000-0000-0000-000000000001'; ev uuid:='00000000-0000-0000-0000-000000000050'; a uuid:='00000000-0000-0000-0000-000000000030'; result jsonb; before_state jsonb; after_state jsonb;
BEGIN
 PERFORM set_config('fixture.actor','00000000-0000-0000-0000-000000000099',true);
 PERFORM set_config('fixture.role','VENDA',true);
 BEGIN PERFORM public.register_supplier_credit(e,ev,509.40,'2026-12-08','confirmed credit'); RAISE EXCEPTION 'unexpected success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'financial_admin_required' THEN RAISE; END IF; END;
 PERFORM set_config('fixture.role','Administrador',true);
 SELECT jsonb_build_object('movements',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_movements x),'accounts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_accounts x),'returns',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.p2_four_sealed_events x)) INTO before_state;
 BEGIN PERFORM public.register_supplier_credit(e,ev,500,'2026-12-08','confirmed credit'); RAISE EXCEPTION 'unexpected success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'O crédito confirmado%' THEN RAISE; END IF; END;
 BEGIN UPDATE public.financial_entries SET value_supplier_credit=509.40 WHERE id=e; RAISE EXCEPTION 'unexpected success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Obrigação compensada%' THEN RAISE; END IF; END;
 result:=public.register_supplier_credit(e,ev,509.40,'2026-12-08','confirmed credit');
 IF (result->>'remaining')::numeric<>0 OR (result->>'cash_paid')::numeric<>962.20 OR (result->>'credit')::numeric<>509.40 THEN RAISE EXCEPTION 'wrong readback'; END IF;
 IF NOT (public.register_supplier_credit(e,ev,509.40,'2026-12-08','confirmed credit')->>'already_applied')::boolean THEN RAISE EXCEPTION 'replay failed'; END IF;
 BEGIN PERFORM public.register_supplier_credit(e,ev,508,'2026-12-08','confirmed credit'); RAISE EXCEPTION 'unexpected success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Crédito da devolução já utilizado.' THEN RAISE; END IF; END;
 BEGIN INSERT INTO public.financial_movements VALUES(gen_random_uuid(),e,a,1,'2026-12-08'); RAISE EXCEPTION 'unexpected success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Obrigação liquidada por crédito%' THEN RAISE; END IF; END;
 BEGIN DELETE FROM public.financial_movements WHERE entry_id=e; RAISE EXCEPTION 'unexpected success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Obrigação liquidada por crédito%' THEN RAISE; END IF; END;
 BEGIN UPDATE public.financial_entries SET value_paid=1471.60 WHERE id=e; RAISE EXCEPTION 'unexpected success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Obrigação compensada%' THEN RAISE; END IF; END;
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=e AND value=1471.60 AND value_paid=962.20 AND value_supplier_credit=509.40 AND is_conciliated AND payment_date IS NULL) THEN RAISE EXCEPTION 'obligation changed'; END IF;
 SELECT jsonb_build_object('movements',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_movements x),'accounts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_accounts x),'returns',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.p2_four_sealed_events x)) INTO after_state;
 IF before_state IS DISTINCT FROM after_state OR (SELECT count(*) FROM fin_settlement_private.supplier_credits)<>1 THEN RAISE EXCEPTION 'history changed'; END IF;
 IF has_function_privilege('anon','public.register_supplier_credit(uuid,uuid,numeric,date,text)','EXECUTE') OR NOT has_function_privilege('authenticated','public.register_supplier_credit(uuid,uuid,numeric,date,text)','EXECUTE') OR has_table_privilege('authenticated','fin_settlement_private.supplier_credits','INSERT') THEN RAISE EXCEPTION 'unexpected privilege'; END IF;
 RAISE NOTICE 'PASS FIN-01.1 actual migration: authorization, exact residual, immutable cash, single credit, replay and payment guard';
END $test$;
ROLLBACK;
