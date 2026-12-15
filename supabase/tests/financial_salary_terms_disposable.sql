-- Disposable fixture exercises exact migration and RPCs; no business data.
BEGIN;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULLIF(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('test.role',true) $$;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('test.app_role',true) $$;
CREATE TABLE public.contacts(id uuid PRIMARY KEY,name text,is_active boolean);
CREATE TABLE public.app_users(id uuid PRIMARY KEY,name text,is_active boolean);
CREATE TABLE public.production_salary_contact_links(employee_user_id uuid PRIMARY KEY,contact_id uuid UNIQUE NOT NULL);
INSERT INTO contacts VALUES
('95b6893f-def8-4d94-86eb-45492437b09e','ADÃO SALARIO',true),
('1b2944c2-112e-4b11-badf-3b9a0f53bc26','VIVIANE SALARIO PRODUÇÃO',true),
('280efbab-7789-4b6e-b1fa-4e68ddbf2252','PRISCILA SALARIO PRODUÇÃO',true),
('698c7da7-7c5c-4d15-a2ed-731ed1a0dded','TIAGO SALARIO PRODUÇÃO',true),
('befb37fb-3b89-44f5-a802-d4c99f0e5eaa','CELIVIO NETO SALARIO',true),
('a37e6377-1a9f-4201-9902-d4825645d154','DEIVIDI SALARIO ( GESTOR )',true);
INSERT INTO app_users VALUES('fb3f8814-ded6-4f06-b148-bd825dd8ce2d','Adão',true);
INSERT INTO production_salary_contact_links VALUES('fb3f8814-ded6-4f06-b148-bd825dd8ce2d','95b6893f-def8-4d94-86eb-45492437b09e');
\ir ../../drizzle/migrations/0047_fin_salary_remuneration_terms.sql
DO $test$
BEGIN
 IF (SELECT count(*) FROM financial_salary_terms)<>6 OR (SELECT count(*) FROM financial_salary_terms WHERE mode='fixed' AND monthly_amount=3000)<>2
 OR EXISTS(SELECT 1 FROM financial_salary_terms WHERE effective_from IS NOT NULL) THEN RAISE EXCEPTION 'seed mismatch'; END IF;
 IF has_table_privilege('authenticated','public.financial_salary_terms','SELECT') OR has_table_privilege('authenticated','public.financial_salary_terms','INSERT') OR has_function_privilege('anon','public.list_financial_salary_terms()','EXECUTE') THEN RAISE EXCEPTION 'salary permission leak'; END IF;
 BEGIN PERFORM public.list_financial_salary_terms(); RAISE EXCEPTION 'anonymous allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.uid','00000000-0000-0000-0000-000000000001',true);
 PERFORM set_config('test.role','authenticated',true);
 PERFORM set_config('test.app_role','LIDER PRODUÇÃO',true);
 BEGIN PERFORM public.list_financial_salary_terms(); RAISE EXCEPTION 'leader allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.record_financial_salary_terms('95b6893f-def8-4d94-86eb-45492437b09e',1,'production',NULL,current_date); RAISE EXCEPTION 'leader write allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.app_role','Administrador',true);
 IF (SELECT count(*) FROM list_financial_salary_terms())<>6 OR EXISTS(SELECT 1 FROM list_financial_salary_terms() WHERE currently_effective) THEN RAISE EXCEPTION 'pending terms active'; END IF;
 IF NOT EXISTS(SELECT 1 FROM list_financial_salary_terms() WHERE contact_id='698c7da7-7c5c-4d15-a2ed-731ed1a0dded' AND employee_user_id IS NULL AND mode='production') THEN RAISE EXCEPTION 'Tiago missing'; END IF;
 BEGIN PERFORM public.record_financial_salary_terms('befb37fb-3b89-44f5-a802-d4c99f0e5eaa',1,'fixed',3000.001,current_date); RAISE EXCEPTION 'fraction accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.record_financial_salary_terms('befb37fb-3b89-44f5-a802-d4c99f0e5eaa',1,'fixed',3000,NULL); RAISE EXCEPTION 'missing date accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.record_financial_salary_terms('95b6893f-def8-4d94-86eb-45492437b09e',1,'production',3000,current_date); RAISE EXCEPTION 'production amount accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM public.record_financial_salary_terms('befb37fb-3b89-44f5-a802-d4c99f0e5eaa',1,'fixed',3000,DATE '2020-01-01');
 PERFORM public.record_financial_salary_terms('befb37fb-3b89-44f5-a802-d4c99f0e5eaa',1,'fixed',3000,DATE '2020-01-01');
 IF (SELECT count(*) FROM financial_salary_terms WHERE contact_id='befb37fb-3b89-44f5-a802-d4c99f0e5eaa')<>2 THEN RAISE EXCEPTION 'retry duplicated'; END IF;
 BEGIN PERFORM public.record_financial_salary_terms('befb37fb-3b89-44f5-a802-d4c99f0e5eaa',1,'fixed',4000,DATE '2099-01-01'); RAISE EXCEPTION 'stale accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_terms_revision_changed' THEN RAISE; END IF; END;
 PERFORM public.record_financial_salary_terms('befb37fb-3b89-44f5-a802-d4c99f0e5eaa',2,'fixed',4000,DATE '2099-01-01');
 IF NOT EXISTS(SELECT 1 FROM list_financial_salary_terms() WHERE contact_id='befb37fb-3b89-44f5-a802-d4c99f0e5eaa' AND revision=2 AND currently_effective)
 OR EXISTS(SELECT 1 FROM list_financial_salary_terms() WHERE contact_id='befb37fb-3b89-44f5-a802-d4c99f0e5eaa' AND revision=3 AND currently_effective)
 OR NOT EXISTS(SELECT 1 FROM financial_salary_terms WHERE contact_id='befb37fb-3b89-44f5-a802-d4c99f0e5eaa' AND revision=1 AND effective_from IS NULL) THEN RAISE EXCEPTION 'effective history mismatch'; END IF;
END $test$;
ROLLBACK;
