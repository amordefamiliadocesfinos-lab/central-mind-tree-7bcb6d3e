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

-- Add the columns needed by the exact existing trigger functions before the baseline.
ALTER TABLE public.financial_accounts ADD COLUMN balance_opening_date date DEFAULT '2025-01-01', ADD COLUMN updated_at timestamptz DEFAULT now();
ALTER TABLE public.financial_entries ADD COLUMN type text DEFAULT 'pagar', ADD COLUMN value_paid numeric DEFAULT 0, ADD COLUMN updated_at timestamptz DEFAULT now();
ALTER TABLE public.financial_movements ADD COLUMN movement_date date DEFAULT '2025-12-01';
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_movements ENABLE ROW LEVEL SECURITY;
\ir fin-mc-e01-canonical-motor.fixture.sql
CREATE TEMP TABLE baseline_rows AS
 SELECT 'accounts' t,to_jsonb(x) j FROM public.financial_accounts x UNION ALL
 SELECT 'categories',to_jsonb(x) FROM public.financial_categories x UNION ALL
 SELECT 'entries',to_jsonb(x) FROM public.financial_entries x UNION ALL
 SELECT 'movements',to_jsonb(x) FROM public.financial_movements x;
CREATE TEMP TABLE baseline_policies AS SELECT * FROM pg_policies WHERE schemaname='public' AND tablename IN ('financial_accounts','financial_categories','financial_entries','financial_movements');
CREATE TEMP TABLE baseline_triggers AS SELECT tgrelid,tgname,pg_get_triggerdef(oid) definition FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN ('public.financial_accounts'::regclass,'public.financial_categories'::regclass,'public.financial_entries'::regclass,'public.financial_movements'::regclass);
\ir ../docs/architecture/proposals/FIN_MC_E01_TRANSITION_A_NAO_APLICAR.sql
CREATE TEMP TABLE after_rows AS
 SELECT 'accounts' t,to_jsonb(x)-'context_id' j FROM public.financial_accounts x UNION ALL
 SELECT 'categories',to_jsonb(x)-'context_id' FROM public.financial_categories x UNION ALL
 SELECT 'entries',to_jsonb(x)-'context_id' FROM public.financial_entries x UNION ALL
 SELECT 'movements',to_jsonb(x)-'context_id' FROM public.financial_movements x;
DO $$ BEGIN
 IF EXISTS(SELECT * FROM baseline_rows EXCEPT ALL SELECT * FROM after_rows)
 OR EXISTS(SELECT * FROM after_rows EXCEPT ALL SELECT * FROM baseline_rows) THEN RAISE EXCEPTION 'legacy rows changed'; END IF;
 IF EXISTS(SELECT * FROM baseline_policies EXCEPT SELECT * FROM pg_policies)
 OR EXISTS(SELECT * FROM pg_policies WHERE schemaname='public' AND tablename IN ('financial_accounts','financial_categories','financial_entries','financial_movements') EXCEPT SELECT * FROM baseline_policies) THEN RAISE EXCEPTION 'legacy policies changed'; END IF;
 IF EXISTS(SELECT * FROM baseline_triggers EXCEPT SELECT tgrelid,tgname,pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal) THEN RAISE EXCEPTION 'legacy triggers changed'; END IF;
 BEGIN
  INSERT INTO public.financial_contexts(id,name,model,policy) VALUES ('10000000-0000-4000-8000-000000000002','Forbidden','family','standard');
  RAISE EXCEPTION 'singleton gate failed'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
-- Legacy client retains read and write contracts without passing context_id.
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.financial_entries)<>2 OR (SELECT count(*) FROM public.financial_accounts)<>1 THEN RAISE EXCEPTION 'legacy visibility changed'; END IF;
 INSERT INTO public.financial_entries(id,account_id,category_id,parent_entry_id,lifecycle_status,value)
 VALUES ('50000000-0000-4000-8000-000000000010','30000000-0000-4000-8000-000000000001',NULL,NULL,'active',12);
 INSERT INTO public.financial_movements(id,entry_id,account_id,value,movement_date)
 VALUES ('60000000-0000-4000-8000-000000000010','50000000-0000-4000-8000-000000000010','30000000-0000-4000-8000-000000000001',12,'2025-12-01');
 IF (SELECT current_balance FROM public.financial_accounts)<>88 OR (SELECT value_paid FROM public.financial_entries WHERE id='50000000-0000-4000-8000-000000000010')<>12 OR (SELECT context_id FROM public.financial_entries WHERE id='50000000-0000-4000-8000-000000000010')<>'10000000-0000-4000-8000-000000000001'::uuid THEN RAISE EXCEPTION 'legacy financial write contract changed'; END IF;
 BEGIN
  UPDATE public.financial_entries SET context_id='10000000-0000-4000-8000-000000000002' WHERE id='50000000-0000-4000-8000-000000000010';
  RAISE EXCEPTION 'cross context mutation accepted'; EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.financial_contexts(id,name,model,policy) VALUES ('10000000-0000-4000-8000-000000000002','Forbidden','family','standard');
  RAISE EXCEPTION 'context creation exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
\echo FIN-MC transition A legacy contract passed
