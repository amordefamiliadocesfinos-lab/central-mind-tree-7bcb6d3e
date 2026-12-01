-- U03.2 candidate internal acquisition adapter, disposable only.
-- Delegates to the canonical D11 acquisition function in the SAME transaction.
-- Does not replace/expose old RPC or enable migrated legacy accounts.
CREATE FUNCTION shopee_engine_private.acquire_engine_cycle(
 p_account uuid,p_shop bigint,p_partner bigint,p_mode text,p_generation integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 IF p_account IS NULL THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR NOT public.check_shopee_engine_scope(p_account,p_shop,p_partner,p_mode,p_generation)
 THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
 -- Until canonical acquire branches by mode, do not let a migrated account
 -- fall back to its old legacy admission (or return an unbound D11 lease).
 IF p_mode='d11' AND p_account IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
 THEN RETURN jsonb_build_object('status','engine_migrated_acquire_not_ready'); END IF;
 r:=public.acquire_shopee_cycle(p_account);
 IF r->>'status'='acquired' THEN
  IF NOT shopee_engine_private.lock_effect_scope(p_account,p_shop,p_partner,p_mode,p_generation,
    (r->>'lease_id')::uuid,(r->>'policy_revision')::integer)
  THEN RAISE EXCEPTION 'acquired lease outside engine fence' USING ERRCODE='23514'; END IF;
  RETURN r||jsonb_build_object('engine_generation',p_generation,'engine_mode',p_mode);
 END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.acquire_engine_cycle(uuid,bigint,bigint,text,integer)
 FROM PUBLIC,anon,authenticated,service_role;
-- Binding the live claim/refresh writers and denying direct legacy entrypoints
-- are separate mandatory work; no caller may use this as external permission.
