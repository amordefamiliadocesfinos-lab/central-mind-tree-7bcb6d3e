\set ON_ERROR_STOP on
-- Disposable PostgreSQL only. Never execute on an existing application database.
BEGIN;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,is_anonymous boolean NOT NULL);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('fixture.user_id',true),'')::uuid$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('fixture.jwt',true),''),'{}')::jsonb$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
INSERT INTO auth.users VALUES
 ('20000000-0000-4000-8000-000000000001',false),
 ('20000000-0000-4000-8000-000000000002',false),
 ('20000000-0000-4000-8000-000000000003',false),
 ('20000000-0000-4000-8000-000000000004',true);
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,current_balance numeric NOT NULL);
CREATE TABLE public.financial_categories(id uuid PRIMARY KEY,name text NOT NULL);
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY,account_id uuid REFERENCES public.financial_accounts(id),category_id uuid REFERENCES public.financial_categories(id),parent_entry_id uuid REFERENCES public.financial_entries(id) ON DELETE SET NULL,lifecycle_status text NOT NULL,value numeric NOT NULL);
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY,entry_id uuid REFERENCES public.financial_entries(id) ON DELETE CASCADE,account_id uuid REFERENCES public.financial_accounts(id),value numeric NOT NULL);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.financial_accounts,public.financial_categories,public.financial_entries,public.financial_movements TO authenticated;
CREATE POLICY "Allow all on financial_accounts" ON public.financial_accounts USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on financial_categories" ON public.financial_categories USING (true) WITH CHECK (true);
CREATE POLICY "Allow all on financial_movements" ON public.financial_movements USING (true) WITH CHECK (true);
CREATE POLICY "Active financial entries are readable" ON public.financial_entries FOR SELECT USING (lifecycle_status='active');
CREATE POLICY "Financial entries can be deleted" ON public.financial_entries FOR DELETE USING (true);
CREATE POLICY "Financial entries can be inserted" ON public.financial_entries FOR INSERT WITH CHECK (true);
CREATE POLICY "Financial entries can be updated" ON public.financial_entries FOR UPDATE USING (true) WITH CHECK (true);
INSERT INTO public.financial_accounts VALUES ('30000000-0000-4000-8000-000000000001',100);
INSERT INTO public.financial_categories VALUES ('40000000-0000-4000-8000-000000000001','Empresa');
INSERT INTO public.financial_entries VALUES
 ('50000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',NULL,'active',40),
 ('50000000-0000-4000-8000-000000000002',NULL,NULL,NULL,'active',15),
 ('50000000-0000-4000-8000-000000000003',NULL,NULL,NULL,'cancelled',5);
INSERT INTO public.financial_movements VALUES ('60000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',40);
\ir ../docs/architecture/proposals/FIN_MC_E01_TRANSITION_A_NAO_APLICAR.sql
\ir ../docs/architecture/proposals/FIN_MC_E01_CONTEXT_FOUNDATION_NAO_APLICAR.sql
DO $$ BEGIN
 IF (SELECT current_balance FROM public.financial_accounts)<>100 OR
 (SELECT count(*) FROM public.financial_entries)<>3 OR
 (SELECT sum(value) FROM public.financial_entries)<>60 OR
 (SELECT sum(value) FROM public.financial_movements)<>40 THEN RAISE EXCEPTION 'legacy not preserved'; END IF;
