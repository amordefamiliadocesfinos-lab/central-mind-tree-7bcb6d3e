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
CREATE TABLE financial_accounts(id uuid PRIMARY KEY,type text,name text);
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
INSERT INTO financial_accounts VALUES('50000000-0000-0000-0000-000000000001','cartao','Cartão'),('50000000-0000-0000-0000-000000000002','banco','Banco'),('50000000-0000-0000-0000-000000000003','caixa','Caixa legado não conciliado');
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
\ir ../../drizzle/migrations/0051_fin_salary_card_allocation.sql
INSERT INTO production_closings VALUES('30000000-0000-0000-0000-000000000002','2020-11-16','2020-11-30','parcialmente_pago',1259.25,NULL);
INSERT INTO financial_entries(id,type,description,value,value_paid,category_id,contact_id,lifecycle_status,account_id,competence_date) VALUES
('60000000-0000-0000-0000-000000000011','pagar','Adão salário',454.98,295.98,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','active',NULL,'2020-11-30'),
('60000000-0000-0000-0000-000000000012','pagar','Viviane salário',804.27,804.27,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','active',NULL,'2020-11-30'),
('60000000-0000-0000-0000-000000000013','pagar','Cartão 99',99,0,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','active','50000000-0000-0000-0000-000000000001','2020-12-06'),
('60000000-0000-0000-0000-000000000014','pagar','Cartão 60',60,0,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','active','50000000-0000-0000-0000-000000000001','2020-12-06');
INSERT INTO financial_movements VALUES('60000000-0000-0000-0000-000000000011','50000000-0000-0000-0000-000000000002',295.98,'2020-12-10'),('60000000-0000-0000-0000-000000000012','50000000-0000-0000-0000-000000000002',804.27,'2020-12-09');
INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id) VALUES('30000000-0000-0000-0000-000000000002','Adão','60000000-0000-0000-0000-000000000011'),('30000000-0000-0000-0000-000000000002','Viviane','60000000-0000-0000-0000-000000000012');
DO $e02$
DECLARE t uuid:='60000000-0000-0000-0000-000000000011'; s1 uuid:='60000000-0000-0000-0000-000000000013'; s2 uuid:='60000000-0000-0000-0000-000000000014'; a1 uuid:='70000000-0000-0000-0000-000000000001'; a2 uuid:='70000000-0000-0000-0000-000000000002'; a3 uuid:='70000000-0000-0000-0000-000000000003'; cl uuid:='30000000-0000-0000-0000-000000000002'; n integer; m integer; q jsonb;
BEGIN
 SELECT count(*) INTO n FROM financial_entries;SELECT count(*) INTO m FROM financial_movements;
 q:=list_salary_card_allocations(t);
 IF (q->>'remaining')::numeric<>159 OR jsonb_array_length(q->'candidates')<>2 THEN RAISE EXCEPTION 'list %',q;END IF;
 PERFORM apply_salary_card_allocation(a1,t,s1,40,'Pagamento novembro, uso dezembro');
 IF (list_salary_card_allocations(t)->>'remaining')::numeric<>119 THEN RAISE EXCEPTION 'partial';END IF;
 BEGIN PERFORM apply_salary_card_allocation(a2,t,s1,60,'Excesso');RAISE EXCEPTION 'over accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_allocation_exceeds_balance' THEN RAISE;END IF;END;
 PERFORM reverse_salary_card_allocation(a1,'Correção');
 IF (list_salary_card_allocations(t)->>'remaining')::numeric<>159 THEN RAISE EXCEPTION 'reverse';END IF;
 PERFORM apply_salary_card_allocation(a2,t,s1,99,'Pagamento novembro autorizado');
 PERFORM apply_salary_card_allocation(a3,t,s2,60,'Pagamento novembro autorizado');
 PERFORM apply_salary_card_allocation(a3,t,s2,60,'Pagamento novembro autorizado');
 IF (SELECT value FROM financial_entries WHERE id=t)<>295.98 OR (SELECT value_paid FROM financial_entries WHERE id=t)<>295.98 OR (SELECT sum(value) FROM financial_entries WHERE id IN(s1,s2))<>159 OR (SELECT sum(value_paid) FROM financial_entries WHERE id IN(s1,s2))<>0 OR (SELECT count(*) FROM financial_entries)<>n OR (SELECT count(*) FROM financial_movements)<>m OR (SELECT total_value FROM production_closings WHERE id=cl)<>1259.25 OR refresh_production_closing_financial_status(cl)<>'pago' THEN RAISE EXCEPTION 'pilot failed';END IF;
 BEGIN INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id,salary_attribution_kind,salary_attributed_value) VALUES(cl,'Adão',s1,'card',99);RAISE EXCEPTION 'duplicate accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_card_already_allocated' THEN RAISE;END IF;END;
 BEGIN UPDATE financial_entries SET value=100 WHERE id=s1;RAISE EXCEPTION 'edit accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_attribution_principal_or_identity_locked' THEN RAISE;END IF;END;
 UPDATE financial_entries SET lifecycle_status='cancelled' WHERE id=s1;
 IF refresh_production_closing_financial_status(cl)<>'revisao_financeira' THEN RAISE EXCEPTION 'cancel ignored';END IF;
 PERFORM reverse_salary_card_allocation(a2,'Cartão cancelado');
 IF (list_salary_card_allocations(t)->>'remaining')::numeric<>99 OR refresh_production_closing_financial_status(cl)<>'parcialmente_pago' THEN RAISE EXCEPTION 'correction failed';END IF;
 PERFORM set_config('test.role','LIDER PRODUÇÃO',true);
 BEGIN PERFORM list_salary_card_allocations(t);RAISE EXCEPTION 'leader accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $e02$;
SELECT set_config('test.role','Administrador',true);
\ir ../../drizzle/migrations/0053_fin_salary_cash_advance_allocation.sql
INSERT INTO production_closings VALUES('30000000-0000-0000-0000-000000000003','2021-01-01','2021-01-15','a_pagar',200,NULL),('30000000-0000-0000-0000-000000000004','2021-01-16','2021-01-30','a_pagar',200,NULL);
INSERT INTO financial_entries(id,type,description,value,value_paid,category_id,contact_id,lifecycle_status,account_id,competence_date,payment_date) VALUES
('60000000-0000-0000-0000-000000000021','pagar','Salário 1',200,0,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','active',NULL,'2021-01-15',NULL),
('60000000-0000-0000-0000-000000000022','pagar','Salário 2',200,0,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','active',NULL,'2021-01-30',NULL),
('60000000-0000-0000-0000-000000000023','pagar','Pix anterior',150,150,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','active',NULL,'2020-12-20','2020-12-20'),
('60000000-0000-0000-0000-000000000024','pagar','Dinheiro anterior',100,100,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','active',NULL,'2020-12-21','2020-12-21'),
('60000000-0000-0000-0000-000000000025','pagar','Sem baixa',90,0,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','active',NULL,'2020-12-21',NULL),
('60000000-0000-0000-0000-000000000026','pagar','Baixa sem movimento',80,80,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','active',NULL,'2020-12-21','2020-12-21');
INSERT INTO financial_movements VALUES('60000000-0000-0000-0000-000000000023','50000000-0000-0000-0000-000000000002',150,'2020-12-20'),('60000000-0000-0000-0000-000000000024','50000000-0000-0000-0000-000000000003',100,'2020-12-21');
INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id) VALUES('30000000-0000-0000-0000-000000000003','Adão','60000000-0000-0000-0000-000000000021'),('30000000-0000-0000-0000-000000000004','Adão','60000000-0000-0000-0000-000000000022');
DO $advance$
DECLARE t1 uuid:='60000000-0000-0000-0000-000000000021';t2 uuid:='60000000-0000-0000-0000-000000000022';s1 uuid:='60000000-0000-0000-0000-000000000023';s2 uuid:='60000000-0000-0000-0000-000000000024';a1 uuid:='70000000-0000-0000-0000-000000000011';a2 uuid:='70000000-0000-0000-0000-000000000012';a3 uuid:='70000000-0000-0000-0000-000000000013';n int; m int; q jsonb;
BEGIN
 SELECT count(*) INTO n FROM financial_entries;SELECT count(*) INTO m FROM financial_movements;
 IF (SELECT count(*) FROM production_salary_card_allocations WHERE source_kind<>'card')<>0 THEN RAISE EXCEPTION 'historical kind';END IF;
 q:=list_salary_card_allocations(t1);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(q->'candidates') z WHERE z->>'id'=s1::text AND z->>'source_kind'='bank') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(q->'candidates') z WHERE z->>'id'=s2::text AND z->>'source_kind'='cash' AND (z->>'legacy_cash')::boolean) THEN RAISE EXCEPTION 'evidence %',q;END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(q->'candidates') z WHERE z->>'id' IN ('60000000-0000-0000-0000-000000000025','60000000-0000-0000-0000-000000000026')) THEN RAISE EXCEPTION 'unpaid candidate';END IF;
 BEGIN PERFORM apply_salary_card_allocation(a1,t1,'60000000-0000-0000-0000-000000000026',50,'Sem movimento');RAISE EXCEPTION 'accepted unproven';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_source_payment_unproven' THEN RAISE;END IF;END;
 PERFORM apply_salary_card_allocation(a1,t1,s1,100,'Adiantamento janeiro');
 PERFORM apply_salary_card_allocation(a2,t2,s1,50,'Adiantamento outra quinzena');
 BEGIN PERFORM apply_salary_card_allocation(a3,t2,s1,1,'Excesso');RAISE EXCEPTION 'over accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_allocation_exceeds_balance' THEN RAISE;END IF;END;
 PERFORM apply_salary_card_allocation(a3,t1,s2,100,'Dinheiro comprovado');
 PERFORM apply_salary_card_allocation(a3,t1,s2,100,'Dinheiro comprovado');
 q:=list_salary_card_allocations(t1);
 IF (q->>'gross')::numeric<>200 OR (q->>'advance_attributed')::numeric<>200 OR (q->>'card_attributed')::numeric<>0 OR (q->>'remaining')::numeric<>0 OR (SELECT count(*) FROM financial_entries)<>n OR (SELECT count(*) FROM financial_movements)<>m OR (SELECT value_paid FROM financial_entries WHERE id=s1)<>150 OR (SELECT value_paid FROM financial_entries WHERE id=s2)<>100 OR refresh_production_closing_financial_status('30000000-0000-0000-0000-000000000003')<>'pago' THEN RAISE EXCEPTION 'advance proof %',q;END IF;
 BEGIN DELETE FROM financial_movements WHERE entry_id=s1;RAISE EXCEPTION 'movement deletion accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'salary_advance_movement_allocated:%' THEN RAISE;END IF;END;
 BEGIN UPDATE financial_entries SET value_paid=0 WHERE id=s1;RAISE EXCEPTION 'paid change accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_attribution_principal_or_identity_locked' THEN RAISE;END IF;END;
 PERFORM reverse_salary_card_allocation(a1,'Corrigir destino');
 IF (list_salary_card_allocations(t1)->>'remaining')::numeric<>100 OR (SELECT count(*) FROM financial_movements)<>m THEN RAISE EXCEPTION 'reverse cash';END IF;
 PERFORM reverse_salary_card_allocation(a2,'Corrigir destino');
 DELETE FROM financial_movements WHERE entry_id=s1;
 IF (SELECT count(*) FROM financial_movements)<>m-1 THEN RAISE EXCEPTION 'released correction';END IF;
END $advance$;
-- Extend the disposable schema with actual operational source shapes used by the canonical create RPC.
ALTER TABLE production_closings ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE production_closings ADD COLUMN notes text;
ALTER TABLE production_closing_sources ADD COLUMN source_type text, ADD COLUMN source_id uuid, ADD COLUMN source_date date, ADD COLUMN process_id uuid, ADD COLUMN process_name_snapshot text, ADD COLUMN quantity numeric;
ALTER TABLE production_closing_sources ADD UNIQUE(source_type,source_id);
CREATE TABLE production_closing_items(closing_id uuid,employee_name text,employee_user_id uuid,process_id uuid,process_name_snapshot text,total_quantity numeric,total_value numeric);
CREATE TABLE production_entries(id uuid PRIMARY KEY,date date,employee_name text,process_id uuid,quantity numeric,total_value numeric);
CREATE TABLE processes(id uuid PRIMARY KEY,name text);
CREATE TABLE app_users(id uuid PRIMARY KEY,name text,is_active boolean,created_at timestamptz DEFAULT now());
CREATE TABLE production_facts(id uuid PRIMARY KEY,status text);
CREATE TABLE production_fact_process_entries(id uuid PRIMARY KEY,production_fact_id uuid,occurred_at timestamptz,operator_name text,operator_user_id uuid,process_id uuid,quantity numeric,total_value numeric);
CREATE TABLE production_logs(id uuid PRIMARY KEY,date date,employee_name text,process text,quantity numeric);
CREATE FUNCTION assert_production_closing_manager() RETURNS void LANGUAGE plpgsql AS $manager$BEGIN NULL;END;$manager$;
\ir ../../drizzle/migrations/0054_fin_salary_only_closing.sql
DO $empty$
DECLARE cid uuid; q jsonb; plan jsonb; first jsonb:='{"10000000-0000-0000-0000-000000000001":1500}'; n int; moves int; s uuid:='60000000-0000-0000-0000-000000000031'; c2 uuid;
BEGIN
 SELECT count(*) INTO n FROM financial_entries;SELECT count(*) INTO moves FROM financial_movements;
 q:=create_production_closing('2019-01-31','2019-02-15',NULL);
 IF q->>'reason'<>'salary_only_fixed_terms_required' THEN RAISE EXCEPTION 'unexpected pre-vigency %',q;END IF;
 q:=create_production_closing('2021-02-02','2021-02-15',NULL);
 IF q->>'reason'<>'no_unclosed_entries' THEN RAISE EXCEPTION 'manual empty accepted %',q;END IF;
 q:=create_production_closing('2021-01-31','2021-02-15',NULL);
 cid:=(q->>'closing_id')::uuid;
 IF NOT coalesce((q->>'salary_only')::boolean,false) OR cid IS NULL THEN RAISE EXCEPTION 'empty create %',q;END IF;
 IF (create_production_closing('2021-01-31','2021-02-15',NULL)->>'closing_id')::uuid<>cid THEN RAISE EXCEPTION 'duplicate draft';END IF;
 IF EXISTS(SELECT 1 FROM production_closing_sources WHERE closing_id=cid) OR EXISTS(SELECT 1 FROM production_closing_items WHERE closing_id=cid) OR (SELECT count(*) FROM financial_entries)<>n THEN RAISE EXCEPTION 'fake production or payable';END IF;
 INSERT INTO financial_entries(id,type,description,value,value_paid,category_id,contact_id,lifecycle_status,account_id,competence_date,payment_date) VALUES(s,'pagar','Adiantamento fevereiro',300,300,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','active',NULL,'2021-02-05','2021-02-05');
 INSERT INTO financial_movements VALUES(s,'50000000-0000-0000-0000-000000000002',300,'2021-02-05');
 plan:=integrated_salary_closing(cid,'2021-02-15',first,ARRAY[s])->'plan';
 IF (plan->>'gross')::numeric<>1500 OR (plan->>'remaining')::numeric<>1200 OR (plan->>'attributed')::numeric<>300 OR (plan->>'competence_start')<>'2021-02-01' THEN RAISE EXCEPTION 'empty plan %',plan;END IF;
 -- A late operational record must not be ignored after the preview.
 INSERT INTO production_logs VALUES('80000000-0000-0000-0000-000000000001','2021-02-06','Produção','Teste',1);
 BEGIN PERFORM integrated_salary_closing(cid,'2021-02-15',first,ARRAY[s],plan);RAISE EXCEPTION 'late accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_only_late_production' THEN RAISE;END IF;END;
 DELETE FROM production_logs WHERE id='80000000-0000-0000-0000-000000000001';
 q:=integrated_salary_closing(cid,'2021-02-15',first,ARRAY[s],plan);
 IF NOT (q->>'confirmed')::boolean OR q->>'status'<>'parcialmente_pago' OR (SELECT count(*) FROM financial_entries)<>n+2 OR (SELECT count(*) FROM financial_movements)<>moves+1 OR (SELECT total_value FROM production_closings WHERE id=cid)<>0 THEN RAISE EXCEPTION 'empty confirm %',q;END IF;
 IF NOT (integrated_salary_closing(cid,'2021-02-15',first,ARRAY[s],plan)->>'already_confirmed')::boolean THEN RAISE EXCEPTION 'replay';END IF;
 IF create_production_closing('2021-01-31','2021-02-15',NULL)->>'reason'<>'salary_only_overlap' THEN RAISE EXCEPTION 'duplicate confirmed';END IF;
 -- Ordinary source-backed closing still goes through the original capture.
 INSERT INTO production_logs VALUES('80000000-0000-0000-0000-000000000002','2021-03-03','Produção','Teste',1);
 q:=create_production_closing('2021-03-01','2021-03-15',NULL);
 c2:=(q->>'closing_id')::uuid;
 IF NOT (q->>'success')::boolean OR (q->>'source_count')::int<>1 OR (SELECT salary_only FROM production_closings WHERE id=c2) THEN RAISE EXCEPTION 'normal capture %',q;END IF;
END $empty$;
\ir ../../drizzle/migrations/0055_fin_salary_prior_eligibility.sql
DO $elig$
DECLARE q jsonb; cid uuid; p jsonb; first jsonb:='{"10000000-0000-0000-0000-000000000001":1500}'; card uuid:='60000000-0000-0000-0000-000000000041'; cash uuid:='60000000-0000-0000-0000-000000000042'; late uuid:='60000000-0000-0000-0000-000000000043'; linked uuid:='60000000-0000-0000-0000-000000000031';
BEGIN
 q:=list_salary_closing_candidates('2020-12-01','2020-12-15');
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(q) z WHERE z->>'id'='60000000-0000-0000-0000-000000000014' AND z->>'eligibility'='salary_prior_already_allocated') THEN RAISE EXCEPTION 'already allocated not identified %',q;END IF;
 q:=list_salary_closing_candidates('2021-01-31','2021-02-15');
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(q) z WHERE z->>'id'=linked::text AND z->>'eligibility'='salary_prior_already_linked') THEN RAISE EXCEPTION 'already linked not identified %',q;END IF;
 INSERT INTO financial_entries(id,type,description,value,value_paid,category_id,contact_id,lifecycle_status,account_id,competence_date,due_date,payment_date) VALUES
 (card,'pagar','Card available',99,0,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','active','50000000-0000-0000-0000-000000000001','2021-04-03','2021-04-20',NULL),
 (cash,'pagar','Cash available',100,100,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','active',NULL,'2021-03-31','2021-04-02','2021-04-02'),
 (late,'pagar','Wrong use date',60,0,'40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','active','50000000-0000-0000-0000-000000000001','2021-03-30','2021-04-10',NULL);
 INSERT INTO financial_movements VALUES(cash,'50000000-0000-0000-0000-000000000002',100,'2021-04-02');
 q:=list_salary_closing_candidates('2021-03-31','2021-04-15');
 IF (SELECT count(*) FROM jsonb_array_elements(q) z WHERE z->>'eligibility'='eligible' AND z->>'id' IN(card::text,cash::text))<>2 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(q) z WHERE z->>'id'=late::text AND z->>'eligibility'='salary_card_use_date_invalid') THEN RAISE EXCEPTION 'eligibility mismatch %',q;END IF;
 cid:=(create_production_closing('2021-03-31','2021-04-15',NULL)->>'closing_id')::uuid;
 BEGIN PERFORM integrated_salary_closing(cid,'2021-04-15',first,ARRAY[late]);RAISE EXCEPTION 'invalid date accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_card_use_date_invalid' THEN RAISE;END IF;END;
 p:=integrated_salary_closing(cid,'2021-04-15',first,ARRAY[card,cash])->'plan';
 IF (p->>'gross')::numeric<>1500 OR (p->>'attributed')::numeric<>199 OR (p->>'remaining')::numeric<>1301 THEN RAISE EXCEPTION 'prior eligibility preview %',p;END IF;
 IF NOT (integrated_salary_closing(cid,'2021-04-15',first,ARRAY[card,cash],p)->>'confirmed')::boolean THEN RAISE EXCEPTION 'confirm';END IF;
 IF has_function_privilege('anon','public.list_salary_closing_candidates(date,date)','EXECUTE') OR has_function_privilege('authenticated','public.salary_closing_prior_eligibility(uuid,date,date)','EXECUTE') THEN RAISE EXCEPTION 'permission';END IF;
 PERFORM set_config('test.role','LIDER PRODUÇÃO',true);
 BEGIN PERFORM list_salary_closing_candidates('2021-03-31','2021-04-15');RAISE EXCEPTION 'leader accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $elig$;
SELECT set_config('test.role','Administrador',true);
CREATE OR REPLACE FUNCTION public.validate_production_closing_integrity(p_closing_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_closing_total numeric;
  v_source_count integer := 0;
  v_source_total numeric := 0;
  v_item_count integer := 0;
  v_item_total numeric := 0;
  v_mismatch integer := 0;
  v_tolerance constant numeric := 0.000000001;
BEGIN
  SELECT total_value INTO v_closing_total
  FROM public.production_closings
  WHERE id = p_closing_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'closing_not_found');
  END IF;

  SELECT count(*), COALESCE(sum(total_value), 0)
    INTO v_source_count, v_source_total
  FROM public.production_closing_sources
  WHERE closing_id = p_closing_id;

  SELECT count(*), COALESCE(sum(total_value), 0)
    INTO v_item_count, v_item_total
  FROM public.production_closing_items
  WHERE closing_id = p_closing_id;

  IF v_source_count = 0 THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason', 'closing_sources_required',
      'source_count', v_source_count,
      'item_count', v_item_count,
      'closing_total', v_closing_total
    );
  END IF;

  IF abs(v_source_total - v_closing_total) > v_tolerance THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason', 'closing_source_total_mismatch',
      'source_count', v_source_count,
      'source_total', v_source_total,
      'closing_total', v_closing_total
    );
  END IF;

  IF abs(v_item_total - v_closing_total) > v_tolerance THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason', 'closing_item_total_mismatch',
      'item_count', v_item_count,
      'item_total', v_item_total,
      'closing_total', v_closing_total
    );
  END IF;

  WITH source_groups AS (
    SELECT
      lower(btrim(employee_name)) AS employee_key,
      COALESCE(process_id::text, '__null__') AS process_key,
      sum(quantity) AS quantity,
      sum(total_value) AS total_value
    FROM public.production_closing_sources
    WHERE closing_id = p_closing_id
    GROUP BY 1, 2
  ), item_groups AS (
    SELECT
      lower(btrim(employee_name)) AS employee_key,
      COALESCE(process_id::text, '__null__') AS process_key,
      sum(total_quantity) AS quantity,
      sum(total_value) AS total_value
    FROM public.production_closing_items
    WHERE closing_id = p_closing_id
    GROUP BY 1, 2
  ), compared AS (
    SELECT
      s.employee_key AS source_employee,
      i.employee_key AS item_employee,
      s.process_key AS source_process,
      i.process_key AS item_process,
      s.quantity AS source_quantity,
      i.quantity AS item_quantity,
      s.total_value AS source_value,
      i.total_value AS item_value
    FROM source_groups s
    FULL JOIN item_groups i USING (employee_key, process_key)
  )
  SELECT count(*) INTO v_mismatch
  FROM compared
  WHERE source_employee IS NULL
     OR item_employee IS NULL
     OR source_process IS NULL
     OR item_process IS NULL
     OR source_quantity IS DISTINCT FROM item_quantity
     OR abs(COALESCE(source_value, 0) - COALESCE(item_value, 0)) > v_tolerance;

  IF v_mismatch <> 0 THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason', 'closing_integrity_mismatch',
      'group_mismatch_count', v_mismatch,
      'source_count', v_source_count,
      'item_count', v_item_count,
      'source_total', v_source_total,
      'item_total', v_item_total,
      'closing_total', v_closing_total
    );
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'reason', 'ok',
    'source_count', v_source_count,
    'item_count', v_item_count,
    'source_total', v_source_total,
    'item_total', v_item_total,
    'closing_total', v_closing_total
  );
