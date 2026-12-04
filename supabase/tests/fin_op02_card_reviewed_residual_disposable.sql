\set ON_ERROR_STOP on
-- Run only on fin_e3_disposable after G3 authorization fixture.
BEGIN;
\ir ../../docs/architecture/proposals/FIN_OP02_CARD_REVIEWED_RESIDUAL_NAO_APLICAR.sql
DO $test$
DECLARE actor uuid; sess uuid:=gen_random_uuid(); other_sess uuid:=gen_random_uuid(); req uuid; rid uuid:=gen_random_uuid(); stale uuid:=gen_random_uuid(); cat uuid;
 card uuid:='00000000-0000-0000-0000-000000000013'; existing uuid; purchase uuid:=gen_random_uuid(); prior uuid;
 d date:='2028-01-10'; h1 text; h2 text; h3 text; p jsonb; p2 jsonb; snapshot text; res jsonb; ne bigint; nm bigint; balances jsonb;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN(SELECT id FROM auth.users WHERE NOT is_anonymous);
 SELECT id INTO STRICT cat FROM public.financial_categories WHERE name='Fixture expense';
 UPDATE fin_e3_card_private.authorizations SET enabled=false WHERE actor_id=actor AND account_id=card;
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '2 hours'),(other_sess,actor,now()+interval '2 hours');
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,category_id)
 VALUES('pagar','Fixture similar fuel',40,d-1,card,cat);
 INSERT INTO public.financial_entries(type,description,value,due_date,purchase_order_id)
 VALUES('pagar','Fixture purchase installment',528.88,d+7,purchase) RETURNING id INTO existing;
 h1:=fin_e3_card_private.statement_hash(card,d,40,'pagar','Fixture distinct fuel','FITID-NEW');
 h2:=fin_e3_card_private.statement_hash(card,d,528.88,'pagar','Fixture supplier','FITID-LINK');
 h3:=fin_e3_card_private.statement_hash(card,d,17.31,'pagar','Fixture earlier import','FITID-DATE');
 INSERT INTO public.financial_entries(type,description,value,due_date,original_due_date,account_id,category_id,import_hash,import_source,import_external_id)
 VALUES('pagar','Fixture earlier import',17.31,d,d,card,cat,h3,'extrato_cartao',h3) RETURNING id INTO prior;
 p:=jsonb_build_array(
 jsonb_build_object('mode','new','source_date',d,'amount','40.00','description','Fixture distinct fuel','external_id','FITID-NEW','hash',h1,'category_id',cat,'due_date',d+7),
 jsonb_build_object('mode','link','source_date',d,'amount','528.88','description','Fixture supplier','external_id','FITID-LINK','hash',h2,'category_id',cat,'entry_id',existing,'due_date',d+7),
 jsonb_build_object('mode','date','source_date',d,'amount','17.31','description','Fixture earlier import','external_id','FITID-DATE','hash',h3,'category_id',cat,'entry_id',prior,'due_date',d+7));
 SELECT count(*) INTO ne FROM public.financial_entries; SELECT count(*) INTO nm FROM public.financial_movements; SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true);PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 req:=(public.fin_e3_request_card_authorization_v1(card)->>'request_id')::uuid;
 IF public.fin_op02_reviewed_residual_preview_v1(rid) IS NOT NULL THEN RAISE EXCEPTION 'unexpected preview'; END IF;
 BEGIN PERFORM public.fin_op02_apply_reviewed_residual_v1(rid); RAISE EXCEPTION 'unexpected apply'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected residual approval required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 PERFORM fin_e3_card_private.approve_authorization_request(req,actor,card,'fixture owner authorization');
 snapshot:=encode(sha256(convert_to(fin_e3_card_private.residual_snapshot(card,p)::text,'UTF8')),'hex');
 BEGIN PERFORM fin_e3_card_private.prepare_reviewed_residual(rid,req,'fixture.ofx',repeat('a',64),p,repeat('b',64),'fixture exact reviewed decision'); RAISE EXCEPTION 'unexpected stale review'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'reviewed candidate snapshot changed' THEN RAISE; END IF; END;
 PERFORM fin_e3_card_private.prepare_reviewed_residual(rid,req,'fixture.ofx',repeat('a',64),p,snapshot,'fixture exact reviewed decision');
 -- Separate pending review becomes stale when a candidate changes.
 p2:=jsonb_build_array(jsonb_build_object('mode','new','source_date',d,'amount','40.00','description','Fixture stale fuel','external_id','FITID-STALE','hash',fin_e3_card_private.statement_hash(card,d,40,'pagar','Fixture stale fuel','FITID-STALE'),'category_id',cat,'due_date',d+7));
 PERFORM fin_e3_card_private.prepare_reviewed_residual(stale,req,'fixture.ofx',repeat('a',64),p2,encode(sha256(convert_to(fin_e3_card_private.residual_snapshot(card,p2)::text,'UTF8')),'hex'),'fixture other reviewed decision');
 IF (SELECT count(*) FROM public.financial_entries)<>ne THEN RAISE EXCEPTION 'prepare changed ledger'; END IF;
 PERFORM set_config('fin_fixture.session',other_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.fin_op02_reviewed_residual_preview_v1(rid) IS NOT NULL THEN RAISE EXCEPTION 'foreign session preview'; END IF;
 BEGIN PERFORM public.fin_op02_apply_reviewed_residual_v1(rid); RAISE EXCEPTION 'unexpected foreign session apply'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected residual approval required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.fin_op02_reviewed_residual_preview_v1(rid)->>'id' IS DISTINCT FROM rid::text THEN RAISE EXCEPTION 'review preview mismatch'; END IF;
 res:=public.fin_op02_apply_reviewed_residual_v1(rid);
 IF (res->>'new_count')::int<>1 OR jsonb_array_length(res->'rows')<>3 THEN RAISE EXCEPTION 'wrong residual result'; END IF;
 IF (public.fin_op02_apply_reviewed_residual_v1(rid)->>'replayed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'residual replay failed'; END IF;
 res:=public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',jsonb_build_array(
 jsonb_build_object('mode','new','type','pagar','hash',h1,'description','Fixture distinct fuel','external_id','FITID-NEW','movement_date',d,'value','40.00','category_id',cat),
 jsonb_build_object('mode','new','type','pagar','hash',h2,'description','Fixture supplier','external_id','FITID-LINK','movement_date',d,'value','528.88','category_id',cat),
 jsonb_build_object('mode','new','type','pagar','hash',h3,'description','Fixture earlier import','external_id','FITID-DATE','movement_date',d,'value','17.31','category_id',cat)));
 IF (res->>'new_count')::int<>0 THEN RAISE EXCEPTION 'v1 replay after reviewed date/link failed'; END IF;
 BEGIN PERFORM public.fin_op02_apply_reviewed_residual_v1(stale); RAISE EXCEPTION 'unexpected stale apply'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'reviewed candidate snapshot changed' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.financial_entries)<>ne+1 OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'cash invariant failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=existing AND purchase_order_id=purchase AND description='Fixture purchase installment' AND import_hash=h2 AND import_transaction_date=d AND due_date=d+7 AND value_paid=0)
 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=prior AND import_hash=h3 AND import_transaction_date=d AND due_date=d+7)
 THEN RAISE EXCEPTION 'canonical link/date not preserved'; END IF;
 IF has_table_privilege('authenticated','fin_e3_card_private.reviewed_residuals','INSERT,UPDATE,SELECT')
 OR has_function_privilege('authenticated','fin_e3_card_private.prepare_reviewed_residual(uuid,uuid,text,text,jsonb,text,text)','EXECUTE')
 OR has_function_privilege('anon','public.fin_op02_apply_reviewed_residual_v1(uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.fin_op02_apply_reviewed_residual_v1(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'residual ACL leak'; END IF;
 PERFORM set_config('fin_fixture.actor','',true);PERFORM set_config('fin_fixture.session','',true);
 RAISE NOTICE 'PASS reviewed residual: exact snapshot, real session, reviewed new, existing purchase link, date separation, replay, no new cash';
END $test$;


-- Test-only parity with existing production privileges; confirmed by catalog read.
-- This transaction is rolled back. No production ACL changes or access to auth tables.
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT SELECT ON public.financial_categories TO authenticated;
\ir ../../docs/architecture/proposals/FIN_G3_ORDINARY_IMPORT_POLICY_CANDIDATE_NAO_APLICAR.sql
DO $ordinary$
DECLARE actor uuid; sess uuid:=gen_random_uuid(); cat uuid; card uuid:='00000000-0000-0000-0000-000000000013'; bank uuid:='00000000-0000-0000-0000-000000000012'; h text; p jsonb; res jsonb; ne bigint; nm bigint; balances jsonb;
BEGIN
 SELECT auth_user_id INTO actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN(SELECT id FROM auth.users WHERE NOT is_anonymous) ORDER BY auth_user_id LIMIT 1;
 SELECT id INTO STRICT cat FROM public.financial_categories WHERE name='Fixture expense';
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '2 hours');
 UPDATE fin_e3_card_private.authorizations SET enabled=false WHERE actor_id=actor AND account_id=card;
 SELECT count(*) INTO ne FROM public.financial_entries; SELECT count(*) INTO nm FROM public.financial_movements; SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 h:=fin_e3_card_private.statement_hash(card,date '2030-02-14',81.35,'pagar','Fixture ordinary purchase','ORDINARY-1');
 p:=jsonb_build_array(jsonb_build_object('mode','new','type','pagar','hash',h,'description','Fixture ordinary purchase','external_id','ORDINARY-1','movement_date','2030-02-14','value','81.35','category_id',cat));
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true); PERFORM set_config('fin_fixture.actor',actor::text,true); PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 res:=public.fin_e3_card_writer_status_v1(card);
 IF (res->>'ordinary_ready')::boolean IS DISTINCT FROM true OR (res->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'ordinary and residual authority not separated'; END IF;
 IF (public.fin_e3_card_writer_status_v1(bank)->>'ordinary_ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'bank incorrectly ready'; END IF;
 EXECUTE 'RESET ROLE';
 -- Demonstrate the caller's existing INSERT permission is still enforced.
 CREATE POLICY ordinary_fixture_deny_insert ON public.financial_entries AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(false);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',p); RAISE EXCEPTION 'unexpected RLS bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 EXECUTE 'RESET ROLE';
 DROP POLICY ordinary_fixture_deny_insert ON public.financial_entries;
 EXECUTE 'SET LOCAL ROLE authenticated';
 res:=public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',p);
 IF (res->>'new_count')::int IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'ordinary import count mismatch'; END IF;
 IF (public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',p)->>'new_count')::int IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'ordinary replay failed'; END IF;
 IF (public.fin_e3_card_writer_status_v1(card)->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'ordinary operation enabled protected residual'; END IF;
 EXECUTE 'RESET ROLE';
 UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 minute' WHERE id=sess;
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_card_writer_status_v1(card)->>'ordinary_ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'expired session ready'; END IF;
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',p); RAISE EXCEPTION 'unexpected expired session import'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'ordinary card import not authorized' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.financial_entries)<>ne+1 OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'ordinary import changed cash or unexpected facts'; END IF;
 IF (SELECT prosecdef FROM pg_proc WHERE oid='fin_e3_card_private.import_purchases(uuid,text,jsonb)'::regprocedure) THEN RAISE EXCEPTION 'ordinary writer elevated'; END IF;
 PERFORM set_config('fin_fixture.actor','',true); PERFORM set_config('fin_fixture.session','',true);
 RAISE NOTICE 'PASS ordinary policy: existing session and RLS, no temporary approval, exact replay, protected residual unchanged, zero cash';
END $ordinary$;

ROLLBACK;
