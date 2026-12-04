\set ON_ERROR_STOP on
-- Disposable fixture only; requires atomic, card session and authorization fixtures.
BEGIN;
DO $$ BEGIN IF current_database()<>'fin_e3_disposable' THEN RAISE EXCEPTION 'disposable only'; END IF; END $$;
\ir ../../docs/architecture/proposals/FIN_OP02_CARD_REVIEWED_RESIDUAL_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_G3_MANUAL_EXISTING_LINK_CANDIDATE_NAO_APLICAR.sql
DO $test$
DECLARE actor uuid; sess uuid:=gen_random_uuid(); req uuid; rid uuid:=gen_random_uuid(); stale uuid:=gen_random_uuid(); cat uuid;
 card uuid:='00000000-0000-0000-0000-000000000013'; manual_id uuid; stale_id uuid; duplicate_id uuid;
 d date:='2028-02-10'; due date:='2028-03-17'; h text; h2 text; p jsonb; p2 jsonb; snap text; res jsonb; ne bigint; nm bigint; balances jsonb;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN (SELECT id FROM auth.users WHERE NOT is_anonymous);
 SELECT id INTO STRICT cat FROM public.financial_categories WHERE name='Fixture expense';
 UPDATE fin_e3_card_private.authorizations SET enabled=false WHERE actor_id=actor AND account_id=card;
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '2 hours');
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,category_id)
 VALUES('pagar','Fixture manual fuel',40,due,card,cat) RETURNING id INTO manual_id;
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,category_id)
 VALUES('pagar','Fixture stale manual',41,due,card,cat) RETURNING id INTO stale_id;
 h:=fin_e3_card_private.statement_hash(card,d,40,'pagar','Fixture manual fuel','MANUAL-LINK-1');
 h2:=fin_e3_card_private.statement_hash(card,d,41,'pagar','Fixture stale manual','MANUAL-LINK-2');
 p:=jsonb_build_array(jsonb_build_object('mode','link','source_date',d,'amount',40,'description','Fixture manual fuel','external_id','MANUAL-LINK-1','hash',h,'category_id',cat,'entry_id',manual_id,'due_date',due));
 p2:=jsonb_build_array(jsonb_build_object('mode','link','source_date',d,'amount',41,'description','Fixture stale manual','external_id','MANUAL-LINK-2','hash',h2,'category_id',cat,'entry_id',stale_id,'due_date',due));
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true); PERFORM set_config('fin_fixture.actor',actor::text,true); PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 req:=(public.fin_e3_request_card_authorization_v1(card)->>'request_id')::uuid;
 IF (public.fin_e3_card_writer_status_v1(card)->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'self grant'; END IF;
 BEGIN PERFORM public.fin_op02_apply_reviewed_residual_v1(rid); RAISE EXCEPTION 'unexpected apply'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected residual approval required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 PERFORM fin_e3_card_private.approve_authorization_request(req,actor,card,'fixture owner authorization');
 snap:=encode(sha256(convert_to(fin_e3_card_private.residual_snapshot(card,p)::text,'UTF8')),'hex');
 PERFORM fin_e3_card_private.prepare_reviewed_residual(rid,req,'fixture.ofx',repeat('a',64),p,snap,'fixture exact manual review');
 PERFORM fin_e3_card_private.prepare_reviewed_residual(stale,req,'fixture.ofx',repeat('b',64),p2,encode(sha256(convert_to(fin_e3_card_private.residual_snapshot(card,p2)::text,'UTF8')),'hex'),'fixture exact stale review');
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,category_id)
 VALUES('pagar','Fixture stale manual',41,due,card,cat) RETURNING id INTO duplicate_id;
 SELECT count(*) INTO ne FROM public.financial_entries; SELECT count(*) INTO nm FROM public.financial_movements; SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 EXECUTE 'SET LOCAL ROLE authenticated';
 res:=public.fin_op02_apply_reviewed_residual_v1(rid);
 IF (res->>'new_count')::int IS DISTINCT FROM 0 OR res->'rows'->0->>'entry_id' IS DISTINCT FROM manual_id::text THEN RAISE EXCEPTION 'manual link recreated'; END IF;
 IF (public.fin_op02_apply_reviewed_residual_v1(rid)->>'replayed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'manual replay failed'; END IF;
 BEGIN PERFORM public.fin_op02_apply_reviewed_residual_v1(stale); RAISE EXCEPTION 'unexpected duplicate manual apply'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'reviewed manual link no longer unique' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=manual_id AND purchase_order_id IS NULL AND order_id IS NULL AND description='Fixture manual fuel' AND value=40 AND due_date=due AND import_transaction_date=d AND import_hash=h AND category_id=cat AND account_id=card AND value_paid=0 AND payment_date IS NULL) THEN RAISE EXCEPTION 'manual identity not preserved'; END IF;
 IF (SELECT count(*) FROM public.financial_entries)<>ne OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'manual link changed cash or count'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE id IN(stale_id,duplicate_id) AND import_hash IS NOT NULL) THEN RAISE EXCEPTION 'stale manual link changed facts'; END IF;
 IF has_function_privilege('authenticated','fin_e3_card_private.prepare_reviewed_residual(uuid,uuid,text,text,jsonb,text,text)','EXECUTE') THEN RAISE EXCEPTION 'manual candidate changed authorization ACL'; END IF;
 RAISE NOTICE 'PASS FIN_G3_MANUAL_LINK: protected approval, exact existing obligation, duplicate rejection, replay, zero cash';
END $test$;
ROLLBACK;
