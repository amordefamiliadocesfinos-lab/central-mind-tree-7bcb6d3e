-- SHO-F12: historical terminal queue reconciliation under existing account lock.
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
  IF v_legacy THEN
    SELECT q.order_sn INTO v_candidate FROM public.shopee_cycle_orders q
      WHERE q.channel_account_id=p_channel_account_id AND q.state='pending'
      ORDER BY q.last_checked_at NULLS FIRST,q.order_sn LIMIT 1;
  ELSIF NOT coalesce(v.d11_next_discovery,true) THEN
    -- Close only recovered terminal history outside the active policy window.
    -- No new receipt, commercial effect or change to recovery markers.
    WITH historical_terminal AS MATERIALIZED (
      SELECT q.channel_account_id,q.order_sn
      FROM public.shopee_cycle_orders q
      JOIN LATERAL (
        SELECT r.payload,r.observed_at FROM public.marketplace_raw_snapshots r
        WHERE r.source='shopee_open_platform' AND r.environment='live'
          AND r.channel_account_id=q.channel_account_id AND r.external_entity_type='order'
          AND r.external_entity_id=q.order_sn AND r.endpoint='/api/v2/order/get_order_detail'
          AND r.payload#>>'{response,order_list,0,order_sn}'=q.order_sn
        ORDER BY r.observed_at DESC,r.id DESC LIMIT 1
      ) raw ON true
      WHERE q.channel_account_id=p_channel_account_id AND q.state='pending'
        AND q.recovery_lease IS NOT NULL
        AND q.last_code='d11_preflight_reconciliation_refused'
        AND raw.observed_at<=clock_timestamp()
        AND coalesce(raw.payload->>'error','')=''
        AND CASE WHEN jsonb_typeof(raw.payload#>'{response,order_list}')='array'
          THEN jsonb_array_length(raw.payload#>'{response,order_list}')=1 ELSE false END
        AND raw.payload#>>'{response,order_list,0,order_status}' IN ('CANCELLED','COMPLETED','SHIPPED','TO_CONFIRM_RECEIVE')
        AND CASE WHEN raw.payload#>>'{response,order_list,0,create_time}' ~ '^[0-9]{9,10}
    -- A task accepted by Shopee is NOT a ready PDF. Wait at least 60s before re-observing.
    -- Finite bonuses cannot permanently outrank aged ordinary work.
    -- Neither a raw deadline nor a success row authorizes a subsequent effect.
    WITH candidate AS (
      SELECT q.order_sn,q.last_checked_at,q.last_code,(q.recovery_lease IS NOT NULL) AS recovered,
        raw.first_seen,raw.created_epoch,raw.deadline_epoch,raw.order_status,raw.logistics_status,
        (evidence.ship_at IS NOT NULL) AS ship_done,evidence.ship_at,
        coalesce(evidence.task_done,false) AS task_done,
        coalesce(evidence.active_order,false) AS active_order
      FROM public.shopee_cycle_orders q
      LEFT JOIN LATERAL (
        SELECT min(r.observed_at) OVER () AS first_seen,
          CASE WHEN r.payload#>>'{response,order_list,0,create_time}' ~ '^[0-9]{9,10}$'
            THEN (r.payload#>>'{response,order_list,0,create_time}')::bigint END AS created_epoch,
          CASE WHEN r.payload#>>'{response,order_list,0,ship_by_date}' ~ '^[0-9]{9,10}$'
            THEN nullif((r.payload#>>'{response,order_list,0,ship_by_date}')::bigint,0) END AS deadline_epoch,
          r.payload#>>'{response,order_list,0,order_status}' AS order_status,
          r.payload#>>'{response,order_list,0,package_list,0,logistics_status}' AS logistics_status
        FROM public.marketplace_raw_snapshots r
        WHERE r.source='shopee_open_platform' AND r.environment='live'
          AND r.channel_account_id=q.channel_account_id AND r.external_entity_type='order'
          AND r.external_entity_id=q.order_sn AND r.endpoint='/api/v2/order/get_order_detail'
          AND r.payload#>>'{response,order_list,0,order_sn}'=q.order_sn
        ORDER BY r.observed_at DESC,r.id DESC LIMIT 1
      ) raw ON true
      LEFT JOIN LATERAL (
        SELECT true AS active_order,
          (SELECT max(t.resolved_at) FROM public.shopee_shipping_arrangement_attempts t
            WHERE t.order_id=o.id AND t.channel_account_id=q.channel_account_id AND t.order_sn=q.order_sn
              AND t.shop_id=(v_policy->>'shop_id')::bigint AND t.state='succeeded') AS ship_at,
          EXISTS (SELECT 1 FROM public.shopee_shipping_document_attempts t
            WHERE t.order_id=o.id AND t.channel_account_id=q.channel_account_id AND t.order_sn=q.order_sn
              AND t.shop_id=(v_policy->>'shop_id')::bigint AND t.state='succeeded') AS task_done
        FROM public.orders o
        WHERE o.channel_account_id=q.channel_account_id AND o.order_number=q.order_sn
          AND o.channel='shopee' AND o.sale_origin='shopee_open_platform'
          AND o.deleted_at IS NULL AND o.status NOT IN ('cancelado','finalizado')
          AND o.operational_status IN ('todo','preparing')
        LIMIT 1
      ) evidence ON true
      WHERE q.channel_account_id=p_channel_account_id AND q.state='pending'
        -- A recovered order with a known immutable creation time outside the
        -- current policy cannot pass official observation. Keep it pending,
        -- preserve its markers; re-evaluate if policy or evidence changes.
        AND NOT (q.recovery_lease IS NOT NULL AND raw.created_epoch IS NOT NULL
          AND raw.created_epoch>0 AND raw.created_epoch<=(v_policy->>'history_cutoff')::bigint)
        AND CASE WHEN q.d11_next_check_at>clock_timestamp() THEN
          (shopee_engine_private.d11_progress_evidence(q.channel_account_id,q.order_sn)->>'hash') IS DISTINCT FROM q.d11_progress_hash
          ELSE true END
    ), ranked AS (
      SELECT *,
        CASE WHEN recovered AND NOT active_order THEN 2 ELSE 0 END AS commercial_lane,
        -- External waiting remains less urgent, but a finite age penalty lets
        -- old waiting orders obtain a fresh official read even under continuous
        -- eligible demand (including unsupported shipping modes).
        CASE WHEN order_status='READY_TO_SHIP' AND logistics_status='LOGISTICS_NOT_START'
            AND last_code='d11_preflight_reconciliation_refused' THEN interval '15 minutes'
          ELSE interval '0 minutes' END AS external_wait_penalty,
        CASE
          WHEN coalesce(v_policy->'capabilities'->>'label','false')='true' AND task_done THEN interval '120 minutes'
          WHEN coalesce(v_policy->'capabilities'->>'label','false')='true' AND ship_done THEN interval '90 minutes'
          WHEN coalesce(v_policy->'capabilities'->>'ship','false')='true' AND active_order AND last_code='d11_intake_written' THEN interval '60 minutes'
          ELSE interval '0 minutes'
        END AS continuation_bonus,
        CASE WHEN deadline_epoch>0 AND deadline_epoch<=v_now+7200 THEN interval '30 minutes' ELSE interval '0 minutes' END AS deadline_bonus,
        CASE WHEN last_checked_at IS NULL THEN true
          WHEN NOT task_done AND (
            (coalesce(v_policy->'capabilities'->>'label','false')='true' AND ship_done
              AND ship_at>=last_checked_at-interval '10 seconds')
            OR (coalesce(v_policy->'capabilities'->>'ship','false')='true' AND active_order AND last_code='d11_intake_written')
          ) THEN true
          WHEN order_status='READY_TO_SHIP' AND logistics_status='LOGISTICS_NOT_START'
            AND last_code='d11_preflight_reconciliation_refused'
          THEN last_checked_at<=to_timestamp(v_now)-interval '5 minutes'
          ELSE last_checked_at<=to_timestamp(v_now)-interval '60 seconds' END AS ready_hint
      FROM candidate
    )
    SELECT order_sn INTO v_candidate FROM ranked
      WHERE ready_hint
      ORDER BY commercial_lane,
        coalesce(last_checked_at,first_seen,'-infinity'::timestamptz)-continuation_bonus-deadline_bonus+external_wait_penalty,
        deadline_epoch NULLS LAST,created_epoch NULLS LAST,order_sn LIMIT 1;
  END IF;
  IF v_candidate IS NOT NULL THEN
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
          THEN (raw.payload#>>'{response,order_list,0,create_time}')::bigint BETWEEN 1 AND (v_policy->>'history_cutoff')::bigint ELSE false END
        AND NOT EXISTS (SELECT 1 FROM public.shopee_shipping_arrangement_attempts z
          WHERE z.channel_account_id=q.channel_account_id AND z.order_sn=q.order_sn AND z.state IN ('claimed','uncertain'))
        AND NOT EXISTS (SELECT 1 FROM public.shopee_shipping_document_attempts z
          WHERE z.channel_account_id=q.channel_account_id AND z.order_sn=q.order_sn AND z.state IN ('claimed','uncertain'))
      FOR UPDATE OF q SKIP LOCKED
    )
    UPDATE public.shopee_cycle_orders q SET state='complete',last_code='historical_external_terminal_reconciled'
    FROM historical_terminal h WHERE q.channel_account_id=h.channel_account_id AND q.order_sn=h.order_sn
      AND q.state='pending';
    -- Ready-time hints derived from durable queue and existing success records.
    -- A task accepted by Shopee is NOT a ready PDF. Wait at least 60s before re-observing.
    -- Finite bonuses cannot permanently outrank aged ordinary work.
    -- Neither a raw deadline nor a success row authorizes a subsequent effect.
    WITH candidate AS (
      SELECT q.order_sn,q.last_checked_at,q.last_code,(q.recovery_lease IS NOT NULL) AS recovered,
        raw.first_seen,raw.created_epoch,raw.deadline_epoch,raw.order_status,raw.logistics_status,
        (evidence.ship_at IS NOT NULL) AS ship_done,evidence.ship_at,
        coalesce(evidence.task_done,false) AS task_done,
        coalesce(evidence.active_order,false) AS active_order
      FROM public.shopee_cycle_orders q
      LEFT JOIN LATERAL (
        SELECT min(r.observed_at) OVER () AS first_seen,
          CASE WHEN r.payload#>>'{response,order_list,0,create_time}' ~ '^[0-9]{9,10}$'
            THEN (r.payload#>>'{response,order_list,0,create_time}')::bigint END AS created_epoch,
          CASE WHEN r.payload#>>'{response,order_list,0,ship_by_date}' ~ '^[0-9]{9,10}$'
            THEN nullif((r.payload#>>'{response,order_list,0,ship_by_date}')::bigint,0) END AS deadline_epoch,
          r.payload#>>'{response,order_list,0,order_status}' AS order_status,
          r.payload#>>'{response,order_list,0,package_list,0,logistics_status}' AS logistics_status
        FROM public.marketplace_raw_snapshots r
        WHERE r.source='shopee_open_platform' AND r.environment='live'
          AND r.channel_account_id=q.channel_account_id AND r.external_entity_type='order'
          AND r.external_entity_id=q.order_sn AND r.endpoint='/api/v2/order/get_order_detail'
          AND r.payload#>>'{response,order_list,0,order_sn}'=q.order_sn
        ORDER BY r.observed_at DESC,r.id DESC LIMIT 1
      ) raw ON true
      LEFT JOIN LATERAL (
        SELECT true AS active_order,
          (SELECT max(t.resolved_at) FROM public.shopee_shipping_arrangement_attempts t
            WHERE t.order_id=o.id AND t.channel_account_id=q.channel_account_id AND t.order_sn=q.order_sn
              AND t.shop_id=(v_policy->>'shop_id')::bigint AND t.state='succeeded') AS ship_at,
          EXISTS (SELECT 1 FROM public.shopee_shipping_document_attempts t
            WHERE t.order_id=o.id AND t.channel_account_id=q.channel_account_id AND t.order_sn=q.order_sn
              AND t.shop_id=(v_policy->>'shop_id')::bigint AND t.state='succeeded') AS task_done
        FROM public.orders o
        WHERE o.channel_account_id=q.channel_account_id AND o.order_number=q.order_sn
          AND o.channel='shopee' AND o.sale_origin='shopee_open_platform'
          AND o.deleted_at IS NULL AND o.status NOT IN ('cancelado','finalizado')
          AND o.operational_status IN ('todo','preparing')
        LIMIT 1
      ) evidence ON true
      WHERE q.channel_account_id=p_channel_account_id AND q.state='pending'
        -- A recovered order with a known immutable creation time outside the
        -- current policy cannot pass official observation. Keep it pending,
        -- preserve its markers; re-evaluate if policy or evidence changes.
        AND NOT (q.recovery_lease IS NOT NULL AND raw.created_epoch IS NOT NULL
          AND raw.created_epoch>0 AND raw.created_epoch<=(v_policy->>'history_cutoff')::bigint)
        AND CASE WHEN q.d11_next_check_at>clock_timestamp() THEN
          (shopee_engine_private.d11_progress_evidence(q.channel_account_id,q.order_sn)->>'hash') IS DISTINCT FROM q.d11_progress_hash
          ELSE true END
    ), ranked AS (
      SELECT *,
        CASE WHEN recovered AND NOT active_order THEN 2 ELSE 0 END AS commercial_lane,
        -- External waiting remains less urgent, but a finite age penalty lets
        -- old waiting orders obtain a fresh official read even under continuous
        -- eligible demand (including unsupported shipping modes).
        CASE WHEN order_status='READY_TO_SHIP' AND logistics_status='LOGISTICS_NOT_START'
            AND last_code='d11_preflight_reconciliation_refused' THEN interval '15 minutes'
          ELSE interval '0 minutes' END AS external_wait_penalty,
        CASE
          WHEN coalesce(v_policy->'capabilities'->>'label','false')='true' AND task_done THEN interval '120 minutes'
          WHEN coalesce(v_policy->'capabilities'->>'label','false')='true' AND ship_done THEN interval '90 minutes'
          WHEN coalesce(v_policy->'capabilities'->>'ship','false')='true' AND active_order AND last_code='d11_intake_written' THEN interval '60 minutes'
          ELSE interval '0 minutes'
        END AS continuation_bonus,
        CASE WHEN deadline_epoch>0 AND deadline_epoch<=v_now+7200 THEN interval '30 minutes' ELSE interval '0 minutes' END AS deadline_bonus,
        CASE WHEN last_checked_at IS NULL THEN true
          WHEN NOT task_done AND (
            (coalesce(v_policy->'capabilities'->>'label','false')='true' AND ship_done
              AND ship_at>=last_checked_at-interval '10 seconds')
            OR (coalesce(v_policy->'capabilities'->>'ship','false')='true' AND active_order AND last_code='d11_intake_written')
          ) THEN true
          WHEN order_status='READY_TO_SHIP' AND logistics_status='LOGISTICS_NOT_START'
            AND last_code='d11_preflight_reconciliation_refused'
          THEN last_checked_at<=to_timestamp(v_now)-interval '5 minutes'
          ELSE last_checked_at<=to_timestamp(v_now)-interval '60 seconds' END AS ready_hint
      FROM candidate
    )
    SELECT order_sn INTO v_candidate FROM ranked
      WHERE ready_hint
      ORDER BY commercial_lane,
        coalesce(last_checked_at,first_seen,'-infinity'::timestamptz)-continuation_bonus-deadline_bonus+external_wait_penalty,
        deadline_epoch NULLS LAST,created_epoch NULLS LAST,order_sn LIMIT 1;
  END IF;
  IF v_candidate IS NOT NULL THEN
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
