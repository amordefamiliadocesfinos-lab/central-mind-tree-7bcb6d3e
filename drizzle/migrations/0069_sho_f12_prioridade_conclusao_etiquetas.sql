-- SHO-F12: bounded completion preference within the existing D11 account queue.
-- No new effect, writer, permission, cadence, lease, or eligibility.
CREATE OR REPLACE FUNCTION shopee_engine_private.acquire_mode_cycle(p_channel_account_id uuid, p_mode text, p_generation integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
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
  -- Discovery owns an account lease, not a processing candidate. Do not
  -- advance an unprocessed order's queue age or quarantine it on a lost
  -- discovery worker. Legacy acquisition and prior expired-candidate
  -- quarantine remain unchanged.
  IF v_legacy OR NOT coalesce(v.d11_next_discovery,true) THEN
    SELECT q.order_sn INTO v_candidate FROM public.shopee_cycle_orders q
      WHERE q.channel_account_id=p_channel_account_id AND q.state='pending'
      -- Scheduling hint only: a durable success earns a finite age bonus.
      -- Never authorize transport or attachment from an old attempt.
      -- Unseen orders keep NULL-first priority. Legacy and discovery unchanged.
      ORDER BY q.last_checked_at - CASE
        WHEN v_legacy OR coalesce(v_policy->'capabilities'->>'label','false')<>'true'
          OR q.last_checked_at>clock_timestamp()-interval '2 minutes' THEN interval '0 seconds'
        WHEN EXISTS (
          SELECT 1 FROM public.shopee_shipping_document_attempts t
          JOIN public.orders o ON o.id=t.order_id
            AND o.channel_account_id=q.channel_account_id AND o.order_number=q.order_sn
            AND o.channel='shopee' AND o.sale_origin='shopee_open_platform'
            AND o.deleted_at IS NULL AND o.status NOT IN ('cancelado','finalizado')
            AND o.operational_status IN ('todo','preparing')
          WHERE t.channel_account_id=q.channel_account_id AND t.order_sn=q.order_sn
            AND t.shop_id=(v_policy->>'shop_id')::bigint AND t.state='succeeded'
        ) THEN interval '120 minutes'
        WHEN EXISTS (
          SELECT 1 FROM public.shopee_shipping_arrangement_attempts t
          JOIN public.orders o ON o.id=t.order_id
            AND o.channel_account_id=q.channel_account_id AND o.order_number=q.order_sn
            AND o.channel='shopee' AND o.sale_origin='shopee_open_platform'
            AND o.deleted_at IS NULL AND o.status NOT IN ('cancelado','finalizado')
            AND o.operational_status IN ('todo','preparing')
          WHERE t.channel_account_id=q.channel_account_id AND t.order_sn=q.order_sn
            AND t.shop_id=(v_policy->>'shop_id')::bigint AND t.state='succeeded'
        ) THEN interval '30 minutes'
        ELSE interval '0 seconds'
      END NULLS FIRST, q.last_checked_at NULLS FIRST,q.order_sn LIMIT 1;
    UPDATE public.shopee_cycle_orders SET last_checked_at=clock_timestamp()
      WHERE channel_account_id=p_channel_account_id AND order_sn=v_candidate;
  END IF;
  UPDATE public.shopee_cycle_state SET lease_id=gen_random_uuid(),
    lease_expires_at=CASE WHEN v_legacy THEN clock_timestamp()+interval '5 minutes'
      ELSE least(clock_timestamp()+interval '5 minutes',(v_policy->>'expires_at')::timestamptz) END,
    lease_policy_revision=CASE WHEN v_legacy THEN NULL ELSE (v_policy->>'revision')::integer END,
    candidate_order_sn=v_candidate,updated_at=clock_timestamp()
    WHERE channel_account_id=p_channel_account_id RETURNING * INTO v;
  RETURN jsonb_build_object('status','acquired','lease_id',v.lease_id,'expires_at',v.lease_expires_at,
    'time_from',v.time_from,'time_to',v.time_to,'cursor',v.cursor,'candidate_order_sn',v_candidate)
    || CASE WHEN v_legacy THEN '{}'::jsonb ELSE jsonb_build_object('policy_revision',v.lease_policy_revision) END;
END $function$;
