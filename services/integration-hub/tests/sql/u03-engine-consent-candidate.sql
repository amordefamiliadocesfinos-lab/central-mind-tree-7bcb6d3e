-- U03.3 candidate, disposable only. Existing anti-CSRF state, exact shop,
-- exclusive reservation BEFORE code exchange. No token or code in receipt.
CREATE TABLE shopee_engine_private.consent_attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
 state_id uuid NOT NULL UNIQUE REFERENCES public.shopee_oauth_states(id),
 connection_id uuid NOT NULL,
 shop_id bigint NOT NULL, partner_id bigint NOT NULL CHECK(partner_id=2047685),
 generation integer NOT NULL CHECK(generation>=0),
 before_updated_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'claimed' CHECK(state IN ('claimed','persisted')),
 claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 persisted_at timestamptz,
 persisted_fingerprint text CHECK(persisted_fingerprint ~ '^[a-f0-9]{64}$'),
 CHECK ((state='claimed' AND persisted_at IS NULL AND persisted_fingerprint IS NULL)
 OR (state='persisted' AND persisted_at IS NOT NULL AND persisted_fingerprint IS NOT NULL))
);
CREATE UNIQUE INDEX u03_one_open_consent ON shopee_engine_private.consent_attempts(channel_account_id) WHERE state='claimed';
ALTER TABLE shopee_engine_private.consent_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_engine_private.consent_attempts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON shopee_engine_private.consent_attempts TO service_role,d11_policy_author,u03_refresh_executor;
GRANT INSERT ON shopee_engine_private.consent_attempts TO u03_refresh_executor;
GRANT UPDATE(state,persisted_at,persisted_fingerprint) ON shopee_engine_private.consent_attempts TO u03_refresh_executor;
CREATE POLICY u03_consent_executor_read ON shopee_engine_private.consent_attempts FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_consent_executor_insert ON shopee_engine_private.consent_attempts FOR INSERT TO u03_refresh_executor WITH CHECK(state='claimed');
CREATE POLICY u03_consent_executor_resolve ON shopee_engine_private.consent_attempts FOR UPDATE TO u03_refresh_executor USING(state='claimed') WITH CHECK(state='persisted');
CREATE POLICY u03_consent_author_read ON shopee_engine_private.consent_attempts FOR SELECT TO d11_policy_author USING(true);
GRANT SELECT ON public.shopee_oauth_states TO u03_refresh_executor;
GRANT UPDATE(used_at) ON public.shopee_oauth_states TO u03_refresh_executor;
CREATE POLICY u03_consent_state_read ON public.shopee_oauth_states FOR SELECT TO u03_refresh_executor USING(environment='live');
CREATE POLICY u03_consent_state_consume ON public.shopee_oauth_states FOR UPDATE TO u03_refresh_executor USING(environment='live' AND used_at IS NULL) WITH CHECK(environment='live' AND used_at IS NOT NULL);
GRANT UPDATE(last_authenticated_at,authorization_expires_at,shop_status,shop_name,region,main_account_id,merchant_id)
 ON public.shopee_oauth_connections TO u03_refresh_executor;

