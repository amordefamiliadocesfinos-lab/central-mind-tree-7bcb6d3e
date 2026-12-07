\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,type text NOT NULL, initial_balance numeric NOT NULL,current_balance numeric NOT NULL,updated_at timestamptz);
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY,type text NOT NULL,value numeric NOT NULL,value_paid numeric NOT NULL DEFAULT 0,payment_date date);
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY,entry_id uuid NOT NULL REFERENCES public.financial_entries,account_id uuid NOT NULL REFERENCES public.financial_accounts,value numeric NOT NULL,movement_date date NOT NULL);
CREATE FUNCTION public.fixture_paid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE public.financial_entries SET value_paid=coalesce((SELECT sum(value) FROM public.financial_movements WHERE entry_id=CASE WHEN TG_OP='DELETE' THEN OLD.entry_id ELSE NEW.entry_id END),0) WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.entry_id ELSE NEW.entry_id END;
 RETURN NEW;
END $$;
\ir ../../drizzle/migrations/0036_fin_op02_historical_opening_balance.sql
CREATE TRIGGER update_balance_on_movement AFTER INSERT OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.update_account_balance();
CREATE TRIGGER update_value_paid_on_movement AFTER INSERT OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.fixture_paid();
DO $test$
DECLARE b uuid:='00000000-0000-0000-0000-000000000001'; legacy uuid:='00000000-0000-0000-0000-000000000002'; card uuid:='00000000-0000-0000-0000-000000000003'; e uuid:='00000000-0000-0000-0000-000000000011'; m uuid:='00000000-0000-0000-0000-000000000021';
BEGIN
 INSERT INTO public.financial_accounts(id,type,initial_balance,current_balance,balance_opening_date) VALUES(b,'banco',109.11,109.11,'2026-12-03'),(legacy,'banco',100,100,NULL),(card,'cartao',0,0,NULL);
 INSERT INTO public.financial_entries(id,type,value) VALUES(e,'pagar',337.53);
 INSERT INTO public.financial_movements VALUES(m,e,b,337.53,'2026-11-12');
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>109.11 OR (SELECT value_paid FROM public.financial_entries WHERE id=e)<>337.53 THEN RAISE EXCEPTION 'Historical invoice settlement incorrect'; END IF;
 DELETE FROM public.financial_movements WHERE id=m;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>109.11 OR (SELECT value_paid FROM public.financial_entries WHERE id=e)<>0 THEN RAISE EXCEPTION 'Historical deletion incorrect'; END IF;
 INSERT INTO public.financial_movements VALUES(m,e,b,337.53,'2026-12-03');
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>-228.42 THEN RAISE EXCEPTION 'Opening boundary payment skipped'; END IF;
 DELETE FROM public.financial_movements WHERE id=m;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>109.11 THEN RAISE EXCEPTION 'Current movement reversal incorrect'; END IF;
 INSERT INTO public.financial_movements VALUES(m,e,legacy,337.53,'2026-11-12');
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=legacy)<>-237.53 THEN RAISE EXCEPTION 'Legacy behavior changed'; END IF;
 BEGIN UPDATE public.financial_accounts SET balance_opening_date='2026-12-03' WHERE id=card; RAISE EXCEPTION 'Card cutoff incorrectly accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
END $test$;
ROLLBACK;
