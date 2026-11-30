-- U03.3 disposable candidate derived from D11 source, not production migration.
-- Existing observation, fiscal, mapping, tombstone and lease guards retained.
-- Resolution and release are not new effects; preserve exact existing binding.
CREATE OR REPLACE FUNCTION public.claim_shopee_cycle_effect(
  p_channel_account_id uuid,p_lease_id uuid,p_revision integer,p_action text,
  p_shop_id bigint,p_order_sn text,p_package_number text,p_request_hash text,p_observation_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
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
END $$;
REVOKE ALL ON FUNCTION public.claim_shopee_cycle_effect(uuid,uuid,integer,text,bigint,text,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_shopee_cycle_effect(uuid,uuid,integer,text,bigint,text,text,text,uuid) TO service_role;

-- Resolve only a previously bound attempt, even after policy pause/lease
-- expiry. Never grant another effect, reset a claim or infer external success.
CREATE OR REPLACE FUNCTION public.resolve_shopee_d11_effect(p_account uuid,p_lease uuid,p_revision integer,
 p_observation uuid,p_effect text,p_attempt uuid,p_hash text,p_outcome text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
 IF p_account IS NULL OR p_lease IS NULL OR p_revision IS NULL OR p_revision<1 OR p_observation IS NULL
  OR p_attempt IS NULL OR coalesce(p_hash,'') !~ '^[0-9a-f]{64}$'
  OR p_effect IS NULL OR p_effect NOT IN ('ship','label') OR p_outcome IS NULL OR p_outcome NOT IN ('succeeded','uncertain')
  
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 IF p_effect='ship' THEN
  PERFORM 1 FROM public.shopee_shipping_arrangement_attempts WHERE id=p_attempt AND channel_account_id=p_account
   AND d11_lease_id=p_lease AND d11_policy_revision=p_revision AND d11_observation_id=p_observation AND request_hash=p_hash FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','effect_binding_refused'); END IF;
  RETURN public.resolve_shopee_shipping_arrangement(p_attempt,p_hash,p_outcome);
 END IF;
 PERFORM 1 FROM public.shopee_shipping_document_attempts WHERE id=p_attempt AND channel_account_id=p_account
  AND d11_lease_id=p_lease AND d11_policy_revision=p_revision AND d11_observation_id=p_observation AND request_hash=p_hash FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','effect_binding_refused'); END IF;
 RETURN public.resolve_shopee_shipping_document(p_attempt,p_hash,p_outcome);
END $$;
REVOKE ALL ON FUNCTION public.resolve_shopee_d11_effect(uuid,uuid,integer,uuid,text,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_shopee_d11_effect(uuid,uuid,integer,uuid,text,uuid,text,text) TO service_role;

-- Candidate only. Reuse the existing lease, Raw and cursor; no new queue.
CREATE OR REPLACE FUNCTION public.read_shopee_d11_discovery_scope(p_account uuid,p_lease uuid,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; p jsonb;
BEGIN
 IF p_account IS NULL OR public.read_shopee_engine_scope(p_account)->>'mode' IS DISTINCT FROM 'd11'
   OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'discover') THEN RETURN NULL; END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account;
 IF NOT FOUND OR v.halted_code IS NOT NULL OR v.lease_id IS DISTINCT FROM p_lease
   OR v.lease_policy_revision IS DISTINCT FROM p_revision OR v.time_from<1 OR v.time_to<=v.time_from
   OR v.time_to-v.time_from>604800 OR v.time_to>floor(extract(epoch FROM clock_timestamp()))
 THEN RETURN NULL; END IF;
 p:=public.admit_shopee_cycle_policy(p_account,'discover');
 IF p IS NULL OR (p->>'revision')::integer IS DISTINCT FROM p_revision THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('channel_account_id',p_account,'lease_id',p_lease,'revision',p_revision,
   'shop_id',p->'shop_id','partner_id',p->'partner_id','history_cutoff',p->'history_cutoff',
   'page_size',p->'page_size','work_budget_ms',p->'work_budget_ms','time_from',v.time_from,'time_to',v.time_to,
   'cursor',v.cursor,'candidate_order_sn',v.candidate_order_sn,'lease_started_at',v.updated_at,
   'expires_at',least(v.lease_expires_at,(p->>'expires_at')::timestamptz));
END $$;

-- Trusted Hub supplies hashes from the one acknowledged official page.
-- Validate every listed detail, derive eligible queue members in Core.
-- A checkpoint is the sole operation that advances the cursor and releases.
CREATE OR REPLACE FUNCTION public.finish_shopee_d11_discovery(p_account uuid,p_lease uuid,p_revision integer,
 p_list_hash text,p_detail_hashes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; s jsonb; r public.marketplace_raw_snapshots%ROWTYPE;
 d public.marketplace_raw_snapshots%ROWTYPE; list jsonb; entry jsonb; o jsonb; sn text; window_id text;
 seen text[]:=ARRAY[]::text[]; eligible text[]:=ARRAY[]::text[]; next_cursor text; x jsonb;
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
   THEN eligible:=array_append(eligible,sn); END IF;
 END LOOP;
 IF (SELECT count(*) FROM jsonb_object_keys(p_detail_hashes))<>cardinality(seen)
   OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'discover')
 THEN RETURN jsonb_build_object('status','discovery_scope_refused'); END IF;
 x:=public.finish_shopee_cycle(p_account,p_lease,jsonb_build_object('order_sns',to_jsonb(eligible),'next_cursor',next_cursor),
   v.candidate_order_sn,'pending','d11_discovery_checkpointed');
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RETURN x; END IF;
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=p_account;
 RETURN jsonb_build_object('status','finished','listed',cardinality(seen),'eligible',cardinality(eligible));
END $$;
REVOKE ALL ON FUNCTION public.read_shopee_d11_discovery_scope(uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finish_shopee_d11_discovery(uuid,uuid,integer,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_shopee_d11_discovery_scope(uuid,uuid,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_shopee_d11_discovery(uuid,uuid,integer,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_shopee_d11_preflight(p_account uuid,p_lease uuid,p_revision integer,p_candidate text,p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; e jsonb; o uuid; pkg text; key text; n bigint;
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
 RETURN public.finish_shopee_cycle(p_account,p_lease,NULL,p_candidate,'pending',p_code);
END $$;

REVOKE ALL ON FUNCTION public.finish_shopee_d11_preflight(uuid,uuid,integer,text,text) FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION public.finish_shopee_d11_preflight(uuid,uuid,integer,text,text) TO service_role;


-- Replace the existing function as its owner, using a temporary SET grant only.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'unexpected author membership'; END IF;
  EXECUTE format('GRANT d11_policy_author TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA d11_policy_private TO d11_policy_author;
SET LOCAL ROLE d11_policy_author;
CREATE OR REPLACE FUNCTION d11_policy_private.append_revision(
 p_account uuid,p_expected_revision integer,p_request uuid,p_operation text,p_config jsonb,p_evidence text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 actor uuid:=d11_policy_private.request_actor(); old public.shopee_cycle_policy_revisions%ROWTYPE;
 prior public.shopee_cycle_policy_revisions%ROWTYPE;
 v_shop bigint; v_now timestamptz; v_epoch bigint; v_revision integer; v_count bigint;
 v_expiry timestamptz;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c
   WHERE c.auth_user_id=actor AND c.capability='shopee_manage_cycle_policy' AND c.active AND c.revoked_at IS NULL)
   OR (SELECT count(*) FROM public.app_users u WHERE u.auth_user_id=actor AND u.is_active)<>1
 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 IF p_account IS NULL OR p_request IS NULL OR p_expected_revision IS NULL OR p_expected_revision<0
   OR p_operation IS NULL OR p_operation NOT IN ('configure','pause')
   OR p_evidence IS NULL OR length(p_evidence) NOT BETWEEN 1 AND 300
   OR p_evidence !~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$'

 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 IF p_operation='pause' AND p_config IS NOT NULL THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 IF p_operation='configure' AND (jsonb_typeof(p_config) IS DISTINCT FROM 'object'
   OR NOT (p_config ?& ARRAY['capabilities','page_size','max_actions_per_cycle','work_budget_ms','history_cutoff','expires_at','fiscal_mode','shipping_mode','shipping_evidence_ref','document_type'])
   OR p_config-ARRAY['capabilities','page_size','max_actions_per_cycle','work_budget_ms','history_cutoff','expires_at','fiscal_mode','shipping_mode','shipping_evidence_ref','document_type']<>'{}'::jsonb)
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 -- A revision can be paused even if the connection is now expired.
 -- Configure requires canonical active account and exactly one valid Live OAuth.
 IF NOT EXISTS(SELECT 1 FROM public.channel_accounts ca JOIN public.digital_platforms dp ON dp.id=ca.platform_id
   WHERE ca.id=p_account AND dp.group_type='marketplace' AND dp.parent_id IS NULL AND lower(dp.name) LIKE 'shopee%'
     AND (p_operation='pause' OR (ca.is_active AND dp.is_active)))
 THEN RETURN jsonb_build_object('status','account_refused'); END IF;
 IF p_operation='configure' THEN
   SELECT count(*),min(shop_id) INTO v_count,v_shop FROM public.shopee_oauth_connections
     WHERE channel_account_id=p_account AND environment='live';
   IF v_count<>1 OR v_shop IS NULL OR NOT EXISTS(SELECT 1 FROM public.shopee_oauth_connections
     WHERE channel_account_id=p_account AND environment='live' AND shop_id=v_shop
       AND partner_id=2047685 AND shop_status='NORMAL' AND authorization_expires_at>clock_timestamp())
   THEN RETURN jsonb_build_object('status','connection_refused'); END IF;
 END IF;
 -- Same account row and lock order as acquire and claim. Initialize only for
 -- first configuration. Pause never creates state for an unknown account.
 IF p_operation='configure' THEN
   v_epoch:=floor(extract(epoch FROM clock_timestamp()))::bigint;
   INSERT INTO public.shopee_cycle_state(channel_account_id,time_from,time_to)
     VALUES(p_account,v_epoch-604800,v_epoch-30) ON CONFLICT DO NOTHING;
 END IF;
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','account_state_missing'); END IF;
 IF p_account IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid,'b4027369-5abf-4ac1-ab24-862334fae892'::uuid)
 AND NOT coalesce(public.read_shopee_engine_scope(p_account)->>'mode' IN ('transitioning','d11'),false)
 THEN RETURN jsonb_build_object('status','account_refused'); END IF;
 -- Lock the actual authority and active collaborator rows after the account
 -- lock. A committed revocation wins before authoring, or waits for the
 -- already-admitted revision to commit. No write privilege to alter authority.
 PERFORM 1 FROM public.app_admin_capabilities c
   WHERE c.auth_user_id=actor AND c.capability='shopee_manage_cycle_policy' AND c.active AND c.revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 PERFORM 1 FROM public.app_users u WHERE u.auth_user_id=actor AND u.is_active FOR SHARE;
 GET DIAGNOSTICS v_count = ROW_COUNT;
 IF v_count<>1 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 SELECT * INTO old FROM public.shopee_cycle_policy_revisions WHERE channel_account_id=p_account ORDER BY revision DESC LIMIT 1;
 v_revision:=coalesce(old.revision,0);
 SELECT * INTO prior FROM public.shopee_cycle_policy_revisions WHERE request_id=p_request;
 IF FOUND THEN
   -- No replay can create another revision; collisions require review.
   IF prior.channel_account_id=p_account AND prior.authorized_by=actor
     AND prior.revision=p_expected_revision+1 AND prior.evidence_ref=p_evidence
     AND ((p_operation='pause' AND prior.paused AND NOT prior.enabled)
       OR (p_operation='configure' AND prior.enabled AND NOT prior.paused AND
       jsonb_build_object('capabilities',prior.capabilities,'page_size',prior.page_size,
       'max_actions_per_cycle',prior.max_actions_per_cycle,'work_budget_ms',prior.work_budget_ms,
       'history_cutoff',prior.history_cutoff,'expires_at',prior.expires_at,'fiscal_mode',prior.fiscal_mode,
       'shipping_mode',prior.shipping_mode,'shipping_evidence_ref',prior.shipping_evidence_ref,'document_type',prior.document_type)
       =jsonb_set(p_config,'{expires_at}',to_jsonb((p_config->>'expires_at')::timestamptz))))
   THEN RETURN jsonb_build_object('status','already_recorded','revision',prior.revision,'current_revision',v_revision); END IF;
   RETURN jsonb_build_object('status','request_collision');
 END IF;
 IF v_revision<>p_expected_revision THEN RETURN jsonb_build_object('status','revision_conflict','current_revision',v_revision); END IF;
 v_now:=clock_timestamp();
 IF p_operation='pause' THEN
   IF old.revision IS NULL THEN RETURN jsonb_build_object('status','policy_missing'); END IF;
   INSERT INTO public.shopee_cycle_policy_revisions(channel_account_id,revision,environment,shop_id,partner_id,
     history_cutoff,authorized_by,authorized_at,evidence_ref,request_id)
   VALUES(p_account,v_revision+1,'live',old.shop_id,old.partner_id,old.history_cutoff,actor,v_now,p_evidence,p_request);
 ELSE
   -- Read canonical identity again under the account lock. No caller shop,
   -- actor, revision timestamp, or partner value enters the inserted record.
   SELECT count(*),min(shop_id) INTO v_count,v_shop FROM public.shopee_oauth_connections
     WHERE channel_account_id=p_account AND environment='live';
   IF v_count<>1 OR v_shop IS NULL OR NOT EXISTS(SELECT 1 FROM public.shopee_oauth_connections
     WHERE channel_account_id=p_account AND environment='live' AND shop_id=v_shop
       AND partner_id=2047685 AND shop_status='NORMAL' AND authorization_expires_at>v_now)
   THEN RETURN jsonb_build_object('status','connection_refused'); END IF;
   IF old.revision IS NOT NULL AND old.shop_id<>v_shop THEN RETURN jsonb_build_object('status','shop_change_requires_review'); END IF;
   IF jsonb_typeof(p_config->'expires_at') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_config->'history_cutoff') IS DISTINCT FROM 'number'
     OR jsonb_typeof(p_config->'page_size') IS DISTINCT FROM 'number'
     OR jsonb_typeof(p_config->'max_actions_per_cycle') IS DISTINCT FROM 'number'
     OR jsonb_typeof(p_config->'work_budget_ms') IS DISTINCT FROM 'number'
   THEN RETURN jsonb_build_object('status','invalid_config'); END IF;
   v_expiry:=(p_config->>'expires_at')::timestamptz;
   IF v_expiry IS NULL OR v_expiry<=v_now OR v_expiry>v_now+interval '30 days'
     OR (p_config->>'history_cutoff')::bigint>floor(extract(epoch FROM v_now))
     OR (old.revision IS NOT NULL AND (p_config->>'history_cutoff')::bigint<old.history_cutoff)
     OR (p_config->'capabilities'->>'ship'='true' AND
       coalesce(p_config->>'shipping_evidence_ref','') !~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$')
   THEN RETURN jsonb_build_object('status','invalid_config'); END IF;
   INSERT INTO public.shopee_cycle_policy_revisions(channel_account_id,revision,environment,shop_id,partner_id,
     enabled,paused,capabilities,page_size,max_actions_per_cycle,work_budget_ms,history_cutoff,
     authorized_by,authorized_at,expires_at,evidence_ref,fiscal_mode,shipping_mode,shipping_evidence_ref,document_type,request_id)
   VALUES(p_account,v_revision+1,'live',v_shop,2047685,true,false,p_config->'capabilities',
     (p_config->>'page_size')::integer,(p_config->>'max_actions_per_cycle')::integer,(p_config->>'work_budget_ms')::integer,
     (p_config->>'history_cutoff')::bigint,actor,v_now,v_expiry,p_evidence,p_config->>'fiscal_mode',
     p_config->>'shipping_mode',p_config->>'shipping_evidence_ref',p_config->>'document_type',p_request);
 END IF;
 RETURN jsonb_build_object('status','recorded','revision',v_revision+1);
EXCEPTION WHEN check_violation OR invalid_text_representation OR numeric_value_out_of_range OR datetime_field_overflow OR invalid_datetime_format OR not_null_violation
 THEN RETURN jsonb_build_object('status','invalid_config');
 WHEN unique_violation THEN RETURN jsonb_build_object('status','request_collision');
END $$;


RESET ROLE;
REVOKE CREATE ON SCHEMA d11_policy_private FROM d11_policy_author;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR d11_policy_author FROM %I',current_user);
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'author membership retained'; END IF;
 END IF;
END $$;
