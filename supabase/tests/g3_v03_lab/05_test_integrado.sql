\set ON_ERROR_STOP on
-- Place package at <checkout>/supabase/tests/g3_v03_lab/.
-- Run only AFTER the existing E3 card authorization fixture. Rollback everything.
BEGIN;
DO $$ BEGIN IF current_database()<>'fin_e3_disposable' THEN RAISE EXCEPTION 'G3_LAB_ONLY'; END IF; END $$;
\ir ../../../drizzle/migrations/0016_fin_op02_card_reviewed_residual.sql
-- Existing financial fixture has no capability table. Mirror the relevant real contract.
CREATE TABLE public.app_admin_capabilities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 capability text NOT NULL,active boolean NOT NULL,granted_by_auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),revoked_at timestamptz,
 CONSTRAINT app_admin_capabilities_capability_check CHECK(capability IN ('provision_users','nucleo_manage','shopee_manage_cycle_policy')),
 CHECK ((active AND revoked_at IS NULL) OR NOT active)
);
CREATE UNIQUE INDEX app_admin_capabilities_active_uidx ON public.app_admin_capabilities(auth_user_id,capability) WHERE active;
ALTER TABLE public.app_admin_capabilities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_admin_capabilities FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.app_admin_capabilities TO authenticated;
CREATE POLICY app_admin_capabilities_select_own ON public.app_admin_capabilities FOR SELECT TO authenticated USING(auth_user_id=auth.uid() AND active AND revoked_at IS NULL);
\ir 01_modelo_lab.sql
\ir 02_fluxo_lab.sql
\ir 03_generated_prepare.sql
\ir 04_endpoints_lab.sql
DO $test$
DECLARE
 actor uuid; owner_id uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); cap uuid;
 sess uuid:=gen_random_uuid(); owner_sess uuid:=gen_random_uuid(); stranger_sess uuid:=gen_random_uuid();
 card uuid:='00000000-0000-0000-0000-000000000013'; bank uuid:='00000000-0000-0000-0000-000000000012';
 d date:='2030-06-10'; cat uuid; req uuid; ownreq uuid; rid uuid; snapshot text; existing uuid; purchase uuid:=gen_random_uuid();
 h text; hl text; normal jsonb; review jsonb; res jsonb; ne bigint; nm bigint; b jsonb;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN(SELECT id FROM auth.users WHERE NOT is_anonymous);
 SELECT id INTO STRICT cat FROM public.financial_categories WHERE name='Fixture expense';
 INSERT INTO auth.users VALUES(owner_id,false),(stranger,false);
 INSERT INTO public.app_users(auth_user_id,role,access_model,is_active) VALUES(owner_id,'Administrador','legacy',true),(stranger,'Administrador','legacy',true);
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '3 hours'),(owner_sess,owner_id,now()+interval '3 hours'),(stranger_sess,stranger,now()+interval '3 hours');
 -- Bootstrap only the synthetic authority, not an operator authorization.
 INSERT INTO public.app_admin_capabilities(auth_user_id,capability,active) VALUES(owner_id,'finance_g3_authorize',true) RETURNING id INTO cap;
 UPDATE fin_e3_card_private.authorizations SET enabled=false WHERE actor_id=actor AND account_id=card;
 INSERT INTO public.financial_entries(type,description,value,due_date,purchase_order_id) VALUES('pagar','Fixture G3 V03 obligation',528.88,d+7,purchase) RETURNING id INTO existing;
 h:=fin_e3_card_private.statement_hash(card,d,31.41,'pagar','Fixture V03 ordinary','G3-V03-ORD');
 hl:=fin_e3_card_private.statement_hash(card,d,528.88,'pagar','Fixture V03 linked','G3-V03-LINK');
 normal:=jsonb_build_array(jsonb_build_object('type','pagar','mode','new','hash',h,'description','Fixture V03 ordinary','external_id','G3-V03-ORD','movement_date',d,'value','31.41','category_id',cat));
 review:=jsonb_build_array(jsonb_build_object('mode','link','hash',hl,'description','Fixture V03 linked','external_id','G3-V03-LINK','source_date',d,'amount','528.88','category_id',cat,'entry_id',existing,'due_date',d+7));
 SELECT count(*) INTO ne FROM public.financial_entries;SELECT count(*) INTO nm FROM public.financial_movements;SELECT jsonb_object_agg(id,current_balance) INTO b FROM public.financial_accounts;
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true);
 PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_g3_lab_status(card)->>'ordinary_ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL no-grant status'; END IF;
 BEGIN PERFORM public.fin_g3_lab_import(card,'fixture.ofx',normal);RAISE EXCEPTION 'FAIL no-grant write';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_SCOPE_REQUIRED' THEN RAISE; END IF;END;
 req:=(public.fin_e3_request_card_authorization_v1(card)->>'request_id')::uuid;
 BEGIN PERFORM public.fin_g3_lab_decide(req,true,true,'fixture unauthorized');RAISE EXCEPTION 'FAIL self grant';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_AUTHORITY_REQUIRED' THEN RAISE;END IF;END;
 BEGIN INSERT INTO public.app_admin_capabilities(auth_user_id,capability,active) VALUES(actor,'finance_g3_authorize',true);RAISE EXCEPTION 'FAIL authority self-provision';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 EXECUTE 'RESET ROLE';
 -- Different authenticated owner, no postgres action during this decision.
 PERFORM set_config('fin_fixture.actor',owner_id::text,true);PERFORM set_config('fin_fixture.session',owner_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 ownreq:=(public.fin_e3_request_card_authorization_v1(card)->>'request_id')::uuid;
 BEGIN PERFORM public.fin_g3_lab_decide(ownreq,true,true,'fixture self grant');RAISE EXCEPTION 'FAIL owner self grant';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_INDEPENDENT_APPROVER_REQUIRED' THEN RAISE;END IF;END;
 IF public.fin_g3_lab_request_preview(req)->>'actor_id' IS DISTINCT FROM actor::text THEN RAISE EXCEPTION 'FAIL request preview';END IF;
 PERFORM public.fin_g3_lab_decide(req,true,true,'fixture independent owner decision');
 BEGIN PERFORM public.fin_g3_lab_decide(req,true,true,'fixture repeated decision');RAISE EXCEPTION 'FAIL grant replay';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_REQUEST_ALREADY_DECIDED' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 -- Operator imports and submits exact residual for independent approval.
 PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 res:=public.fin_g3_lab_status(card);
 IF (res->>'ordinary_ready')::boolean IS DISTINCT FROM true OR (res->>'residual_ready')::boolean IS DISTINCT FROM true OR (public.fin_g3_lab_status(bank)->>'ordinary_ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL scope status';END IF;
 IF (public.fin_g3_lab_import(card,'fixture.ofx',normal)->>'new_count')::int IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'FAIL import';END IF;
 IF (public.fin_g3_lab_import(card,'fixture.ofx',normal)->>'new_count')::int IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'FAIL ordinary replay';END IF;
 res:=public.fin_g3_lab_propose_review(card,'fixture.ofx',repeat('a',64),review);rid:=(res->>'id')::uuid;snapshot:=res->>'snapshot_hash';
 BEGIN PERFORM public.fin_g3_lab_apply(rid);RAISE EXCEPTION 'FAIL unapproved review';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_REVIEW_NOT_AVAILABLE' THEN RAISE;END IF;END;
 BEGIN PERFORM public.fin_g3_lab_review_approve(rid,snapshot,true,'fixture self approval');RAISE EXCEPTION 'FAIL self review';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_AUTHORITY_REQUIRED' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 -- Unrelated authenticated operator cannot inspect or apply.
 PERFORM set_config('fin_fixture.actor',stranger::text,true);PERFORM set_config('fin_fixture.session',stranger_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_g3_lab_review_inspect(rid);RAISE EXCEPTION 'FAIL stranger inspect';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_AUTHORITY_REQUIRED' THEN RAISE;END IF;END;
 BEGIN PERFORM public.fin_g3_lab_apply(rid);RAISE EXCEPTION 'FAIL stranger apply';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_REVIEW_NOT_AVAILABLE' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.actor',owner_id::text,true);PERFORM set_config('fin_fixture.session',owner_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 res:=public.fin_g3_lab_review_inspect(rid);
 IF res->>'snapshot_hash' IS DISTINCT FROM snapshot OR res->'rows' IS DISTINCT FROM review THEN RAISE EXCEPTION 'FAIL exact review';END IF;
 BEGIN PERFORM public.fin_g3_lab_review_approve(rid,repeat('b',64),true,'fixture wrong snapshot');RAISE EXCEPTION 'FAIL wrong snapshot';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_REVIEW_NOT_AVAILABLE' THEN RAISE;END IF;END;
 PERFORM public.fin_g3_lab_review_approve(rid,snapshot,true,'fixture independent exact review');
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.fin_g3_lab_review_preview(rid)->>'id' IS DISTINCT FROM rid::text THEN RAISE EXCEPTION 'FAIL reviewed preview';END IF;
 IF (public.fin_g3_lab_apply(rid)->>'new_count')::int IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'FAIL existing obligation link';END IF;
 IF (public.fin_g3_lab_apply(rid)->>'replayed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL reviewed replay';END IF;
 EXECUTE 'RESET ROLE';
 -- Revocation of authority checked dynamically, then revoke grant via owner.
 UPDATE public.app_admin_capabilities SET active=false,revoked_at=clock_timestamp() WHERE id=cap;
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_g3_lab_import(card,'fixture.ofx',normal);RAISE EXCEPTION 'FAIL revoked authority';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_SCOPE_REQUIRED' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 -- Synthetic restoration only to test independent grant revocation.
 UPDATE public.app_admin_capabilities SET active=true,revoked_at=NULL WHERE id=cap;
 PERFORM set_config('fin_fixture.actor',owner_id::text,true);PERFORM set_config('fin_fixture.session',owner_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.fin_g3_lab_revoke(req) IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL revoke';END IF;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_g3_lab_import(card,'fixture.ofx',normal);RAISE EXCEPTION 'FAIL revoked grant';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_SCOPE_REQUIRED' THEN RAISE;END IF;END;
 BEGIN PERFORM public.fin_g3_lab_apply(rid);RAISE EXCEPTION 'FAIL revoked review';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_SCOPE_REQUIRED' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.financial_entries)<>ne+1 OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM b THEN RAISE EXCEPTION 'FAIL cash/entry invariants';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=existing AND purchase_order_id=purchase AND description='Fixture G3 V03 obligation' AND import_hash=hl AND import_transaction_date=d AND due_date=d+7 AND value_paid=0 AND payment_date IS NULL) THEN RAISE EXCEPTION 'FAIL canonical obligation';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=h AND imported_by=actor::text AND value_paid=0 AND payment_date IS NULL) THEN RAISE EXCEPTION 'FAIL ordinary audit';END IF;
 IF NOT EXISTS(SELECT 1 FROM fin_e3_card_private.authorization_requests WHERE id=req AND approved_by_auth_user_id=owner_id AND revoked_by_auth_user_id=owner_id AND revoked_at IS NOT NULL) THEN RAISE EXCEPTION 'FAIL decision audit';END IF;
 -- A fresh request with ordinary only must not silently enable reviewed scope.
 EXECUTE 'SET LOCAL ROLE authenticated';
 req:=(public.fin_e3_request_card_authorization_v1(card)->>'request_id')::uuid;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.actor',owner_id::text,true);PERFORM set_config('fin_fixture.session',owner_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM public.fin_g3_lab_decide(req,true,false,'fixture ordinary only');
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 res:=public.fin_g3_lab_status(card);
 IF (res->>'ordinary_ready')::boolean IS DISTINCT FROM true OR (res->>'residual_ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL scope separation';END IF;
 BEGIN PERFORM public.fin_g3_lab_propose_review(card,'fixture.ofx',repeat('a',64),review);RAISE EXCEPTION 'FAIL reviewed scope missing';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'G3_SCOPE_REQUIRED' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 IF has_function_privilege('authenticated','fin_e3_card_private.g3_lab_prepare_exact(uuid,uuid,text,text,jsonb,text,text)','EXECUTE') OR has_function_privilege('authenticated','public.fin_e3_import_card_purchases_v1(uuid,text,jsonb)','EXECUTE') OR has_function_privilege('anon','public.fin_g3_lab_import(uuid,text,jsonb)','EXECUTE') OR has_function_privilege('service_role','public.fin_g3_lab_review_approve(uuid,text,boolean,text)','EXECUTE') OR has_table_privilege('authenticated','fin_e3_card_private.g3_lab_review_proposals','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'FAIL ACL';END IF;
 RAISE NOTICE 'PASS G3 V03 LAB: independent decisions, scoped writes, link, replay, revocation, zero cash';
END $test$;
ROLLBACK;
