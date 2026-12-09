-- Disposable Postgres only. No real IDs, no production writes.
\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY, type text NOT NULL, lifecycle_status text NOT NULL,
 purchase_order_id uuid, value numeric NOT NULL, value_paid numeric NOT NULL, is_conciliated boolean NOT NULL);
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,current_balance numeric NOT NULL);
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY,entry_id uuid NOT NULL REFERENCES public.financial_entries(id),
 account_id uuid NOT NULL REFERENCES public.financial_accounts(id),value numeric NOT NULL CHECK(value>0));
CREATE TABLE public.p2_four_sealed_events(id uuid PRIMARY KEY, operation text NOT NULL,reference_type text NOT NULL,
 reference_id uuid,units integer NOT NULL,previous_balance integer NOT NULL,new_balance integer NOT NULL,
 physical_evidence_reference text);
\ir ../../docs/architecture/proposals/FIN01_SUPPLIER_CREDIT_CANDIDATE_NAO_APLICAR.sql
INSERT INTO public.financial_entries VALUES
 ('00000000-0000-0000-0000-000000000001','pagar','active','00000000-0000-0000-0000-000000000010',1471.60,962.20,true),
 ('00000000-0000-0000-0000-000000000002','pagar','active','00000000-0000-0000-0000-000000000020',100,0,false);
INSERT INTO public.financial_accounts VALUES('00000000-0000-0000-0000-000000000030',5000);
INSERT INTO public.financial_movements VALUES('00000000-0000-0000-0000-000000000040','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000030',962.20);
INSERT INTO public.p2_four_sealed_events VALUES
 ('00000000-0000-0000-0000-000000000050','dispatch','supplier_return','00000000-0000-0000-0000-000000000010',6,24,18,'confirmed 6 units x 84.90'),
 ('00000000-0000-0000-0000-000000000051','dispatch','supplier_return','00000000-0000-0000-0000-000000000010',1,18,17,'separate return'),
 ('00000000-0000-0000-0000-000000000052','dispatch','sale','00000000-0000-0000-0000-000000000020',1,10,9,'not a return');
DO $test$
DECLARE e uuid:='00000000-0000-0000-0000-000000000001'; ev uuid:='00000000-0000-0000-0000-000000000050';
 r fin_settlement_private.supplier_credit_comparison%ROWTYPE; baseline jsonb; after_state jsonb;
BEGIN
 SELECT jsonb_build_object('entries',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_entries x),
 'movements',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_movements x),
 'accounts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_accounts x),
 'returns',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.p2_four_sealed_events x)) INTO baseline;
 IF fin_settlement_private.record_supplier_credit(ev,e,509.40,'2026-12-08','confirmed offset','fixture actor')<>ev THEN RAISE EXCEPTION 'wrong id'; END IF;
 SELECT * INTO STRICT r FROM fin_settlement_private.supplier_credit_comparison WHERE entry_id=e;
 IF ROW(r.original_value,r.cash_paid,r.credited_principal,r.remaining_principal) IS DISTINCT FROM ROW(1471.60::numeric,962.20::numeric,509.40::numeric,0::numeric) THEN RAISE EXCEPTION 'Ivoti amounts mismatch'; END IF;
 PERFORM fin_settlement_private.record_supplier_credit(ev,e,509.40,'2026-12-08','confirmed offset','fixture actor');
 IF (SELECT count(*) FROM fin_settlement_private.supplier_credits)<>1 THEN RAISE EXCEPTION 'replay duplicated'; END IF;
 BEGIN
  PERFORM fin_settlement_private.record_supplier_credit(ev,e,500,'2026-12-08','confirmed offset','fixture actor');
  RAISE EXCEPTION 'unexpected success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'credit event already allocated' THEN RAISE; END IF; END;
 BEGIN
  PERFORM fin_settlement_private.record_supplier_credit('00000000-0000-0000-0000-000000000051',e,1,'2026-12-08','second credit','fixture actor');
  RAISE EXCEPTION 'unexpected success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'credit exceeds remaining principal' THEN RAISE; END IF; END;
 BEGIN
  PERFORM fin_settlement_private.record_supplier_credit('00000000-0000-0000-0000-000000000052','00000000-0000-0000-0000-000000000002',1,'2026-12-08','not return','fixture actor');
  RAISE EXCEPTION 'unexpected success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'incompatible return or obligation' THEN RAISE; END IF; END;
 SELECT jsonb_build_object('entries',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_entries x),
 'movements',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_movements x),
 'accounts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.financial_accounts x),
 'returns',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.p2_four_sealed_events x)) INTO after_state;
 IF baseline IS DISTINCT FROM after_state THEN RAISE EXCEPTION 'cash, obligation or physical history changed'; END IF;
 RAISE NOTICE 'PASS FIN-01.1: principal 1471.60, cash 962.20, supplier credit 509.40, remaining 0; replay, conflict, overpayment and wrong event rejected; legacy and physical records unchanged';
END $test$;
ROLLBACK;
