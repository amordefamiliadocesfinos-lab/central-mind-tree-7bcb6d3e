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
-- Extend the original purchase fixture with the production columns used by the new trail.
ALTER TABLE public.financial_entries ADD COLUMN context_id uuid NOT NULL DEFAULT '10000000-0000-4000-8000-000000000001', ADD COLUMN platform_id uuid, ADD COLUMN channel_account_id uuid, ADD COLUMN marketplace_account text, ADD COLUMN sales_channel text, ADD COLUMN import_external_id text;
ALTER TABLE public.financial_movements ADD COLUMN context_id uuid NOT NULL DEFAULT '10000000-0000-4000-8000-000000000001', ADD COLUMN import_external_id text;
ALTER TABLE public.financial_accounts ADD COLUMN context_id uuid NOT NULL DEFAULT '10000000-0000-4000-8000-000000000001', ADD COLUMN is_active boolean NOT NULL DEFAULT true, ADD COLUMN type text NOT NULL DEFAULT 'banco', ADD COLUMN balance_opening_date date;
CREATE TABLE public.digital_platforms(id uuid PRIMARY KEY);
CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,platform_id uuid NOT NULL REFERENCES public.digital_platforms(id),name text NOT NULL,is_active boolean NOT NULL DEFAULT true);
CREATE TABLE public.orders(id uuid PRIMARY KEY,deleted_at timestamptz,operational_status text NOT NULL DEFAULT 'finalized',payment_status text NOT NULL DEFAULT 'pendente',channel_account_id uuid REFERENCES public.channel_accounts(id),marketplace_account text,financial_account_id uuid,channel text NOT NULL DEFAULT 'mercado_livre',financial_due_date date,marketplace_metadata jsonb NOT NULL DEFAULT '{}',updated_at timestamptz DEFAULT now());
CREATE TABLE public.marketplace_settlement_orders(order_id uuid);
CREATE TABLE public.economic_financial_attributions(order_id uuid,financial_entry_id uuid);
\ir ../../drizzle/migrations/0099_fin_historical_marketplace_settlement.sql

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
-- Marketplace fixtures. The purchase regression above is executed with the expanded guards.
INSERT INTO public.digital_platforms VALUES('10000000-0000-0000-0000-000000000100');
INSERT INTO public.channel_accounts VALUES('10000000-0000-0000-0000-000000000101','10000000-0000-0000-0000-000000000100','Loja A',true),('10000000-0000-0000-0000-000000000102','10000000-0000-0000-0000-000000000100','Loja B',true);
INSERT INTO public.financial_accounts(id,current_balance,balance_opening_date) VALUES('10000000-0000-0000-0000-000000000103',1000,current_date-10),('10000000-0000-0000-0000-000000000104',500,current_date-10);
INSERT INTO fin_settlement_private.marketplace_historical_bank_scope(channel_account_id,bank_id,evidence) VALUES('10000000-0000-0000-0000-000000000101','10000000-0000-0000-0000-000000000103','fixture bank A'),('10000000-0000-0000-0000-000000000102','10000000-0000-0000-0000-000000000104','fixture bank B');
INSERT INTO public.orders(id,channel_account_id,marketplace_account,financial_due_date) SELECT ('10000000-0000-0000-0000-'||lpad((200+n)::text,12,'0'))::uuid,'10000000-0000-0000-0000-000000000101','Loja A',current_date-45 FROM generate_series(1,7) n;
INSERT INTO public.financial_entries(id,type,order_id,value,due_date,channel_account_id,platform_id,marketplace_account,sales_channel)
 SELECT ('10000000-0000-0000-0000-'||lpad((300+n)::text,12,'0'))::uuid,'receber',('10000000-0000-0000-0000-'||lpad((200+n)::text,12,'0'))::uuid,CASE WHEN n=1 THEN 79.960000000000008 ELSE 100 END,current_date-45,'10000000-0000-0000-0000-000000000101','10000000-0000-0000-0000-000000000100','Loja A','mercado_livre' FROM generate_series(1,7) n;
