-- Actual E04.5.3 migration, isolated fixtures; no production data.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('fixture.actor',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('fixture.auth_role',true) $$;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('fixture.role',true) $$;
CREATE SCHEMA fin_settlement_private;
REVOKE ALL ON SCHEMA fin_settlement_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY,type text NOT NULL DEFAULT 'pagar',lifecycle_status text NOT NULL DEFAULT 'active',purchase_order_id uuid,order_id uuid,external_freight_purchase_order_id uuid,purchase_installment_number integer,value numeric NOT NULL,value_paid numeric NOT NULL DEFAULT 0,value_supplier_credit numeric NOT NULL DEFAULT 0,is_conciliated boolean NOT NULL DEFAULT false,account_id uuid,payment_date date,due_date date NOT NULL,contact_id uuid,category_id uuid,notes text,updated_at timestamptz DEFAULT now());
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,current_balance numeric NOT NULL);
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY,entry_id uuid NOT NULL REFERENCES public.financial_entries(id),account_id uuid NOT NULL REFERENCES public.financial_accounts(id),value numeric NOT NULL CHECK(value>0),movement_date date NOT NULL,import_hash text);
CREATE TABLE public.financial_order_links(financial_entry_id uuid);
CREATE TABLE public.production_closing_financial_entries(financial_entry_id uuid);
CREATE TABLE public.production_salary_card_allocations(source_entry_id uuid,target_entry_id uuid,reversed_at timestamptz);
CREATE TABLE public.financial_categories(id uuid PRIMARY KEY,name text);
CREATE FUNCTION public.fixture_movement_effect() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE public.financial_accounts SET current_balance=current_balance-NEW.value WHERE id=NEW.account_id;
 UPDATE public.financial_entries SET value_paid=(SELECT sum(value) FROM public.financial_movements WHERE entry_id=NEW.entry_id) WHERE id=NEW.entry_id;
 RETURN NEW;
END $$;
CREATE TRIGGER fixture_movement_effect AFTER INSERT ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.fixture_movement_effect();
INSERT INTO public.financial_entries(id,purchase_order_id,purchase_installment_number,value,due_date,contact_id) VALUES
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011',1,1626.95,current_date-40,'00000000-0000-0000-0000-000000000090'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012',1,528.88,current_date-30,'00000000-0000-0000-0000-000000000090'),
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000013',1,192.85,current_date-60,'00000000-0000-0000-0000-000000000090'),
 ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000014',1,1626.95,current_date-20,'00000000-0000-0000-0000-000000000090'),
 ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000014',2,38.75,current_date+20,'00000000-0000-0000-0000-000000000090');
INSERT INTO public.financial_entries(id,value,due_date,contact_id,payment_date) VALUES
 ('00000000-0000-0000-0000-000000000021',1626.95,current_date-45,'00000000-0000-0000-0000-000000000090',current_date-44),
 ('00000000-0000-0000-0000-000000000022',528.90,current_date-33,'00000000-0000-0000-0000-000000000090',current_date-32);
INSERT INTO public.financial_accounts VALUES('00000000-0000-0000-0000-000000000030',8500.80);
INSERT INTO public.financial_movements VALUES
 ('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000030',1626.95,current_date-44,'bank-original'),
 ('00000000-0000-0000-0000-000000000042','00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000030',528.90,current_date-32,'card-original');
