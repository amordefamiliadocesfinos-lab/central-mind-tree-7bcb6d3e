-- Disposable representative fixture only. No productive data.
\ir ../../drizzle/migrations/0091_fin_mc_personal_classification.sql
SAVEPOINT personal_classification_test;
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000005'; bank uuid:='30000000-0000-4000-8000-000000000006';
 cat uuid:=gen_random_uuid(); alt uuid:=gen_random_uuid(); wrong uuid:=gen_random_uuid();
 eid uuid; transfer_entry uuid; result jsonb; before_entry jsonb; before_movements jsonb; balance numeric;
BEGIN
 PERFORM public.fin_mc_personal_create_category_v1(ctx,cat,'Classification income fixture','receber');
 PERFORM public.fin_mc_personal_create_category_v1(ctx,alt,'Classification other fixture','ambos');
 PERFORM public.fin_mc_personal_create_category_v1(ctx,wrong,'Classification expense fixture','pagar');
 SELECT id INTO STRICT eid FROM public.financial_entries WHERE context_id=ctx AND description='Managed deposit';
 SELECT to_jsonb(e)-'category_id'-'updated_at' INTO before_entry FROM public.financial_entries e WHERE id=eid;
 SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.id),'[]') INTO before_movements FROM public.financial_movements m WHERE entry_id=eid;
 SELECT current_balance INTO balance FROM public.financial_accounts WHERE id=bank;
 result:=public.fin_mc_personal_classify_entry_v1(ctx,eid,NULL,cat);
 IF result->>'changed'<>'true' OR (SELECT category_id FROM public.financial_entries WHERE id=eid) IS DISTINCT FROM cat THEN RAISE EXCEPTION 'classification not persisted'; END IF;
 result:=public.fin_mc_personal_classify_entry_v1(ctx,eid,NULL,cat);
 IF result->>'changed'<>'false' THEN RAISE EXCEPTION 'classification replay not idempotent'; END IF;
 BEGIN PERFORM public.fin_mc_personal_classify_entry_v1(ctx,eid,NULL,alt); RAISE EXCEPTION 'stale category accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.fin_mc_personal_classify_entry_v1(ctx,eid,cat,wrong); RAISE EXCEPTION 'wrong direction accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fin_mc_personal_classify_entry_v1(ctx,eid,cat,'40000000-0000-4000-8000-000000000001'); RAISE EXCEPTION 'foreign category accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fin_mc_personal_classify_entry_v1('10000000-0000-4000-8000-000000000001',eid,cat,NULL); RAISE EXCEPTION 'business scope accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.fin_mc_personal_classify_entry_v1(ctx,eid,cat,alt);
 IF (SELECT to_jsonb(e)-'category_id'-'updated_at' FROM public.financial_entries e WHERE id=eid) IS DISTINCT FROM before_entry
 OR (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.id),'[]') FROM public.financial_movements m WHERE entry_id=eid) IS DISTINCT FROM before_movements
 OR (SELECT current_balance FROM public.financial_accounts WHERE id=bank) IS DISTINCT FROM balance THEN RAISE EXCEPTION 'classification changed financial facts'; END IF;
 PERFORM public.fin_mc_personal_classify_entry_v1(ctx,eid,alt,NULL);
 PERFORM set_config('fixture.uid','20000000-0000-4000-8000-000000000001',true);
 BEGIN PERFORM public.fin_mc_personal_classify_entry_v1(ctx,eid,NULL,cat); RAISE EXCEPTION 'revoked admin accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('fixture.uid','20000000-0000-4000-8000-000000000003',true);
 PERFORM public.fin_mc_admin_grant_v1(ctx,true);
 PERFORM set_config('fixture.uid','20000000-0000-4000-8000-000000000001',true);
 PERFORM public.fin_mc_personal_classify_entry_v1(ctx,eid,NULL,cat);
 PERFORM set_config('fixture.jwt','{"client_id":"90000000-0000-4000-8000-000000000001"}',true);
 BEGIN PERFORM public.fin_mc_personal_classify_entry_v1(ctx,eid,cat,NULL); RAISE EXCEPTION 'OAuth classification accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('fixture.jwt','{"role":"authenticated"}',true);
END $$;
RESET ROLE;
DO $$ BEGIN
 IF has_function_privilege('anon','public.fin_mc_personal_classify_entry_v1(uuid,uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'anon grant'; END IF;
END $$;
ROLLBACK TO SAVEPOINT personal_classification_test;
RELEASE SAVEPOINT personal_classification_test;
\echo PASS FIN-MC E03.3 category-only classification, scope, replay, stale state and cash preservation
