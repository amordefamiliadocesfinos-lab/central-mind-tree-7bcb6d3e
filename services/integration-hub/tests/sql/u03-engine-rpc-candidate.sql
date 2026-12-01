-- U03.3 disposable RPC contract. No production grants or migration.
-- Existing service_role can invoke only these façades. Token receipt mutation
-- is owned by a dedicated no-login, non-bypass role, not exposed to browsers.
CREATE FUNCTION public.read_shopee_engine_lease(p_account uuid,p_lease uuid,p_revision integer)
 RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; v public.shopee_cycle_state%ROWTYPE;
BEGIN
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account;
 s:=public.read_shopee_engine_scope(p_account);
 IF s IS NULL OR s->>'mode' IS DISTINCT FROM 'd11' OR v.channel_account_id IS NULL OR v.halted_code IS NOT NULL
 OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'discover')
 THEN RETURN NULL; END IF;
 RETURN s||jsonb_build_object('lease_id',p_lease,'revision',p_revision);
END $$;
CREATE FUNCTION public.claim_shopee_engine_effect(p_account uuid,p_lease uuid,p_revision integer,p_shop bigint,p_partner bigint,p_generation integer,
 p_action text,p_order text,p_package text,p_hash text,p_observation uuid)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.claim_engine_effect($1,$4,$5,$6,$2,$3,$7,$8,$9,$10,$11)
$$;
GRANT EXECUTE ON FUNCTION shopee_engine_private.lock_effect_scope(uuid,bigint,bigint,text,integer,uuid,integer),
 shopee_engine_private.claim_engine_effect(uuid,bigint,bigint,integer,uuid,integer,text,text,text,text,uuid) TO service_role;
-- Deferred trigger executes under service_role at commit. Read-only receipt
-- metadata is necessary; never grant direct receipt mutation.
GRANT SELECT ON shopee_engine_private.refresh_attempts TO service_role;

CREATE ROLE u03_refresh_executor NOLOGIN NOBYPASSRLS;
GRANT USAGE ON SCHEMA public,shopee_engine_private TO u03_refresh_executor;
GRANT SELECT(id,name,is_active,platform_id) ON public.channel_accounts TO u03_refresh_executor;
GRANT SELECT(id,name,is_active,parent_id,group_type) ON public.digital_platforms TO u03_refresh_executor;
GRANT SELECT ON public.shopee_cycle_policy_revisions,public.shopee_cycle_state TO u03_refresh_executor;
GRANT UPDATE(updated_at) ON public.shopee_cycle_state TO u03_refresh_executor;
-- SELECT * in the existing private refresh function reads the connection
-- within the definer only. No login or direct client membership exists.
GRANT SELECT ON public.shopee_oauth_connections TO u03_refresh_executor;
GRANT UPDATE(access_token_ciphertext,refresh_token_ciphertext,access_token_expires_at,refresh_token_expires_at,last_refreshed_at,updated_at)
 ON public.shopee_oauth_connections TO u03_refresh_executor;
GRANT SELECT ON shopee_engine_private.transitions TO u03_refresh_executor;
GRANT SELECT,INSERT ON shopee_engine_private.refresh_attempts TO u03_refresh_executor;
GRANT UPDATE(state,resolved_at,persisted_refreshed_at,persisted_fingerprint) ON shopee_engine_private.refresh_attempts TO u03_refresh_executor;
CREATE POLICY u03_exec_account ON public.channel_accounts FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_platform ON public.digital_platforms FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_policy ON public.shopee_cycle_policy_revisions FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_state_read ON public.shopee_cycle_state FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_state_lock ON public.shopee_cycle_state FOR UPDATE TO u03_refresh_executor USING(true) WITH CHECK(false);
CREATE POLICY u03_exec_oauth_read ON public.shopee_oauth_connections FOR SELECT TO u03_refresh_executor USING(environment='live');
CREATE POLICY u03_exec_oauth_write ON public.shopee_oauth_connections FOR UPDATE TO u03_refresh_executor USING(environment='live') WITH CHECK(environment='live');
CREATE POLICY u03_exec_transitions ON shopee_engine_private.transitions FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_receipt_read ON shopee_engine_private.refresh_attempts FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_receipt_insert ON shopee_engine_private.refresh_attempts FOR INSERT TO u03_refresh_executor WITH CHECK(state='claimed');
CREATE POLICY u03_exec_receipt_resolve ON shopee_engine_private.refresh_attempts FOR UPDATE TO u03_refresh_executor USING(state='claimed') WITH CHECK(state IN ('persisted','uncertain'));
GRANT EXECUTE ON FUNCTION public.read_shopee_engine_scope(uuid),public.check_shopee_engine_scope(uuid,bigint,bigint,text,integer),
 public.read_shopee_cycle_policy(uuid),public.admit_shopee_cycle_policy(uuid,text),public.check_shopee_cycle_policy_lease(uuid,uuid,integer,text),
 shopee_engine_private.lock_effect_scope(uuid,bigint,bigint,text,integer,uuid,integer) TO u03_refresh_executor;
