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

-- P04: shared session-bound approval, only in the disposable database.
\ir ../../docs/architecture/proposals/FIN_E3_OPERATIONS_SESSION_CANDIDATE_NAO_APLICAR.sql
DO $operations$
DECLARE a uuid:='00000000-0000-0000-0000-000000000011'; b uuid:='00000000-0000-0000-0000-000000000012'; card uuid:='00000000-0000-0000-0000-000000000013';
 actor uuid; sess uuid:=gen_random_uuid(); foreign_sess uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); i uuid:=gen_random_uuid(); e uuid; d date:='2027-12-02'; payload jsonb; result jsonb; h text; h2 text; approval jsonb; before_a numeric; before_b numeric; before_card numeric; ne bigint; nm bigint;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN(SELECT id FROM auth.users WHERE NOT is_anonymous);
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '2 hours'),(foreign_sess,actor,now()+interval '2 hours');
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('pagar','Fixture atomic invoice',32.17,d,card) RETURNING id INTO e;
 SELECT current_balance INTO before_a FROM public.financial_accounts WHERE id=a;
 SELECT current_balance INTO before_b FROM public.financial_accounts WHERE id=b;
 SELECT current_balance INTO before_card FROM public.financial_accounts WHERE id=card;
 SELECT count(*) INTO ne FROM public.financial_entries;SELECT count(*) INTO nm FROM public.financial_movements;
 payload:=jsonb_build_object('source_id',a,'target_id',b,'movement_date',d,'value','15.12','note','fixture');
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true);PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 result:=public.fin_e3_request_operation_v1(t,'transfer',payload);h:=result->>'payload_hash';
 IF h IS NULL OR (public.fin_e3_request_operation_v1(t,'transfer',payload)->>'payload_hash') IS DISTINCT FROM h THEN RAISE EXCEPTION 'operation request replay'; END IF;
 result:=public.fin_e3_operation_status_v1(t);
 IF result->>'state' IS DISTINCT FROM 'pending' OR result->>'payload_hash' IS DISTINCT FROM h OR result->>'receipt' IS NOT NULL THEN RAISE EXCEPTION 'pending receipt mismatch'; END IF;
 BEGIN PERFORM public.fin_e3_request_operation_v1(t,'transfer',payload||jsonb_build_object('value','16.12'));RAISE EXCEPTION 'unexpected payload change';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation request conflict' THEN RAISE;END IF;END;
 BEGIN PERFORM public.fin_e3_apply_operation_v1(t);RAISE EXCEPTION 'unexpected apply';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected operation approval required' THEN RAISE;END IF;END;
 BEGIN PERFORM fin_e3_operations_private.approve_operation(t,actor,sess,'transfer',h,'self');RAISE EXCEPTION 'unexpected self approval';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 result:=public.fin_e3_request_operation_v1(i,'invoice',jsonb_build_object('card_id',card,'source_id',b,'movement_date',d,'period_start',d,'period_end',d,'items',jsonb_build_array(jsonb_build_object('id',e,'value','32.17','paid','0.00','due_date',d))));
 h2:=result->>'payload_hash';
 EXECUTE 'RESET ROLE';PERFORM set_config('fin_fixture.actor','',true);
 BEGIN PERFORM fin_e3_operations_private.approve_operation(t,actor,sess,'invoice',h,'fixture');RAISE EXCEPTION 'unexpected wrong scope';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation approval scope mismatch' THEN RAISE;END IF;END;
 result:=fin_e3_operations_private.review_operation(t);
 IF result->>'contract' IS DISTINCT FROM 'fin-e3-owner-review-v1' OR result->>'actor_id' IS DISTINCT FROM actor::text OR result->>'session_id' IS DISTINCT FROM sess::text OR result->>'payload_hash' IS DISTINCT FROM h OR result->'payload' IS DISTINCT FROM fin_e3_operations_private.normalize_payload('transfer',payload) THEN RAISE EXCEPTION 'exact owner review mismatch';END IF;
 approval:=fin_e3_operations_private.approve_operation(t,actor,sess,'transfer',h,'fixture');
 result:=fin_e3_operations_private.approve_operation(t,actor,sess,'transfer',h,'fixture');
 IF (result->>'replayed')::boolean IS DISTINCT FROM true OR result->>'expires_at' IS DISTINCT FROM approval->>'expires_at' THEN RAISE EXCEPTION 'approval replay changed expiry'; END IF;
 PERFORM fin_e3_operations_private.approve_operation(i,actor,sess,'invoice',h2,'fixture');
 PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',foreign_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_e3_request_operation_v1(gen_random_uuid(),'transfer',payload||jsonb_build_object('note','other device'));RAISE EXCEPTION 'unexpected duplicate transfer';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation scope already claimed; review required' THEN RAISE;END IF;END;
 BEGIN PERFORM public.fin_e3_request_operation_v1(gen_random_uuid(),'invoice',jsonb_build_object('card_id',card,'source_id',a,'movement_date',d+1,'period_start',d,'period_end',d,'items',jsonb_build_array(jsonb_build_object('id',e,'value','32.17','paid','0.00','due_date',d))));RAISE EXCEPTION 'unexpected overlapping invoice';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation scope already claimed; review required' THEN RAISE;END IF;END;
 BEGIN PERFORM fin_e3_operations_private.review_operation(t);RAISE EXCEPTION 'unexpected private owner review';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.fin_e3_operation_status_v1(t);RAISE EXCEPTION 'unexpected foreign status';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation request unavailable' THEN RAISE;END IF;END;
 BEGIN PERFORM public.fin_e3_apply_operation_v1(t);RAISE EXCEPTION 'unexpected foreign session';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected operation approval required' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_operation_status_v1(t)->>'state') IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'approval status mismatch'; END IF;
 result:=public.fin_e3_apply_operation_v1(t);
 IF result->>'contract'<>'fin-e3-operation-v1' OR (result->>'replayed')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'transfer execution failed';END IF;
 result:=public.fin_e3_apply_operation_v1(t);
 IF (result->>'replayed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'transfer replay failed'; END IF;
 result:=public.fin_e3_apply_operation_v1(i);
 IF (result->>'count')::int<>1 OR (result->>'replayed')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'invoice execution failed';END IF;
 result:=public.fin_e3_apply_operation_v1(i);
 IF (result->>'replayed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'invoice replay failed';END IF;
 result:=public.fin_e3_operation_status_v1(t);
 IF result->>'state' IS DISTINCT FROM 'executed' OR result->>'completed_at' IS NULL OR (result->'receipt'->>'replayed')::boolean IS DISTINCT FROM false OR result->'receipt'->>'request_id' IS DISTINCT FROM t::text THEN RAISE EXCEPTION 'historical transfer receipt mismatch'; END IF;
 result:=public.fin_e3_operation_status_v1(i);
 IF result->>'state' IS DISTINCT FROM 'executed' OR (result->'receipt'->>'count')::int IS DISTINCT FROM 1 OR (result->'receipt'->>'replayed')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'historical invoice receipt mismatch'; END IF;
 EXECUTE 'RESET ROLE';
 -- Simulate passage of time in disposable fixture only; recovery must not extend approval or reapply.
 UPDATE fin_e3_operations_private.requests SET approved_at=statement_timestamp()-interval '2 hours',approved_until=statement_timestamp()-interval '1 hour' WHERE id=t;
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (public.fin_e3_operation_status_v1(t)->>'state') IS DISTINCT FROM 'executed' THEN RAISE EXCEPTION 'expired approval erased receipt'; END IF;
 BEGIN PERFORM public.fin_e3_request_operation_v1(gen_random_uuid(),'transfer',payload);RAISE EXCEPTION 'unexpected duplicate completed transfer';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation scope already claimed; review required' THEN RAISE;END IF;END;
 BEGIN PERFORM public.fin_e3_apply_operation_v1(t);RAISE EXCEPTION 'unexpected expired apply';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected operation approval required' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.financial_entries)<>ne+2 OR (SELECT count(*) FROM public.financial_movements)<>nm+3
 OR (SELECT current_balance FROM public.financial_accounts WHERE id=a) IS DISTINCT FROM before_a-15.12
 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b) IS DISTINCT FROM before_b+15.12-32.17
 OR (SELECT current_balance FROM public.financial_accounts WHERE id=card) IS DISTINCT FROM before_card
 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=e AND value_paid=32.17 AND payment_date=d) THEN RAISE EXCEPTION 'operation readback mismatch'; END IF;
 IF (SELECT count(*) FROM fin_e3_operations_private.requests WHERE id IN(t,i))<>2 OR (SELECT count(*) FROM fin_e3_operations_private.operation_claims WHERE request_id IN(t,i))<>2 OR (SELECT count(*) FROM fin_e3_operations_private.requests)<>2 THEN RAISE EXCEPTION 'collision left orphan request';END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) v(role_name) WHERE has_table_privilege(role_name,'fin_e3_operations_private.operation_claims','SELECT,INSERT,UPDATE,DELETE') OR has_function_privilege(role_name,'fin_e3_operations_private.review_operation(uuid)','EXECUTE')) THEN RAISE EXCEPTION 'private review ACL leak';END IF;
 IF has_function_privilege('authenticated','fin_e3_operations_private.approve_operation(uuid,uuid,uuid,text,text,text)','EXECUTE') OR has_table_privilege('authenticated','fin_e3_operations_private.requests','SELECT,INSERT,UPDATE') OR has_function_privilege('anon','public.fin_e3_apply_operation_v1(uuid)','EXECUTE') OR has_function_privilege('service_role','public.fin_e3_apply_operation_v1(uuid)','EXECUTE') OR has_function_privilege('anon','public.fin_e3_operation_status_v1(uuid)','EXECUTE') OR has_function_privilege('service_role','public.fin_e3_operation_status_v1(uuid)','EXECUTE') THEN RAISE EXCEPTION 'operation ACL leak'; END IF;
 PERFORM set_config('fin_fixture.actor','',true);PERFORM set_config('fin_fixture.session','',true);
 RAISE NOTICE 'PASS P04 atomic transfer/invoice, exact approval, session scope, idempotence and cash readback';