UPDATE public.financial_entries SET context_id='20000000-0000-0000-0000-000000000001' WHERE id='10000000-0000-0000-0000-000000000307';
DO $test$
DECLARE t uuid:='10000000-0000-0000-0000-000000000301'; d uuid:='10000000-0000-0000-0000-000000000302'; other uuid:='10000000-0000-0000-0000-000000000303'; extra uuid:='10000000-0000-0000-0000-000000000304'; bank uuid:='10000000-0000-0000-0000-000000000103'; badbank uuid:='10000000-0000-0000-0000-000000000104'; ev jsonb:=jsonb_build_object('payment_status','approved','payment_detail','accredited','shipment_status','delivered','refunded_amount',0,'sha256',repeat('a',64),'authorization_ref','fixture approval','match_method','confirmed'); before_state jsonb; after_state jsonb; r jsonb; caught boolean;
BEGIN
 PERFORM set_config('fixture.actor','00000000-0000-0000-0000-000000000099',true);
 PERFORM set_config('fixture.auth_role','authenticated',true);
 PERFORM set_config('fixture.role','VENDA',true);
 BEGIN PERFORM public.register_historical_marketplace_settlement(t,bank,'sale1','op1',79.960000000000008,48.85,95.60,current_date-25,ev); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('fixture.role','Administrador',true);
 SELECT jsonb_build_object('movements',(SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.financial_movements m),'accounts',(SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM public.financial_accounts a)) INTO before_state;
 BEGIN PERFORM public.register_historical_marketplace_settlement(t,bank,'sale1','op1',79.960000000000008,48.851,95.60,current_date-25,ev); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.register_historical_marketplace_settlement(t,bank,'sale1','op1',79.960000000000008,48.85,95.60,current_date+1,ev); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.register_historical_marketplace_settlement(t,bank,'sale1','op1',79.960000000000008,48.85,95.60,current_date-1,ev); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Pedido, loja, banco%' THEN RAISE; END IF; END;
 BEGIN PERFORM public.register_historical_marketplace_settlement(t,badbank,'sale1','op1',79.960000000000008,48.85,95.60,current_date-25,ev); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Pedido, loja, banco%' THEN RAISE; END IF; END;
 BEGIN PERFORM public.register_historical_marketplace_settlement(t,bank,'sale1','op1',79.960000000000008,48.85,95.60,current_date-25,ev||'{"refunded_amount":1}'::jsonb); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.register_historical_marketplace_settlement(t,bank,'sale1','op1',79.960000000000008,48.85,95.60,current_date-25,ev||'{"shipment_status":"pending"}'::jsonb); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.register_historical_marketplace_settlement('10000000-0000-0000-0000-000000000307',bank,'sale7','op7',100,48.85,95.60,current_date-25,ev); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Recebível empresarial inexistente%' THEN RAISE; END IF; END;
 r:=public.register_historical_marketplace_settlement(t,bank,'sale1','op1',79.960000000000008,48.85,95.60,current_date-25,ev);
 IF (r->>'historical')::numeric<>48.85 OR (r->>'remaining')::numeric<>0 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=t AND value=48.85 AND value_historical_settlement=48.85 AND value_paid=0 AND NOT is_conciliated AND account_id IS NULL AND payment_date IS NULL) THEN RAISE EXCEPTION 'historical receipt not preserved'; END IF;
 IF NOT EXISTS(SELECT 1 FROM fin_settlement_private.historical_marketplace_settlements WHERE entry_id=t AND original_value=79.960000000000008 AND recorded_by='00000000-0000-0000-0000-000000000099' AND recorded_by_db=session_user) THEN RAISE EXCEPTION 'evidence missing'; END IF;
 IF NOT (public.register_historical_marketplace_settlement(t,bank,'sale1','op1',79.960000000000008,48.85,95.60,current_date-25,ev)->>'already_applied')::boolean THEN RAISE EXCEPTION 'replay failed'; END IF;
 BEGIN PERFORM public.register_historical_marketplace_settlement(t,bank,'sale1','op1',79.960000000000008,49,95.60,current_date-25,ev); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Regularização histórica já existente%' THEN RAISE; END IF; END;
 BEGIN PERFORM public.register_historical_marketplace_settlement(d,bank,'sale2','op1',100,48.85,95.60,current_date-25,ev); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT value FROM public.financial_entries WHERE id=d)<>100 THEN RAISE EXCEPTION 'duplicate not rolled back'; END IF;
 BEGIN UPDATE public.financial_entries SET channel_account_id='10000000-0000-0000-0000-000000000102' WHERE id=t; RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Regularização histórica vinculada%' THEN RAISE; END IF; END;
 BEGIN UPDATE public.orders SET payment_status='pendente' WHERE id='10000000-0000-0000-0000-000000000201'; RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Pedido com quitação%' THEN RAISE; END IF; END;
 BEGIN INSERT INTO public.financial_movements(id,entry_id,account_id,value,movement_date,import_external_id) VALUES(gen_random_uuid(),t,bank,48.85,current_date,'new-op'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Quitação histórica vinculada%' THEN RAISE; END IF; END;
 BEGIN INSERT INTO public.financial_movements(id,entry_id,account_id,value,movement_date,import_external_id) VALUES(gen_random_uuid(),other,bank,48.85,current_date,'op1'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Operação de marketplace já reconhecida%' THEN RAISE; END IF; END;
 r:=public.reverse_historical_marketplace_settlement(t,'review fixture');
 IF (r->>'remaining')::numeric<>48.85 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=t AND value=48.85 AND value_historical_settlement=0 AND value_paid=0) OR (SELECT payment_status FROM public.orders WHERE id='10000000-0000-0000-0000-000000000201')<>'pendente' THEN RAISE EXCEPTION 'reversal failed'; END IF;
 -- Native database owner path records the actual database role, not a fabricated auth identity.
 r:=fin_settlement_private.register_marketplace_history(extra,bank,'sale4','op4',100,60,120,current_date-25,ev,NULL);
 IF NOT EXISTS(SELECT 1 FROM fin_settlement_private.historical_marketplace_settlements WHERE entry_id=extra AND recorded_by IS NULL AND recorded_by_db=session_user) THEN RAISE EXCEPTION 'database authority not preserved'; END IF;
 SELECT jsonb_build_object('movements',(SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.financial_movements m),'accounts',(SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM public.financial_accounts a)) INTO after_state;
 IF before_state IS DISTINCT FROM after_state THEN RAISE EXCEPTION 'cash changed'; END IF;
 IF has_function_privilege('anon','public.register_historical_marketplace_settlement(uuid,uuid,text,text,numeric,numeric,numeric,date,jsonb)','EXECUTE') OR NOT has_function_privilege('authenticated','public.reverse_historical_marketplace_settlement(uuid,text)','EXECUTE') OR has_table_privilege('authenticated','fin_settlement_private.historical_marketplace_settlements','INSERT') OR has_function_privilege('authenticated','fin_settlement_private.register_marketplace_history(uuid,uuid,text,text,numeric,numeric,numeric,date,jsonb,uuid)','EXECUTE') THEN RAISE EXCEPTION 'unexpected privilege'; END IF;
 RAISE NOTICE 'PASS marketplace history: admin authority, scope, pre-opening date, evidence, corrected principal, idempotence, duplicate, guards, reversal and unchanged cash';
END $test$;
ROLLBACK;
