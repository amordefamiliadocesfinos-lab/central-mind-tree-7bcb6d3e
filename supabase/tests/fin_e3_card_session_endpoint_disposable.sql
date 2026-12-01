\set ON_ERROR_STOP on
-- Run ONLY after fin_e3_atomic_disposable.sql in fin_e3_disposable.
-- Replace the preceding card-only lab candidate, never a real schema.
DROP FUNCTION public.fin_e3_import_card_purchases_v1(uuid,text,jsonb);
DROP FUNCTION public.fin_e3_card_writer_status_v1(uuid);
DROP SCHEMA fin_e3_card_private CASCADE;
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id),not_after timestamptz);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('role',current_setting('fin_fixture.jwt_role',true),'session_id',current_setting('fin_fixture.session',true)) $$;
\ir ../../docs/architecture/proposals/FIN_E3_CARD_SESSION_ENDPOINT_CANDIDATE_NAO_APLICAR.sql
DO $endpoint$
DECLARE card uuid:='00000000-0000-0000-0000-000000000013'; actor uuid; other uuid:=gen_random_uuid(); sess uuid:=gen_random_uuid(); other_sess uuid:=gen_random_uuid(); cat uuid; d date:='2027-09-01'; h text; rows jsonb; res jsonb; balances jsonb; ne bigint; nm bigint;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN (SELECT id FROM auth.users WHERE NOT is_anonymous);
 SELECT id INTO STRICT cat FROM public.financial_categories WHERE name='Fixture expense';
 INSERT INTO auth.users VALUES(other,false);
 INSERT INTO public.app_users(auth_user_id,role,access_model,is_active) VALUES(other,'Administrador','legacy',true);
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '1 hour'),(other_sess,other,now()+interval '1 hour');
 h:=fin_e3_card_private.statement_hash(card,d,27.13,'pagar','Fixture session purchase','SESSION-1');
 rows:=jsonb_build_array(jsonb_build_object('mode','new','type','pagar','hash',h,'description','Fixture session purchase','external_id','SESSION-1','movement_date',d,'value','27.13','category_id',cat));
 SELECT count(*) INTO ne FROM public.financial_entries;
 SELECT count(*) INTO nm FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 IF EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations) THEN RAISE EXCEPTION 'registry seeded'; END IF;
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true);
 PERFORM set_config('fin_fixture.actor',actor::text,true);
 PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_card_writer_status_v1(card)->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'empty registry ready'; END IF;
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',rows); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected card authorization required' THEN RAISE; END IF; END;
 BEGIN INSERT INTO fin_e3_card_private.authorizations VALUES(actor,card,'self-grant',now()+interval '1 hour',true); RAISE EXCEPTION 'unexpected grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 EXECUTE 'RESET ROLE';
 INSERT INTO fin_e3_card_private.authorizations VALUES(actor,card,'disposable fixture approval',now()+interval '1 hour',true);
 PERFORM set_config('fin_fixture.actor',other::text,true);
 PERFORM set_config('fin_fixture.session',other_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_card_writer_status_v1(card)->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'other admin ready'; END IF;
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',rows); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected card authorization required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.actor',actor::text,true);
 -- Session belonging to another identity must fail.
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_card_writer_status_v1(card)->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'foreign session ready'; END IF;
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',rows); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'card administrator required' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.session',sess::text,true);
 UPDATE auth.sessions SET not_after=now()-interval '1 second' WHERE id=sess;
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_card_writer_status_v1(card)->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'expired session ready'; END IF;
 EXECUTE 'RESET ROLE';
 UPDATE auth.sessions SET not_after=now()+interval '1 hour' WHERE id=sess;
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_card_writer_status_v1(card)->>'ready')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'approved session not ready'; END IF;
 res:=public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',rows);
 IF (res->>'new_count')::int<>1 THEN RAISE EXCEPTION 'session write failed'; END IF;
 res:=public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',rows);
 IF (res->>'new_count')::int<>0 THEN RAISE EXCEPTION 'session replay failed'; END IF;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.financial_entries)<>ne+1 OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=h AND imported_by=actor::text AND value_paid=0 AND payment_date IS NULL) THEN RAISE EXCEPTION 'session readback mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('service_role')) r(role_name) WHERE has_function_privilege(role_name,'public.fin_e3_import_card_purchases_v1(uuid,text,jsonb)','EXECUTE') OR has_schema_privilege(role_name,'fin_e3_card_private','USAGE')) OR has_table_privilege('authenticated','fin_e3_card_private.authorizations','INSERT') OR has_table_privilege('authenticated','fin_e3_card_private.authorizations','UPDATE') OR has_function_privilege('authenticated','fin_e3_card_private.session_admin()','EXECUTE') THEN RAISE EXCEPTION 'session endpoint ACL leak'; END IF;
 DELETE FROM auth.sessions WHERE id IN(sess,other_sess);
 DELETE FROM public.app_users WHERE auth_user_id=other;
 DELETE FROM auth.users WHERE id=other;
 PERFORM set_config('fin_fixture.actor','',true);
 PERFORM set_config('fin_fixture.session','',true);
 RAISE NOTICE 'PASS card endpoint via authenticated role: empty protected registry, self-grant rejection, foreign/expired session, one authorized purchase, replay, unchanged balances';
END $endpoint$;