END $$;
INSERT INTO public.financial_contexts(id,name,model,policy) VALUES ('10000000-0000-4000-8000-000000000002','Synthetic family','family','standard');
INSERT INTO public.financial_context_members(context_id,auth_user_id,access_level) VALUES
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','owner'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','owner'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000003','viewer'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000004','owner');
INSERT INTO public.financial_accounts VALUES ('30000000-0000-4000-8000-000000000002',200,'10000000-0000-4000-8000-000000000002');
INSERT INTO public.financial_categories VALUES ('40000000-0000-4000-8000-000000000002','Family','10000000-0000-4000-8000-000000000002');
INSERT INTO public.financial_entries VALUES ('50000000-0000-4000-8000-000000000004','30000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002',NULL,'active',80,'10000000-0000-4000-8000-000000000002');
INSERT INTO public.financial_movements VALUES ('60000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000004','30000000-0000-4000-8000-000000000002',80,'10000000-0000-4000-8000-000000000002');
DO $$ BEGIN
 BEGIN
  INSERT INTO public.financial_entries VALUES ('50000000-0000-4000-8000-000000000005','30000000-0000-4000-8000-000000000001',NULL,NULL,'active',1,'10000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'cross account accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.financial_entries VALUES ('50000000-0000-4000-8000-000000000005',NULL,'40000000-0000-4000-8000-000000000001',NULL,'active',1,'10000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'cross category accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.financial_movements VALUES ('60000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002',1,'10000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'cross movement accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  UPDATE public.financial_entries SET context_id='10000000-0000-4000-8000-000000000002' WHERE id='50000000-0000-4000-8000-000000000002';
  RAISE EXCEPTION 'context change accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.financial_contexts)<>1 OR (SELECT sum(current_balance) FROM public.financial_accounts)<>100 OR
 (SELECT count(*) FROM public.financial_entries)<>2 OR (SELECT sum(value) FROM public.financial_movements)<>40 OR (SELECT count(*) FROM public.financial_categories)<>1 THEN RAISE EXCEPTION 'company isolation failed'; END IF;
 IF NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001',true) OR public.fin_mc_can_access('10000000-0000-4000-8000-000000000002',false) THEN RAISE EXCEPTION 'company access failed'; END IF;
END $$;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.financial_contexts)<>1 OR (SELECT sum(current_balance) FROM public.financial_accounts)<>200 OR
 (SELECT count(*) FROM public.financial_entries)<>1 OR (SELECT sum(value) FROM public.financial_movements)<>80 OR (SELECT count(*) FROM public.financial_categories)<>1 THEN RAISE EXCEPTION 'family isolation failed'; END IF;
 BEGIN
  INSERT INTO public.financial_entries VALUES ('50000000-0000-4000-8000-000000000006',NULL,NULL,NULL,'active',1,'10000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'direct write accepted before writer validation';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000003',true);
DO $$ BEGIN
 IF NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000002',false) OR public.fin_mc_can_access('10000000-0000-4000-8000-000000000002',true) THEN RAISE EXCEPTION 'viewer authorization failed'; END IF;
END $$;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000004',true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.financial_accounts) OR EXISTS(SELECT 1 FROM public.financial_contexts) THEN RAISE EXCEPTION 'anonymous auth identity accepted'; END IF;
END $$;
RESET ROLE;
UPDATE public.financial_context_members SET active=false WHERE auth_user_id='20000000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.financial_accounts) OR EXISTS(SELECT 1 FROM public.financial_entries) THEN RAISE EXCEPTION 'revocation ignored'; END IF;
END $$;
RESET ROLE;

-- Extend the original minimal fixture only for the new writer contract.
ALTER TABLE public.financial_accounts ADD COLUMN is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.financial_categories ADD COLUMN is_active boolean NOT NULL DEFAULT true, ADD COLUMN type text NOT NULL DEFAULT 'ambos';
ALTER TABLE public.financial_entries ALTER COLUMN id SET DEFAULT gen_random_uuid(),
 ADD COLUMN type text, ADD COLUMN description text, ADD COLUMN value_paid numeric NOT NULL DEFAULT 0,
 ADD COLUMN due_date date, ADD COLUMN original_due_date date, ADD COLUMN is_conciliated boolean NOT NULL DEFAULT false;
\ir ../docs/architecture/proposals/FIN_MC_E01_MANUAL_OBLIGATION_NAO_APLICAR.sql
UPDATE public.financial_context_members SET active=true WHERE auth_user_id='20000000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000002',true);
DO $$
DECLARE first_result jsonb; replay jsonb;
BEGIN
 first_result:=public.fin_mc_record_manual_obligation_v1('10000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000001','pagar','Despesa sintética',25.50,'2026-12-20','30000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002');
 replay:=public.fin_mc_record_manual_obligation_v1('10000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000001','pagar','Despesa sintética',25.50,'2026-12-20','30000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002');
 IF first_result->>'entry_id' IS DISTINCT FROM replay->>'entry_id' OR first_result->>'replayed'<>'false' OR replay->>'replayed'<>'true' THEN RAISE EXCEPTION 'idempotency failed'; END IF;
 IF (SELECT count(*) FROM public.financial_entries)<>2 OR (SELECT value_paid FROM public.financial_entries WHERE id=(first_result->>'entry_id')::uuid)<>0 OR (SELECT sum(current_balance) FROM public.financial_accounts)<>200 OR (SELECT sum(value) FROM public.financial_movements)<>80 THEN RAISE EXCEPTION 'unexpected cash effect or duplicate'; END IF;
 BEGIN
  PERFORM public.fin_mc_record_manual_obligation_v1('10000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000001','pagar','Outro conteúdo',25.50,'2026-12-20');
  RAISE EXCEPTION 'conflicting request accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_record_manual_obligation_v1('10000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000002','pagar','wrong account',1,'2026-12-20','30000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'cross account accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_record_manual_obligation_v1('10000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000003','pagar','fraction',1.001,'2026-12-20');
  RAISE EXCEPTION 'fraction accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
 BEGIN
  PERFORM public.fin_mc_record_manual_obligation_v1('10000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000004','pagar','company',1,'2026-12-20');
  RAISE EXCEPTION 'G3 company accepted by standard writer'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (SELECT count(*) FROM public.financial_entries)<>2 OR (SELECT sum(current_balance) FROM public.financial_accounts)<>100 THEN RAISE EXCEPTION 'company regression'; END IF;
END $$;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000003',true);
DO $$ BEGIN
 BEGIN
  PERFORM public.fin_mc_record_manual_obligation_v1('10000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000005','pagar','viewer',1,'2026-12-20');
  RAISE EXCEPTION 'viewer can write'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.financial_context_members SET active=false WHERE auth_user_id='20000000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN
 BEGIN
  PERFORM public.fin_mc_record_manual_obligation_v1('10000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000001','pagar','Despesa sintética',25.50,'2026-12-20','30000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'revoked replay accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;


-- V1.2: scope contract for standard bank/card imports, independent of G3.
ALTER TABLE public.financial_accounts ADD COLUMN type text NOT NULL DEFAULT 'banco';
INSERT INTO public.financial_accounts(id,current_balance,context_id,is_active,type)
VALUES ('30000000-0000-4000-8000-000000000003',0,'10000000-0000-4000-8000-000000000002',true,'cartao');
\ir ../docs/architecture/proposals/FIN_MC_E01_IMPORT_SCOPE_NAO_APLICAR.sql
UPDATE public.financial_context_members SET active=true WHERE auth_user_id='20000000-0000-4000-8000-000000000002';
INSERT INTO fin_mc_private.agent_import_grants(agent_id,context_id,account_id,granted_by,allow_bank)
VALUES ('80000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000002',true);
DO $$ DECLARE bank jsonb; card jsonb; BEGIN
 bank:=public.fin_mc_import_scope_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank');
 card:=public.fin_mc_import_scope_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003','card');
 IF bank->>'authorization_confirmed'<>'true' OR card->>'policy'<>'standard' OR bank->>'writer_enabled'<>'false' THEN RAISE EXCEPTION 'standard eligibility failed'; END IF;
 BEGIN
  PERFORM public.fin_mc_import_scope_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001','bank');
  RAISE EXCEPTION 'cross account authorized'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_scope_v1('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','bank');
  RAISE EXCEPTION 'G3 company accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_scope_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003','bank');
  RAISE EXCEPTION 'wrong origin accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_schema_privilege('authenticated','fin_mc_private','USAGE') THEN RAISE EXCEPTION 'agent identity injectable'; END IF;
 BEGIN
  PERFORM fin_mc_private.import_scope('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','80000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'private resolver callable by authenticated'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000003',true);
DO $$ BEGIN
 BEGIN
  PERFORM public.fin_mc_import_scope_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank');
  RAISE EXCEPTION 'viewer authorized'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- Inspect ACL by OID as fixture administrator; authenticated cannot resolve private names.
DO $$ BEGIN
 IF has_function_privilege('authenticated','fin_mc_private.import_scope(uuid,uuid,text,uuid)'::regprocedure::oid,'EXECUTE') THEN RAISE EXCEPTION 'private resolver grant exposed'; END IF;
END $$;
-- This fixture invokes the private helper as trusted backend, not as actual ChatGPT.
DO $$ DECLARE result jsonb; BEGIN
 result:=fin_mc_private.import_scope('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','80000000-0000-4000-8000-000000000001');
 IF result->>'authorization_confirmed'<>'true' THEN RAISE EXCEPTION 'authorized agent denied'; END IF;
 BEGIN
  PERFORM fin_mc_private.import_scope('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','80000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'unknown agent accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM fin_mc_private.import_scope('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003','card','80000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'ungranted card accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
UPDATE fin_mc_private.agent_import_grants SET active=false;
DO $$ BEGIN
 BEGIN
  PERFORM fin_mc_private.import_scope('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','80000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'revoked agent accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (SELECT count(*) FROM public.financial_entries)<>5 OR (SELECT count(*) FROM public.financial_movements)<>2 OR (SELECT sum(current_balance) FROM public.financial_accounts)<>300 THEN RAISE EXCEPTION 'scope changed financial facts'; END IF;
END $$;

\ir fin-mc-e01-new-facts.fixture.sql
\ir fin-mc-e01-reconciliation.fixture.sql
\ir fin-mc-e01-oauth.fixture.sql
\ir fin-mc-e01-business-consumers.fixture.sql
ROLLBACK;
\echo FIN-MC E01 disposable foundation checks passed
