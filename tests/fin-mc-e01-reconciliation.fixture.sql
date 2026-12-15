-- Included after new-facts tests in the disposable transaction.
ALTER TABLE public.financial_entries ADD COLUMN value_supplier_credit numeric NOT NULL DEFAULT 0,
 ADD COLUMN value_historical_settlement numeric NOT NULL DEFAULT 0,
 ADD COLUMN order_id uuid, ADD COLUMN purchase_order_id uuid, ADD COLUMN external_freight_purchase_order_id uuid;
CREATE TABLE public.production_closing_financial_entries(financial_entry_id uuid);
CREATE TABLE public.financial_order_links(financial_entry_id uuid);
CREATE TABLE public.production_salary_card_allocations(source_entry_id uuid,target_entry_id uuid,reversed_at timestamptz);
CREATE TABLE public.fin_bank_statement_evidence_groups(account_id uuid,bank_rows jsonb);
CREATE TABLE public.fin_bank_statement_evidence_movements(movement_id uuid);
\ir ../docs/architecture/proposals/FIN_MC_E01_RECONCILIATION_NAO_APLICAR.sql
-- Existing, independently recorded family obligations.
INSERT INTO public.financial_entries(id,context_id,type,description,value,value_paid,due_date,account_id,lifecycle_status,is_conciliated)
VALUES ('50000000-0000-4000-8000-000000000101','10000000-0000-4000-8000-000000000002','pagar','Conta fictícia',45,0,'2025-12-20','30000000-0000-4000-8000-000000000002','active',false),
 ('50000000-0000-4000-8000-000000000102','10000000-0000-4000-8000-000000000002','pagar','Já baixada fictícia',9,0,'2025-12-21','30000000-0000-4000-8000-000000000002','active',false);
INSERT INTO public.financial_movements(id,context_id,entry_id,account_id,value,movement_date)
VALUES ('60000000-0000-4000-8000-000000000101','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000102','30000000-0000-4000-8000-000000000002',9,'2025-12-21');
UPDATE public.financial_entries SET payment_date='2025-12-21' WHERE id='50000000-0000-4000-8000-000000000102';
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000002',true);
DO $$
DECLARE res jsonb; replay jsonb; ctx uuid:='10000000-0000-4000-8000-000000000002'; acc uuid:='30000000-0000-4000-8000-000000000002'; target uuid:='50000000-0000-4000-8000-000000000101'; movement uuid:='60000000-0000-4000-8000-000000000101';
BEGIN
 res:=public.fin_mc_reconcile_bank_fact_v1(ctx,acc,'entry',target,'bank.ofx','ofx',repeat('e',64),'partial-1','pagar','Baixa parcial',15,'2025-12-20');
 IF (res->>'balance_after')::numeric<>283.66 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=target AND value_paid=15 AND payment_date IS NULL AND NOT is_conciliated) THEN RAISE EXCEPTION 'partial settlement failed'; END IF;
 res:=public.fin_mc_reconcile_bank_fact_v1(ctx,acc,'entry',target,'bank.ofx','ofx',repeat('e',64),'partial-2','pagar','Baixa final',30,'2025-12-22');
 IF (res->>'balance_after')::numeric<>253.66 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=target AND value_paid=45 AND payment_date='2025-12-22' AND is_conciliated) THEN RAISE EXCEPTION 'full settlement failed'; END IF;
 replay:=public.fin_mc_reconcile_bank_fact_v1(ctx,acc,'entry',target,'bank.csv','csv',repeat('f',64),'partial-2','pagar','Baixa final',30,'2025-12-22');
 IF replay->>'replayed'<>'true' OR (replay->>'balance_after')::numeric<>253.66 OR res->>'movement_id' IS DISTINCT FROM replay->>'movement_id' THEN RAISE EXCEPTION 'replay changed settlement'; END IF;
 res:=public.fin_mc_reconcile_bank_fact_v1(ctx,acc,'movement',movement,'bank.ofx','ofx',repeat('e',64),'existing-1','pagar','Evidência da baixa',9,'2025-12-21');
 IF res->>'movement_id'<>movement::text OR (res->>'balance_after')::numeric<>253.66 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id='50000000-0000-4000-8000-000000000102' AND value_paid=9 AND is_conciliated) THEN RAISE EXCEPTION 'existing movement changed cash'; END IF;
 BEGIN
  PERFORM public.fin_mc_reconcile_bank_fact_v1(ctx,acc,'entry','50000000-0000-4000-8000-000000000001','bank.ofx','ofx',repeat('e',64),'cross','pagar','Cross',1,'2025-12-22');
  RAISE EXCEPTION 'cross context accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_reconcile_bank_fact_v1(ctx,acc,'entry',target,'bank.ofx','ofx',repeat('e',64),'partial-2','pagar','Baixa final',31,'2025-12-22');
  RAISE EXCEPTION 'changed replay accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,acc,'bank','bank.ofx','ofx',repeat('e',64),'[{"external_id":"partial-2","type":"pagar","description":"Baixa final","value":30,"movement_date":"2025-12-22","due_date":"2025-12-22"}]');
  RAISE EXCEPTION 'reconciled fact reimported as new'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT count(*) FROM public.financial_entries)<>8 OR (SELECT count(*) FROM public.financial_movements)<>7 THEN RAISE EXCEPTION 'unexpected duplicate entries or movements'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.financial_entries)<>11 OR (SELECT count(*) FROM public.financial_movements)<>8 OR (SELECT sum(current_balance) FROM public.financial_accounts)<>353.66 OR (SELECT count(*) FROM fin_mc_private.import_fact_receipts)<>7 THEN RAISE EXCEPTION 'final reconciliation totals mismatch'; END IF;
END $$;
