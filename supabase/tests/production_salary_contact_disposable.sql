-- Run the exact deployment migration and existing confirmation RPC on disposable PostgreSQL.
BEGIN;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE public.app_users(id uuid PRIMARY KEY,name text,is_active boolean);
CREATE TABLE public.contacts(id uuid PRIMARY KEY,name text,is_active boolean);
CREATE TABLE public.production_closings(id uuid PRIMARY KEY,start_date date,end_date date,status text,total_value numeric,closed_at timestamptz);
CREATE TABLE public.production_closing_items(closing_id uuid,employee_name text,employee_user_id uuid,total_value numeric);
CREATE TABLE public.production_closing_sources(closing_id uuid,employee_name text,employee_user_id uuid);
CREATE TABLE public.financial_categories(id uuid PRIMARY KEY,is_active boolean,type text,name text,created_at timestamptz DEFAULT now());
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),type text,description text,value numeric,value_paid numeric,due_date date,category_id uuid,contact_id uuid,notes text,issue_date date,competence_date date,lifecycle_status text);
CREATE TABLE public.production_closing_financial_entries(closing_id uuid,employee_name text,financial_entry_id uuid UNIQUE);
CREATE FUNCTION public.assert_production_closing_manager() RETURNS void LANGUAGE plpgsql AS $$ BEGIN NULL; END $$;
CREATE FUNCTION public.validate_production_closing_integrity(uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"valid":true}'::jsonb $$;
CREATE FUNCTION public.refresh_production_closing_financial_status(uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN UPDATE public.production_closings SET status='a_pagar' WHERE id=$1; END $$;
INSERT INTO app_users VALUES
('fb3f8814-ded6-4f06-b148-bd825dd8ce2d','ADÃO BATISTA JACOBUS',true),
('3f05f205-004a-4967-bf88-921acdd1b53b','VIVIANE SILVEIRA DOS REIS',true),
('30453756-ba99-4bfe-b6fa-c2a9fcb7b5dc','Priscila Katiussa Jacobus',true),
('3b2f778d-4f50-4af9-84c5-616c50a5bd8c','CELIVIO JACOBUS NETO',true),
('a24912d3-3ac3-4628-91f2-4bb5a86e43be','Deividi Jacobus',true);
INSERT INTO contacts VALUES
('95b6893f-def8-4d94-86eb-45492437b09e','ADÃO SALARIO',true),
('1b2944c2-112e-4b11-badf-3b9a0f53bc26','VIVIANE SALARIO PRODUÇÃO',true),
('280efbab-7789-4b6e-b1fa-4e68ddbf2252','PRISCILA SALARIO PRODUÇÃO',true),
('befb37fb-3b89-44f5-a802-d4c99f0e5eaa','CELIVIO NETO SALARIO',true),
('a37e6377-1a9f-4201-9902-d4825645d154','DEIVIDI SALARIO ( GESTOR )',true);
INSERT INTO financial_categories(id,is_active,type,name) VALUES(gen_random_uuid(),true,'pagar','Salários');
INSERT INTO production_closings VALUES('00000000-0000-0000-0000-000000000001','2026-11-16','2026-11-30','aberto',1259.25,NULL);
INSERT INTO production_closing_items VALUES
('00000000-0000-0000-0000-000000000001','ADÃO BATISTA JACOBUS','fb3f8814-ded6-4f06-b148-bd825dd8ce2d',454.975),
('00000000-0000-0000-0000-000000000001','VIVIANE SILVEIRA DOS REIS','3f05f205-004a-4967-bf88-921acdd1b53b',804.275);
INSERT INTO production_closing_sources VALUES
('00000000-0000-0000-0000-000000000001','ADÃO BATISTA JACOBUS','fb3f8814-ded6-4f06-b148-bd825dd8ce2d'),
('00000000-0000-0000-0000-000000000001','VIVIANE SILVEIRA DOS REIS','3f05f205-004a-4967-bf88-921acdd1b53b');
-- Existing historical obligation must remain unchanged by migration.
INSERT INTO financial_entries(id,type,description,value,value_paid,due_date) VALUES('00000000-0000-0000-0000-000000000099','pagar','Histórico',10,10,'2026-10-15');
\ir ../../drizzle/migrations/0045_fin_production_salary_contact_link.sql
DO $test$
DECLARE result jsonb;
BEGIN
 IF (SELECT count(*) FROM production_salary_contact_links)<>5 THEN RAISE EXCEPTION 'seed count'; END IF;
 IF has_table_privilege('authenticated','public.production_salary_contact_links','INSERT') OR has_table_privilege('authenticated','public.production_salary_contact_links','SELECT') THEN RAISE EXCEPTION 'private link leaked'; END IF;
 IF EXISTS(SELECT 1 FROM financial_entries WHERE id='00000000-0000-0000-0000-000000000099' AND (contact_id IS NOT NULL OR value<>10 OR value_paid<>10)) THEN RAISE EXCEPTION 'historical changed'; END IF;
 result:=confirm_production_closing('00000000-0000-0000-0000-000000000001','2026-12-15');
 IF NOT (result->>'success')::boolean OR (result->>'unlinked_salary_contacts')::integer<>0 OR (result->>'total_value')::numeric<>1259.25 THEN RAISE EXCEPTION 'confirmation %',result; END IF;
 IF NOT EXISTS(SELECT 1 FROM financial_entries WHERE contact_id='95b6893f-def8-4d94-86eb-45492437b09e' AND value=454.98) OR NOT EXISTS(SELECT 1 FROM financial_entries WHERE contact_id='1b2944c2-112e-4b11-badf-3b9a0f53bc26' AND value=804.27) THEN RAISE EXCEPTION 'contact/cent mismatch'; END IF;
 result:=confirm_production_closing('00000000-0000-0000-0000-000000000001','2026-12-16');
 IF NOT (result->>'already_confirmed')::boolean OR (SELECT count(*) FROM production_closing_financial_entries)<>2 THEN RAISE EXCEPTION 'duplicate'; END IF;
END $test$;
-- Same displayed name but mixed source identity must not be assigned to anyone.
INSERT INTO production_closings VALUES('00000000-0000-0000-0000-000000000002','2026-12-01','2026-12-15','aberto',30,NULL);
INSERT INTO production_closing_items VALUES('00000000-0000-0000-0000-000000000002','ADÃO BATISTA JACOBUS','fb3f8814-ded6-4f06-b148-bd825dd8ce2d',10),('00000000-0000-0000-0000-000000000002','TIAGO',NULL,20);
INSERT INTO production_closing_sources VALUES('00000000-0000-0000-0000-000000000002','ADÃO BATISTA JACOBUS','fb3f8814-ded6-4f06-b148-bd825dd8ce2d'),('00000000-0000-0000-0000-000000000002','ADÃO BATISTA JACOBUS',NULL),('00000000-0000-0000-0000-000000000002','TIAGO',NULL);
DO $test$
DECLARE result jsonb;
BEGIN
 result:=confirm_production_closing('00000000-0000-0000-0000-000000000002','2026-12-15');
 IF NOT (result->>'success')::boolean OR (result->>'unlinked_salary_contacts')::integer<>2 THEN RAISE EXCEPTION 'unresolved %',result; END IF;
 IF EXISTS(SELECT 1 FROM financial_entries e JOIN production_closing_financial_entries l ON l.financial_entry_id=e.id WHERE l.closing_id='00000000-0000-0000-0000-000000000002' AND e.contact_id IS NOT NULL) THEN RAISE EXCEPTION 'wrong contact'; END IF;
END $test$;
ROLLBACK;
