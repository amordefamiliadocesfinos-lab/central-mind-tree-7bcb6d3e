\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY, type text NOT NULL, is_active boolean NOT NULL);
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY, account_id uuid REFERENCES public.financial_accounts, order_id uuid, type text, notes text, value numeric);
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY, entry_id uuid REFERENCES public.financial_entries, account_id uuid REFERENCES public.financial_accounts, value numeric);
INSERT INTO public.financial_accounts VALUES ('00000000-0000-0000-0000-000000000001','banco',true),('00000000-0000-0000-0000-000000000002','caixa',true),('00000000-0000-0000-0000-000000000003','cartao',true),('00000000-0000-0000-0000-000000000004','banco',false);
INSERT INTO public.financial_entries VALUES ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000099','receber',null,100);
INSERT INTO public.financial_movements VALUES ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000003',100);
\ir ../../drizzle/migrations/0032_fin_commercial_cash_account_guard.sql
DO $test$
DECLARE b uuid := '00000000-0000-0000-0000-000000000001'; c uuid := '00000000-0000-0000-0000-000000000003'; x uuid := '00000000-0000-0000-0000-000000000002'; inactive uuid := '00000000-0000-0000-0000-000000000004'; o uuid := '00000000-0000-0000-0000-000000000099'; e uuid := '00000000-0000-0000-0000-000000000012'; a uuid;
BEGIN
 IF (SELECT count(*) FROM public.financial_movements WHERE account_id=c)<>1 THEN RAISE EXCEPTION 'historical movement not preserved'; END IF;
 FOREACH a IN ARRAY ARRAY[c,inactive] LOOP
 BEGIN
 INSERT INTO public.financial_entries VALUES (e,a,o,'receber',null,100);
 RAISE EXCEPTION 'invalid destination accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 END LOOP;
 INSERT INTO public.financial_entries VALUES(e,b,o,'receber',null,100);
 BEGIN
 INSERT INTO public.financial_movements VALUES ('00000000-0000-0000-0000-000000000022',e,c,100);
 RAISE EXCEPTION 'card receipt accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO public.financial_movements VALUES ('00000000-0000-0000-0000-000000000022',e,b,100);
 BEGIN
 UPDATE public.financial_movements SET account_id=c WHERE entry_id=e;
 RAISE EXCEPTION 'card movement update accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO public.financial_entries VALUES ('00000000-0000-0000-0000-000000000013',null,o,'receber',null,100);
 INSERT INTO public.financial_entries VALUES ('00000000-0000-0000-0000-000000000014',x,o,'pagar','FIN-F17:order-logistics',30);
 BEGIN
 INSERT INTO public.financial_entries VALUES ('00000000-0000-0000-0000-000000000015',c,o,'pagar','FIN-F17:order-logistics',30);
 RAISE EXCEPTION 'card logistics cash payment accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO public.financial_entries VALUES ('00000000-0000-0000-0000-000000000016',c,null,'pagar','ordinary card purchase',30);
END $test$;
ROLLBACK;
