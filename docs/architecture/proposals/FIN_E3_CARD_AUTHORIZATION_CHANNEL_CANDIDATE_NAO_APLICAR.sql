-- G3 protected authorization channel. Laboratory candidate only; no seed or grants of financial access.
BEGIN;
CREATE TABLE fin_e3_card_private.authorization_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL,
 account_id uuid NOT NULL,
 session_id uuid NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 request_expires_at timestamptz NOT NULL DEFAULT (clock_timestamp()+interval '24 hours'),
 approved_at timestamptz,
 approved_until timestamptz,
 decision_ref text,
 CHECK ((approved_at IS NULL AND approved_until IS NULL AND decision_ref IS NULL)
 OR (approved_at IS NOT NULL AND approved_until=approved_at+interval '1 hour' AND nullif(btrim(decision_ref),'') IS NOT NULL))
);
ALTER TABLE fin_e3_card_private.authorization_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_card_private.authorization_requests FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX fin_e3_card_requests_lookup ON fin_e3_card_private.authorization_requests(actor_id,account_id,session_id,requested_at DESC);
CREATE FUNCTION fin_e3_card_private.request_authorization(p_account uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $request$
DECLARE v_actor uuid:=auth.uid(); v_session uuid; v_request fin_e3_card_private.authorization_requests%ROWTYPE;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=p_account AND a.is_active AND a.type='cartao') THEN RAISE EXCEPTION 'invalid card account'; END IF;
 v_session:=(auth.jwt()->>'session_id')::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:card-request:'||v_actor::text||':'||p_account::text,0));
 SELECT * INTO v_request FROM fin_e3_card_private.authorization_requests WHERE actor_id=v_actor AND account_id=p_account AND session_id=v_session AND approved_at IS NULL AND request_expires_at>clock_timestamp() ORDER BY requested_at DESC LIMIT 1;
 IF v_request.id IS NULL THEN
  INSERT INTO fin_e3_card_private.authorization_requests(actor_id,account_id,session_id) VALUES(v_actor,p_account,v_session) RETURNING * INTO v_request;
 END IF;
 RETURN jsonb_build_object('contract','fin-e3-card-request-v1','request_id',v_request.id,'account_id',p_account,'expires_at',v_request.request_expires_at,'state','pending');
END $request$;
REVOKE ALL ON FUNCTION fin_e3_card_private.request_authorization(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fin_e3_card_private.request_authorization(uuid) TO authenticated;
CREATE FUNCTION public.fin_e3_request_card_authorization_v1(p_account uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$SELECT fin_e3_card_private.request_authorization(p_account)$$;
REVOKE ALL ON FUNCTION public.fin_e3_request_card_authorization_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_e3_request_card_authorization_v1(uuid) TO authenticated;

-- Only trusted database administration, never an authenticated API role.
-- p_decision is the explicit external owner approval reference, not an authorization inferred from a role.
CREATE FUNCTION fin_e3_card_private.approve_authorization_request(p_request uuid,p_expected_actor uuid,p_expected_account uuid,p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $approve$
DECLARE v_request fin_e3_card_private.authorization_requests%ROWTYPE; v_now timestamptz; v_until timestamptz;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' THEN RAISE EXCEPTION 'trusted database administration required'; END IF;
 IF p_request IS NULL OR p_expected_actor IS NULL OR p_expected_account IS NULL OR p_decision IS NULL OR btrim(p_decision)='' OR length(p_decision)>500 THEN RAISE EXCEPTION 'explicit owner decision required'; END IF;
 SELECT * INTO v_request FROM fin_e3_card_private.authorization_requests WHERE id=p_request FOR UPDATE;
 IF v_request.id IS NULL OR v_request.actor_id IS DISTINCT FROM p_expected_actor OR v_request.account_id IS DISTINCT FROM p_expected_account THEN RAISE EXCEPTION 'authorization request scope mismatch'; END IF;
 IF v_request.approved_at IS NOT NULL THEN
  IF v_request.decision_ref IS DISTINCT FROM p_decision THEN RAISE EXCEPTION 'authorization decision mismatch'; END IF;
  RETURN jsonb_build_object('request_id',v_request.id,'account_id',v_request.account_id,'expires_at',v_request.approved_until,'replayed',true);
 END IF;
 v_now:=clock_timestamp(); v_until:=v_now+interval '1 hour';
 IF v_request.request_expires_at<=v_now OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=v_request.actor_id AND u.is_anonymous IS FALSE)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=v_request.session_id AND s.user_id=v_request.actor_id AND (s.not_after IS NULL OR s.not_after>v_now))
 OR (SELECT count(*) FROM public.app_users a WHERE a.auth_user_id=v_request.actor_id AND a.is_active)<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=v_request.actor_id AND a.is_active AND a.role='Administrador' AND a.access_model='legacy')
 OR NOT EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=v_request.account_id AND a.is_active AND a.type='cartao') THEN RAISE EXCEPTION 'authorization request no longer eligible'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:card-request:'||v_request.actor_id::text||':'||v_request.account_id::text,0));
 IF EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=v_request.actor_id AND g.account_id=v_request.account_id AND g.enabled AND g.expires_at>v_now) THEN RAISE EXCEPTION 'active authorization already exists'; END IF;
 INSERT INTO fin_e3_card_private.authorizations(actor_id,account_id,decision_ref,expires_at,enabled)
 VALUES(v_request.actor_id,v_request.account_id,p_decision,v_until,true)
 ON CONFLICT(actor_id,account_id) DO UPDATE SET decision_ref=EXCLUDED.decision_ref,expires_at=EXCLUDED.expires_at,enabled=true;
 UPDATE fin_e3_card_private.authorization_requests SET approved_at=v_now,approved_until=v_until,decision_ref=p_decision WHERE id=p_request;
 RETURN jsonb_build_object('request_id',v_request.id,'account_id',v_request.account_id,'expires_at',v_until,'replayed',false);
END $approve$;
REVOKE ALL ON FUNCTION fin_e3_card_private.approve_authorization_request(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
-- No automatic approval. Registry remains unchanged on installation. Existing writer enforces actor/card/expiry on each call.
