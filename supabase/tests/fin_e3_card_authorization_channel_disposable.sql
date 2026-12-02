\set ON_ERROR_STOP on
-- Only after the session endpoint fixture in fin_e3_disposable.
\ir ../../docs/architecture/proposals/FIN_E3_CARD_AUTHORIZATION_CHANNEL_CANDIDATE_NAO_APLICAR.sql
DO $channel$
DECLARE card uuid:='00000000-0000-0000-0000-000000000013'; bank uuid:='00000000-0000-0000-0000-000000000012'; actor uuid; sess uuid:=gen_random_uuid(); req uuid; res jsonb; approved jsonb; ne bigint; nm bigint; balances jsonb;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN (SELECT id FROM auth.users WHERE NOT is_anonymous);
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '2 hours');
 -- Expire only the earlier synthetic fixture grant.
 UPDATE fin_e3_card_private.authorizations SET enabled=false WHERE actor_id=actor AND account_id=card;
 SELECT count(*) INTO ne FROM public.financial_entries;
 SELECT count(*) INTO nm FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true);
 PERFORM set_config('fin_fixture.actor',actor::text,true);
 PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 res:=public.fin_e3_request_card_authorization_v1(card);
 req:=(res->>'request_id')::uuid;
 IF res->>'state'<>'pending' OR req IS NULL OR res->>'account_id'<>card::text THEN RAISE EXCEPTION 'request receipt mismatch'; END IF;
 IF (public.fin_e3_request_card_authorization_v1(card)->>'request_id')::uuid IS DISTINCT FROM req THEN RAISE EXCEPTION 'duplicate pending request'; END IF;
 IF (public.fin_e3_card_writer_status_v1(card)->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'request self-granted'; END IF;
 BEGIN PERFORM fin_e3_card_private.approve_authorization_request(req,actor,card,'self-grant'); RAISE EXCEPTION 'unexpected self-grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fin_e3_request_card_authorization_v1(bank); RAISE EXCEPTION 'unexpected bank request'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid card account' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM fin_e3_card_private.authorization_requests WHERE id=req AND actor_id=actor AND account_id=card AND session_id=sess AND approved_at IS NULL)<>1 THEN RAISE EXCEPTION 'protected request identity mismatch'; END IF;
 BEGIN PERFORM fin_e3_card_private.approve_authorization_request(req,actor,bank,'fixture approval'); RAISE EXCEPTION 'unexpected wrong scope'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'authorization request scope mismatch' THEN RAISE; END IF; END;
 UPDATE auth.sessions SET not_after=now()-interval '1 second' WHERE id=sess;
 BEGIN PERFORM fin_e3_card_private.approve_authorization_request(req,actor,card,'fixture approval'); RAISE EXCEPTION 'unexpected expired session'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'authorization request no longer eligible' THEN RAISE; END IF; END;
 UPDATE auth.sessions SET not_after=now()+interval '2 hours' WHERE id=sess;
 approved:=fin_e3_card_private.approve_authorization_request(req,actor,card,'fixture approval');
 res:=fin_e3_card_private.approve_authorization_request(req,actor,card,'fixture approval');
 IF (approved->>'replayed')::boolean IS DISTINCT FROM false OR (res->>'replayed')::boolean IS DISTINCT FROM true OR res->>'expires_at' IS DISTINCT FROM approved->>'expires_at' THEN RAISE EXCEPTION 'approval replay extended grant'; END IF;
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_card_writer_status_v1(card)->>'ready')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'approved card not ready'; END IF;
 IF (public.fin_e3_card_writer_status_v1(bank)->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'wrong account ready'; END IF;
 EXECUTE 'RESET ROLE';
 IF NOT EXISTS(SELECT 1 FROM fin_e3_card_private.authorization_requests r JOIN fin_e3_card_private.authorizations a USING(actor_id,account_id) WHERE r.id=req AND r.approved_until=r.approved_at+interval '1 hour' AND a.expires_at=r.approved_until AND a.decision_ref=r.decision_ref) THEN RAISE EXCEPTION 'approval audit mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) v(role_name) WHERE has_function_privilege(role_name,'fin_e3_card_private.approve_authorization_request(uuid,uuid,uuid,text)','EXECUTE') OR has_table_privilege(role_name,'fin_e3_card_private.authorization_requests','SELECT,INSERT,UPDATE,DELETE')) THEN RAISE EXCEPTION 'authorization ACL leak'; END IF;
 IF (SELECT count(*) FROM public.financial_entries)<>ne OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'authorization changed financial facts'; END IF;
 PERFORM set_config('fin_fixture.actor','',true);
 PERFORM set_config('fin_fixture.session','',true);
 RAISE NOTICE 'PASS authenticated request, separate protected approval, exact scope, expiration, replay and unchanged financial facts';
END $channel$;

-- Bank pilot extension: same disposable identity/session and atomic writer.
\ir ../../docs/architecture/proposals/FIN_E3_BANK_SESSION_PILOT_CANDIDATE_NAO_APLICAR.sql
DO $bank$
DECLARE b uuid:='00000000-0000-0000-0000-000000000012'; card uuid:='00000000-0000-0000-0000-000000000013'; actor uuid; sess uuid:=gen_random_uuid(); other_sess uuid:=gen_random_uuid(); e uuid; m uuid; d date:='2027-11-01'; h text; q uuid; res jsonb; approval jsonb; ne bigint; nm bigint; balances jsonb;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN(SELECT id FROM auth.users WHERE NOT is_anonymous);
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '2 hours'),(other_sess,actor,now()+interval '2 hours');
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('receber','Fixture bank fact',63.19,d,b) RETURNING id INTO e;
 INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date) VALUES(e,b,63.19,d) RETURNING id INTO m;
 UPDATE public.financial_entries SET payment_date=d WHERE id=e;
 h:=fin_e3_card_private.statement_hash(b,d,63.19,'receber','Fixture bank fact','BANK-1');
 SELECT count(*) INTO ne FROM public.financial_entries;SELECT count(*) INTO nm FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true);
 PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_e3_request_bank_evidence_v1(card,m,d,'receber',63.19,'Fixture bank fact','BANK-1','fixture.ofx');RAISE EXCEPTION 'unexpected wrong account';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'bank movement outside pilot scope' THEN RAISE;END IF;END;
 res:=public.fin_e3_request_bank_evidence_v1(b,m,d,'receber',63.19,'Fixture bank fact','BANK-1','fixture.ofx');q:=(res->>'request_id')::uuid;
 IF q IS NULL OR (public.fin_e3_request_bank_evidence_v1(b,m,d,'receber',63.19,'Fixture bank fact','BANK-1','fixture.ofx')->>'request_id')::uuid IS DISTINCT FROM q THEN RAISE EXCEPTION 'bank request replay'; END IF;
 BEGIN PERFORM public.fin_e3_apply_bank_evidence_v1(q);RAISE EXCEPTION 'unexpected write';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected bank approval required' THEN RAISE;END IF;END;
 BEGIN PERFORM fin_e3_pilot_private.approve_bank_evidence(q,actor,b,m,h,'self');RAISE EXCEPTION 'unexpected approval';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 EXECUTE 'RESET ROLE';PERFORM set_config('fin_fixture.actor','',true);
 BEGIN PERFORM fin_e3_pilot_private.approve_bank_evidence(q,actor,card,m,h,'fixture decision');RAISE EXCEPTION 'unexpected wrong scope';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'bank request scope mismatch' THEN RAISE;END IF;END;
 approval:=fin_e3_pilot_private.approve_bank_evidence(q,actor,b,m,h,'fixture decision');
 res:=fin_e3_pilot_private.approve_bank_evidence(q,actor,b,m,h,'fixture decision');
 IF (res->>'replayed')::boolean IS DISTINCT FROM true OR res->>'expires_at' IS DISTINCT FROM approval->>'expires_at' THEN RAISE EXCEPTION 'approval replay extended authority'; END IF;
 PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',other_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_e3_apply_bank_evidence_v1(q);RAISE EXCEPTION 'unexpected foreign session';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected bank approval required' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';res:=public.fin_e3_apply_bank_evidence_v1(q);
 IF res->>'contract'<>'fin-e3-bank-pilot-v1' OR (res->'rows'->0->>'movement_id')::uuid IS DISTINCT FROM m THEN RAISE EXCEPTION 'bank pilot result mismatch';END IF;
 res:=public.fin_e3_apply_bank_evidence_v1(q);
 IF (res->'rows'->0->>'replayed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'bank pilot replay failed';END IF;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.financial_entries)<>ne OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances OR NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE id=m AND import_hash=h AND value=63.19) OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=e AND value_paid=63.19 AND is_conciliated) THEN RAISE EXCEPTION 'bank pilot changed facts'; END IF;
 IF has_function_privilege('authenticated','fin_e3_pilot_private.approve_bank_evidence(uuid,uuid,uuid,uuid,text,text)','EXECUTE') OR has_table_privilege('authenticated','fin_e3_pilot_private.bank_requests','INSERT,UPDATE,SELECT') OR has_function_privilege('anon','public.fin_e3_apply_bank_evidence_v1(uuid)','EXECUTE') OR has_function_privilege('service_role','public.fin_e3_apply_bank_evidence_v1(uuid)','EXECUTE') THEN RAISE EXCEPTION 'bank pilot ACL leak';END IF;
 PERFORM set_config('fin_fixture.actor','',true);PERFORM set_config('fin_fixture.session','',true);
 RAISE NOTICE 'PASS bank session-bound request, owner approval, wrong scope, foreign session, replay, no new cash facts';
END $bank$;
