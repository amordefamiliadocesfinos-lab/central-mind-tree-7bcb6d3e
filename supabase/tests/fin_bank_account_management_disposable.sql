BEGIN;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('test.role',true) $$;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('test.app_role',true) $$;
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,name text,type text,is_active boolean,current_balance numeric,initial_balance numeric,balance_opening_date date);
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY,type text);
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY,account_id uuid,entry_id uuid,value numeric,movement_date date);
INSERT INTO financial_accounts VALUES
('00000000-0000-0000-0000-000000000001','Banco','banco',true,18.31,606.84,current_date-10),
('00000000-0000-0000-0000-000000000002','Cartão','cartao',true,0,0,NULL),
('00000000-0000-0000-0000-000000000003','Banco inativo','banco',false,0,0,NULL);
INSERT INTO financial_entries VALUES ('00000000-0000-0000-0000-000000000011','receber'),('00000000-0000-0000-0000-000000000012','pagar');
INSERT INTO financial_movements SELECT gen_random_uuid(),'00000000-0000-0000-0000-000000000001'::uuid,entry::uuid,value,current_date-d FROM (VALUES
 ('00000000-0000-0000-0000-000000000011',0.25,10),('00000000-0000-0000-0000-000000000012',607.09,10),
 ('00000000-0000-0000-0000-000000000011',18.30,4),('00000000-0000-0000-0000-000000000011',0.01,2),
 ('00000000-0000-0000-0000-000000000011',999,11)) v(entry,value,d);
\ir ../../drizzle/migrations/0058_fin_op03_bank_position.sql
DO $test$
DECLARE bank uuid:='00000000-0000-0000-0000-000000000001'; card uuid:='00000000-0000-0000-0000-000000000002'; r jsonb; v_today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 IF has_table_privilege('authenticated','public.fin_bank_account_observations','INSERT') OR has_function_privilege('anon','public.list_fin_bank_account_management()','EXECUTE') OR has_function_privilege('anon','public.record_fin_bank_account_observation(uuid,date,text,numeric,text)','EXECUTE') THEN RAISE EXCEPTION 'permission leak'; END IF;
 BEGIN PERFORM public.list_fin_bank_account_management(); RAISE EXCEPTION 'anonymous allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.uid','00000000-0000-0000-0000-000000000099',true);
 PERFORM set_config('test.role','authenticated',true);
 PERFORM set_config('test.app_role','VENDA',true);
 BEGIN PERFORM public.record_fin_bank_account_observation(bank,v_today-5,'test',18.30,'end_of_day'); RAISE EXCEPTION 'operator allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.app_role','Administrador',true);
 r:=public.list_fin_bank_account_management();
 IF jsonb_array_length(r)<>1 OR r->0->'observation' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'missing observation or account scope %',r; END IF;
 PERFORM public.record_fin_bank_account_observation(bank,current_date-11,'pre-opening',0,'end_of_day');
 IF public.list_fin_bank_account_management()->0->>'comparison_status'<>'no_baseline' THEN RAISE EXCEPTION 'pre-opening compared'; END IF;
 PERFORM public.record_fin_bank_account_observation(bank,current_date-4,'statement',18.30,'end_of_day');
 r:=public.list_fin_bank_account_management()->0;
 IF (r->>'internal_at_date')::numeric IS DISTINCT FROM 18.30 OR (r->>'difference')::numeric IS DISTINCT FROM 0 OR (r->>'current_balance')::numeric IS DISTINCT FROM 18.31 THEN RAISE EXCEPTION 'cutoff mismatch %',r; END IF;
 PERFORM public.record_fin_bank_account_observation(bank,current_date-3,'different',18.28,'end_of_day');
 r:=public.list_fin_bank_account_management()->0;
 IF (r->>'difference')::numeric IS DISTINCT FROM -0.02 THEN RAISE EXCEPTION 'signed discrepancy mismatch %',r; END IF;
 PERFORM public.record_fin_bank_account_observation(bank,current_date-5,'old zero',0,'end_of_day');
 IF public.list_fin_bank_account_management()->0->'observation'->>'source'<>'different' THEN RAISE EXCEPTION 'history superseded latest'; END IF;
 UPDATE financial_accounts SET current_balance=20 WHERE id=bank;
 IF public.list_fin_bank_account_management()->0->>'comparison_status'<>'ledger_drift' THEN RAISE EXCEPTION 'ledger drift compared'; END IF;
 UPDATE financial_accounts SET current_balance=18.31 WHERE id=bank;
 PERFORM public.record_fin_bank_account_observation(bank,v_today,'app partial',-12.34,'intraday');
 r:=public.list_fin_bank_account_management()->0;
 IF r->>'comparison_status'<>'intraday' OR r->>'difference' IS NOT NULL OR (r->'observation'->>'observed_balance')::numeric IS DISTINCT FROM -12.34 OR (r->>'observation_count')::integer<>5 THEN RAISE EXCEPTION 'partial/negative/history mismatch %',r; END IF;
 BEGIN PERFORM public.record_fin_bank_account_observation(bank,v_today,'today final',100,'end_of_day'); RAISE EXCEPTION 'unclosed day accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.record_fin_bank_account_observation(bank,v_today+1,'future',100,'intraday'); RAISE EXCEPTION 'future accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.record_fin_bank_account_observation(bank,v_today-2,'fraction',100.001,'end_of_day'); RAISE EXCEPTION 'fraction accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.record_fin_bank_account_observation(card,v_today-2,'wrong account',100,'end_of_day'); RAISE EXCEPTION 'card accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF (SELECT count(*) FROM financial_entries)<>2 OR (SELECT count(*) FROM financial_movements)<>5 OR (SELECT current_balance FROM financial_accounts WHERE id=bank)<>18.31 OR (SELECT count(*) FROM fin_bank_account_observations)<>5 THEN RAISE EXCEPTION 'ledger changed or partial write'; END IF;
END $test$;
ROLLBACK;
