-- FIN-PD E01.4: real migration on synthetic personal bank account.
\ir ../../drizzle/migrations/0097_fin_mc_ofx_same_day_identity.sql
SAVEPOINT ofx_same_day_test;
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000005'; acc uuid:=gen_random_uuid(); d date:=current_date-1;
 base jsonb; second jsonb; third jsonb; rows jsonb; res jsonb; before_receipt jsonb; cnt integer;
BEGIN
 PERFORM public.fin_mc_personal_create_account_v1(ctx,acc,'Same day OFX fixture','banco',100,current_date-5,'fixture');
 base:=jsonb_build_object('external_id','ofx:fixture-a','type','pagar','description','Same merchant','value','10.00','movement_date',d,'due_date',d);
 second:=base||jsonb_build_object('external_id','ofx:fixture-b');
 third:=base||jsonb_build_object('external_id','ofx:fixture-c');
 rows:=jsonb_build_array(base,second);
 res:=public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.ofx','ofx',repeat('a',64),rows);
 IF res->>'new_count'<>'2' OR (res->>'balance_after')::numeric<>80 THEN RAISE EXCEPTION 'distinct same-day batch blocked or wrong balance'; END IF;
 before_receipt:=res->'rows';
 res:=public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.ofx','ofx',repeat('a',64),jsonb_build_array(third));
 IF res->>'new_count'<>'1' OR (res->>'balance_after')::numeric<>70 THEN RAISE EXCEPTION 'same-document continuation failed'; END IF;
 res:=public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.ofx','ofx',repeat('a',64),rows||jsonb_build_array(third));
 IF res->>'new_count'<>'0' OR (res->>'balance_after')::numeric<>70 THEN RAISE EXCEPTION 'replay duplicated money'; END IF;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.ofx','ofx',repeat('a',64),jsonb_build_array(base,base));
  RAISE EXCEPTION 'repeated FITID accepted in batch';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.ofx','ofx',repeat('a',64),jsonb_build_array(base||jsonb_build_object('value','11.00')));
  RAISE EXCEPTION 'changed FITID accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,acc,'bank','different.ofx','ofx',repeat('b',64),jsonb_build_array(base||jsonb_build_object('external_id','ofx:fixture-d')));
  RAISE EXCEPTION 'same-day different document accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.csv','csv',repeat('a',64),jsonb_build_array(base||jsonb_build_object('external_id','csv-new')));
  RAISE EXCEPTION 'cross-format match accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.ofx','ofx',repeat('a',64),jsonb_build_array(base||jsonb_build_object('external_id','not-native')));
  RAISE EXCEPTION 'non-native ID accepted for same-day match';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.csv','csv',repeat('c',64),jsonb_build_array(base||jsonb_build_object('external_id','csv-a','value','4.00'),base||jsonb_build_object('external_id','csv-b','value','4.00')));
  RAISE EXCEPTION 'ambiguous CSV batch accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.pdf','pdf',repeat('c',64),jsonb_build_array(base||jsonb_build_object('external_id','pdf:'||repeat('1',64),'value','4.00'),base||jsonb_build_object('external_id','pdf:'||repeat('2',64),'value','4.00')));
  RAISE EXCEPTION 'ambiguous PDF batch accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM public.fin_mc_record_manual_obligation_v1(ctx,gen_random_uuid(),'pagar','Existing manual obligation',17,d,acc,NULL);
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,acc,'bank','fixture.ofx','ofx',repeat('a',64),jsonb_build_array(base||jsonb_build_object('external_id','ofx:manual-match','value','17.00')));
  RAISE EXCEPTION 'manual obligation duplicated';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 SELECT count(*) INTO cnt FROM public.financial_movements WHERE account_id=acc;
 IF cnt<>3 OR (SELECT current_balance FROM public.financial_accounts WHERE id=acc)<>70 THEN RAISE EXCEPTION 'ledger changed after rejected imports'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF has_function_privilege('anon','fin_mc_private.distinct_same_statement_ofx_entry(uuid,uuid,uuid,text,text,date,text)','EXECUTE') OR has_function_privilege('authenticated','fin_mc_private.distinct_same_statement_ofx_entry(uuid,uuid,uuid,text,text,date,text)','EXECUTE') THEN RAISE EXCEPTION 'private helper unexpectedly exposed'; END IF;
END $$;
ROLLBACK TO SAVEPOINT ofx_same_day_test;
RELEASE SAVEPOINT ofx_same_day_test;
\echo PASS FIN-PD E01.4 native OFX same-statement identity, replay, conflicts, balances and preserved safeguards
