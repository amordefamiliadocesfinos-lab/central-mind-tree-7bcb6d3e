-- A3: bounded operator-approved retry, no new writer or scheduler.
-- The existing approval ledger also carries this internal (not Shopee API) reason.
ALTER TABLE public.shopee_shipping_arrangement_recovery_approvals
 DROP CONSTRAINT shopee_shipping_arrangement_recovery_appro_api_error_code_check,
 ADD CONSTRAINT shopee_shipping_arrangement_recovery_appro_api_error_code_check
 CHECK (api_error_code IN ('logistics.ship_order_not_need_pacakge_number','d11_fresh_ready_recovery'));
--> statement-breakpoint
CREATE FUNCTION shopee_engine_private.d11_ready_retry_original(
 p_account uuid,p_order text,p_revision integer,p_raw uuid,p_started timestamptz)
RETURNS uuid LANGUAGE sql SET search_path TO '' AS $$
 SELECT a.id
 FROM public.shopee_shipping_arrangement_attempts a
 JOIN public.shopee_shipping_arrangement_recovery_approvals ar ON ar.original_attempt_id=a.id
 JOIN public.shopee_cycle_orders q ON q.channel_account_id=a.channel_account_id AND q.order_sn=a.order_sn
 JOIN public.orders c ON c.id=a.order_id AND c.channel_account_id=a.channel_account_id AND c.order_number=a.order_sn
 JOIN public.shopee_cycle_observations e ON e.id=a.d11_observation_id AND e.channel_account_id=a.channel_account_id
  AND e.order_sn=a.order_sn AND e.shop_id=a.shop_id AND e.lease_id=a.d11_lease_id AND e.policy_revision=a.d11_policy_revision
 JOIN public.marketplace_raw_snapshots r ON r.id=p_raw AND r.channel_account_id=a.channel_account_id AND r.external_entity_id=a.order_sn
 CROSS JOIN LATERAL (SELECT public.admit_shopee_cycle_policy(p_account,'ship') p) sp
 WHERE p_account='8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid AND a.channel_account_id=p_account AND a.order_sn=p_order
 AND a.shop_id=531736366 AND a.operation='ship_order' AND a.attempt_sequence=1
 AND a.state='uncertain' AND a.outcome_source='transport_uncertain' AND a.resolved_at IS NOT NULL
 AND (a.d11_evidence IS NULL OR a.d11_evidence IN ('transport_unknown','negative_response','before_transport'))
 AND a.d11_policy_revision=p_revision AND sp.p->>'revision'=p_revision::text
 AND sp.p->>'shop_id'=a.shop_id::text AND sp.p->>'shipping_mode'='simple_dropoff'
 AND public.read_shopee_engine_scope(p_account)->>'mode'='d11'
 AND public.admit_shopee_cycle_policy(p_account,'intake')->>'revision'=p_revision::text
 AND ar.api_error_code='d11_fresh_ready_recovery' AND ar.enabled AND NOT ar.consumed
 AND q.state IN ('pending','blocked') AND (q.state='pending' OR q.last_code='d11_effect_requires_review')
 AND q.recovery_lease IS NULL AND q.d11_external_recovery_raw_id IS NULL
 AND q.confirmation_missing_attempt IS NULL AND q.confirmation_missing_effect IS NULL AND q.confirmation_missing_evidence IS NULL
 AND c.channel='shopee' AND c.sale_origin='shopee_open_platform' AND c.deleted_at IS NULL
 AND c.status NOT IN ('cancelado','finalizado') AND c.operational_status IN ('todo','preparing')
 AND (SELECT count(*) FROM public.orders z WHERE z.channel_account_id=p_account AND z.order_number=p_order AND z.channel='shopee')=1
 AND (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=p_order)=1
 AND NOT EXISTS(SELECT FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=p_order)
 AND NOT EXISTS(SELECT FROM public.order_documents z WHERE z.order_id=c.id AND z.document_type='shipping_label')
 AND r.source='shopee_open_platform' AND r.environment='live' AND r.external_entity_type='order'
 AND r.endpoint='/api/v2/order/get_order_detail' AND coalesce(r.payload->>'error','')=''
 AND coalesce(r.payload->>'request_id','') ~ '^[A-Za-z0-9_.:-]{1,160}$'
 AND r.observed_at>=p_started AND r.observed_at>=clock_timestamp()-interval '2 minutes'
 AND r.observed_at>=a.resolved_at+interval '30 minutes' AND r.observed_at<=clock_timestamp()
 AND CASE WHEN jsonb_typeof(r.payload#>'{response,order_list}')='array'
  THEN jsonb_array_length(r.payload#>'{response,order_list}')=1 ELSE false END
 AND r.payload#>>'{response,order_list,0,order_sn}'=p_order
 AND r.payload#>>'{response,order_list,0,order_status}'='READY_TO_SHIP'
 AND r.payload#>>'{response,order_list,0,shipping_carrier}'='Shopee Express'
 AND jsonb_typeof(r.payload#>'{response,order_list,0,split_up}')='boolean'
 AND CASE WHEN jsonb_typeof(r.payload#>'{response,order_list,0,package_list}')='array'
  THEN jsonb_array_length(r.payload#>'{response,order_list,0,package_list}')=1 ELSE false END
 AND r.payload#>>'{response,order_list,0,package_list,0,package_number}'=a.package_number
 AND r.payload#>>'{response,order_list,0,package_list,0,logistics_status}'='LOGISTICS_READY'
 -- No prior affirmative shipment or terminal result after the uncertain attempt.
 AND NOT EXISTS(SELECT FROM public.marketplace_raw_snapshots z WHERE z.channel_account_id=p_account AND z.external_entity_id=p_order
  AND z.source=r.source AND z.environment=r.environment AND z.external_entity_type=r.external_entity_type AND z.endpoint=r.endpoint
  AND z.observed_at>a.resolved_at AND (z.payload#>>'{response,order_list,0,order_status}' IN
  ('PROCESSED','SHIPPED','TO_CONFIRM_RECEIVE','COMPLETED','CANCELLED','IN_CANCEL','TO_RETURN')
  OR z.payload#>>'{response,order_list,0,package_list,0,logistics_status}'='LOGISTICS_REQUEST_CREATED'))
 AND NOT EXISTS(SELECT FROM public.marketplace_raw_snapshots z WHERE z.channel_account_id=p_account AND z.external_entity_id=p_order
  AND z.source=r.source AND z.environment=r.environment AND z.external_entity_type=r.external_entity_type AND z.endpoint=r.endpoint
  AND (z.observed_at,z.id)>(r.observed_at,r.id))
 -- Independent official read, same package, separated by at least one minute.
 AND EXISTS(SELECT FROM public.marketplace_raw_snapshots z WHERE z.channel_account_id=p_account AND z.external_entity_id=p_order
  AND z.source=r.source AND z.environment=r.environment AND z.external_entity_type=r.external_entity_type AND z.endpoint=r.endpoint
  AND coalesce(z.payload->>'error','')='' AND coalesce(z.payload->>'request_id','') ~ '^[A-Za-z0-9_.:-]{1,160}$'
  AND z.payload->>'request_id'<>r.payload->>'request_id'
  AND z.observed_at>=a.resolved_at+interval '30 minutes' AND z.observed_at<=r.observed_at-interval '1 minute'
  AND z.payload#>>'{response,order_list,0,order_sn}'=p_order
  AND z.payload#>>'{response,order_list,0,order_status}'='READY_TO_SHIP'
  AND z.payload#>>'{response,order_list,0,shipping_carrier}'='Shopee Express'
  AND z.payload#>'{response,order_list,0,split_up}'=r.payload#>'{response,order_list,0,split_up}'
  AND CASE WHEN jsonb_typeof(z.payload#>'{response,order_list,0,package_list}')='array'
    THEN jsonb_array_length(z.payload#>'{response,order_list,0,package_list}')=1 ELSE false END
  AND z.payload#>>'{response,order_list,0,package_list,0,package_number}'=a.package_number
  AND z.payload#>>'{response,order_list,0,package_list,0,logistics_status}'='LOGISTICS_READY');
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION shopee_engine_private.d11_ready_retry_original(uuid,text,integer,uuid,timestamptz) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION shopee_engine_private.d11_ready_retry_original(uuid,text,integer,uuid,timestamptz) TO service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION shopee_engine_private.reconcile_external_ship_proof(p_account uuid,p_revision integer,p_orders text[],p_hashes jsonb,p_started timestamptz)
RETURNS integer LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE n integer; retry_n integer;
BEGIN
 UPDATE public.shopee_cycle_orders q SET state='pending',last_code='d11_reobserve',
  d11_external_recovery_raw_id=proof_raw.id,d11_external_recovered_at=clock_timestamp(),
  d11_next_check_at=NULL,d11_no_progress_count=0,d11_progress_hash=NULL,d11_progress_reason=NULL
 FROM public.shopee_shipping_arrangement_attempts a
 JOIN public.orders c ON c.id=a.order_id AND c.channel_account_id=a.channel_account_id AND c.order_number=a.order_sn
 JOIN public.shopee_cycle_observations e ON e.id=a.d11_observation_id AND e.channel_account_id=a.channel_account_id
  AND e.order_sn=a.order_sn AND e.shop_id=a.shop_id AND e.lease_id=a.d11_lease_id AND e.policy_revision=a.d11_policy_revision
 JOIN public.marketplace_raw_snapshots proof_raw ON proof_raw.channel_account_id=a.channel_account_id AND proof_raw.external_entity_id=a.order_sn
  AND proof_raw.source='shopee_open_platform' AND proof_raw.environment='live' AND proof_raw.external_entity_type='order'
  AND proof_raw.endpoint='/api/v2/order/get_order_detail' AND proof_raw.payload_hash=p_hashes->>a.order_sn
 CROSS JOIN LATERAL (SELECT public.admit_shopee_cycle_policy(p_account,'label') p) lp
 WHERE q.channel_account_id=p_account AND q.order_sn=ANY(p_orders)
  AND a.channel_account_id=q.channel_account_id AND a.order_sn=q.order_sn
  AND q.state='blocked' AND q.last_code='d11_effect_requires_review'
  AND q.recovery_lease IS NULL AND q.d11_external_recovery_raw_id IS NULL
  AND (
   (q.confirmation_missing_attempt=a.id AND q.confirmation_missing_effect='ship'
    AND q.confirmation_missing_evidence='transport_unknown'
    AND a.state='claimed' AND a.resolved_at IS NULL AND a.outcome_source IS NULL AND a.d11_evidence IS NULL)
   OR
   (q.confirmation_missing_attempt IS NULL AND q.confirmation_missing_effect IS NULL
    AND q.confirmation_missing_evidence IS NULL
    AND a.state='uncertain' AND a.resolved_at IS NOT NULL AND a.outcome_source='transport_uncertain'
    AND (a.d11_evidence IS NULL OR a.d11_evidence IN ('transport_unknown','negative_response','before_transport'))
    AND proof_raw.observed_at>a.resolved_at)
  )
  AND a.operation='ship_order' AND a.attempt_sequence=1
  AND a.d11_policy_revision=p_revision AND lp.p->>'revision'=p_revision::text
  AND lp.p->>'shop_id'=a.shop_id::text AND lp.p->>'document_type'='NORMAL_AIR_WAYBILL'
  AND public.admit_shopee_cycle_policy(p_account,'intake')->>'revision'=p_revision::text
  AND public.read_shopee_engine_scope(p_account)->>'mode'='d11'
  AND proof_raw.observed_at>=p_started AND proof_raw.observed_at>a.claimed_at AND proof_raw.observed_at<=clock_timestamp()
  AND proof_raw.payload#>>'{response,order_list,0,order_sn}'=q.order_sn
  AND proof_raw.payload#>>'{response,order_list,0,order_status}'='PROCESSED'
  AND jsonb_typeof(proof_raw.payload#>'{response,order_list,0,split_up}')='boolean'
  AND CASE WHEN jsonb_typeof(proof_raw.payload#>'{response,order_list,0,package_list}')='array'
      THEN jsonb_array_length(proof_raw.payload#>'{response,order_list,0,package_list}')=1 ELSE false END
  AND proof_raw.payload#>>'{response,order_list,0,package_list,0,package_number}'=a.package_number
  AND proof_raw.payload#>>'{response,order_list,0,package_list,0,logistics_status}'='LOGISTICS_REQUEST_CREATED'
  AND NOT EXISTS(SELECT FROM public.marketplace_raw_snapshots newer
   WHERE newer.channel_account_id=proof_raw.channel_account_id AND newer.external_entity_id=proof_raw.external_entity_id
    AND newer.source=proof_raw.source AND newer.environment=proof_raw.environment AND newer.external_entity_type=proof_raw.external_entity_type
    AND newer.endpoint=proof_raw.endpoint AND (newer.observed_at,newer.id)>(proof_raw.observed_at,proof_raw.id))
  AND c.channel='shopee' AND c.sale_origin='shopee_open_platform' AND c.deleted_at IS NULL
  AND c.status NOT IN ('cancelado','finalizado') AND c.operational_status IN ('todo','preparing')
  AND (SELECT count(*) FROM public.orders z WHERE z.channel_account_id=p_account AND z.order_number=q.order_sn AND z.channel='shopee')=1
  AND (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=q.order_sn)=1
  AND NOT EXISTS(SELECT FROM public.shopee_shipping_arrangement_recovery_approvals z WHERE z.original_attempt_id=a.id AND z.enabled AND NOT z.consumed AND z.api_error_code<>'d11_fresh_ready_recovery')
  AND NOT EXISTS(SELECT FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=q.order_sn)
  AND NOT EXISTS(SELECT FROM public.order_documents z WHERE z.order_id=c.id AND z.document_type='shipping_label');

 GET DIAGNOSTICS n=ROW_COUNT;
 -- Only the existing, validated discovery/probe path may reopen an approved
 -- READY candidate. A new processing lease and fresh observation must requalify.
 UPDATE public.shopee_cycle_orders q SET state='pending',last_code='d11_reobserve',
  d11_next_check_at=NULL,d11_no_progress_count=0,d11_progress_hash=NULL,d11_progress_reason=NULL
 FROM public.marketplace_raw_snapshots proof_raw
 WHERE q.channel_account_id=p_account AND q.order_sn=ANY(p_orders)
  AND q.state='blocked' AND q.last_code='d11_effect_requires_review'
  AND proof_raw.channel_account_id=p_account AND proof_raw.external_entity_id=q.order_sn
  AND proof_raw.payload_hash=p_hashes->>q.order_sn
  AND shopee_engine_private.d11_ready_retry_original(p_account,q.order_sn,p_revision,proof_raw.id,p_started) IS NOT NULL;
 GET DIAGNOSTICS retry_n=ROW_COUNT;
 RETURN n+retry_n;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.claim_shopee_cycle_effect(p_channel_account_id uuid, p_lease_id uuid, p_revision integer, p_action text, p_shop_id bigint, p_order_sn text, p_package_number text, p_request_hash text, p_observation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v public.shopee_cycle_state%ROWTYPE;
  p jsonb; r jsonb; o jsonb; pkg jsonb; e jsonb;
  n bigint; valid_count bigint; used bigint; existing boolean; x jsonb; attempt uuid; bound integer;
  retry_original uuid; retry_id uuid;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('ship','label')
    OR p_channel_account_id IS NULL OR p_lease_id IS NULL OR p_revision IS NULL OR p_revision<1
    OR p_observation_id IS NULL OR p_shop_id IS NULL OR p_shop_id<=0
    OR coalesce(p_order_sn,'') !~ '^[A-Za-z0-9]{8,100}$'
    OR coalesce(p_package_number,'') !~ '^[A-Za-z0-9_-]{1,100}$'
    OR coalesce(p_request_hash,'') !~ '^[0-9a-f]{64}$'
  THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
  -- Do not change the established legacy Adão/Viviane paths or inherit a
  -- historical recovery exception. Their future migration is separate.
  SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR public.read_shopee_engine_scope(p_channel_account_id)->>'mode' IS DISTINCT FROM 'd11' OR v.lease_id IS DISTINCT FROM p_lease_id
    OR v.lease_policy_revision IS DISTINCT FROM p_revision
    OR v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp()
    OR v.halted_code IS NOT NULL OR v.candidate_order_sn IS DISTINCT FROM p_order_sn
  THEN RETURN jsonb_build_object('status','policy_lease_refused'); END IF;
  p:=public.admit_shopee_cycle_policy(p_channel_account_id,p_action);
  IF p IS NULL OR (p->>'revision')::integer IS DISTINCT FROM p_revision
    OR (p->>'shop_id')::bigint IS DISTINCT FROM p_shop_id
  THEN RETURN jsonb_build_object('status','policy_admission_refused'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders
    WHERE channel_account_id=p_channel_account_id AND order_sn=p_order_sn AND state='pending')
  THEN RETURN jsonb_build_object('status','policy_candidate_refused'); END IF;
  -- IP2.4 recovery is label-only even if a later observation regresses.
  IF p_action='ship' AND EXISTS(SELECT FROM public.shopee_cycle_orders
    WHERE channel_account_id=p_channel_account_id AND order_sn=p_order_sn AND d11_external_recovery_raw_id IS NOT NULL)
  THEN RETURN jsonb_build_object('status','policy_external_state_refused'); END IF;
  -- Do not confuse canonical absence with deletion, duplicates or finalized work.
  SELECT count(*),count(*) FILTER(WHERE sale_origin='shopee_open_platform'
    AND deleted_at IS NULL AND status NOT IN ('cancelado','finalizado')
    AND operational_status IN ('todo','preparing')) INTO n,valid_count
  FROM public.orders WHERE channel_account_id=p_channel_account_id AND channel='shopee' AND order_number=p_order_sn;
  IF n<>1 OR valid_count<>1 THEN RETURN jsonb_build_object('status','policy_canonical_order_refused'); END IF;
  -- Current receipt is mandatory and must match the exact evidence selected
  -- by the worker. No fallback to the Raw's original timestamp.
  e:=public.read_shopee_cycle_observation(p_channel_account_id,p_lease_id,p_revision,p_action);
  IF e IS NULL OR e->>'observation_id' IS DISTINCT FROM p_observation_id::text
    OR e->>'channel_account_id' IS DISTINCT FROM p_channel_account_id::text
    OR e->>'shop_id' IS DISTINCT FROM p_shop_id::text
    OR e->>'order_sn' IS DISTINCT FROM p_order_sn
  THEN RETURN jsonb_build_object('status','policy_observation_refused'); END IF;
  r:=e->'payload';
  IF jsonb_typeof(r#>'{response,order_list}') IS DISTINCT FROM 'array'
  THEN RETURN jsonb_build_object('status','policy_raw_identity_refused'); END IF;
  IF jsonb_array_length(r#>'{response,order_list}')<>1
  THEN RETURN jsonb_build_object('status','policy_raw_identity_refused'); END IF;
  o:=r#>'{response,order_list,0}';
  IF o->>'order_sn' IS DISTINCT FROM p_order_sn
     OR jsonb_typeof(o->'create_time') IS DISTINCT FROM 'number'
     OR coalesce(o->>'create_time','') !~ '^[0-9]{1,12}$'
     OR jsonb_typeof(o->'package_list') IS DISTINCT FROM 'array'
     OR jsonb_typeof(o->'split_up') IS DISTINCT FROM 'boolean'
  THEN RETURN jsonb_build_object('status','policy_raw_identity_refused'); END IF;
  IF (o->>'create_time')::bigint <= (p->>'history_cutoff')::bigint
    OR (o->>'create_time')::bigint > floor(extract(epoch FROM clock_timestamp()))
    OR jsonb_array_length(o->'package_list')<>1
  THEN RETURN jsonb_build_object('status','policy_history_or_package_refused'); END IF;
  pkg:=o->'package_list'->0;
  IF pkg->>'package_number' IS DISTINCT FROM p_package_number
  THEN RETURN jsonb_build_object('status','policy_history_or_package_refused'); END IF;
  IF p_action='ship' AND (o->>'order_status' IS DISTINCT FROM 'READY_TO_SHIP'
       OR pkg->>'logistics_status' IS DISTINCT FROM 'LOGISTICS_READY')
  THEN RETURN jsonb_build_object('status','policy_external_state_refused'); END IF;
  IF p_action='label' AND (o->>'order_status' IS DISTINCT FROM 'PROCESSED'
       OR pkg->>'logistics_status' IS DISTINCT FROM 'LOGISTICS_REQUEST_CREATED')
  THEN RETURN jsonb_build_object('status','policy_external_state_refused'); END IF;
  -- A changed package cannot silently bypass a previous durable attempt.
  IF EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts
      WHERE channel_account_id=p_channel_account_id AND order_sn=p_order_sn
        AND (package_number<>p_package_number OR shop_id<>p_shop_id))
    OR EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts
      WHERE channel_account_id=p_channel_account_id AND order_sn=p_order_sn
        AND (package_number<>p_package_number OR shop_id<>p_shop_id))
  THEN RETURN jsonb_build_object('status','policy_prior_scope_requires_reconciliation'); END IF;
  -- Recheck immediately before claim under the same state-row lock. A committed
  -- claim authorizes one in-flight attempt, not immunity to later revocation.
  IF NOT public.check_shopee_cycle_policy_lease(p_channel_account_id,p_lease_id,p_revision,p_action)
  THEN RETURN jsonb_build_object('status','policy_lease_refused'); END IF;
  e:=public.read_shopee_cycle_observation(p_channel_account_id,p_lease_id,p_revision,p_action);
  IF e IS NULL OR e->>'observation_id' IS DISTINCT FROM p_observation_id::text
  THEN RETURN jsonb_build_object('status','policy_observation_refused'); END IF;
  -- Account row lock serializes fresh D11 claims across both ledgers.
  -- Resolved and uncertain attempts still consume the same lease quota.
  SELECT (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts
    WHERE channel_account_id=p_channel_account_id AND d11_lease_id=p_lease_id)
    +(SELECT count(*) FROM public.shopee_shipping_document_attempts
    WHERE channel_account_id=p_channel_account_id AND d11_lease_id=p_lease_id) INTO used;
  IF p_action='ship' THEN
    SELECT EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts
      WHERE channel_account_id=p_channel_account_id AND order_sn=p_order_sn AND package_number=p_package_number) INTO existing;
  ELSE
    SELECT EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts
      WHERE channel_account_id=p_channel_account_id AND order_sn=p_order_sn AND package_number=p_package_number) INTO existing;
  END IF;
  IF used >= (p->>'max_actions_per_cycle')::integer AND NOT existing
  THEN RETURN jsonb_build_object('status','policy_effect_quota_exhausted'); END IF;
  IF p_action='ship' THEN
    -- A new claim is possible only with an unconsumed order-specific approval
    -- and the exact current lease's fresh official proof, after all normal gates.
    IF existing THEN
      retry_original:=shopee_engine_private.d11_ready_retry_original(p_channel_account_id,p_order_sn,p_revision,(e->>'raw_id')::uuid,v.updated_at);
    END IF;
    IF retry_original IS NOT NULL THEN
      IF used >= (p->>'max_actions_per_cycle')::integer
      THEN RETURN jsonb_build_object('status','policy_effect_quota_exhausted'); END IF;
      PERFORM 1 FROM public.shopee_shipping_arrangement_recovery_approvals
       WHERE original_attempt_id=retry_original AND api_error_code='d11_fresh_ready_recovery' AND enabled AND NOT consumed FOR UPDATE;
      IF NOT FOUND THEN RETURN jsonb_build_object('status','uncertain_requires_reconciliation'); END IF;
      IF shopee_engine_private.d11_ready_retry_original(p_channel_account_id,p_order_sn,p_revision,(e->>'raw_id')::uuid,v.updated_at) IS DISTINCT FROM retry_original
      THEN RETURN jsonb_build_object('status','policy_observation_refused'); END IF;
      INSERT INTO public.shopee_shipping_arrangement_attempts
       (channel_account_id,order_id,shop_id,order_sn,package_number,request_hash,attempt_sequence)
      SELECT a.channel_account_id,a.order_id,a.shop_id,a.order_sn,a.package_number,p_request_hash,2
       FROM public.shopee_shipping_arrangement_attempts a WHERE a.id=retry_original
       AND a.channel_account_id=p_channel_account_id AND a.shop_id=p_shop_id AND a.order_sn=p_order_sn AND a.package_number=p_package_number
      ON CONFLICT (channel_account_id,order_sn,package_number,operation,attempt_sequence) DO NOTHING RETURNING id INTO retry_id;
      IF retry_id IS NULL THEN RETURN jsonb_build_object('status','uncertain_requires_reconciliation'); END IF;
      UPDATE public.shopee_shipping_arrangement_recovery_approvals SET consumed=true,consumed_at=clock_timestamp()
       WHERE original_attempt_id=retry_original AND enabled AND NOT consumed AND api_error_code='d11_fresh_ready_recovery';
      IF NOT FOUND THEN RAISE EXCEPTION 'd11_retry_approval_binding_failed'; END IF;
      x:=jsonb_build_object('status','claimed','attempt_id',retry_id,'fresh',true);
    ELSE
      x:=public.claim_shopee_shipping_arrangement(p_channel_account_id,p_shop_id,p_order_sn,p_package_number,p_request_hash);
    END IF;
  ELSE
    x:=public.claim_shopee_shipping_document(p_channel_account_id,p_shop_id,p_order_sn,p_package_number,'NORMAL_AIR_WAYBILL',p_request_hash);
  END IF;
  IF x->>'status' IS DISTINCT FROM 'claimed' OR x->'fresh' IS DISTINCT FROM 'true'::jsonb THEN RETURN x; END IF;
  -- Defensive rollback if the canonical contract ever returns a fresh claim
  -- after an existing attempt, or if binding cannot be confirmed.
  IF used >= (p->>'max_actions_per_cycle')::integer THEN RAISE EXCEPTION 'd11_effect_quota_contract_violation'; END IF;
  attempt:=(x->>'attempt_id')::uuid;
  IF p_action='ship' THEN
   UPDATE public.shopee_shipping_arrangement_attempts SET d11_observation_id=p_observation_id,
     d11_lease_id=p_lease_id,d11_policy_revision=p_revision
    WHERE id=attempt AND channel_account_id=p_channel_account_id AND shop_id=p_shop_id
     AND order_sn=p_order_sn AND package_number=p_package_number AND request_hash=p_request_hash
     AND state='claimed' AND d11_observation_id IS NULL;
  ELSE
   UPDATE public.shopee_shipping_document_attempts SET d11_observation_id=p_observation_id,
     d11_lease_id=p_lease_id,d11_policy_revision=p_revision
    WHERE id=attempt AND channel_account_id=p_channel_account_id AND shop_id=p_shop_id
     AND order_sn=p_order_sn AND package_number=p_package_number AND request_hash=p_request_hash
     AND state='claimed' AND d11_observation_id IS NULL;
  END IF;
  GET DIAGNOSTICS bound=ROW_COUNT;
  IF bound<>1 THEN RAISE EXCEPTION 'd11_attempt_binding_failed'; END IF;
  RETURN x;
END $function$;
--> statement-breakpoint
-- Owner-approved surgical cohort (Issue #1772). Stable order identities,
-- never hardcoded generated attempt IDs; no direct queue reset or commercial write.
INSERT INTO public.shopee_shipping_arrangement_recovery_approvals(original_attempt_id,api_error_code,enabled)
 SELECT a.id,'d11_fresh_ready_recovery',true
 FROM public.shopee_shipping_arrangement_attempts a
 JOIN public.shopee_cycle_orders q ON q.channel_account_id=a.channel_account_id AND q.order_sn=a.order_sn
 WHERE a.channel_account_id='8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid AND a.shop_id=531736366
 AND a.order_sn IN ('261212NN32124F','261212PK67TKEC','261212PRHR7VME','2612161P8ENPVE','2612163RAYQ8J6')
 AND a.attempt_sequence=1 AND a.state='uncertain' AND a.outcome_source='transport_uncertain'
 AND a.resolved_at IS NOT NULL AND a.d11_observation_id IS NOT NULL
 AND q.state='blocked' AND q.last_code='d11_effect_requires_review' AND q.d11_probe_raw_id IS NOT NULL
 AND (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=a.channel_account_id AND z.order_sn=a.order_sn)=1
 ON CONFLICT (original_attempt_id) DO NOTHING;
