-- Disposable only. Derived from existing D11 acquisition; explicit mode and generation.
-- Disposable candidate based on 20261109214500_f5_cycle_lease_account_scope_adao.sql.
-- Only admission, revision binding and expiration differ. NOT a production migration.
CREATE FUNCTION shopee_engine_private.acquire_mode_cycle(p_channel_account_id uuid,p_mode text,p_generation integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v public.shopee_cycle_state%ROWTYPE;
  v_candidate text;
  v_policy jsonb;
  v_legacy boolean := p_mode='legacy';
  s jsonb;
  v_now bigint := floor(extract(epoch FROM clock_timestamp()))::bigint;
BEGIN
  s:=public.read_shopee_engine_scope(p_channel_account_id);
  IF s IS NULL OR NOT public.check_shopee_engine_scope(p_channel_account_id,(s->>'shop_id')::bigint,(s->>'partner_id')::bigint,p_mode,p_generation)
  THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
  -- Preserve identity checks for legacy compatibility; mode chooses admission.
  IF v_legacy THEN
  IF NOT EXISTS (
      SELECT 1 FROM public.channel_accounts ca
      JOIN public.digital_platforms dp ON dp.id=ca.platform_id
      JOIN public.shopee_oauth_connections oc ON oc.channel_account_id=ca.id
      WHERE ca.id=p_channel_account_id AND ca.is_active
        AND dp.id=ca.platform_id AND dp.is_active
        AND dp.group_type='marketplace' AND dp.parent_id IS NULL
        AND lower(dp.name) LIKE 'shopee%'
        AND oc.environment='live' AND oc.partner_id=2047685
        AND (
          (ca.id='8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid
           AND ca.name='SHOPEE VIVIANE' AND oc.shop_id=531736366)
          OR
          (ca.id='b4027369-5abf-4ac1-ab24-862334fae892'::uuid
           AND ca.name='SHOPEE ADÃO' AND oc.shop_id=1156446003)
        )
    ) THEN RETURN jsonb_build_object('status','account_refused'); END IF;
  ELSE
    v_policy:=public.admit_shopee_cycle_policy(p_channel_account_id,'discover');
    IF v_policy IS NULL OR (v_policy->>'expires_at')::timestamptz<=clock_timestamp()+interval '90 seconds'
    THEN RETURN jsonb_build_object('status','account_refused'); END IF;
  END IF;
  INSERT INTO public.shopee_cycle_state(channel_account_id,time_from,time_to)
    VALUES(p_channel_account_id,CASE WHEN v_legacy THEN v_now-7*86400 ELSE
      greatest(v_now-7*86400,least((v_policy->>'history_cutoff')::bigint,v_now-31)) END,v_now-30) ON CONFLICT DO NOTHING;
  SELECT * INTO v FROM public.shopee_cycle_state
    WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  s:=public.read_shopee_engine_scope(p_channel_account_id);
  IF s IS NULL OR NOT public.check_shopee_engine_scope(p_channel_account_id,(s->>'shop_id')::bigint,(s->>'partner_id')::bigint,p_mode,p_generation)
  THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
  IF NOT v_legacy THEN
    -- Re-read after acquiring the existing account state row lock.
    v_policy:=public.admit_shopee_cycle_policy(p_channel_account_id,'discover');
    IF v_policy IS NULL OR (v_policy->>'expires_at')::timestamptz<=clock_timestamp()+interval '90 seconds'
    THEN RETURN jsonb_build_object('status','account_refused'); END IF;
  END IF;
  IF v.halted_code IS NOT NULL THEN RETURN jsonb_build_object('status','account_halted'); END IF;
  IF v.lease_expires_at > clock_timestamp() THEN RETURN jsonb_build_object('status','busy'); END IF;
  -- Expiration releases only the worker lease. Document claims NEVER expire.
  -- A dead worker's selected order is quarantined, not retried automatically.
  IF v.candidate_order_sn IS NOT NULL THEN
    UPDATE public.shopee_cycle_orders SET state='blocked',last_code='worker_lost_requires_review'
      WHERE channel_account_id=p_channel_account_id AND order_sn=v.candidate_order_sn;
  END IF;
  SELECT q.order_sn INTO v_candidate FROM public.shopee_cycle_orders q
    WHERE q.channel_account_id=p_channel_account_id AND q.state='pending'
    ORDER BY q.last_checked_at NULLS FIRST,q.order_sn LIMIT 1;
  UPDATE public.shopee_cycle_orders SET last_checked_at=clock_timestamp()
    WHERE channel_account_id=p_channel_account_id AND order_sn=v_candidate;
  UPDATE public.shopee_cycle_state SET lease_id=gen_random_uuid(),
    lease_expires_at=CASE WHEN v_legacy THEN clock_timestamp()+interval '5 minutes'
      ELSE least(clock_timestamp()+interval '5 minutes',(v_policy->>'expires_at')::timestamptz) END,
    lease_policy_revision=CASE WHEN v_legacy THEN NULL ELSE (v_policy->>'revision')::integer END,
    candidate_order_sn=v_candidate,updated_at=clock_timestamp()
    WHERE channel_account_id=p_channel_account_id RETURNING * INTO v;
  RETURN jsonb_build_object('status','acquired','lease_id',v.lease_id,'expires_at',v.lease_expires_at,
    'time_from',v.time_from,'time_to',v.time_to,'cursor',v.cursor,'candidate_order_sn',v_candidate)
    || CASE WHEN v_legacy THEN '{}'::jsonb ELSE jsonb_build_object('policy_revision',v.lease_policy_revision) END;
END $function$
;

REVOKE ALL ON FUNCTION shopee_engine_private.acquire_mode_cycle(uuid,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION shopee_engine_private.acquire_mode_cycle(uuid,text,integer),
 shopee_engine_private.lock_effect_scope(uuid,bigint,bigint,text,integer,uuid,integer) TO service_role;
-- Old call contract remains generation zero only. It cannot acquire for a
-- migrated account or for an account in transition. New D11 path is explicit.
CREATE OR REPLACE FUNCTION public.acquire_shopee_cycle(p_channel_account_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb;
BEGIN
 s:=public.read_shopee_engine_scope(p_channel_account_id);
 IF s IS NULL OR (s->>'generation')::integer<>0 OR s->>'mode' NOT IN ('legacy','d11')
 THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
 RETURN shopee_engine_private.acquire_mode_cycle(p_channel_account_id,s->>'mode',0);
END $$;
CREATE FUNCTION public.acquire_shopee_engine_preflight(p_account uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; p jsonb; x jsonb; l uuid; rev integer; sn text;
BEGIN
 s:=public.read_shopee_engine_scope(p_account);
 IF s IS NULL OR s->>'mode' IS DISTINCT FROM 'd11'
 THEN RETURN jsonb_build_object('status','account_refused'); END IF;
 p:=public.admit_shopee_cycle_policy(p_account,'intake');
 IF p IS NULL THEN RETURN jsonb_build_object('status','account_refused'); END IF;
 x:=shopee_engine_private.acquire_mode_cycle(p_account,'d11',(s->>'generation')::integer);
 IF x->>'status' IS DISTINCT FROM 'acquired' THEN RETURN x; END IF;
 l:=(x->>'lease_id')::uuid; rev:=(x->>'policy_revision')::integer; sn:=x->>'candidate_order_sn';
 p:=public.admit_shopee_cycle_policy(p_account,'intake');
 IF p IS NULL OR rev IS DISTINCT FROM (p->>'revision')::integer
 OR NOT shopee_engine_private.lock_effect_scope(p_account,(s->>'shop_id')::bigint,(s->>'partner_id')::bigint,'d11',(s->>'generation')::integer,l,rev)
 OR NOT public.check_shopee_cycle_policy_lease(p_account,l,rev,'intake')
 THEN RAISE EXCEPTION 'universal acquire refused after lock' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('status','acquired','channel_account_id',p_account,'lease_id',l,'policy_revision',rev,
 'candidate_order_sn',sn,'expires_at',x->>'expires_at','work_budget_ms',(p->>'work_budget_ms')::integer,
 'engine_generation',(s->>'generation')::integer);
END $$;
CREATE FUNCTION public.select_shopee_engine_account()
 RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a uuid; d boolean;
BEGIN
 SELECT x.channel_account_id,coalesce(v.d11_next_discovery,true) INTO a,d
 FROM (SELECT DISTINCT channel_account_id FROM public.shopee_cycle_policy_revisions) x
 JOIN public.shopee_cycle_state v ON v.channel_account_id=x.channel_account_id
 WHERE public.read_shopee_engine_scope(x.channel_account_id)->>'mode'='d11'
 AND v.halted_code IS NULL AND (v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp())
 AND public.admit_shopee_cycle_policy(x.channel_account_id,'intake') IS NOT NULL
 AND (public.admit_shopee_cycle_policy(x.channel_account_id,'discover')->>'expires_at')::timestamptz>clock_timestamp()+interval '90 seconds'
 ORDER BY v.updated_at NULLS FIRST,x.channel_account_id LIMIT 1;
 IF a IS NULL THEN RETURN jsonb_build_object('status','no_admitted_account'); END IF;
 RETURN jsonb_build_object('status','selected','account_id',a,'discovery_turn',d);
END $$;
REVOKE ALL ON FUNCTION public.acquire_shopee_engine_preflight(uuid),public.select_shopee_engine_account() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.acquire_shopee_engine_preflight(uuid),public.select_shopee_engine_account() TO service_role;
-- Do not yet select migrated accounts from the running Hub: other D11 RPCs
-- still need mode-based admission and runtime drain/reauthorization gates.
