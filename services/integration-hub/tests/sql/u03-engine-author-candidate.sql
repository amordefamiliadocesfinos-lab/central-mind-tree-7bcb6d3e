-- Disposable U03.2b candidate. Requires existing D11 authoring contract.
-- Only BEGIN transition is exposed in the fixture. No finalization or runtime
-- activation; a string reference is not proof of drain or legacy isolation.
GRANT USAGE ON SCHEMA shopee_engine_private TO d11_policy_author;
GRANT SELECT,INSERT ON shopee_engine_private.transitions TO d11_policy_author;
GRANT SELECT(name) ON public.channel_accounts TO d11_policy_author;
GRANT EXECUTE ON FUNCTION public.read_shopee_engine_scope(uuid) TO d11_policy_author;
CREATE POLICY engine_author_read ON shopee_engine_private.transitions FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY engine_author_begin ON shopee_engine_private.transitions FOR INSERT TO d11_policy_author
 WITH CHECK(authorized_by=(SELECT d11_policy_private.request_actor()) AND to_mode='transitioning'
 AND drain_evidence_ref IS NULL);
-- No UPDATE/DELETE/TRUNCATE privilege or new capability grant.
CREATE FUNCTION d11_policy_private.begin_engine_transition(
 p_account uuid,p_expected_generation integer,p_request uuid,p_evidence text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=d11_policy_private.request_actor();
 s jsonb; prior shopee_engine_private.transitions%ROWTYPE; n bigint; initialized boolean:=false; epoch_now bigint;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities
   WHERE auth_user_id=actor AND capability='shopee_manage_cycle_policy' AND active AND revoked_at IS NULL)
 OR (SELECT count(*) FROM public.app_users WHERE auth_user_id=actor AND is_active)<>1
 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 IF p_account IS NULL OR p_account NOT IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
 OR p_expected_generation IS NULL OR p_expected_generation<0 OR p_expected_generation=2147483647
 OR p_request IS NULL OR p_evidence IS NULL OR length(p_evidence) NOT BETWEEN 1 AND 300
 OR p_evidence !~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 -- Preserve canonical cycle lock order. The state must already exist; no
 -- caller-supplied cursor, lease, actor, shop, mode or time is accepted.
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN
  -- Adão may have no generic cycle row yet. Initialize only the exact
  -- verified legacy identity, before any policy or lease exists.
  s:=public.read_shopee_engine_scope(p_account);
  IF p_expected_generation<>0 OR s IS NULL OR s->>'mode' IS DISTINCT FROM 'legacy' OR s->>'generation' IS DISTINCT FROM '0'
  THEN RETURN jsonb_build_object('status','account_state_missing'); END IF;
  epoch_now:=floor(extract(epoch FROM clock_timestamp()))::bigint;
  INSERT INTO public.shopee_cycle_state(channel_account_id,time_from,time_to)
   VALUES(p_account,epoch_now-604800,epoch_now-30) ON CONFLICT DO NOTHING;
  initialized:=FOUND;
  PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','account_state_missing'); END IF;
 END IF;
 PERFORM 1 FROM public.app_admin_capabilities
 WHERE auth_user_id=actor AND capability='shopee_manage_cycle_policy' AND active AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN
  IF initialized THEN RAISE EXCEPTION 'author revoked during initialization' USING ERRCODE='23514'; END IF;
  RETURN jsonb_build_object('status','author_refused'); END IF;
 PERFORM 1 FROM public.app_users WHERE auth_user_id=actor AND is_active FOR SHARE;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN
  IF initialized THEN RAISE EXCEPTION 'author inactive during initialization' USING ERRCODE='23514'; END IF;
  RETURN jsonb_build_object('status','author_refused'); END IF;
 s:=public.read_shopee_engine_scope(p_account);
 IF s IS NULL THEN RETURN jsonb_build_object('status','account_refused'); END IF;
 SELECT * INTO prior FROM shopee_engine_private.transitions WHERE request_id=p_request;
 IF FOUND THEN
   IF prior.channel_account_id=p_account AND prior.authorized_by=actor
     AND prior.generation=p_expected_generation+1 AND prior.to_mode='transitioning'
     AND prior.evidence_ref=p_evidence
   THEN RETURN jsonb_build_object('status','already_recorded','generation',prior.generation,
     'current_generation',(s->>'generation')::integer,'current_mode',s->>'mode'); END IF;
   RETURN jsonb_build_object('status','request_collision');
 END IF;
 IF (s->>'generation')::integer<>p_expected_generation THEN
 RETURN jsonb_build_object('status','generation_conflict','current_generation',(s->>'generation')::integer); END IF;
 IF s->>'mode' NOT IN ('legacy','d11') THEN RETURN jsonb_build_object('status','transition_in_progress'); END IF;
 INSERT INTO shopee_engine_private.transitions(channel_account_id,generation,shop_id,partner_id,from_mode,to_mode,
 request_id,authorized_by,evidence_ref)
 VALUES(p_account,p_expected_generation+1,(s->>'shop_id')::bigint,(s->>'partner_id')::bigint,
 s->>'mode','transitioning',p_request,actor,p_evidence);
 RETURN jsonb_build_object('status','recorded','generation',p_expected_generation+1,'current_mode','transitioning');
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('status','request_collision');
 WHEN check_violation OR foreign_key_violation THEN RETURN jsonb_build_object('status','transition_refused');
END $$;
REVOKE ALL ON FUNCTION d11_policy_private.begin_engine_transition(uuid,integer,uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION d11_policy_private.begin_engine_transition(uuid,integer,uuid,text) TO authenticated;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT d11_policy_author TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA d11_policy_private TO d11_policy_author;
ALTER FUNCTION d11_policy_private.begin_engine_transition(uuid,integer,uuid,text) OWNER TO d11_policy_author;
REVOKE CREATE ON SCHEMA d11_policy_private FROM d11_policy_author;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR d11_policy_author FROM %I',current_user);
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;
CREATE FUNCTION public.begin_shopee_engine_transition(p_account uuid,p_expected_generation integer,p_request uuid,p_evidence text)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN auth.uid() IS NOT NULL AND auth.uid()=d11_policy_private.request_actor()
 THEN d11_policy_private.begin_engine_transition($1,$2,$3,$4)
 ELSE jsonb_build_object('status','author_refused') END;
$$;
REVOKE ALL ON FUNCTION public.begin_shopee_engine_transition(uuid,integer,uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.begin_shopee_engine_transition(uuid,integer,uuid,text) TO authenticated;
-- Do not deploy: legacy runtime is not yet fenced; this candidate cannot be
-- used as an operational pause, grant of migration authority, or drain proof.
