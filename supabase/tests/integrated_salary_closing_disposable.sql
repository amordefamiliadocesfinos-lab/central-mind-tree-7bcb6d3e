BEGIN;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT '00000000-0000-0000-0000-000000000001'::uuid$$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$SELECT 'authenticated'::text$$;
CREATE FUNCTION current_app_user_role() RETURNS text LANGUAGE sql AS $$SELECT coalesce(current_setting('test.role',true),'Administrador')$$;
CREATE TABLE contacts(id uuid PRIMARY KEY,name text,is_active boolean);
CREATE TABLE production_salary_contact_links(employee_user_id uuid PRIMARY KEY,contact_id uuid UNIQUE);
CREATE TABLE financial_salary_terms(contact_id uuid,revision integer,mode text,monthly_amount numeric,effective_from date);
CREATE TABLE production_closings(id uuid PRIMARY KEY,start_date date,end_date date,status text,total_value numeric,closed_at timestamptz);
CREATE TABLE production_closing_sources(closing_id uuid,employee_user_id uuid,employee_name text,total_value numeric);
CREATE TABLE financial_categories(id uuid PRIMARY KEY,is_active boolean,type text,name text,created_at timestamptz DEFAULT now());
CREATE TABLE financial_accounts(id uuid PRIMARY KEY,type text);
CREATE TABLE financial_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),type text,description text,value numeric,value_paid numeric,due_date date,category_id uuid,contact_id uuid,notes text,issue_date date,competence_date date,lifecycle_status text,account_id uuid,import_transaction_date date,value_supplier_credit numeric DEFAULT 0,payment_date date);
CREATE TABLE financial_movements(entry_id uuid,account_id uuid,value numeric,movement_date date);
CREATE TABLE production_closing_financial_entries(closing_id uuid,employee_name text,financial_entry_id uuid UNIQUE);
CREATE FUNCTION validate_production_closing_integrity(uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '{"valid":true}'::jsonb$$;
\ir ../../drizzle/migrations/0049_fin_integrated_salary_closing.sql
INSERT INTO contacts VALUES('10000000-0000-0000-0000-000000000001','Fixo',true),('10000000-0000-0000-0000-000000000002','Produção',true);
INSERT INTO financial_salary_terms VALUES('10000000-0000-0000-0000-000000000001',1,'fixed',3000,NULL),('10000000-0000-0000-0000-000000000002',1,'production',NULL,NULL);
INSERT INTO production_salary_contact_links VALUES('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001'),('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002');
INSERT INTO production_closings VALUES('30000000-0000-0000-0000-000000000001','2020-12-01','2020-12-15','aberto',110,NULL);
INSERT INTO production_closing_sources VALUES('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Fixo',10),('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','Produção',100);
INSERT INTO financial_categories(id,is_active,type,name) VALUES('40000000-0000-0000-0000-000000000001',true,'pagar','Salários');
INSERT INTO financial_accounts VALUES('50000000-0000-0000-0000-000000000001','cartao'),('50000000-0000-0000-0000-000000000002','banco');
INSERT INTO financial_entries(id,type,description,value,value_paid,category_id,contact_id,lifecycle_status,account_id,competence_date) VALUES
('60000000-0000-0000-0000-000000000001','pagar','Cartão',296.68,0,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','active','50000000-0000-0000-0000-000000000001','2020-12-07'),
('60000000-0000-0000-0000-000000000002','pagar','Pix',133,133,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','active','50000000-0000-0000-0000-000000000002','2020-12-07');
INSERT INTO financial_movements VALUES('60000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000002',133,'2020-12-07');
DO $t$
DECLARE cid uuid:='30000000-0000-0000-0000-000000000001'; first jsonb:='{"10000000-0000-0000-0000-000000000001":1500}'; ids uuid[]:=ARRAY['60000000-0000-0000-0000-000000000001'::uuid,'60000000-0000-0000-0000-000000000002'::uuid]; p jsonb; result jsonb;
BEGIN
 BEGIN PERFORM integrated_salary_closing(cid,'2020-12-15',first,ids); RAISE EXCEPTION 'pending accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_fixed_effective_date_required' THEN RAISE; END IF; END;
 INSERT INTO financial_salary_terms VALUES('10000000-0000-0000-0000-000000000001',2,'fixed',3000,'2020-12-01');
 p:=integrated_salary_closing(cid,'2020-12-15',first,ids)->'plan';
 IF (p->>'gross')::numeric<>1600 OR (p->>'attributed')::numeric<>429.68 OR (p->>'remaining')::numeric<>1170.32 OR (SELECT count(*) FROM financial_entries)<>2 THEN RAISE EXCEPTION 'preview %',p; END IF;
 BEGIN PERFORM integrated_salary_closing(cid,'2020-12-16',first,ids,p); RAISE EXCEPTION 'stale accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_preview_changed' THEN RAISE; END IF; END;
 result:=integrated_salary_closing(cid,'2020-12-15',first,ids,p);
 IF NOT (result->>'confirmed')::boolean OR result->>'status'<>'parcialmente_pago' OR (SELECT count(*) FROM financial_entries)<>4 OR (SELECT sum(value) FROM financial_entries)<>1600 OR (SELECT count(*) FROM financial_movements)<>1 OR (SELECT total_value FROM production_closings WHERE id=cid)<>110 THEN RAISE EXCEPTION 'confirmation %',result; END IF;
 IF NOT (integrated_salary_closing(cid,'2020-12-15',first,ids,p)->>'already_confirmed')::boolean OR (SELECT count(*) FROM financial_entries)<>4 THEN RAISE EXCEPTION 'duplicate'; END IF;
 IF (SELECT value_paid FROM financial_entries WHERE id=ids[1])<>0 THEN RAISE EXCEPTION 'card invoice changed'; END IF;
 BEGIN UPDATE financial_entries SET value=300 WHERE id=ids[1]; RAISE EXCEPTION 'prior altered'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_attribution_principal_or_identity_locked' THEN RAISE; END IF; END;
 UPDATE financial_entries SET value_paid=value WHERE id IN (SELECT financial_entry_id FROM production_closing_financial_entries WHERE salary_attribution_kind='balance');
 IF refresh_production_closing_financial_status(cid)<>'pago' THEN RAISE EXCEPTION 'employee still open'; END IF;
 UPDATE financial_entries SET lifecycle_status='cancelled' WHERE id=ids[1];
 IF refresh_production_closing_financial_status(cid)<>'revisao_financeira' THEN RAISE EXCEPTION 'cancellation ignored'; END IF;
END $t$;
ROLLBACK;