END $operations$;

-- CT03: closure of unapproved requests, durable resolution, and safe replacement.
DO $closure$
DECLARE a uuid:='00000000-0000-0000-0000-000000000011'; b uuid:='00000000-0000-0000-0000-000000000012';
 actor uuid; sess uuid:=gen_random_uuid(); other_sess uuid:=gen_random_uuid(); q uuid:=gen_random_uuid(); q2 uuid:=gen_random_uuid();
 payload jsonb; h text; response jsonb; ne bigint; nm bigint; balances jsonb;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN(SELECT id FROM auth.users WHERE NOT is_anonymous);
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '2 hours'),(other_sess,actor,now()+interval '2 hours');
 SELECT count(*) INTO ne FROM public.financial_entries;SELECT count(*) INTO nm FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 payload:=jsonb_build_object('source_id',a,'target_id',b,'movement_date','2027-12-15','value','19.23','note','closure fixture');
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true);PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 h:=public.fin_e3_request_operation_v1(q,'transfer',payload)->>'payload_hash';
 BEGIN PERFORM fin_e3_operations_private.close_unexecuted_operation(q,actor,sess,'transfer',h,'self');RAISE EXCEPTION 'unexpected self closure';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 EXECUTE 'RESET ROLE';PERFORM set_config('fin_fixture.actor','',true);
 BEGIN PERFORM fin_e3_operations_private.close_unexecuted_operation(q,actor,other_sess,'transfer',h,'fixture');RAISE EXCEPTION 'unexpected wrong scope';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation closure scope mismatch' THEN RAISE;END IF;END;
 response:=fin_e3_operations_private.close_unexecuted_operation(q,actor,sess,'transfer',h,'fixture explicit closure');
 IF (response->>'replayed')::boolean IS DISTINCT FROM false OR NOT EXISTS(SELECT 1 FROM fin_e3_operations_private.claim_resolutions WHERE request_id=q AND cardinality(released_keys)=1) OR EXISTS(SELECT 1 FROM fin_e3_operations_private.operation_claims WHERE request_id=q) THEN RAISE EXCEPTION 'closure not recorded';END IF;
 IF (fin_e3_operations_private.close_unexecuted_operation(q,actor,sess,'transfer',h,'fixture explicit closure')->>'replayed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'closure replay failed';END IF;
 BEGIN PERFORM fin_e3_operations_private.approve_operation(q,actor,sess,'transfer',h,'fixture');RAISE EXCEPTION 'unexpected closed approval';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation closed' THEN RAISE;END IF;END;
 PERFORM set_config('fin_fixture.actor',actor::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.fin_e3_operation_status_v1(q)->>'state' IS DISTINCT FROM 'closed' OR public.fin_e3_operation_status_v1(q)->>'closed_at' IS NULL THEN RAISE EXCEPTION 'closed status mismatch'; END IF;
 BEGIN PERFORM public.fin_e3_apply_operation_v1(q);RAISE EXCEPTION 'unexpected closed apply';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected operation approval required' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';PERFORM set_config('fin_fixture.session',other_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 h:=public.fin_e3_request_operation_v1(q2,'transfer',payload)->>'payload_hash';
 EXECUTE 'RESET ROLE';PERFORM set_config('fin_fixture.actor','',true);
 PERFORM fin_e3_operations_private.approve_operation(q2,actor,other_sess,'transfer',h,'fixture');
 BEGIN PERFORM fin_e3_operations_private.close_unexecuted_operation(q2,actor,other_sess,'transfer',h,'fixture');RAISE EXCEPTION 'unexpected approved closure';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'approved operation requires separate reconciliation' THEN RAISE;END IF;END;
 IF (SELECT count(*) FROM public.financial_entries)<>ne OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'closure changed financial facts';END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) v(role_name) WHERE has_table_privilege(role_name,'fin_e3_operations_private.claim_resolutions','SELECT,INSERT,UPDATE,DELETE') OR has_function_privilege(role_name,'fin_e3_operations_private.close_unexecuted_operation(uuid,uuid,uuid,text,text,text)','EXECUTE')) THEN RAISE EXCEPTION 'closure ACL leak';END IF;
 PERFORM set_config('fin_fixture.session','',true);
 RAISE NOTICE 'PASS explicit unapproved closure, exact scope, audit, replacement and approved rejection';
END $closure$;


-- CT02 Modelo A: signed Auth-claim contract fixture, not a live Auth login.
BEGIN;
CREATE TABLE auth.mfa_factors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES auth.users(id),factor_type text NOT NULL,status text NOT NULL);
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $fixture_jwt$ SELECT jsonb_build_object('role',current_setting('fin_fixture.jwt_role',true),'session_id',current_setting('fin_fixture.session',true),'aal',current_setting('fin_fixture.aal',true),'amr',coalesce(nullif(current_setting('fin_fixture.amr',true),''),'[]')::jsonb) $fixture_jwt$;
DO $owner_decision$
DECLARE a uuid:='00000000-0000-0000-0000-000000000011'; b uuid:='00000000-0000-0000-0000-000000000012';
 actor uuid; sess uuid:=gen_random_uuid(); other_sess uuid:=gen_random_uuid(); q uuid:=gen_random_uuid(); q2 uuid:=gen_random_uuid(); payload jsonb; h text; h2 text; review jsonb; result jsonb; until_at text; ne bigint; nm bigint; balances jsonb; epoch bigint;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN(SELECT id FROM auth.users WHERE NOT is_anonymous);
 IF EXISTS(SELECT 1 FROM fin_e3_operations_private.decision_authorities) THEN RAISE EXCEPTION 'authority registry seeded';END IF;
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '2 hours'),(other_sess,actor,now()+interval '2 hours');
 SELECT count(*) INTO ne FROM public.financial_entries;SELECT count(*) INTO nm FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 payload:=jsonb_build_object('source_id',a,'target_id',b,'movement_date','2027-12-22','value','17.21','note','CT02 fixture');
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true);
 PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 PERFORM set_config('fin_fixture.aal','aal1',true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 h:=public.fin_e3_request_operation_v1(q,'transfer',payload)->>'payload_hash';
 h2:=public.fin_e3_request_operation_v1(q2,'transfer',payload||jsonb_build_object('value','18.22'))->>'payload_hash';
 BEGIN PERFORM public.fin_e3_review_operation_v1(q);RAISE EXCEPTION 'unexpected undesignated review';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation decision authority required' THEN RAISE;END IF;END;
 BEGIN PERFORM public.fin_e3_decide_operation_v1(q,actor,sess,'transfer',h,true);RAISE EXCEPTION 'unexpected undesignated decision';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation decision authority required' THEN RAISE;END IF;END;
 BEGIN INSERT INTO fin_e3_operations_private.decision_authorities VALUES(actor,'transfer','self grant',now()+interval '1 hour',true);RAISE EXCEPTION 'unexpected self grant';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 EXECUTE 'RESET ROLE';
 INSERT INTO fin_e3_operations_private.decision_authorities VALUES(actor,'transfer','synthetic owner designation',now()+interval '2 hours',true);
 -- Shift request instants in the isolated fixture only; AMR uses integer seconds.
 UPDATE fin_e3_operations_private.requests SET requested_at=clock_timestamp()-interval '10 seconds' WHERE id IN(q,q2);
 EXECUTE 'SET LOCAL ROLE authenticated';
 review:=public.fin_e3_review_operation_v1(q);
 IF review->>'payload_hash' IS DISTINCT FROM h OR review->>'actor_id' IS DISTINCT FROM actor::text OR review->>'session_id' IS DISTINCT FROM sess::text OR review->'payload'->>'value' IS DISTINCT FROM '17.21' OR jsonb_typeof(review->'payload'->'value') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'review scope/decimal mismatch';END IF;
 BEGIN PERFORM public.fin_e3_decide_operation_v1(q,actor,sess,'transfer',repeat('f',64),true);RAISE EXCEPTION 'unexpected wrong hash';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation approval scope mismatch' THEN RAISE;END IF;END;
 BEGIN PERFORM public.fin_e3_decide_operation_v1(q,actor,sess,'transfer',h,false);RAISE EXCEPTION 'unexpected unconfirmed decision';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'explicit authenticated decision required' THEN RAISE;END IF;END;
 BEGIN PERFORM public.fin_e3_decide_operation_v1(q,actor,sess,'transfer',h,true);RAISE EXCEPTION 'unexpected aal1 decision';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'fresh owner authentication required' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 epoch:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 PERFORM set_config('fin_fixture.aal','aal2',true);
 PERFORM set_config('fin_fixture.amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',epoch))::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_e3_decide_operation_v1(q,actor,sess,'transfer',h,true);RAISE EXCEPTION 'unexpected factorless decision';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'fresh owner authentication required' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 INSERT INTO auth.mfa_factors(user_id,factor_type,status) VALUES(actor,'totp','verified');
 PERFORM set_config('fin_fixture.amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',epoch-20))::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_e3_decide_operation_v1(q,actor,sess,'transfer',h,true);RAISE EXCEPTION 'unexpected stale decision';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'fresh owner authentication required' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',epoch))::text,true);
 PERFORM set_config('fin_fixture.session',other_sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_e3_decide_operation_v1(q,actor,sess,'transfer',h,true);RAISE EXCEPTION 'unexpected foreign session decision';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'operation approval scope mismatch' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 result:=public.fin_e3_decide_operation_v1(q,actor,sess,'transfer',h,true);until_at:=result->>'expires_at';
 IF (result->>'replayed')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'first decision mismatch';END IF;
 result:=public.fin_e3_decide_operation_v1(q,actor,sess,'transfer',h,true);
 IF (result->>'replayed')::boolean IS DISTINCT FROM true OR result->>'expires_at' IS DISTINCT FROM until_at THEN RAISE EXCEPTION 'decision replay extended grant';END IF;
 BEGIN PERFORM public.fin_e3_decide_operation_v1(q2,actor,sess,'transfer',h2,true);RAISE EXCEPTION 'unexpected reused MFA';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'owner authentication already used' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 IF NOT EXISTS(SELECT 1 FROM fin_e3_operations_private.authenticated_decisions WHERE request_id=q AND owner_id=actor AND session_id=sess AND payload_hash=h AND mfa_epoch=epoch) THEN RAISE EXCEPTION 'decision audit missing';END IF;
 IF (SELECT count(*) FROM public.financial_entries)<>ne OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'decision changed financial facts';END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) v(role_name) WHERE has_table_privilege(role_name,'fin_e3_operations_private.decision_authorities','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege(role_name,'fin_e3_operations_private.authenticated_decisions','SELECT,INSERT,UPDATE,DELETE')) THEN RAISE EXCEPTION 'decision registry ACL leak';END IF;
 UPDATE fin_e3_operations_private.decision_authorities SET enabled=false WHERE owner_id=actor;
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.fin_e3_apply_operation_v1(q);RAISE EXCEPTION 'unexpected apply after revocation';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected operation approval required' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 UPDATE fin_e3_operations_private.decision_authorities SET enabled=true WHERE owner_id=actor;
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.fin_e3_operation_status_v1(q)->>'state' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'owner approval missing';END IF;
 result:=public.fin_e3_apply_operation_v1(q);
 IF result->>'contract' IS DISTINCT FROM 'fin-e3-operation-v1' OR (result->>'replayed')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'owner approved apply failed';END IF;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.financial_movements)<>nm+2 THEN RAISE EXCEPTION 'owner apply count mismatch';END IF;
 RAISE NOTICE 'PASS CT02 Modelo A: designated owner, fresh one-use MFA, exact scope, expiry, replay and revocation';
END $owner_decision$;
ROLLBACK;
