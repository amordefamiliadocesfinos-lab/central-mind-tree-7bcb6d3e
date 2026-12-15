\set ON_ERROR_STOP on
-- Reuse D1 schema and writer fixture; legacy values must remain untouched.
\ir ../../docs/architecture/proposals/FIN_D1_RECTIFICATION_WRITER_NAO_APLICAR.sql
DO $$
DECLARE mid uuid; k uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); entryid uuid:='00000000-0000-0000-0000-000000000002'; r record; delta numeric; aid uuid:='00000000-0000-0000-0000-000000000004';
BEGIN
 SELECT id INTO STRICT mid FROM public.financial_movements WHERE entry_id=entryid;
 delta:=fin_settlement_private.record_rectification(k,mid,90,95,'2026-11-27',actor,'fixture','synthetic-evidence');
 IF delta<>5 THEN RAISE EXCEPTION 'delta mismatch'; END IF;
 delta:=fin_settlement_private.record_rectification(k,mid,90,95,'2026-11-27',actor,'fixture','synthetic-evidence');
 IF delta<>5 OR (SELECT count(*) FROM fin_settlement_private.rectifications WHERE movement_id=mid)<>1 THEN RAISE EXCEPTION 'replay mismatch'; END IF;
 BEGIN PERFORM fin_settlement_private.record_rectification(k,mid,90,96,'2026-11-27',actor,'fixture','synthetic-evidence'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'request collision' THEN RAISE; END IF; END;
 BEGIN PERFORM fin_settlement_private.record_rectification(gen_random_uuid(),mid,90,96,'2026-11-27',actor,'fixture','synthetic-evidence'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'stale effective value' THEN RAISE; END IF; END;
 BEGIN PERFORM fin_settlement_private.record_rectification(gen_random_uuid(),mid,95,96,'2026-11-28',actor,'fixture','synthetic-evidence'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'unsupported date or account' THEN RAISE; END IF; END;
 BEGIN PERFORM fin_settlement_private.record_rectification(gen_random_uuid(),mid,95,96.001,'2026-11-27',actor,'fixture','synthetic-evidence'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid payload' THEN RAISE; END IF; END;
 BEGIN PERFORM fin_settlement_private.record_rectification(gen_random_uuid(),mid,95,96,'2026-11-27',actor,'fixture',''); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid payload' THEN RAISE; END IF; END;
 BEGIN PERFORM fin_settlement_private.record_rectification((SELECT request_id FROM fin_settlement_private.settlements WHERE movement_id=mid),mid,95,96,'2026-11-27',actor,'fixture','synthetic-evidence'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'request collision' THEN RAISE; END IF; END;
 delta:=fin_settlement_private.record_rectification(gen_random_uuid(),mid,95,92,'2026-11-27',actor,'fixture','synthetic-evidence-2');
 IF delta<>-3 THEN RAISE EXCEPTION 'negative delta mismatch'; END IF;
 SELECT * INTO STRICT r FROM fin_settlement_private.obligation_comparison WHERE entry_id=entryid;
 IF r.legacy_paid<>90 OR r.explicit_principal<>100 OR r.explicit_remaining_principal<>100 OR r.effective_cash<>92 OR (SELECT value FROM public.financial_movements WHERE id=mid)<>90 OR (SELECT current_balance FROM public.financial_accounts WHERE id=aid)<>280 THEN RAISE EXCEPTION 'shadow readback mismatch'; END IF;
 UPDATE public.financial_entries SET is_conciliated=true WHERE id=entryid;
 BEGIN PERFORM fin_settlement_private.record_rectification(gen_random_uuid(),mid,92,93,'2026-11-27',actor,'fixture','synthetic-evidence'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected obligation' THEN RAISE; END IF; END;
 UPDATE public.financial_entries SET is_conciliated=false WHERE id=entryid;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) x(role_name) WHERE has_function_privilege(role_name,'fin_settlement_private.record_rectification(uuid,uuid,numeric,numeric,date,uuid,text,text)','EXECUTE')) THEN RAISE EXCEPTION 'execute leak'; END IF;
 RAISE NOTICE 'PASS rectification shadow: chained deltas, replay, collision, stale, date, precision, evidence, protected obligation, ACL, legacy unchanged';
END $$;

-- E3.9 reversal shadow; fixture changes rolled back before the existing shared tests.
\ir ../../docs/architecture/proposals/FIN_D1_REVERSAL_WRITER_NAO_APLICAR.sql
BEGIN;
ALTER TABLE fin_settlement_private.settlements DISABLE TRIGGER fixture_fail;
DO $test_reversal$
DECLARE e uuid:=gen_random_uuid(); a uuid:='00000000-0000-0000-0000-000000000004'; actor uuid:=gen_random_uuid(); mid uuid; k uuid:=gen_random_uuid(); refund uuid:=gen_random_uuid(); d date:='2026-12-02'; balance numeric; ne bigint; nm bigint; r record;
BEGIN
 INSERT INTO public.financial_entries(id,value,type) VALUES(e,100,'receber');
 mid:=fin_settlement_private.record_settlement(gen_random_uuid(),e,a,100,0,0,0,0,0,d,actor,'fixture');
 SELECT current_balance INTO balance FROM public.financial_accounts WHERE id=a;
 SELECT count(*) INTO ne FROM public.financial_entries; SELECT count(*) INTO nm FROM public.financial_movements;
 IF fin_settlement_private.record_reversal(k,mid,'settlement_reversal',30.12,d+1,actor,'fixture','evidence',true) IS DISTINCT FROM k THEN RAISE EXCEPTION 'reversal result mismatch'; END IF;
 IF fin_settlement_private.record_reversal(k,mid,'settlement_reversal',30.12,d+1,actor,'fixture','evidence',true) IS DISTINCT FROM k THEN RAISE EXCEPTION 'reversal replay mismatch'; END IF;
 PERFORM fin_settlement_private.record_reversal(refund,mid,'commercial_refund',20,d+2,actor,'fixture refund','evidence',true);
 SELECT * INTO STRICT r FROM fin_settlement_private.reversal_obligation_comparison WHERE entry_id=e;
 IF r.remaining_after_reversal<>30.12 OR r.reopened_principal<>30.12 OR r.legacy_paid<>100 THEN RAISE EXCEPTION 'principal readback mismatch'; END IF;
 IF (SELECT sum(signed_cash_delta) FROM fin_settlement_private.reversal_cash_period WHERE account_id=a)<>-50.12 OR (SELECT count(*) FROM fin_settlement_private.reversals WHERE movement_id=mid)<>2 THEN RAISE EXCEPTION 'cash readback mismatch'; END IF;
 BEGIN PERFORM fin_settlement_private.record_reversal(k,mid,'settlement_reversal',30.13,d+1,actor,'fixture','evidence',true);RAISE EXCEPTION 'unexpected replay';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'request collision' THEN RAISE;END IF;END;
 BEGIN PERFORM fin_settlement_private.record_reversal(gen_random_uuid(),mid,'commercial_refund',49.89,d+2,actor,'fixture','evidence',true);RAISE EXCEPTION 'unexpected excess';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'reversal exceeds original cash' THEN RAISE;END IF;END;
 BEGIN PERFORM fin_settlement_private.record_reversal(gen_random_uuid(),mid,'commercial_refund',1.001,d+2,actor,'fixture','evidence',true);RAISE EXCEPTION 'unexpected precision';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid reversal payload' THEN RAISE;END IF;END;
 BEGIN PERFORM fin_settlement_private.record_reversal(gen_random_uuid(),mid,'commercial_refund',1,d+2,actor,'fixture','evidence',false);RAISE EXCEPTION 'unexpected scope';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid reversal payload' THEN RAISE;END IF;END;
 BEGIN PERFORM fin_settlement_private.record_rectification(gen_random_uuid(),mid,100,99,d,actor,'fixture','evidence');RAISE EXCEPTION 'unexpected correction';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'reversed movement requires coordinated review' THEN RAISE;END IF;END;
 IF (SELECT count(*) FROM public.financial_entries)<>ne OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT current_balance FROM public.financial_accounts WHERE id=a) IS DISTINCT FROM balance OR (SELECT value FROM public.financial_movements WHERE id=mid)<>100 THEN RAISE EXCEPTION 'legacy changed'; END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) x(role_name) WHERE has_function_privilege(role_name,'fin_settlement_private.record_reversal(uuid,uuid,text,numeric,date,uuid,text,text,boolean)','EXECUTE') OR has_table_privilege(role_name,'fin_settlement_private.reversals','SELECT,INSERT,UPDATE,DELETE')) THEN RAISE EXCEPTION 'reversal ACL leak';END IF;
 RAISE NOTICE 'PASS E3.9 reversal shadow: exact partial, commercial refund, shared cap, idempotence, correction fence, no legacy effects and ACL';
END $test_reversal$;
ROLLBACK;