GRANT EXECUTE ON FUNCTION shopee_engine_private.claim_engine_refresh(uuid,bigint,bigint,integer,uuid,integer,timestamptz),
 shopee_engine_private.persist_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz),
 shopee_engine_private.mark_engine_refresh_uncertain(uuid,uuid) TO service_role;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'u03_refresh_executor','SET') OR pg_has_role(current_user,'u03_refresh_executor','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT u03_refresh_executor TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA shopee_engine_private TO u03_refresh_executor;
ALTER FUNCTION shopee_engine_private.claim_engine_refresh(uuid,bigint,bigint,integer,uuid,integer,timestamptz) SECURITY DEFINER;
ALTER FUNCTION shopee_engine_private.persist_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz) SECURITY DEFINER;
ALTER FUNCTION shopee_engine_private.mark_engine_refresh_uncertain(uuid,uuid) SECURITY DEFINER;
ALTER FUNCTION shopee_engine_private.claim_engine_refresh(uuid,bigint,bigint,integer,uuid,integer,timestamptz) OWNER TO u03_refresh_executor;
ALTER FUNCTION shopee_engine_private.persist_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz) OWNER TO u03_refresh_executor;
ALTER FUNCTION shopee_engine_private.mark_engine_refresh_uncertain(uuid,uuid) OWNER TO u03_refresh_executor;
REVOKE CREATE ON SCHEMA shopee_engine_private FROM u03_refresh_executor;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR u03_refresh_executor FROM %I',current_user);
  IF pg_has_role(current_user,'u03_refresh_executor','SET') OR pg_has_role(current_user,'u03_refresh_executor','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;

CREATE FUNCTION public.claim_shopee_engine_refresh(p_account uuid,p_lease uuid,p_revision integer,p_shop bigint,p_partner bigint,p_generation integer,p_before timestamptz)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.claim_engine_refresh($1,$4,$5,$6,$2,$3,$7)
$$;
CREATE FUNCTION public.persist_shopee_engine_refresh(p_account uuid,p_attempt uuid,p_access_ciphertext text,p_refresh_ciphertext text,p_access_expires timestamptz,p_refresh_expires timestamptz,p_refreshed timestamptz)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.persist_engine_refresh($1,$2,$3,$4,$5,$6,$7)
$$;
CREATE FUNCTION public.mark_shopee_engine_refresh_uncertain(p_account uuid,p_attempt uuid)
 RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.mark_engine_refresh_uncertain($1,$2)
$$;
REVOKE ALL ON FUNCTION public.read_shopee_engine_lease(uuid,uuid,integer),
 public.claim_shopee_engine_effect(uuid,uuid,integer,bigint,bigint,integer,text,text,text,text,uuid),
 public.claim_shopee_engine_refresh(uuid,uuid,integer,bigint,bigint,integer,timestamptz),
 public.persist_shopee_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz),
 public.mark_shopee_engine_refresh_uncertain(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.read_shopee_engine_lease(uuid,uuid,integer),
 public.claim_shopee_engine_effect(uuid,uuid,integer,bigint,bigint,integer,text,text,text,text,uuid),
 public.claim_shopee_engine_refresh(uuid,uuid,integer,bigint,bigint,integer,timestamptz),
 public.persist_shopee_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz),
 public.mark_shopee_engine_refresh_uncertain(uuid,uuid) TO service_role;
-- Production role ownership/membership and real RLS need separate preflight.