\ir ../../drizzle/migrations/0068_fin_historical_purchase_settlement.sql
DO $test$
DECLARE exact uuid:='00000000-0000-0000-0000-000000000001'; cents uuid:='00000000-0000-0000-0000-000000000002'; declared uuid:='00000000-0000-0000-0000-000000000003'; duplicate uuid:='00000000-0000-0000-0000-000000000004'; future uuid:='00000000-0000-0000-0000-000000000005'; source1 uuid:='00000000-0000-0000-0000-000000000021'; source2 uuid:='00000000-0000-0000-0000-000000000022'; a uuid:='00000000-0000-0000-0000-000000000030'; before_state jsonb; after_state jsonb; r jsonb;
BEGIN
 PERFORM set_config('fixture.actor','00000000-0000-0000-0000-000000000099',true);
 PERFORM set_config('fixture.auth_role','authenticated',true);
 PERFORM set_config('fixture.role','VENDA',true);
 BEGIN PERFORM public.register_historical_purchase_settlement(exact,source1,'confirmado'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('fixture.role','Administrador',true);
 SELECT jsonb_build_object('movements',(SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.financial_movements m),'accounts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_accounts x)) INTO before_state;
 BEGIN UPDATE public.financial_entries SET value_historical_settlement=value WHERE id=exact; RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Use a regularização histórica%' THEN RAISE; END IF; END;
 BEGIN PERFORM public.register_historical_purchase_settlement(future,NULL,'future'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Somente parcelas%' THEN RAISE; END IF; END;
 r:=public.register_historical_purchase_settlement(exact,source1,'confirmado');
 IF (r->>'historical')::numeric<>1626.95 OR (r->>'remaining')::numeric<>0 THEN RAISE EXCEPTION 'exact failed'; END IF;
 IF NOT (public.register_historical_purchase_settlement(exact,source1,'confirmado')->>'already_applied')::boolean THEN RAISE EXCEPTION 'replay failed'; END IF;
 BEGIN PERFORM public.register_historical_purchase_settlement(duplicate,source1,'duplicado'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Pagamento existente incompatível%' THEN RAISE; END IF; END;
 r:=public.register_historical_purchase_settlement(cents,source2,'diferença documental R$ 0,02 confirmada');
 IF (r->>'historical')::numeric<>528.88 THEN RAISE EXCEPTION 'documentary cents failed'; END IF;
 r:=public.register_historical_purchase_settlement(declared,NULL,'declaração do proprietário; data não identificada');
 IF (r->>'historical')::numeric<>192.85 THEN RAISE EXCEPTION 'declaration failed'; END IF;
 IF (SELECT sum(value_historical_settlement) FROM public.financial_entries)<>2348.68 THEN RAISE EXCEPTION 'wrong sum'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE id IN(exact,cents,declared) AND (value_paid<>0 OR is_conciliated OR payment_date IS NOT NULL OR account_id IS NOT NULL)) THEN RAISE EXCEPTION 'invented payment'; END IF;
 BEGIN INSERT INTO public.financial_movements VALUES(gen_random_uuid(),exact,a,1,current_date,'duplicate'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Quitação histórica vinculada%' THEN RAISE; END IF; END;
 BEGIN UPDATE public.financial_movements SET value=1 WHERE entry_id=source1; RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Quitação histórica vinculada%' THEN RAISE; END IF; END;
 BEGIN UPDATE public.financial_entries SET value_paid=value WHERE id=declared; RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Regularização histórica vinculada%' THEN RAISE; END IF; END;
 r:=public.reverse_historical_purchase_settlement(cents,'revisão');
 IF (r->>'remaining')::numeric<>528.88 OR (SELECT value_historical_settlement FROM public.financial_entries WHERE id=cents)<>0 THEN RAISE EXCEPTION 'reversal failed'; END IF;
 SELECT jsonb_build_object('movements',(SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.financial_movements m),'accounts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_accounts x)) INTO after_state;
 IF before_state IS DISTINCT FROM after_state THEN RAISE EXCEPTION 'cash history changed'; END IF;
 IF has_function_privilege('anon','public.register_historical_purchase_settlement(uuid,uuid,text)','EXECUTE') OR NOT has_function_privilege('authenticated','public.register_historical_purchase_settlement(uuid,uuid,text)','EXECUTE') OR has_table_privilege('authenticated','fin_settlement_private.historical_purchase_settlements','INSERT') THEN RAISE EXCEPTION 'unexpected privilege'; END IF;
 RAISE NOTICE 'PASS historical purchase settlement: exact, cents, declaration, replay, duplicate, protection, reversal and unchanged cash';
END $test$;
ROLLBACK;
