-- SHO-F12 IP2.4: bounded continuation from a validated discovery page.
-- No backfill, no historical recovery flag, no attempt transition or new effect.
ALTER TABLE public.shopee_cycle_orders
 ADD COLUMN d11_external_recovery_raw_id uuid,
 ADD COLUMN d11_external_recovered_at timestamptz,
 ADD CONSTRAINT shopee_d11_external_recovery_pair CHECK
 ((d11_external_recovery_raw_id IS NULL)=(d11_external_recovered_at IS NULL));

CREATE OR REPLACE FUNCTION public.finish_shopee_d11_discovery(p_account uuid, p_lease uuid, p_revision integer, p_list_hash text, p_detail_hashes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_cycle_state%ROWTYPE; s jsonb; r public.marketplace_raw_snapshots%ROWTYPE;
 d public.marketplace_raw_snapshots%ROWTYPE; list jsonb; entry jsonb; o jsonb; sn text; window_id text;
 seen text[]:=ARRAY[]::text[]; eligible text[]:=ARRAY[]::text[]; terminal text[]:=ARRAY[]::text[]; next_cursor text; x jsonb;
BEGIN
 IF coalesce(p_list_hash,'') !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_detail_hashes) IS DISTINCT FROM 'object'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','stale_lease'); END IF;
 s:=public.read_shopee_d11_discovery_scope(p_account,p_lease,p_revision);
 IF s IS NULL THEN RETURN jsonb_build_object('status','discovery_scope_refused'); END IF;
 IF v.candidate_order_sn IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders
    WHERE channel_account_id=p_account AND order_sn=v.candidate_order_sn AND state='pending')
 THEN RETURN jsonb_build_object('status','discovery_candidate_refused'); END IF;
 window_id:='update_time:'||v.time_from||'-'||v.time_to||':cursor:'||coalesce(v.cursor,'root');
 SELECT * INTO r FROM public.marketplace_raw_snapshots WHERE channel_account_id=p_account
   AND source='shopee_open_platform' AND environment='live' AND external_entity_type='order_list'
   AND endpoint='/api/v2/order/get_order_list' AND external_entity_id=window_id AND payload_hash=p_list_hash;
 IF NOT FOUND OR r.observed_at IS NULL OR r.observed_at<v.updated_at OR r.observed_at>clock_timestamp()
   OR coalesce(r.payload->>'error','')<>'' OR jsonb_typeof(r.payload#>'{response,more}') IS DISTINCT FROM 'boolean'
   OR jsonb_typeof(r.payload#>'{response,order_list}') IS DISTINCT FROM 'array'
 THEN RETURN jsonb_build_object('status','discovery_list_refused'); END IF;
 list:=r.payload#>'{response,order_list}';
 IF jsonb_array_length(list)>(s->>'page_size')::integer THEN RETURN jsonb_build_object('status','discovery_list_refused'); END IF;
 IF (r.payload#>>'{response,more}')::boolean THEN
   next_cursor:=r.payload#>>'{response,next_cursor}';
   IF jsonb_typeof(r.payload#>'{response,next_cursor}') IS DISTINCT FROM 'string'
     OR coalesce(length(next_cursor),0) NOT BETWEEN 1 AND 2048 OR next_cursor IS NOT DISTINCT FROM v.cursor
   THEN RETURN jsonb_build_object('status','discovery_list_refused'); END IF;
 END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(list) LOOP
   sn:=entry->>'order_sn';
   IF coalesce(sn,'') !~ '^[A-Za-z0-9]{8,100}$' OR sn=ANY(seen)
     OR coalesce(p_detail_hashes->>sn,'') !~ '^[0-9a-f]{64}$'
   THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   seen:=array_append(seen,sn);
   SELECT * INTO d FROM public.marketplace_raw_snapshots WHERE channel_account_id=p_account
    AND source='shopee_open_platform' AND environment='live' AND external_entity_type='order'
    AND endpoint='/api/v2/order/get_order_detail' AND external_entity_id=sn AND payload_hash=p_detail_hashes->>sn;
   IF NOT FOUND OR d.observed_at IS NULL OR d.observed_at<v.updated_at OR d.observed_at>clock_timestamp()
     OR coalesce(d.payload->>'error','')<>'' OR jsonb_typeof(d.payload#>'{response,order_list}') IS DISTINCT FROM 'array'
   THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   IF jsonb_array_length(d.payload#>'{response,order_list}')<>1 THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   o:=d.payload#>'{response,order_list,0}';
   IF o->>'order_sn' IS DISTINCT FROM sn OR jsonb_typeof(o->'create_time') IS DISTINCT FROM 'number'
     OR coalesce(o->>'create_time','') !~ '^[0-9]{1,12}$' OR coalesce(o->>'order_status','')=''
     OR (o->>'create_time')::bigint>floor(extract(epoch FROM clock_timestamp()))
   THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   IF (o->>'create_time')::bigint>(s->>'history_cutoff')::bigint AND o->>'order_status' IN ('READY_TO_SHIP','PROCESSED')
   THEN eligible:=array_append(eligible,sn);
   ELSIF (o->>'create_time')::bigint>(s->>'history_cutoff')::bigint AND o->>'order_status' IN ('SHIPPED','TO_CONFIRM_RECEIVE','COMPLETED','CANCELLED')
   THEN terminal:=array_append(terminal,sn); END IF;
 END LOOP;
 IF (SELECT count(*) FROM jsonb_object_keys(p_detail_hashes))<>cardinality(seen)
   OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'discover')
 THEN RETURN jsonb_build_object('status','discovery_scope_refused'); END IF;
 x:=public.finish_shopee_cycle(p_account,p_lease,jsonb_build_object('order_sns',to_jsonb(eligible),'next_cursor',next_cursor),
   v.candidate_order_sn,'pending','d11_discovery_checkpointed');
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RETURN x; END IF;
 -- Only fresh, exact, account-scoped official details from this validated page.
 -- Terminal closure does not reset blocked/completed queue entries.
 UPDATE public.shopee_cycle_orders SET state='complete',last_code='external_order_terminal',last_checked_at=clock_timestamp()
 WHERE channel_account_id=p_account AND state='pending' AND order_sn=ANY(terminal)
 AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=shopee_cycle_orders.order_sn AND z.state IN ('claimed','uncertain'))
 AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=shopee_cycle_orders.order_sn AND z.state IN ('claimed','uncertain'));
 -- IP2.4: one automatic continuation per order from a successfully validated
 -- discovery page. Keep the original claim and unknown transport evidence.
 -- The marker permanently forbids any new D11 ship claim; label still needs
 -- an independent live receipt, canonical/fiscal checks and its own claim.
 UPDATE public.shopee_cycle_orders q SET state='pending',last_code='d11_reobserve',
  d11_external_recovery_raw_id=proof_raw.id,d11_external_recovered_at=clock_timestamp(),
  d11_next_check_at=NULL,d11_no_progress_count=0,d11_progress_hash=NULL,d11_progress_reason=NULL
 FROM public.shopee_shipping_arrangement_attempts a
 JOIN public.orders c ON c.id=a.order_id AND c.channel_account_id=a.channel_account_id AND c.order_number=a.order_sn
 JOIN public.shopee_cycle_observations e ON e.id=a.d11_observation_id AND e.channel_account_id=a.channel_account_id
  AND e.order_sn=a.order_sn AND e.shop_id=a.shop_id AND e.lease_id=a.d11_lease_id AND e.policy_revision=a.d11_policy_revision
 JOIN public.marketplace_raw_snapshots proof_raw ON proof_raw.channel_account_id=a.channel_account_id AND proof_raw.external_entity_id=a.order_sn
  AND proof_raw.source='shopee_open_platform' AND proof_raw.environment='live' AND proof_raw.external_entity_type='order'
  AND proof_raw.endpoint='/api/v2/order/get_order_detail' AND proof_raw.payload_hash=p_detail_hashes->>a.order_sn
 CROSS JOIN LATERAL (SELECT public.admit_shopee_cycle_policy(p_account,'label') p) lp
 WHERE q.channel_account_id=p_account AND q.order_sn=ANY(eligible)
  AND a.channel_account_id=q.channel_account_id AND a.order_sn=q.order_sn
  AND q.state='blocked' AND q.last_code='d11_effect_requires_review'
  AND q.recovery_lease IS NULL AND q.d11_external_recovery_raw_id IS NULL
  AND q.confirmation_missing_attempt=a.id AND q.confirmation_missing_effect='ship'
  AND q.confirmation_missing_evidence='transport_unknown'
  AND a.state='claimed' AND a.resolved_at IS NULL AND a.outcome_source IS NULL AND a.d11_evidence IS NULL
  AND a.operation='ship_order' AND a.attempt_sequence=1
  AND a.d11_policy_revision=p_revision AND lp.p->>'revision'=p_revision::text
  AND lp.p->>'shop_id'=a.shop_id::text AND lp.p->>'document_type'='NORMAL_AIR_WAYBILL'
  AND public.admit_shopee_cycle_policy(p_account,'intake')->>'revision'=p_revision::text
  AND public.read_shopee_engine_scope(p_account)->>'mode'='d11'
  AND proof_raw.observed_at>=v.updated_at AND proof_raw.observed_at>a.claimed_at AND proof_raw.observed_at<=clock_timestamp()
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
  AND NOT EXISTS(SELECT FROM public.shopee_shipping_arrangement_recovery_approvals z WHERE z.original_attempt_id=a.id AND z.enabled AND NOT z.consumed)
  AND NOT EXISTS(SELECT FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=q.order_sn)
  AND NOT EXISTS(SELECT FROM public.order_documents z WHERE z.order_id=c.id AND z.document_type='shipping_label');
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false,
  -- A completed page may run faster than one turn per second. Do not
  -- manufacture future seconds. Retain the prior end and 300s overlap.
  time_to=CASE WHEN next_cursor IS NULL THEN
    greatest(v.time_to,least(time_to,floor(extract(epoch FROM clock_timestamp()))::bigint-30))
    ELSE time_to END
 WHERE channel_account_id=p_account;
 RETURN jsonb_build_object('status','finished','listed',cardinality(seen),'eligible',cardinality(eligible));
END $function$;

CREATE OR REPLACE FUNCTION public.claim_shopee_cycle_effect(p_channel_account_id uuid, p_lease_id uuid, p_revision integer, p_action text, p_shop_id bigint, p_order_sn text, p_package_number text, p_request_hash text, p_observation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v public.shopee_cycle_state%ROWTYPE;
  p jsonb; r jsonb; o jsonb; pkg jsonb; e jsonb;
  n bigint; valid_count bigint; used bigint; existing boolean; x jsonb; attempt uuid; bound integer;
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
    x:=public.claim_shopee_shipping_arrangement(p_channel_account_id,p_shop_id,p_order_sn,p_package_number,p_request_hash);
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
