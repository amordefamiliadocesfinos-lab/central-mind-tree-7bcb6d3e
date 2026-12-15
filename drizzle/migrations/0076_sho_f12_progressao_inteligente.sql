-- SHO-F12 IP1: durable no-progress backoff. Scheduling hints only; no effect authority.
-- Additive, no bulk update, no new worker, no historical reactivation.
ALTER TABLE public.shopee_cycle_orders
 ADD COLUMN d11_progress_hash text CHECK (d11_progress_hash IS NULL OR d11_progress_hash ~ '^[a-f0-9]{64}$'),
 ADD COLUMN d11_progress_reason text CHECK (d11_progress_reason IN
 ('baseline_recorded','progress_observed','buyer_pickup_pending','external_release_pending','reconciliation_pending','effect_pending','preflight_pending')),
 ADD COLUMN d11_no_progress_count integer NOT NULL DEFAULT 0 CHECK (d11_no_progress_count BETWEEN 0 AND 1000),
 ADD COLUMN d11_next_check_at timestamptz;

-- Semantic state only. Receipt timestamps and request IDs do not count as progress.
-- The digest is not an official receipt and must never authorize a claim.
CREATE FUNCTION shopee_engine_private.d11_progress_evidence(p_account uuid,p_order text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $evidence$
 WITH raw AS (
  SELECT r.payload#>'{response,order_list,0}' AS o
  FROM public.marketplace_raw_snapshots r
  WHERE r.channel_account_id=p_account AND r.external_entity_id=p_order
  AND r.source='shopee_open_platform' AND r.environment='live'
  AND r.external_entity_type='order' AND r.endpoint='/api/v2/order/get_order_detail'
  AND r.payload#>>'{response,order_list,0,order_sn}'=p_order
  ORDER BY r.observed_at DESC,r.id DESC LIMIT 1
 ), semantic AS (
  SELECT jsonb_build_object(
   'order_status',(SELECT o->>'order_status' FROM raw),
   'logistics_status',(SELECT o#>>'{package_list,0,logistics_status}' FROM raw),
   'package',(SELECT o#>>'{package_list,0,package_number}' FROM raw),
   'carrier',(SELECT o->>'shipping_carrier' FROM raw),
   'invoice',(SELECT o#>>'{invoice_data,status}' FROM raw),
   'split_up',(SELECT o->'split_up' FROM raw),
   'orders',coalesce((SELECT jsonb_agg(jsonb_build_array(o.id,o.status,o.operational_status,o.deleted_at IS NOT NULL) ORDER BY o.id)
    FROM public.orders o WHERE o.channel_account_id=p_account AND o.order_number=p_order),'[]'::jsonb),
   'ship',coalesce((SELECT jsonb_agg(jsonb_build_array(a.id,a.state,a.outcome_source) ORDER BY a.id)
    FROM public.shopee_shipping_arrangement_attempts a WHERE a.channel_account_id=p_account AND a.order_sn=p_order),'[]'::jsonb),
   'task',coalesce((SELECT jsonb_agg(jsonb_build_array(a.id,a.state,a.outcome_source) ORDER BY a.id)
    FROM public.shopee_shipping_document_attempts a WHERE a.channel_account_id=p_account AND a.order_sn=p_order),'[]'::jsonb),
   'labels',coalesce((SELECT jsonb_agg(d.id ORDER BY d.id) FROM public.order_documents d JOIN public.orders o ON o.id=d.order_id
    WHERE o.channel_account_id=p_account AND o.order_number=p_order AND d.document_type='shipping_label'),'[]'::jsonb)
  ) AS evidence
 )
 SELECT jsonb_build_object('hash',encode(sha256(convert_to(evidence::text,'UTF8')),'hex'),
 'carrier',evidence->>'carrier','logistics_status',evidence->>'logistics_status','order_status',evidence->>'order_status') FROM semantic
$evidence$;
REVOKE ALL ON FUNCTION shopee_engine_private.d11_progress_evidence(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION shopee_engine_private.d11_progress_evidence(uuid,text) TO service_role;

-- Preserve 0075 ordering; wait for backoff unless semantic state has changed.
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

CREATE OR REPLACE FUNCTION public.finish_shopee_d11_preflight(p_account uuid, p_lease uuid, p_revision integer, p_candidate text, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_cycle_state%ROWTYPE; e jsonb; o uuid; pkg text; key text; n bigint;
 result jsonb; progress jsonb; prior public.shopee_cycle_orders%ROWTYPE; streak integer; reason text; delay_minutes integer;
BEGIN
 IF p_account IS NULL OR p_lease IS NULL OR p_revision IS NULL OR p_revision<1
   
   OR p_code IS NULL OR p_code NOT IN ('d11_preflight_verified_existing','d11_preflight_no_candidate',
     'd11_preflight_scope_refused','d11_preflight_budget_exhausted','d11_preflight_observation_refused',
     'd11_preflight_reconciliation_refused','d11_preflight_unavailable','d11_intake_written',
     'd11_effect_pending','d11_effect_requires_review','d11_label_available','d11_oauth_refreshed','d11_oauth_refresh_not_admitted','cycle_refresh_or_discovery_uncertain')
   OR (p_code NOT IN ('d11_oauth_refreshed','d11_oauth_refresh_not_admitted','cycle_refresh_or_discovery_uncertain')
      AND ((p_candidate IS NULL) IS DISTINCT FROM (p_code='d11_preflight_no_candidate')))
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR v.lease_id IS DISTINCT FROM p_lease OR v.lease_policy_revision IS DISTINCT FROM p_revision
   OR v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp()
   OR v.candidate_order_sn IS DISTINCT FROM p_candidate
 THEN RETURN jsonb_build_object('status','stale_lease'); END IF;
 IF p_code='d11_intake_written' AND NOT EXISTS(SELECT 1 FROM public.orders WHERE channel_account_id=p_account AND channel='shopee'
  AND order_number=p_candidate AND sale_origin='shopee_open_platform' AND deleted_at IS NULL)
 THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
 -- Release remains possible after policy pause. Cannot reset blocked/complete work.
 IF p_candidate IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders
   WHERE channel_account_id=p_account AND order_sn=p_candidate AND state='pending')
 THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
 -- Refresh is a separate round and preserves the next discovery turn. An
 -- uncertain rotation halts this account using the existing cycle contract.
 IF p_code IN ('d11_oauth_refreshed','d11_oauth_refresh_not_admitted','cycle_refresh_or_discovery_uncertain') THEN
  RETURN public.finish_shopee_cycle(p_account,p_lease,NULL,p_candidate,'pending',p_code);
 END IF;
 -- A completed processing turn gives discovery its next turn. This is the
 -- existing account state, not a new scheduler or a new queue.
 -- Complete only the integration queue, never the physical separation.
 IF p_code='d11_label_available' THEN
  e:=public.read_shopee_cycle_observation(p_account,p_lease,p_revision,'label');
  IF e IS NULL OR e->>'order_sn' IS DISTINCT FROM p_candidate
   OR e#>>'{payload,response,order_list,0,order_status}' IS DISTINCT FROM 'PROCESSED'
   OR e#>>'{payload,response,order_list,0,package_list,0,logistics_status}' IS DISTINCT FROM 'LOGISTICS_REQUEST_CREATED'
  THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
  pkg:=e#>>'{payload,response,order_list,0,package_list,0,package_number}';
  IF coalesce(pkg,'') !~ '^[A-Za-z0-9_-]{1,100}$' THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
  SELECT count(*) INTO n FROM public.orders WHERE channel_account_id=p_account AND channel='shopee' AND order_number=p_candidate;
  IF n<>1 THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
  SELECT id INTO o FROM public.orders WHERE channel_account_id=p_account AND channel='shopee' AND order_number=p_candidate
   AND sale_origin='shopee_open_platform' AND deleted_at IS NULL AND status NOT IN ('cancelado','finalizado')
   AND operational_status IN ('todo','preparing') FOR SHARE;
  IF o IS NULL THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
  key:=encode(sha256(convert_to(p_account::text||':'||(e->>'shop_id')||':'||p_candidate||':'||pkg,'UTF8')),'hex');
  SELECT count(*) INTO n FROM public.order_documents WHERE order_id=o AND document_type='shipping_label'
   AND source='shopee_open_platform' AND storage_bucket='shopee-labels'
   AND storage_path=o::text||'/shopee-'||key||'.pdf' AND mime_type='application/pdf'
   AND file_size BETWEEN 16 AND 4194304;
  IF n<>1 THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
  UPDATE public.shopee_cycle_state SET d11_next_discovery=true WHERE channel_account_id=p_account;
  RETURN public.finish_shopee_cycle(p_account,p_lease,NULL,p_candidate,'complete',p_code);
 END IF;
 UPDATE public.shopee_cycle_state SET d11_next_discovery=true WHERE channel_account_id=p_account;
 IF p_code='d11_effect_requires_review' THEN
  RETURN public.finish_shopee_cycle(p_account,p_lease,NULL,p_candidate,'blocked',p_code);
 END IF;
 result:=public.finish_shopee_cycle(p_account,p_lease,NULL,p_candidate,'pending',p_code);
 -- The original fenced release succeeded. Same transaction still holds account lock.
 IF result->>'status'='finished' AND p_candidate IS NOT NULL THEN
  SELECT * INTO prior FROM public.shopee_cycle_orders WHERE channel_account_id=p_account AND order_sn=p_candidate FOR UPDATE;
  progress:=shopee_engine_private.d11_progress_evidence(p_account,p_candidate);
  IF p_code='d11_intake_written' OR prior.d11_progress_hash IS DISTINCT FROM progress->>'hash' THEN
   streak:=0; reason:=CASE WHEN prior.d11_progress_hash IS NULL AND p_code<>'d11_intake_written' THEN 'baseline_recorded' ELSE 'progress_observed' END; delay_minutes:=0;
  ELSE
   streak:=least(prior.d11_no_progress_count+1,1000);
   reason:=CASE WHEN p_code='d11_effect_pending' AND lower(trim(coalesce(progress->>'carrier','')))='retirada pelo comprador' THEN 'buyer_pickup_pending'
     WHEN progress->>'logistics_status'='LOGISTICS_NOT_START' AND progress->>'order_status'='READY_TO_SHIP' THEN 'external_release_pending'
     WHEN p_code='d11_preflight_reconciliation_refused' THEN 'reconciliation_pending'
     WHEN p_code='d11_effect_pending' THEN 'effect_pending' ELSE 'preflight_pending' END;
   delay_minutes:=CASE streak WHEN 1 THEN 2 WHEN 2 THEN 5 WHEN 3 THEN 10 ELSE 15 END;
   IF reason='buyer_pickup_pending' AND streak>=4 THEN delay_minutes:=30; END IF;
  END IF;
  UPDATE public.shopee_cycle_orders SET d11_progress_hash=progress->>'hash',d11_progress_reason=reason,
   d11_no_progress_count=streak,d11_next_check_at=CASE WHEN delay_minutes>0 THEN clock_timestamp()+make_interval(mins=>delay_minutes) ELSE NULL END
  WHERE channel_account_id=p_account AND order_sn=p_candidate AND state='pending';
 END IF;
 RETURN result;
END $function$;

