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


-- #1523: synthetic Auth claims, never a production login or authority.
CREATE TABLE IF NOT EXISTS auth.mfa_factors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES auth.users(id),factor_type text NOT NULL,status text NOT NULL);
CREATE TABLE IF NOT EXISTS auth.mfa_challenges(id uuid PRIMARY KEY,factor_id uuid NOT NULL REFERENCES auth.mfa_factors(id),created_at timestamptz NOT NULL,verified_at timestamptz);
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $fixture_jwt$
 SELECT jsonb_build_object('role',current_setting('fin_fixture.jwt_role',true),'session_id',current_setting('fin_fixture.session',true),'aal',current_setting('fin_fixture.aal',true),'amr',coalesce(nullif(current_setting('fin_fixture.amr',true),''),'[]')::jsonb)
$fixture_jwt$;
\ir ../../docs/architecture/proposals/FIN_G3_OWNER_CARD_BATCH_CANDIDATE_NAO_APLICAR.sql
DO $owner_batch$
DECLARE actor uuid; sess uuid:=gen_random_uuid(); foreign_sess uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); competing uuid:=gen_random_uuid(); expired uuid:=gen_random_uuid(); invalid uuid:=gen_random_uuid(); factor uuid; challenge uuid:=gen_random_uuid(); bad_challenge uuid:=gen_random_uuid(); unrelated uuid:=gen_random_uuid(); cat uuid; card uuid:='00000000-0000-0000-0000-000000000013'; bank uuid:='00000000-0000-0000-0000-000000000012'; d date:='2029-01-12'; h text; p jsonb; res jsonb; first_result jsonb; ne bigint; nm bigint; balances jsonb; epoch bigint;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN(SELECT id FROM auth.users WHERE NOT is_anonymous);
 SELECT id INTO STRICT cat FROM public.financial_categories WHERE name='Fixture expense';
 IF EXISTS(SELECT 1 FROM fin_e3_card_private.owner_card_scopes) THEN RAISE EXCEPTION 'owner scope seeded'; END IF;
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '2 hours'),(foreign_sess,actor,now()+interval '2 hours');
 UPDATE fin_e3_card_private.authorizations SET enabled=false WHERE actor_id=actor AND account_id=card;
 SELECT count(*) INTO ne FROM public.financial_entries; SELECT count(*) INTO nm FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 h:=fin_e3_card_private.statement_hash(card,d,83.67,'pagar','Fixture owner batch','G3-OWNER-1');
 p:=jsonb_build_array(jsonb_build_object('mode','new','type','pagar','hash',h,'description','Fixture owner batch','external_id','G3-OWNER-1','movement_date',d,'value','83.67','category_id',cat));
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true); PERFORM set_config('fin_fixture.actor',actor::text,true); PERFORM set_config('fin_fixture.session',sess::text,true); PERFORM set_config('fin_fixture.aal','aal1',true); PERFORM set_config('fin_fixture.amr','[]',true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_g3_owner_card_status_candidate_v1(card)->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'unscoped administrator ready'; END IF;
 BEGIN PERFORM public.fin_g3_owner_card_prepare_candidate_v1(req,card,'fixture.ofx',p); RAISE EXCEPTION 'unexpected unscoped preparation'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'owner card scope required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 -- Test-only explicit fixture scope; rolled back at end. No production authorization.
 INSERT INTO fin_e3_card_private.owner_card_scopes VALUES(actor,card,'fixture only',true,now()+interval '2 hours');
 INSERT INTO auth.mfa_factors(user_id,factor_type,status) VALUES(actor,'totp','verified') RETURNING id INTO factor;
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_g3_owner_card_status_candidate_v1(bank)->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'wrong account ready'; END IF;
 res:=public.fin_g3_owner_card_prepare_candidate_v1(expired,card,'fixture.ofx',p);
 BEGIN PERFORM public.fin_g3_owner_card_prepare_candidate_v1(competing,card,'fixture.ofx',p); RAISE EXCEPTION 'unexpected competing batch'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'another owner batch pending' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 UPDATE fin_e3_card_private.owner_card_batches SET expires_at=clock_timestamp()-interval '1 second' WHERE id=expired;
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_g3_owner_card_confirm_candidate_v1(expired,true); RAISE EXCEPTION 'unexpected expired batch'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'owner batch expired' THEN RAISE; END IF; END;
 PERFORM public.fin_g3_owner_card_prepare_candidate_v1(invalid,card,'fixture.ofx',jsonb_build_array((p->0)||jsonb_build_object('hash','tampered')));
 EXECUTE 'RESET ROLE';
 UPDATE fin_e3_card_private.owner_card_batches SET requested_at=clock_timestamp()-interval '30 seconds' WHERE id=invalid;
 INSERT INTO auth.mfa_challenges(id,factor_id,created_at) VALUES(bad_challenge,factor,clock_timestamp());
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM public.fin_g3_owner_card_bind_candidate_v1(invalid,factor,bad_challenge);
 EXECUTE 'RESET ROLE';
 UPDATE auth.mfa_challenges SET verified_at=clock_timestamp() WHERE id=bad_challenge;
 epoch:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 PERFORM set_config('fin_fixture.aal','aal2',true); PERFORM set_config('fin_fixture.amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',epoch))::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_g3_owner_card_confirm_candidate_v1(invalid,true); RAISE EXCEPTION 'unexpected invalid identity'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid card purchase identity' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 UPDATE fin_e3_card_private.owner_card_batches SET expires_at=clock_timestamp()-interval '1 second' WHERE id=invalid;
 PERFORM set_config('fin_fixture.aal','aal1',true); PERFORM set_config('fin_fixture.amr','[]',true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 res:=public.fin_g3_owner_card_prepare_candidate_v1(req,card,'fixture.ofx',p);
 IF res->'rows' IS DISTINCT FROM p THEN RAISE EXCEPTION 'batch payload mismatch'; END IF;
 IF public.fin_g3_owner_card_prepare_candidate_v1(req,card,'fixture.ofx',p) IS DISTINCT FROM res THEN RAISE EXCEPTION 'same batch prepare replay mismatch'; END IF;
 BEGIN PERFORM public.fin_g3_owner_card_prepare_candidate_v1(req,card,'altered.ofx',p); RAISE EXCEPTION 'unexpected altered batch'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'owner batch conflict' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_g3_owner_card_prepare_candidate_v1(competing,card,'fixture.ofx',p); RAISE EXCEPTION 'unexpected competing batch'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'another owner batch pending' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_g3_owner_card_confirm_candidate_v1(req,true); RAISE EXCEPTION 'unexpected approval without MFA'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'fresh owner authentication required' THEN RAISE; END IF; END;
 BEGIN PERFORM fin_e3_card_private.owner_batch_write(card,'fixture.ofx',p); RAISE EXCEPTION 'unexpected direct private write'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 EXECUTE 'RESET ROLE';
 UPDATE fin_e3_card_private.owner_card_batches SET requested_at=clock_timestamp()-interval '30 seconds' WHERE id=req;
 INSERT INTO auth.mfa_challenges(id,factor_id,created_at) VALUES(challenge,factor,clock_timestamp()),(unrelated,factor,clock_timestamp());
 EXECUTE 'SET LOCAL ROLE authenticated';
 res:=public.fin_g3_owner_card_bind_candidate_v1(req,factor,challenge);
 IF res->>'challenge_id' IS DISTINCT FROM challenge::text OR public.fin_g3_owner_card_bind_candidate_v1(req,factor,challenge) IS DISTINCT FROM res THEN RAISE EXCEPTION 'challenge binding replay mismatch'; END IF;
 BEGIN PERFORM public.fin_g3_owner_card_bind_candidate_v1(req,factor,unrelated); RAISE EXCEPTION 'unexpected challenge replacement'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'owner challenge already bound' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 UPDATE auth.mfa_challenges SET verified_at=clock_timestamp() WHERE id=unrelated;
 epoch:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 PERFORM set_config('fin_fixture.aal','aal2',true); PERFORM set_config('fin_fixture.amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',epoch))::text,true);
 PERFORM set_config('fin_fixture.session',foreign_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_g3_owner_card_confirm_candidate_v1(req,true); RAISE EXCEPTION 'unexpected foreign session'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'owner batch unavailable' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE'; PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_g3_owner_card_confirm_candidate_v1(req,true); RAISE EXCEPTION 'unexpected unrelated MFA approval'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'bound owner challenge not verified' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 UPDATE auth.mfa_challenges SET verified_at=clock_timestamp() WHERE id=challenge;
 EXECUTE 'SET LOCAL ROLE authenticated';
 first_result:=public.fin_g3_owner_card_confirm_candidate_v1(req,true);
 PERFORM public.fin_g3_owner_card_prepare_candidate_v1(competing,card,'fixture.ofx',p);
 BEGIN PERFORM public.fin_g3_owner_card_confirm_candidate_v1(competing,true); RAISE EXCEPTION 'unexpected new batch using stale proof'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'fresh owner authentication required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 -- Synthetic timestamp tests the consumed-proof check independently of the fresh-proof check.
 UPDATE fin_e3_card_private.owner_card_batches SET requested_at=clock_timestamp()-interval '30 seconds' WHERE id=competing;
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_g3_owner_card_confirm_candidate_v1(competing,true); RAISE EXCEPTION 'unexpected second batch with consumed proof'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'owner authentication already used' THEN RAISE; END IF; END;
 IF (first_result->>'new_count')::int<>1 OR first_result->>'authorization'<>'owner-batch' THEN RAISE EXCEPTION 'owner batch result mismatch'; END IF;
 IF public.fin_g3_owner_card_confirm_candidate_v1(req,true) IS DISTINCT FROM first_result THEN RAISE EXCEPTION 'owner receipt replay mismatch'; END IF;
 IF (public.fin_e3_card_writer_status_v1(card)->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'owner batch granted legacy G3'; END IF;
 EXECUTE 'RESET ROLE';
 IF EXISTS(SELECT 1 FROM fin_e3_card_private.owner_card_batches WHERE id IN(competing,expired,invalid) AND (receipt IS NOT NULL OR mfa_epoch IS NOT NULL OR decided_at IS NOT NULL)) THEN RAISE EXCEPTION 'failed confirmation persisted authorization'; END IF;
 UPDATE fin_e3_card_private.owner_card_scopes SET enabled=false WHERE owner_id=actor AND account_id=card;
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_g3_owner_card_confirm_candidate_v1(req,true); RAISE EXCEPTION 'unexpected revoked scope'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'owner card scope required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.financial_entries)<>ne+1 OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'owner batch cash invariant failed'; END IF;
 IF has_table_privilege('authenticated','fin_e3_card_private.owner_card_scopes','INSERT,UPDATE,SELECT') OR has_function_privilege('anon','public.fin_g3_owner_card_confirm_candidate_v1(uuid,boolean)','EXECUTE') OR has_function_privilege('service_role','public.fin_g3_owner_card_confirm_candidate_v1(uuid,boolean)','EXECUTE') THEN RAISE EXCEPTION 'owner batch ACL leak'; END IF;
 PERFORM set_config('fin_fixture.actor','',true); PERFORM set_config('fin_fixture.session','',true);
 RAISE NOTICE 'PASS candidate owner batch: no default grant, exact scope and session, MFA, replay, revocation, G3 unchanged, zero cash effects';
 RAISE NOTICE 'PASS candidate negative probes: altered request, expired batch, tampered identity, consumed proof, failed confirmation rollback';
 RAISE NOTICE 'PASS candidate single pending batch: competing preparations refused, exact request replay, stale proof rejected';
 RAISE NOTICE 'PASS candidate exact native challenge: immutable binding, unrelated MFA rejected, matching challenge required';
END $owner_batch$;

ROLLBACK;
