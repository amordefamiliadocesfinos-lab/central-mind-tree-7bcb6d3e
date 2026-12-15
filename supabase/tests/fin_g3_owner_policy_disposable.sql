\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database()<>'fin_e3_disposable' THEN RAISE EXCEPTION 'disposable only'; END IF; END $$;
-- Synthetic counterpart of the production capability catalog. Never run against production.
CREATE TABLE public.app_admin_capabilities(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 capability text NOT NULL,active boolean NOT NULL DEFAULT true,granted_by_auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),revoked_at timestamptz,
 CONSTRAINT app_admin_capabilities_capability_check CHECK(capability IN('provision_users','nucleo_manage','shopee_manage_cycle_policy')),
 CHECK((active AND revoked_at IS NULL) OR NOT active)
);
ALTER TABLE public.app_admin_capabilities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_admin_capabilities FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.app_admin_capabilities TO authenticated;
CREATE POLICY app_admin_capabilities_select_own ON public.app_admin_capabilities FOR SELECT TO authenticated USING(auth_user_id=auth.uid() AND active AND revoked_at IS NULL);
CREATE UNIQUE INDEX app_admin_capabilities_active_uidx ON public.app_admin_capabilities(auth_user_id,capability) WHERE active;
\ir ../../docs/architecture/proposals/FIN_OP02_CARD_REVIEWED_RESIDUAL_NAO_APLICAR.sql
-- Synthetic Auth row for the fixed deployment designation, in this disposable DB only.
INSERT INTO auth.users VALUES('701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid,false);
INSERT INTO public.app_users(auth_user_id,role,access_model,is_active) VALUES('701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid,'Administrador','legacy',true);
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES
 ('701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid,'nucleo_manage'),('701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid,'provision_users');
\ir ../../drizzle/migrations/0027_fin_g3_owner_policy.sql
CREATE TEMP TABLE fixture_g3_bootstrap_receipt ON COMMIT DROP AS
 SELECT id,auth_user_id,created_at FROM public.app_admin_capabilities WHERE capability='finance_g3_owner';
\ir ../../drizzle/migrations/0027_fin_g3_owner_policy.sql
DO $bootstrap_test$
BEGIN
 IF (SELECT count(*) FROM fixture_g3_bootstrap_receipt)<>1
 OR (SELECT count(*) FROM public.app_admin_capabilities WHERE capability='finance_g3_owner')<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c JOIN fixture_g3_bootstrap_receipt b USING(id,auth_user_id,created_at)
 WHERE c.auth_user_id='701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid AND c.active AND c.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'owner bootstrap not exclusive/idempotent'; END IF;
END $bootstrap_test$;
SAVEPOINT fixture_revoke_bootstrap;
UPDATE public.app_admin_capabilities SET active=false,revoked_at=clock_timestamp() WHERE capability='finance_g3_owner';
\ir ../../drizzle/migrations/0027_fin_g3_owner_policy.sql
DO $revocation_test$
BEGIN
 IF (SELECT count(*) FROM public.app_admin_capabilities WHERE capability='finance_g3_owner')<>1
 OR EXISTS(SELECT 1 FROM public.app_admin_capabilities WHERE capability='finance_g3_owner' AND active)
 THEN RAISE EXCEPTION 'bootstrap revived a revoked owner'; END IF;
END $revocation_test$;
ROLLBACK TO SAVEPOINT fixture_revoke_bootstrap;
DO $test$
DECLARE actor uuid; sess uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); other_sess uuid:=gen_random_uuid(); second_sess uuid:=gen_random_uuid(); cap uuid; cat uuid;
 card uuid:='00000000-0000-0000-0000-000000000013'; bank uuid:='00000000-0000-0000-0000-000000000012';
 manual_id uuid; purchase_id uuid; purchase_order uuid:=gen_random_uuid(); prior_id uuid; rid uuid:=gen_random_uuid(); pending uuid:=gen_random_uuid();
 d date:='2028-04-10'; due date:='2028-05-17'; h text; h1 text; h2 text; ordinary jsonb; blocked jsonb; payload jsonb; result jsonb;
 ne bigint; nm bigint; balances jsonb;
BEGIN
 actor:='701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid;
 SELECT id INTO STRICT cap FROM public.app_admin_capabilities WHERE auth_user_id=actor AND capability='finance_g3_owner' AND active AND revoked_at IS NULL;
 SELECT id INTO STRICT cat FROM public.financial_categories WHERE name='Fixture expense';
 UPDATE fin_e3_card_private.authorizations SET enabled=false WHERE actor_id=actor AND account_id=card;
 INSERT INTO auth.users VALUES(other,false);
 INSERT INTO public.app_users(auth_user_id,role,access_model,is_active) VALUES(other,'Administrador','legacy',true);
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '2 hours'),(second_sess,actor,now()+interval '2 hours'),(other_sess,other,now()+interval '2 hours');
 INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES(other,'nucleo_manage'),(other,'provision_users');
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,category_id) VALUES('pagar','Fixture owner manual fuel',40,due,card,cat) RETURNING id INTO manual_id;
 INSERT INTO public.financial_entries(type,description,value,due_date,purchase_order_id) VALUES('pagar','Fixture owner purchase installment',528.88,due,purchase_order) RETURNING id INTO purchase_id;
 h:=fin_e3_card_private.statement_hash(card,d,17.31,'pagar','Fixture owner ordinary','OWNER-ORDINARY');
 h1:=fin_e3_card_private.statement_hash(card,d,40,'pagar','Fixture owner manual fuel','OWNER-MANUAL');
 h2:=fin_e3_card_private.statement_hash(card,d,528.88,'pagar','Fixture owner supplier','OWNER-PURCHASE');
 ordinary:=jsonb_build_array(jsonb_build_object('mode','new','type','pagar','hash',h,'description','Fixture owner ordinary','external_id','OWNER-ORDINARY','movement_date',d,'value',17.31,'category_id',cat));
 blocked:=jsonb_build_array(jsonb_build_object('mode','new','type','pagar','hash',h1,'description','Fixture owner manual fuel','external_id','OWNER-MANUAL','movement_date',d,'value',40,'category_id',cat));
 SELECT count(*) INTO ne FROM public.financial_entries; SELECT count(*) INTO nm FROM public.financial_movements; SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true); PERFORM set_config('fin_fixture.actor',other::text,true); PERFORM set_config('fin_fixture.session',other_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_card_writer_status_v1(card)->>'ordinary_ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'legacy admin automatically owner'; END IF;
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',ordinary); RAISE EXCEPTION 'unexpected import'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected card authorization required' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_g3_prepare_owner_residual_v1(rid,card,'fixture.ofx',repeat('a',64),'[]'); RAISE EXCEPTION 'unexpected preparation'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'owner financial authority required' THEN RAISE; END IF; END;
 BEGIN INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES(actor,'finance_g3_owner'); RAISE EXCEPTION 'unexpected self grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 EXECUTE 'RESET ROLE';
 -- The migration itself provisioned the confirmed identity. No runtime self-grant.
 PERFORM set_config('fin_fixture.actor',actor::text,true); PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 result:=public.fin_e3_card_writer_status_v1(card);
 IF (result->>'ordinary_ready')::boolean IS DISTINCT FROM true OR (result->>'owner_ready')::boolean IS DISTINCT FROM true OR (result->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'owner status mismatch'; END IF;
 IF (public.fin_e3_card_writer_status_v1(bank)->>'ordinary_ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'noncard ready'; END IF;
 result:=public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',ordinary);
 IF (result->>'new_count')::int IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'ordinary import failed'; END IF;
 prior_id:=(result->'rows'->0->>'entry_id')::uuid;
 IF (public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',ordinary)->>'new_count')::int IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'ordinary replay failed'; END IF;
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',blocked); RAISE EXCEPTION 'unexpected duplicate manual import'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'possible existing card purchase requires review' THEN RAISE; END IF; END;
 payload:=jsonb_build_array(
 jsonb_build_object('mode','link','source_date',d,'amount',40,'description','Fixture owner manual fuel','external_id','OWNER-MANUAL','hash',h1,'category_id',cat,'entry_id',manual_id,'due_date',due),
 jsonb_build_object('mode','link','source_date',d,'amount',528.88,'description','Fixture owner supplier','external_id','OWNER-PURCHASE','hash',h2,'category_id',cat,'entry_id',purchase_id,'due_date',due),
 jsonb_build_object('mode','date','source_date',d,'amount',17.31,'description','Fixture owner ordinary','external_id','OWNER-ORDINARY','hash',h,'category_id',cat,'entry_id',prior_id,'due_date',due));
 PERFORM public.fin_g3_prepare_owner_residual_v1(rid,card,'fixture.ofx',repeat('a',64),payload);
 PERFORM public.fin_g3_prepare_owner_residual_v1(pending,card,'fixture.ofx',repeat('b',64),payload);
 result:=public.fin_op02_reviewed_residual_preview_v1(rid);
 IF result->>'id' IS DISTINCT FROM rid::text OR (result->>'owner_review')::boolean IS DISTINCT FROM true OR jsonb_array_length(result->'rows')<>3 THEN RAISE EXCEPTION 'owner preview mismatch'; END IF;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.financial_entries)<>ne+1 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=manual_id AND import_hash IS NULL) THEN RAISE EXCEPTION 'preparation mutated ledger'; END IF;
 PERFORM set_config('fin_fixture.session',second_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.fin_op02_reviewed_residual_preview_v1(rid) IS NOT NULL THEN RAISE EXCEPTION 'foreign session preview'; END IF;
 BEGIN PERFORM public.fin_op02_apply_reviewed_residual_v1(rid); RAISE EXCEPTION 'foreign session apply'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected residual approval required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.actor',other::text,true); PERFORM set_config('fin_fixture.session',other_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_card_writer_status_v1(card)->>'owner_ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'other administrator owner'; END IF;
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',ordinary); RAISE EXCEPTION 'unexpected other import'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected card authorization required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.actor',actor::text,true); PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 result:=public.fin_op02_apply_reviewed_residual_v1(rid);
 IF (result->>'new_count')::int IS DISTINCT FROM 0 OR jsonb_array_length(result->'rows')<>3 OR result->>'confirmed_by' IS DISTINCT FROM actor::text OR result->>'authority_id' IS DISTINCT FROM cap::text THEN RAISE EXCEPTION 'owner receipt mismatch'; END IF;
 IF (public.fin_op02_apply_reviewed_residual_v1(rid)->>'replayed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'owner review replay failed'; END IF;
 IF (public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',ordinary)->>'new_count')::int IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'source date lost'; END IF;
 EXECUTE 'RESET ROLE';
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=manual_id AND import_hash=h1 AND import_transaction_date=d AND due_date=due AND value_paid=0 AND purchase_order_id IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=purchase_id AND purchase_order_id=purchase_order AND description='Fixture owner purchase installment' AND account_id=card AND import_hash=h2 AND due_date=due AND value_paid=0)
 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=prior_id AND import_hash=h AND import_transaction_date=d AND due_date=due AND value_paid=0) THEN RAISE EXCEPTION 'canonical facts not preserved'; END IF;
 UPDATE public.app_admin_capabilities SET active=false,revoked_at=clock_timestamp() WHERE id=cap;
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_card_writer_status_v1(card)->>'owner_ready')::boolean IS DISTINCT FROM false OR public.fin_op02_reviewed_residual_preview_v1(pending) IS NOT NULL THEN RAISE EXCEPTION 'revoked owner still ready'; END IF;
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',ordinary); RAISE EXCEPTION 'revoked import'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected card authorization required' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_op02_apply_reviewed_residual_v1(pending); RAISE EXCEPTION 'revoked apply'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'owner financial authority required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES(actor,'finance_g3_owner');
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.fin_op02_reviewed_residual_preview_v1(pending) IS NOT NULL THEN RAISE EXCEPTION 'regrant revived prior review'; END IF;
 EXECUTE 'RESET ROLE';
 UPDATE auth.sessions SET not_after=now()-interval '1 second' WHERE id=sess;
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_card_writer_status_v1(card)->>'ordinary_ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'expired session ready'; END IF;
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',ordinary); RAISE EXCEPTION 'expired session import'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'card administrator required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.financial_entries)<>ne+1 OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'owner policy cash/count invariant'; END IF;
 IF has_table_privilege('authenticated','public.app_admin_capabilities','INSERT,UPDATE,DELETE')
 OR has_function_privilege('authenticated','fin_e3_card_private.approve_authorization_request(uuid,uuid,uuid,text)','EXECUTE')
 OR has_function_privilege('authenticated','fin_e3_card_private.prepare_reviewed_residual(uuid,uuid,text,text,jsonb,text,text)','EXECUTE')
 OR has_function_privilege('anon','public.fin_g3_prepare_owner_residual_v1(uuid,uuid,text,text,jsonb)','EXECUTE')
 OR has_function_privilege('service_role','public.fin_g3_prepare_owner_residual_v1(uuid,uuid,text,text,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'owner policy ACL leak'; END IF;
 RAISE NOTICE 'PASS FIN_G3_OWNER_POLICY: pinned idempotent bootstrap, no revival on revoke, explicit owner, no temporary authorization, exact review, manual and purchase links, date, replay, revocation, zero cash';
END $test$;
ROLLBACK;
