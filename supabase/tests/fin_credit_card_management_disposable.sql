BEGIN;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULLIF(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('test.role',true) $$;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('test.app_role',true) $$;
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,name text,type text,is_active boolean,current_balance numeric);
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY,account_id uuid,type text,lifecycle_status text,due_date date,value numeric,value_paid numeric,value_supplier_credit numeric);
INSERT INTO financial_accounts VALUES ('00000000-0000-0000-0000-000000000001','Cartão','cartao',true,-40),('00000000-0000-0000-0000-000000000002','Banco','banco',true,100);
INSERT INTO financial_entries VALUES
(gen_random_uuid(),'00000000-0000-0000-0000-000000000001','pagar','active',current_date+10,100,20,10),
(gen_random_uuid(),'00000000-0000-0000-0000-000000000001','pagar','cancelled',current_date+10,50,0,0);
\ir ../../drizzle/migrations/0057_fin_op03_credit_card_management.sql
DO $test$
DECLARE card uuid:='00000000-0000-0000-0000-000000000001'; r jsonb; v uuid;
BEGIN
 IF has_table_privilege('authenticated','public.fin_credit_card_observations','INSERT') OR has_function_privilege('anon','public.list_fin_credit_card_management()','EXECUTE') THEN RAISE EXCEPTION 'permission leak'; END IF;
 BEGIN PERFORM public.list_fin_credit_card_management(); RAISE EXCEPTION 'anonymous allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.uid','00000000-0000-0000-0000-000000000099',true);
 PERFORM set_config('test.role','authenticated',true);
 PERFORM set_config('test.app_role','VENDA',true);
 BEGIN PERFORM public.record_fin_credit_card_observation(card,current_date,'test',100); RAISE EXCEPTION 'operator allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.app_role','Administrador',true);
 r:=public.list_fin_credit_card_management();
 IF jsonb_array_length(r)<>1 OR r->0->'observation' IS DISTINCT FROM 'null'::jsonb OR (r->0->'cycles'->0->>'remaining')::numeric<>70 THEN RAISE EXCEPTION 'unknown or ledger mismatch %',r; END IF;
 v:=public.record_fin_credit_card_observation(card,current_date,'test',1300,686.89,452.02,'open',current_date+20,NULL);
 r:=public.list_fin_credit_card_management();
 IF r->0->'observation'->>'id'<>v::text OR (r->0->'observation'->>'available_limit')::numeric<>686.89 OR r->0->'observation'->>'due_date' IS NOT NULL THEN RAISE EXCEPTION 'observation mismatch'; END IF;
 PERFORM public.record_fin_credit_card_observation(card,current_date-1,'old',700,NULL);
 IF public.list_fin_credit_card_management()->0->'observation'->>'id'<>v::text THEN RAISE EXCEPTION 'older observation superseded latest'; END IF;
 BEGIN PERFORM public.record_fin_credit_card_observation(card,current_date,'fraction',100.001); RAISE EXCEPTION 'fraction accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.record_fin_credit_card_observation(card,current_date+1,'future',100); RAISE EXCEPTION 'future accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.record_fin_credit_card_observation('00000000-0000-0000-0000-000000000002',current_date,'bank',100); RAISE EXCEPTION 'bank accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF (SELECT count(*) FROM financial_entries)<>2 OR (SELECT current_balance FROM financial_accounts WHERE id=card)<>-40 OR (SELECT count(*) FROM fin_credit_card_observations)<>2 THEN RAISE EXCEPTION 'ledger changed or partial write'; END IF;
END $test$;
ROLLBACK;
