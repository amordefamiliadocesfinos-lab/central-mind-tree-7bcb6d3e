\set ON_ERROR_STOP on
\ir ../../docs/architecture/proposals/FIN_D1_ACCOUNT_PROJECTION_NAO_APLICAR.sql
DO $$
DECLARE a uuid:='00000000-0000-0000-0000-000000000004'; r record;
BEGIN
 SELECT * INTO STRICT r FROM fin_settlement_private.account_comparison WHERE account_id=a;
 -- Prior fixture: legacy 280; older synthetic receipt revision +5, new chained receipt +2.
 IF r.legacy_balance<>280 OR r.signed_delta<>7 OR r.projected_balance<>287 OR r.invalid_count<>0 THEN RAISE EXCEPTION 'account projection mismatch: %',row_to_json(r); END IF;
 SELECT * INTO STRICT r FROM fin_settlement_private.cash_period_comparison WHERE account_id=a AND movement_date='2026-11-27' AND direction='receber';
 IF r.legacy_cash<>90 OR r.effective_cash<>92 OR r.cash_delta<>2 OR r.movement_count<>1 OR r.unmapped_principal_count<>0 OR r.invalid_count<>0 THEN RAISE EXCEPTION 'period projection mismatch'; END IF;
 -- Preserve an independent balance adjustment rather than reconstructing balance from movements.
 UPDATE public.financial_accounts SET current_balance=current_balance+11 WHERE id=a;
 IF (SELECT projected_balance FROM fin_settlement_private.account_comparison WHERE account_id=a)<>298 THEN RAISE EXCEPTION 'baseline adjustment lost'; END IF;
 UPDATE public.financial_accounts SET current_balance=current_balance-11 WHERE id=a;
 -- Payable sign tested with a synthetic direction change inside a rolled-back subtransaction.
 BEGIN
 UPDATE public.financial_entries SET type='pagar' WHERE id='00000000-0000-0000-0000-000000000002';
 IF (SELECT signed_delta FROM fin_settlement_private.account_comparison WHERE account_id=a)<>3 THEN RAISE EXCEPTION 'payable sign mismatch'; END IF;
 RAISE EXCEPTION 'fixture rollback';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'fixture rollback' THEN RAISE; END IF; END;
 BEGIN
 UPDATE public.financial_entries SET lifecycle_status='cancelled' WHERE id='00000000-0000-0000-0000-000000000002';
 IF (SELECT projected_balance FROM fin_settlement_private.account_comparison WHERE account_id=a) IS NOT NULL THEN RAISE EXCEPTION 'invalid revision not blocked'; END IF;
 RAISE EXCEPTION 'fixture rollback';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'fixture rollback' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) x(role_name) WHERE has_table_privilege(role_name,'fin_settlement_private.account_comparison','SELECT') OR has_table_privilege(role_name,'fin_settlement_private.cash_period_comparison','SELECT')) THEN RAISE EXCEPTION 'projection ACL leak'; END IF;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=a)<>280 THEN RAISE EXCEPTION 'legacy balance changed'; END IF;
 RAISE NOTICE 'PASS shadow account, signed deltas, period cash, baseline adjustment, invalid revision, ACL and legacy preservation';
END $$;

-- Integrated shadow projections, independent test fixture rolled back afterward.
\ir ../../docs/architecture/proposals/FIN_D1_REVERSAL_PROJECTION_NAO_APLICAR.sql
BEGIN;
ALTER TABLE fin_settlement_private.settlements DISABLE TRIGGER fixture_fail;
DO $projection$
DECLARE aid uuid:='00000000-0000-0000-0000-000000000004'; e uuid:=gen_random_uuid(); mid uuid; actor uuid:=gen_random_uuid(); d date:='2026-12-01'; r record; baseline numeric;
BEGIN
 INSERT INTO public.financial_entries(id,value,type) VALUES(e,100,'receber');
 mid:=fin_settlement_private.record_settlement(gen_random_uuid(),e,aid,100,0,0,0,0,0,d,actor,'fixture');
 SELECT current_balance INTO baseline FROM public.financial_accounts WHERE id=aid;
 PERFORM fin_settlement_private.record_reversal(gen_random_uuid(),mid,'settlement_reversal',30,d+1,actor,'fixture','document',true);
 PERFORM fin_settlement_private.record_reversal(gen_random_uuid(),mid,'commercial_refund',20,d+2,actor,'fixture','document',true);
 SELECT * INTO STRICT r FROM fin_settlement_private.reversal_account_comparison WHERE account_id=aid;
 IF r.legacy_balance<>baseline OR r.rectification_delta<>7 OR r.reversal_delta<>-50 OR r.projected_balance<>baseline+7-50 OR r.invalid_count<>0 THEN RAISE EXCEPTION 'combined account mismatch';END IF;
 SELECT * INTO STRICT r FROM fin_settlement_private.reversal_principal_comparison WHERE entry_id=e;
 IF r.verified_remaining_principal<>30 OR r.legacy_paid<>100 THEN RAISE EXCEPTION 'principal mismatch';END IF;
 SELECT * INTO STRICT r FROM fin_settlement_private.reversal_cash_comparison WHERE account_id=aid AND movement_date=d+1 AND direction='pagar';
 IF r.legacy_cash<>0 OR r.reversal_cash<>30 OR r.projected_cash<>30 THEN RAISE EXCEPTION 'cash date mismatch';END IF;
 SELECT * INTO STRICT r FROM fin_settlement_private.reversal_cash_comparison WHERE account_id=aid AND movement_date=d AND direction='receber';
 IF r.legacy_cash<>100 OR r.projected_cash<>100 THEN RAISE EXCEPTION 'original period mutated';END IF;
 UPDATE public.financial_entries SET is_conciliated=true WHERE id=e;
 IF (SELECT projected_balance FROM fin_settlement_private.reversal_account_comparison WHERE account_id=aid) IS NOT NULL OR (SELECT verified_remaining_principal FROM fin_settlement_private.reversal_principal_comparison WHERE entry_id=e) IS NOT NULL OR (SELECT projected_cash FROM fin_settlement_private.reversal_cash_comparison WHERE account_id=aid AND movement_date=d+1 AND direction='pagar') IS NOT NULL THEN RAISE EXCEPTION 'invalid origin not blocked';END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) x(role_name) WHERE has_table_privilege(role_name,'fin_settlement_private.reversal_integrity','SELECT') OR has_table_privilege(role_name,'fin_settlement_private.reversal_account_comparison','SELECT') OR has_table_privilege(role_name,'fin_settlement_private.reversal_principal_comparison','SELECT') OR has_table_privilege(role_name,'fin_settlement_private.reversal_cash_comparison','SELECT')) THEN RAISE EXCEPTION 'combined view ACL leak';END IF;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=aid)<>baseline THEN RAISE EXCEPTION 'legacy balance changed';END IF;
 RAISE NOTICE 'PASS combined projections: baseline + rectification + reversal, separate effective period and principal, invalid origin and ACL';
END $projection$;
ROLLBACK;
