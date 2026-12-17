-- Synthetic bank data only: opening edit preserves all existing facts.
\ir ../../drizzle/migrations/0101_fin_mc_personal_edit_opening.sql
SAVEPOINT personal_opening_test;
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000005'; acc uuid:=gen_random_uuid(); d date:=current_date-3; rows jsonb; r jsonb; old_entries jsonb; old_movements jsonb;
BEGIN
 PERFORM public.fin_mc_personal_create_account_v1(ctx,acc,'Opening edit fixture','banco',404.07,d-10,'fixture');
 rows:=jsonb_build_array(jsonb_build_object('external_id','ofx:opening-edit-1','type','pagar','description','Synthetic expense','value','991.83','movement_date',d,'due_date',d));
 r:=public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.ofx','ofx',repeat('a',64),rows);
 IF (r->>'balance_after')::numeric<>-587.76 THEN RAISE EXCEPTION 'initial test balance incorrect'; END IF;
 SELECT jsonb_agg(to_jsonb(e) ORDER BY id) INTO old_entries FROM public.financial_entries e WHERE account_id=acc;
 SELECT jsonb_agg(to_jsonb(m) ORDER BY id) INTO old_movements FROM public.financial_movements m WHERE account_id=acc;
 r:=public.fin_mc_personal_edit_opening_v1(ctx,acc,404.07,d-10,970.04,d);
 IF r->>'changed'<>'true' OR (r->>'current_balance')::numeric<>-21.79 THEN RAISE EXCEPTION 'opening not corrected'; END IF;
 r:=public.fin_mc_personal_edit_opening_v1(ctx,acc,404.07,d-10,970.04,d);
 IF r->>'changed'<>'false' THEN RAISE EXCEPTION 'retry not idempotent'; END IF;
 BEGIN PERFORM public.fin_mc_personal_edit_opening_v1(ctx,acc,404.07,d-10,900,d); RAISE EXCEPTION 'stale change accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.fin_mc_personal_edit_opening_v1(ctx,acc,970.04,d,900,d+1); RAISE EXCEPTION 'existing movement excluded'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.fin_mc_personal_edit_opening_v1('10000000-0000-4000-8000-000000000001',acc,970.04,d,900,d); RAISE EXCEPTION 'business context accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM public.financial_entries e WHERE account_id=acc) IS DISTINCT FROM old_entries OR (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.financial_movements m WHERE account_id=acc) IS DISTINCT FROM old_movements THEN RAISE EXCEPTION 'opening edit changed facts'; END IF;
 r:=public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.ofx','ofx',repeat('a',64),rows);
 IF r->>'new_count'<>'0' OR (r->>'balance_after')::numeric<>-21.79 THEN RAISE EXCEPTION 'existing receipt lost'; END IF;
 PERFORM public.fin_mc_personal_edit_opening_v1(ctx,acc,970.04,d,404.07,d-10);
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=acc)<>-587.76 THEN RAISE EXCEPTION 'backdating failed'; END IF;
 PERFORM set_config('fixture.jwt','{"client_id":"90000000-0000-4000-8000-000000000001"}',true);
 BEGIN PERFORM public.fin_mc_personal_edit_opening_v1(ctx,acc,404.07,d-10,970.04,d); RAISE EXCEPTION 'OAuth edit accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('fixture.jwt','{"role":"authenticated"}',true);
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM fin_mc_private.personal_opening_audit)<>2 THEN RAISE EXCEPTION 'audit missing or duplicate'; END IF;
 IF has_function_privilege('anon','public.fin_mc_personal_edit_opening_v1(uuid,uuid,numeric,date,numeric,date)','EXECUTE') THEN RAISE EXCEPTION 'anon grant'; END IF;
END $$;
ROLLBACK TO SAVEPOINT personal_opening_test;
RELEASE SAVEPOINT personal_opening_test;
\echo PASS FIN-PD E01.5 opening edit, exact balance, audit, idempotence and preserved receipts