END;
$function$;
\ir ../../drizzle/migrations/0056_fin_salary_late_production.sql
DO $late$
DECLARE cid uuid; original jsonb; q jsonb; plan jsonb; fixed_id uuid:='20000000-0000-0000-0000-000000000001'; variable_id uuid:='20000000-0000-0000-0000-000000000002'; fact_id uuid:='81000000-0000-0000-0000-000000000001'; req uuid:='82000000-0000-0000-0000-000000000001'; req2 uuid:='82000000-0000-0000-0000-000000000002'; n int; m int; total_before numeric;
BEGIN
 SELECT closing_id,a.plan INTO cid,original FROM production_salary_assessments a WHERE a.competence_start='2021-02-01';
 SELECT count(*),sum(value) INTO n,total_before FROM financial_entries; SELECT count(*) INTO m FROM financial_movements;
 IF NOT (complement_salary_only_closing(cid,'2021-02-20',req)->>'no_sources')::boolean THEN RAISE EXCEPTION 'empty complement';END IF;
 INSERT INTO production_facts VALUES(fact_id,'confirmed');
 INSERT INTO production_fact_process_entries VALUES
 ('83000000-0000-0000-0000-000000000001',fact_id,'2021-02-03T12:00:00Z','Fixo',fixed_id,NULL,1,80),
 ('83000000-0000-0000-0000-000000000002',fact_id,'2021-02-04T12:00:00Z','Produção',variable_id,NULL,1,100.005);
 plan:=complement_salary_only_closing(cid,'2021-02-20',req)->'plan';
 IF (plan->>'salary_delta')::numeric<>100.01 OR (plan->>'production_delta')::numeric<>180.005 OR (SELECT count(*) FROM financial_entries)<>n THEN RAISE EXCEPTION 'preview %',plan;END IF;
 BEGIN PERFORM complement_salary_only_closing(cid,'2021-02-21',req,plan);RAISE EXCEPTION 'stale accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'salary_complement_preview_changed' THEN RAISE;END IF;END;
 q:=complement_salary_only_closing(cid,'2021-02-20',req,plan);
 IF NOT (q->>'confirmed')::boolean OR (SELECT count(*) FROM financial_entries)<>n+1 OR (SELECT sum(value) FROM financial_entries)<>total_before+100.01 OR (SELECT count(*) FROM financial_movements)<>m OR (SELECT total_value FROM production_closings WHERE id=cid)<>180.005 OR (SELECT a.plan FROM production_salary_assessments a WHERE closing_id=cid) IS DISTINCT FROM original THEN RAISE EXCEPTION 'confirm %',q;END IF;
 IF NOT (complement_salary_only_closing(cid,'2021-02-20',req,plan)->>'already_confirmed')::boolean THEN RAISE EXCEPTION 'replay';END IF;
 IF create_production_closing('2021-01-31','2021-02-15',NULL)->>'reason'<>'salary_only_overlap' THEN RAISE EXCEPTION 'overlap';END IF;
 INSERT INTO production_fact_process_entries VALUES('83000000-0000-0000-0000-000000000003',fact_id,'2021-02-05T12:00:00Z','Produção',variable_id,NULL,1,0.005);
 plan:=complement_salary_only_closing(cid,'2021-02-20',req2)->'plan';
 IF (plan->>'salary_delta')::numeric<>0 THEN RAISE EXCEPTION 'cumulative rounding %',plan;END IF;
 PERFORM complement_salary_only_closing(cid,'2021-02-20',req2,plan);
 IF (SELECT count(*) FROM financial_entries)<>n+1 OR (SELECT count(*) FROM financial_movements)<>m OR (SELECT count(*) FROM production_closing_sources WHERE closing_id=cid)<>3 OR (SELECT total_value FROM production_closings WHERE id=cid)<>180.01 OR (SELECT jsonb_array_length(complements) FROM production_salary_assessments WHERE closing_id=cid)<>2 THEN RAISE EXCEPTION 'second complement';END IF;
 -- Regression: normal create must still capture all three original source types through the shared helper.
 INSERT INTO app_users(id,name,is_active) VALUES(variable_id,'Produção',true);
 INSERT INTO production_entries VALUES('83000000-0000-0000-0000-000000000011','2021-05-03','Produção',NULL,2,20);
 INSERT INTO production_fact_process_entries VALUES('83000000-0000-0000-0000-000000000012',fact_id,'2021-05-04T12:00:00Z','Produção',variable_id,NULL,1,30);
 INSERT INTO production_logs VALUES('83000000-0000-0000-0000-000000000013','2021-05-05','Produção','Teste',1);
 q:=create_production_closing('2021-04-30','2021-05-15',NULL);
 IF NOT (q->>'success')::boolean OR (q->>'source_count')::integer<>3 OR (q->>'total_value')::numeric<>50 THEN RAISE EXCEPTION 'shared normal capture %',q; END IF;
 IF NOT coalesce((validate_production_closing_integrity((q->>'closing_id')::uuid)->>'valid')::boolean,false) THEN RAISE EXCEPTION 'shared normal integrity'; END IF;
 IF has_function_privilege('anon','public.complement_salary_only_closing(uuid,date,uuid,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.unclosed_production_sources(date,date)','EXECUTE') THEN RAISE EXCEPTION 'permission';END IF;
 PERFORM set_config('test.role','LIDER PRODUÇÃO',true);
 BEGIN PERFORM complement_salary_only_closing(cid,'2021-02-20',gen_random_uuid());RAISE EXCEPTION 'leader accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $late$;
ROLLBACK;