CREATE FUNCTION shopee_engine_private.claim_engine_consent(p_hash text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid; st uuid; s jsonb; v public.shopee_cycle_state%ROWTYPE; c public.shopee_oauth_connections%ROWTYPE; p public.shopee_cycle_policy_revisions%ROWTYPE; receipt uuid;
BEGIN
 IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 SELECT channel_account_id INTO a FROM public.shopee_oauth_states WHERE state_hash=p_hash AND environment='live' AND used_at IS NULL AND expires_at>clock_timestamp();
 IF NOT FOUND THEN RETURN jsonb_build_object('status','consent_state_refused'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=a FOR UPDATE;
 s:=public.read_shopee_engine_scope(a);
 IF s IS NULL THEN RETURN jsonb_build_object('status','consent_scope_refused'); END IF;
 IF s->>'mode'='legacy' AND s->>'generation'='0' THEN RETURN jsonb_build_object('status','legacy'); END IF;
 IF v.channel_account_id IS NULL OR s->>'mode' NOT IN ('d11','transitioning')
 OR v.lease_id IS NOT NULL OR v.lease_expires_at IS NOT NULL OR v.candidate_order_sn IS NOT NULL
 OR EXISTS(SELECT 1 FROM shopee_engine_private.refresh_attempts WHERE channel_account_id=a AND state IN ('claimed','uncertain'))
 OR EXISTS(SELECT 1 FROM shopee_engine_private.consent_attempts WHERE channel_account_id=a AND state='claimed')
 THEN RETURN jsonb_build_object('status','consent_drain_required'); END IF;
 SELECT * INTO p FROM public.shopee_cycle_policy_revisions WHERE channel_account_id=a ORDER BY revision DESC LIMIT 1;
 IF (s->>'mode'='d11' AND p.revision IS NULL) OR (p.revision IS NOT NULL AND NOT (p.paused AND NOT p.enabled))
 THEN RETURN jsonb_build_object('status','consent_pause_required'); END IF;
 SELECT * INTO c FROM public.shopee_oauth_connections WHERE channel_account_id=a AND environment='live' FOR UPDATE;
 IF NOT FOUND OR c.shop_id IS DISTINCT FROM (s->>'shop_id')::bigint OR c.partner_id IS DISTINCT FROM (s->>'partner_id')::bigint OR c.updated_at IS NULL
 THEN RETURN jsonb_build_object('status','consent_scope_refused'); END IF;
 UPDATE public.shopee_oauth_states SET used_at=clock_timestamp() WHERE state_hash=p_hash AND channel_account_id=a AND environment='live' AND used_at IS NULL AND expires_at>clock_timestamp()
 RETURNING id INTO st;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','consent_state_refused'); END IF;
 INSERT INTO shopee_engine_private.consent_attempts(channel_account_id,state_id,connection_id,shop_id,partner_id,generation,before_updated_at)
 VALUES(a,st,c.id,c.shop_id,c.partner_id,(s->>'generation')::integer,c.updated_at) RETURNING id INTO receipt;
 RETURN jsonb_build_object('status','claimed','channel_account_id',a,'attempt_id',receipt);
END $$;
CREATE FUNCTION shopee_engine_private.persist_engine_consent(p_account uuid,p_attempt uuid,p jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a shopee_engine_private.consent_attempts%ROWTYPE; t timestamptz; ae timestamptz; re timestamptz; n bigint; fp text;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR p->>'channel_account_id' IS DISTINCT FROM p_account::text
 OR coalesce(length(p->>'access_token_ciphertext'),0)=0 OR coalesce(length(p->>'refresh_token_ciphertext'),0)=0
 OR p->>'last_refreshed_at' IS NOT NULL THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 t:=(p->>'last_authenticated_at')::timestamptz; ae:=(p->>'access_token_expires_at')::timestamptz; re:=(p->>'refresh_token_expires_at')::timestamptz;
 IF t IS NULL OR ae IS NULL OR re IS NULL OR ae<=t OR re<=t OR t>clock_timestamp()+interval '60 seconds'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','consent_scope_refused'); END IF;
 SELECT * INTO a FROM shopee_engine_private.consent_attempts WHERE id=p_attempt AND channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR a.state<>'claimed' OR t<a.claimed_at OR (p->>'shop_id')::bigint IS DISTINCT FROM a.shop_id OR (p->>'partner_id')::bigint IS DISTINCT FROM a.partner_id
 THEN RETURN jsonb_build_object('status','consent_receipt_refused'); END IF;
 UPDATE public.shopee_oauth_connections SET access_token_ciphertext=p->>'access_token_ciphertext',refresh_token_ciphertext=p->>'refresh_token_ciphertext',
 access_token_expires_at=ae,refresh_token_expires_at=re,last_authenticated_at=t,last_refreshed_at=NULL,
 authorization_expires_at=(p->>'authorization_expires_at')::timestamptz,shop_status=p->>'shop_status',shop_name=p->>'shop_name',region=p->>'region',
 main_account_id=(p->>'main_account_id')::bigint,merchant_id=(p->>'merchant_id')::bigint,updated_at=clock_timestamp()
 WHERE id=a.connection_id AND channel_account_id=p_account AND environment='live' AND shop_id=a.shop_id AND partner_id=a.partner_id AND updated_at=a.before_updated_at;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RETURN jsonb_build_object('status','consent_version_conflict'); END IF;
 fp:=encode(sha256(convert_to(jsonb_build_array(p->>'access_token_ciphertext',p->>'refresh_token_ciphertext',extract(epoch FROM ae),extract(epoch FROM re),extract(epoch FROM t))::text,'UTF8')),'hex');
 UPDATE shopee_engine_private.consent_attempts SET state='persisted',persisted_at=t,persisted_fingerprint=fp WHERE id=a.id;
 RETURN jsonb_build_object('status','persisted');
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.claim_engine_consent(text),shopee_engine_private.persist_engine_consent(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION shopee_engine_private.claim_engine_consent(text),shopee_engine_private.persist_engine_consent(uuid,uuid,jsonb) TO service_role;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'u03_refresh_executor','SET') OR pg_has_role(current_user,'u03_refresh_executor','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT u03_refresh_executor TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA shopee_engine_private TO u03_refresh_executor;
ALTER FUNCTION shopee_engine_private.claim_engine_consent(text) OWNER TO u03_refresh_executor;
ALTER FUNCTION shopee_engine_private.persist_engine_consent(uuid,uuid,jsonb) OWNER TO u03_refresh_executor;
REVOKE CREATE ON SCHEMA shopee_engine_private FROM u03_refresh_executor;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR u03_refresh_executor FROM %I',current_user);
  IF pg_has_role(current_user,'u03_refresh_executor','SET') OR pg_has_role(current_user,'u03_refresh_executor','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;

CREATE FUNCTION public.claim_shopee_engine_consent(p_hash text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.claim_engine_consent($1)
$$;
CREATE FUNCTION public.persist_shopee_engine_consent(p_account uuid,p_attempt uuid,p jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.persist_engine_consent($1,$2,$3)
$$;
REVOKE ALL ON FUNCTION public.claim_shopee_engine_consent(text),public.persist_shopee_engine_consent(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.claim_shopee_engine_consent(text),public.persist_shopee_engine_consent(uuid,uuid,jsonb) TO service_role;

-- Outstanding consent blocks acquisition/finalization, even on expired state.
-- No automatic retry/reconciliation on an ambiguous external result.
CREATE FUNCTION shopee_engine_private.guard_consent_drain() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.from_mode='transitioning' AND EXISTS(SELECT 1 FROM shopee_engine_private.consent_attempts WHERE channel_account_id=NEW.channel_account_id AND state='claimed')
 THEN RAISE EXCEPTION 'consent not reconciled' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_consent_drain() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER z_engine_consent_drain BEFORE INSERT ON shopee_engine_private.transitions FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_consent_drain();

CREATE FUNCTION shopee_engine_private.guard_consent_work() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_TABLE_NAME='shopee_cycle_state' THEN
  IF NEW.lease_id IS NULL OR NEW.lease_id IS NOT DISTINCT FROM OLD.lease_id THEN RETURN NEW; END IF;
 ELSE
  IF NOT NEW.enabled OR NEW.paused THEN RETURN NEW; END IF;
  -- Author and consent use the same account row lock before admission.
  PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=NEW.channel_account_id FOR UPDATE;
 END IF;
 IF EXISTS(SELECT 1 FROM shopee_engine_private.consent_attempts WHERE channel_account_id=NEW.channel_account_id AND state='claimed')
 THEN RAISE EXCEPTION 'open consent blocks new work' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_consent_work() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER u03_consent_lease_guard BEFORE UPDATE ON public.shopee_cycle_state FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_consent_work();
CREATE TRIGGER u03_consent_policy_guard BEFORE INSERT ON public.shopee_cycle_policy_revisions FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_consent_work();
