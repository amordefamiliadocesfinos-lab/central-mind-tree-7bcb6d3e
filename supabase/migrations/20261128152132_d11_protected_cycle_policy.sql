-- D11 generated candidate; not approved for hosted publication.
BEGIN;

-- source: d11-policy-storage-schema.sql
-- Shared D11 schema candidate for disposable CI only; NOT a production migration.
CREATE TABLE public.shopee_cycle_policy_revisions (
  channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
  revision integer NOT NULL CHECK(revision > 0),
  environment text NOT NULL CHECK(environment = 'live'),
  shop_id bigint NOT NULL CHECK(shop_id > 0),
  partner_id bigint NOT NULL CHECK(partner_id = 2047685),
  enabled boolean NOT NULL DEFAULT false,
  paused boolean NOT NULL DEFAULT true,
  capabilities jsonb NOT NULL DEFAULT '{"discover":false,"intake":false,"ship":false,"label":false,"refresh":false}'::jsonb,
  page_size integer NOT NULL DEFAULT 5 CHECK(page_size BETWEEN 1 AND 5),
  max_actions_per_cycle integer NOT NULL DEFAULT 1 CHECK(max_actions_per_cycle BETWEEN 1 AND 3),
  work_budget_ms integer NOT NULL DEFAULT 48000 CHECK(work_budget_ms BETWEEN 1 AND 48000),
  history_cutoff bigint NOT NULL CHECK(history_cutoff > 0),
  fiscal_mode text,
  shipping_mode text,
  document_type text,
  authorized_by uuid,
  authorized_at timestamptz,
  expires_at timestamptz,
  evidence_ref text,
  shipping_evidence_ref text,
  PRIMARY KEY(channel_account_id,revision),
  CHECK (jsonb_typeof(capabilities)='object'
    AND capabilities ?& ARRAY['discover','intake','ship','label','refresh']
    AND capabilities - ARRAY['discover','intake','ship','label','refresh'] = '{}'::jsonb
    AND jsonb_typeof(capabilities->'discover')='boolean'
    AND jsonb_typeof(capabilities->'intake')='boolean'
    AND jsonb_typeof(capabilities->'ship')='boolean'
    AND jsonb_typeof(capabilities->'label')='boolean'
    AND jsonb_typeof(capabilities->'refresh')='boolean'),
  CHECK ((capabilities->'intake')<>'true'::jsonb OR (capabilities->'discover')='true'::jsonb),
  CHECK ((capabilities->'ship')<>'true'::jsonb OR (capabilities->'intake')='true'::jsonb),
  CHECK ((capabilities->'label')<>'true'::jsonb OR (capabilities->'intake')='true'::jsonb),
  CHECK ((capabilities->'refresh')<>'true'::jsonb OR (capabilities->'discover')='true'::jsonb),
  CHECK (NOT enabled OR (authorized_by IS NOT NULL AND authorized_at IS NOT NULL
    AND expires_at IS NOT NULL AND expires_at>authorized_at
    AND evidence_ref IS NOT NULL AND length(btrim(evidence_ref)) BETWEEN 1 AND 300)),
  CHECK ((capabilities->'ship')<>'true'::jsonb OR (fiscal_mode IS NOT NULL
    AND fiscal_mode IN ('cpf_no_invoice_step','pj_shopee_issuer')
    AND shipping_mode IS NOT NULL AND shipping_mode='simple_dropoff'
    AND shipping_evidence_ref IS NOT NULL AND length(btrim(shipping_evidence_ref)) BETWEEN 1 AND 300)),
  CHECK ((capabilities->'label')<>'true'::jsonb OR
    (document_type IS NOT NULL AND document_type='NORMAL_AIR_WAYBILL'))
);

ALTER TABLE public.shopee_cycle_policy_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shopee_cycle_policy_revisions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.shopee_cycle_policy_revisions TO service_role;


-- source: d11-policy-lease-schema.sql
-- Candidate protected reader and lease fencing. DISPOSABLE ONLY.
-- No new queue or lease. The eventual authenticated policy writer must take
-- the same per-account lock and append a revision; no such writer exists here.
ALTER TABLE public.shopee_cycle_state ADD COLUMN lease_policy_revision integer
  CHECK (lease_policy_revision IS NULL OR lease_policy_revision>0),
 ADD COLUMN d11_next_discovery boolean NOT NULL DEFAULT true;

CREATE FUNCTION public.read_shopee_cycle_policy(p_channel_account_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE
  p public.shopee_cycle_policy_revisions%ROWTYPE;
  c jsonb;
  o jsonb;
BEGIN
  SELECT * INTO p FROM public.shopee_cycle_policy_revisions
    WHERE channel_account_id=p_channel_account_id ORDER BY revision DESC LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('id',ca.id,'is_active',ca.is_active,'marketplace','shopee') INTO c
    FROM public.channel_accounts ca JOIN public.digital_platforms dp ON dp.id=ca.platform_id
    WHERE ca.id=p_channel_account_id AND ca.is_active AND dp.is_active
      AND dp.group_type='marketplace' AND dp.parent_id IS NULL AND lower(dp.name) LIKE 'shopee%';
  IF c IS NULL THEN RETURN NULL; END IF;
  -- Reject duplicate live connections rather than picking one arbitrarily.
  IF (SELECT count(*) FROM public.shopee_oauth_connections
       WHERE channel_account_id=p_channel_account_id AND environment='live')<>1 THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('channel_account_id',oc.channel_account_id,
    'environment',oc.environment,'shop_id',oc.shop_id,'partner_id',oc.partner_id,
    'shop_status',oc.shop_status,'authorization_expires_at',oc.authorization_expires_at) INTO o
    FROM public.shopee_oauth_connections oc
    WHERE oc.channel_account_id=p_channel_account_id AND oc.environment='live';
  RETURN jsonb_build_object('policy',to_jsonb(p),'channel',c,'connection',o);
END $$;
REVOKE ALL ON FUNCTION public.read_shopee_cycle_policy(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_shopee_cycle_policy(uuid) TO service_role;

-- All structural constraints remain those of the verified storage candidate.
-- This SQL admission additionally rechecks canonical identity, authority,
-- time and capability using the current revision (no fallback to old revision).
CREATE FUNCTION public.admit_shopee_cycle_policy(p_channel_account_id uuid,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE r jsonb; p jsonb; o jsonb; t timestamptz:=clock_timestamp();
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('discover','intake','ship','label','refresh') THEN RETURN NULL; END IF;
  r:=public.read_shopee_cycle_policy(p_channel_account_id);
  p:=r->'policy'; o:=r->'connection';
  IF NOT coalesce(
      (p->>'enabled')::boolean AND NOT (p->>'paused')::boolean
      AND (p->'capabilities'->>p_action)::boolean
      AND p->>'channel_account_id'=p_channel_account_id::text
      AND r->'channel'->>'id'=p_channel_account_id::text
      AND o->>'channel_account_id'=p_channel_account_id::text
      AND p->>'environment'='live' AND o->>'environment'='live'
      AND p->>'shop_id'=o->>'shop_id' AND p->>'partner_id'=o->>'partner_id'
      AND p->>'partner_id'='2047685' AND o->>'shop_status'='NORMAL'
      AND (o->>'authorization_expires_at')::timestamptz>t
      AND (p->>'authorized_at')::timestamptz<=t AND (p->>'expires_at')::timestamptz>t
      AND length(p->>'evidence_ref') BETWEEN 1 AND 300
      AND p->>'evidence_ref' ~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$'
      AND ((p->'capabilities'->>'ship')::boolean=false OR
        (length(p->>'shipping_evidence_ref') BETWEEN 1 AND 300
        AND p->>'shipping_evidence_ref' ~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$'))
      AND (p->>'history_cutoff')::bigint<=floor(extract(epoch FROM t))
    ,false) THEN RETURN NULL; END IF;
  RETURN p;
END $$;
REVOKE ALL ON FUNCTION public.admit_shopee_cycle_policy(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admit_shopee_cycle_policy(uuid,text) TO service_role;

-- A fence read is NOT an atomic writer claim. Future effects must enforce
-- this revision + lease at their irreversible boundary; never use this alone.
CREATE FUNCTION public.check_shopee_cycle_policy_lease(
  p_channel_account_id uuid,p_lease_id uuid,p_revision integer,p_action text
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; p jsonb;
BEGIN
  SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id;
  IF NOT FOUND OR p_lease_id IS NULL OR p_revision IS NULL
    OR v.lease_id IS DISTINCT FROM p_lease_id
    OR v.lease_policy_revision IS DISTINCT FROM p_revision
    OR v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp()
  THEN RETURN false; END IF;
  p:=public.admit_shopee_cycle_policy(p_channel_account_id,p_action);
  RETURN coalesce((p->>'revision')::integer=p_revision,false);
END $$;
REVOKE ALL ON FUNCTION public.check_shopee_cycle_policy_lease(uuid,uuid,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.check_shopee_cycle_policy_lease(uuid,uuid,integer,text) TO service_role;

-- source: d11-policy-acquire-candidate.sql
-- Disposable candidate based on 20261109214500_f5_cycle_lease_account_scope_adao.sql.
-- Only admission, revision binding and expiration differ. NOT a production migration.
CREATE OR REPLACE FUNCTION public.acquire_shopee_cycle(p_channel_account_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v public.shopee_cycle_state%ROWTYPE;
  v_candidate text;
  v_policy jsonb;
  v_legacy boolean := p_channel_account_id IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid,'b4027369-5abf-4ac1-ab24-862334fae892'::uuid);
  v_now bigint := floor(extract(epoch FROM clock_timestamp()))::bigint;
BEGIN
  -- Preserve the existing legacy admission verbatim, never fall back to new policy.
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

-- source: d11-preflight-lifecycle-candidate.sql
-- D11 disposable preflight lifecycle. Reuse existing durable lease/queue.
-- No production migration, discovery cursor advance, order creation or effects.
CREATE FUNCTION public.acquire_shopee_d11_preflight(p_account uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE p jsonb; x jsonb; l uuid; rev integer; sn text;
BEGIN
 IF p_account IS NULL OR p_account IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892') THEN
   RETURN jsonb_build_object('status','account_refused'); END IF;
 p:=public.admit_shopee_cycle_policy(p_account,'intake');
 IF p IS NULL THEN RETURN jsonb_build_object('status','account_refused'); END IF;
 x:=public.acquire_shopee_cycle(p_account);
 IF x->>'status' IS DISTINCT FROM 'acquired' THEN RETURN x; END IF;
 l:=(x->>'lease_id')::uuid; rev:=(x->>'policy_revision')::integer; sn:=x->>'candidate_order_sn';
 -- The underlying acquire holds the same account lock until transaction end.
 p:=public.admit_shopee_cycle_policy(p_account,'intake');
 IF p IS NULL OR rev IS DISTINCT FROM (p->>'revision')::integer
   OR NOT public.check_shopee_cycle_policy_lease(p_account,l,rev,'intake') THEN
   IF public.finish_shopee_cycle(p_account,l,NULL,sn,'pending','d11_preflight_scope_refused')->>'status' IS DISTINCT FROM 'finished' THEN
     RAISE EXCEPTION 'preflight lease release failed'; END IF;
   RETURN jsonb_build_object('status','account_refused');
 END IF;
 RETURN jsonb_build_object('status','acquired','channel_account_id',p_account,
   'lease_id',l,'policy_revision',rev,'candidate_order_sn',sn,'expires_at',x->>'expires_at',
   'work_budget_ms',(p->>'work_budget_ms')::integer);
END $$;

CREATE FUNCTION public.finish_shopee_d11_preflight(p_account uuid,p_lease uuid,p_revision integer,p_candidate text,p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; e jsonb; o uuid; pkg text; key text; n bigint;
BEGIN
 IF p_account IS NULL OR p_lease IS NULL OR p_revision IS NULL OR p_revision<1
   OR p_account IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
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
REVOKE ALL ON FUNCTION public.acquire_shopee_d11_preflight(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finish_shopee_d11_preflight(uuid,uuid,integer,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_shopee_d11_preflight(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_shopee_d11_preflight(uuid,uuid,integer,text,text) TO service_role;

-- A scheduler has no account argument. Choose the oldest idle admitted
-- account from the current Core policy, not a hardcoded list or metadata.
CREATE FUNCTION public.select_shopee_d11_account()
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE a uuid; d boolean;
BEGIN
 SELECT x.channel_account_id,coalesce(v.d11_next_discovery,true) INTO a,d
 FROM (SELECT DISTINCT channel_account_id FROM public.shopee_cycle_policy_revisions) x
 LEFT JOIN public.shopee_cycle_state v ON v.channel_account_id=x.channel_account_id
 WHERE x.channel_account_id NOT IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
 AND v.halted_code IS NULL AND (v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp())
 AND public.admit_shopee_cycle_policy(x.channel_account_id,'intake') IS NOT NULL
 AND (public.admit_shopee_cycle_policy(x.channel_account_id,'discover')->>'expires_at')::timestamptz>clock_timestamp()+interval '90 seconds'
 ORDER BY v.updated_at NULLS FIRST,x.channel_account_id LIMIT 1;
 IF a IS NULL THEN RETURN jsonb_build_object('status','no_admitted_account'); END IF;
 RETURN jsonb_build_object('status','selected','account_id',a,'discovery_turn',d);
END $$;
REVOKE ALL ON FUNCTION public.select_shopee_d11_account() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.select_shopee_d11_account() TO service_role;

-- source: d11-discovery-candidate.sql
-- Candidate only. Reuse the existing lease, Raw and cursor; no new queue.
CREATE FUNCTION public.read_shopee_d11_discovery_scope(p_account uuid,p_lease uuid,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; p jsonb;
BEGIN
 IF p_account IS NULL OR p_account IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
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
CREATE FUNCTION public.finish_shopee_d11_discovery(p_account uuid,p_lease uuid,p_revision integer,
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

-- source: d11-observation-candidate.sql
-- D11 disposable candidate. No migration or live route.
-- Immutable observation receipt, not a second Raw, queue, claim or lease.
CREATE TABLE public.shopee_cycle_observations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
 lease_id uuid NOT NULL,
 policy_revision integer NOT NULL CHECK(policy_revision>0),
 shop_id bigint NOT NULL CHECK(shop_id>0),
 order_sn text NOT NULL CHECK(order_sn ~ '^[A-Za-z0-9]{8,100}$'),
 raw_id uuid NOT NULL REFERENCES public.marketplace_raw_snapshots(id),
 payload_hash text NOT NULL CHECK(payload_hash ~ '^[0-9a-f]{64}$'),
 content_digest text NOT NULL CHECK(content_digest ~ '^[0-9a-f]{64}$'),
 official_request_id text NOT NULL CHECK(official_request_id ~ '^[A-Za-z0-9_.:-]{1,160}$'),
 request_started_at timestamptz NOT NULL,
 response_received_at timestamptz NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(channel_account_id,shop_id,official_request_id),
 CHECK(request_started_at<=response_received_at AND response_received_at<=recorded_at)
);
CREATE INDEX shopee_cycle_observation_lease_idx ON public.shopee_cycle_observations
 (channel_account_id,lease_id,policy_revision,recorded_at DESC);
ALTER TABLE public.shopee_cycle_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shopee_cycle_observations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.shopee_cycle_observations TO service_role;

-- Only a future trusted Hub adapter may call this after an authenticated
-- successful official detail read and exact Raw persistence. The RPC does
-- not independently authenticate Shopee or trust a client-provided timestamp.
CREATE FUNCTION public.record_shopee_cycle_observation(
 p_account uuid,p_lease uuid,p_revision integer,p_shop bigint,
 p_order text,p_hash text,p_payload jsonb,p_request text,p_started timestamptz,p_received timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; p jsonb; r public.marketplace_raw_snapshots%ROWTYPE;
 o jsonb; pkg jsonb; t timestamptz; obs uuid; n bigint;
BEGIN
 IF p_account IS NULL OR p_lease IS NULL OR p_revision IS NULL OR p_revision<1
   OR p_shop IS NULL OR p_shop<=0 OR coalesce(p_order,'') !~ '^[A-Za-z0-9]{8,100}$'
   OR coalesce(p_hash,'') !~ '^[0-9a-f]{64}$'
   OR coalesce(p_request,'') !~ '^[A-Za-z0-9_.:-]{1,160}$'
   OR p_payload IS NULL OR p_started IS NULL OR p_received IS NULL
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR v.halted_code IS NOT NULL OR v.candidate_order_sn IS DISTINCT FROM p_order
   OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'intake')
 THEN RETURN jsonb_build_object('status','observation_lease_refused'); END IF;
 p:=public.admit_shopee_cycle_policy(p_account,'intake');
 IF p IS NULL OR (p->>'revision')::integer IS DISTINCT FROM p_revision
    OR (p->>'shop_id')::bigint IS DISTINCT FROM p_shop
 THEN RETURN jsonb_build_object('status','observation_policy_refused'); END IF;
 t:=clock_timestamp();
 IF p_started<v.updated_at OR p_received<p_started OR p_received>t
   OR t-p_received>interval '30 seconds'
   OR p_received-p_started>interval '48 seconds'
 THEN RETURN jsonb_build_object('status','observation_time_refused'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders
    WHERE channel_account_id=p_account AND order_sn=p_order AND state='pending')
 THEN RETURN jsonb_build_object('status','observation_candidate_refused'); END IF;
 IF jsonb_typeof(p_payload#>'{response,order_list}') IS DISTINCT FROM 'array'
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 IF jsonb_array_length(p_payload#>'{response,order_list}')<>1
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 o:=p_payload#>'{response,order_list,0}';
 IF o->>'order_sn' IS DISTINCT FROM p_order
   OR jsonb_typeof(o->'create_time') IS DISTINCT FROM 'number'
   OR coalesce(o->>'create_time','') !~ '^[0-9]{1,12}$'
   OR jsonb_typeof(o->'split_up') IS DISTINCT FROM 'boolean'
   OR jsonb_typeof(o->'package_list') IS DISTINCT FROM 'array'
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 IF (o->>'create_time')::bigint <= (p->>'history_cutoff')::bigint
   OR (o->>'create_time')::bigint > floor(extract(epoch FROM t))
   OR jsonb_array_length(o->'package_list')<>1
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 pkg:=o->'package_list'->0;
 IF coalesce(pkg->>'package_number','') !~ '^[A-Za-z0-9_-]{1,100}$'
   OR NOT coalesce((o->>'order_status'='READY_TO_SHIP' AND pkg->>'logistics_status'='LOGISTICS_READY')
       OR (o->>'order_status'='PROCESSED' AND pkg->>'logistics_status'='LOGISTICS_REQUEST_CREATED'),false)
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 SELECT count(*) INTO n FROM public.marketplace_raw_snapshots WHERE
   channel_account_id=p_account AND source='shopee_open_platform' AND environment='live'
   AND external_entity_type='order' AND endpoint='/api/v2/order/get_order_detail'
   AND external_entity_id=p_order AND payload_hash=p_hash;
 IF n<>1 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 SELECT * INTO r FROM public.marketplace_raw_snapshots WHERE
   channel_account_id=p_account AND source='shopee_open_platform' AND environment='live'
   AND external_entity_type='order' AND endpoint='/api/v2/order/get_order_detail'
   AND external_entity_id=p_order AND payload_hash=p_hash;
 IF r.payload IS DISTINCT FROM p_payload OR r.observed_at>p_received
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 -- Never overwrite or renew an earlier receipt; out-of-order responses
 -- cannot replace more recently received evidence in the same lease.
 IF EXISTS(SELECT 1 FROM public.shopee_cycle_observations
   WHERE channel_account_id=p_account AND lease_id=p_lease AND response_received_at>=p_received)
 THEN RETURN jsonb_build_object('status','observation_replay_or_out_of_order'); END IF;
 INSERT INTO public.shopee_cycle_observations(channel_account_id,lease_id,policy_revision,shop_id,order_sn,
    raw_id,payload_hash,content_digest,official_request_id,request_started_at,response_received_at,recorded_at)
 VALUES(p_account,p_lease,p_revision,p_shop,p_order,r.id,p_hash,encode(sha256(convert_to(r.payload::text,'UTF8')),'hex'),p_request,p_started,p_received,t)
 ON CONFLICT(channel_account_id,shop_id,official_request_id) DO NOTHING RETURNING id INTO obs;
 IF obs IS NULL THEN RETURN jsonb_build_object('status','observation_replay_or_out_of_order'); END IF;
 RETURN jsonb_build_object('status','observation_recorded','observation_id',obs,'raw_id',r.id);
END $$;
REVOKE ALL ON FUNCTION public.record_shopee_cycle_observation(uuid,uuid,integer,bigint,text,text,jsonb,text,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_shopee_cycle_observation(uuid,uuid,integer,bigint,text,text,jsonb,text,timestamptz,timestamptz) TO service_role;

-- Candidate read for the future reconciliation and claim boundaries.
-- Freshness derives from the receipt, never a rewritten historical Raw.
CREATE FUNCTION public.read_shopee_cycle_observation(p_account uuid,p_lease uuid,p_revision integer,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; p jsonb; e public.shopee_cycle_observations%ROWTYPE;
 r public.marketplace_raw_snapshots%ROWTYPE;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('intake','ship','label')
   OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,p_action)
 THEN RETURN NULL; END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account;
 p:=public.admit_shopee_cycle_policy(p_account,p_action);
 IF NOT FOUND OR v.halted_code IS NOT NULL OR v.lease_id IS DISTINCT FROM p_lease
   OR v.lease_policy_revision IS DISTINCT FROM p_revision OR p IS NULL
   OR (p->>'revision')::integer IS DISTINCT FROM p_revision
 THEN RETURN NULL; END IF;
 SELECT * INTO e FROM public.shopee_cycle_observations
   WHERE channel_account_id=p_account AND lease_id=p_lease AND policy_revision=p_revision
   ORDER BY recorded_at DESC LIMIT 1;
 IF NOT FOUND OR e.order_sn IS DISTINCT FROM v.candidate_order_sn
   OR e.shop_id IS DISTINCT FROM (p->>'shop_id')::bigint
   OR e.request_started_at<v.updated_at OR e.response_received_at>clock_timestamp()
   OR clock_timestamp()-e.response_received_at>interval '30 seconds'
   OR NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders WHERE channel_account_id=p_account AND order_sn=e.order_sn AND state='pending')
 THEN RETURN NULL; END IF;
 SELECT * INTO r FROM public.marketplace_raw_snapshots WHERE id=e.raw_id AND channel_account_id=p_account
   AND source='shopee_open_platform' AND environment='live' AND external_entity_type='order'
   AND endpoint='/api/v2/order/get_order_detail' AND external_entity_id=e.order_sn AND payload_hash=e.payload_hash;
 IF NOT FOUND OR encode(sha256(convert_to(r.payload::text,'UTF8')),'hex') IS DISTINCT FROM e.content_digest
   OR EXISTS(SELECT 1 FROM public.marketplace_raw_snapshots WHERE channel_account_id=p_account
   AND source='shopee_open_platform' AND environment='live' AND external_entity_type='order'
   AND endpoint='/api/v2/order/get_order_detail' AND external_entity_id=e.order_sn
   AND id<>e.raw_id AND observed_at>=e.response_received_at)
 THEN RETURN NULL; END IF;
 IF NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,p_action) THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('observation_id',e.id,'raw_id',r.id,'channel_account_id',p_account,
   'shop_id',e.shop_id,'order_sn',e.order_sn,'payload_hash',e.payload_hash,
   'response_received_at',e.response_received_at,'recorded_at',e.recorded_at,
   'original_observed_at',r.observed_at,'created_at',r.created_at,'payload',r.payload);
END $$;
REVOKE ALL ON FUNCTION public.read_shopee_cycle_observation(uuid,uuid,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_shopee_cycle_observation(uuid,uuid,integer,text) TO service_role;

-- source: d11-policy-claim-candidate.sql
-- D11 disposable candidate; no production migration, route or external POST.
-- Serialize policy-bound claims on the EXISTING account state row. The future
-- authenticated policy writer must append revisions while holding this same lock.
-- Existing durable ledgers still arbitrate uniqueness and uncertain outcomes.
-- Extend existing ledgers only. Historical rows retain NULL scope.
-- The composite FK prevents linking an observation from a different identity.
ALTER TABLE public.shopee_cycle_observations ADD CONSTRAINT d11_observation_claim_identity_unique
 UNIQUE(id,channel_account_id,lease_id,policy_revision,shop_id,order_sn);
ALTER TABLE public.shopee_shipping_arrangement_attempts
 ADD COLUMN d11_observation_id uuid,
 ADD COLUMN d11_lease_id uuid,
 ADD COLUMN d11_policy_revision integer,
 ADD CONSTRAINT d11_arrangement_scope_complete CHECK(num_nonnulls(d11_observation_id,d11_lease_id,d11_policy_revision) IN (0,3)),
 ADD CONSTRAINT d11_arrangement_observation_fk FOREIGN KEY(d11_observation_id,channel_account_id,d11_lease_id,d11_policy_revision,shop_id,order_sn)
 REFERENCES public.shopee_cycle_observations(id,channel_account_id,lease_id,policy_revision,shop_id,order_sn);
CREATE INDEX d11_arrangement_lease_idx ON public.shopee_shipping_arrangement_attempts(channel_account_id,d11_lease_id)
 WHERE d11_lease_id IS NOT NULL;
ALTER TABLE public.shopee_shipping_document_attempts
 ADD COLUMN d11_observation_id uuid,
 ADD COLUMN d11_lease_id uuid,
 ADD COLUMN d11_policy_revision integer,
 ADD CONSTRAINT d11_document_scope_complete CHECK(num_nonnulls(d11_observation_id,d11_lease_id,d11_policy_revision) IN (0,3)),
 ADD CONSTRAINT d11_document_observation_fk FOREIGN KEY(d11_observation_id,channel_account_id,d11_lease_id,d11_policy_revision,shop_id,order_sn)
 REFERENCES public.shopee_cycle_observations(id,channel_account_id,lease_id,policy_revision,shop_id,order_sn);
CREATE INDEX d11_document_lease_idx ON public.shopee_shipping_document_attempts(channel_account_id,d11_lease_id)
 WHERE d11_lease_id IS NOT NULL;
-- An already-bound attempt must not be rebound during outcome resolution.
CREATE FUNCTION public.d11_preserve_attempt_binding() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $binding$
BEGIN
 IF OLD.d11_observation_id IS NOT NULL AND
  ROW(NEW.d11_observation_id,NEW.d11_lease_id,NEW.d11_policy_revision,NEW.channel_account_id,NEW.shop_id,NEW.order_sn,
      NEW.order_id,NEW.package_number,NEW.request_hash)
  IS DISTINCT FROM
  ROW(OLD.d11_observation_id,OLD.d11_lease_id,OLD.d11_policy_revision,OLD.channel_account_id,OLD.shop_id,OLD.order_sn,
      OLD.order_id,OLD.package_number,OLD.request_hash)
 THEN RAISE EXCEPTION 'd11_attempt_binding_immutable'; END IF;
 RETURN NEW;
END $binding$;
REVOKE ALL ON FUNCTION public.d11_preserve_attempt_binding() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER d11_arrangement_binding_immutable BEFORE UPDATE ON public.shopee_shipping_arrangement_attempts
 FOR EACH ROW EXECUTE FUNCTION public.d11_preserve_attempt_binding();
CREATE TRIGGER d11_document_binding_immutable BEFORE UPDATE ON public.shopee_shipping_document_attempts
 FOR EACH ROW EXECUTE FUNCTION public.d11_preserve_attempt_binding();

CREATE FUNCTION public.claim_shopee_cycle_effect(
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
  IF p_channel_account_id IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid,
    'b4027369-5abf-4ac1-ab24-862334fae892'::uuid)
  THEN RETURN jsonb_build_object('status','policy_legacy_scope_refused'); END IF;
  SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR v.lease_id IS DISTINCT FROM p_lease_id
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
CREATE FUNCTION public.resolve_shopee_d11_effect(p_account uuid,p_lease uuid,p_revision integer,
 p_observation uuid,p_effect text,p_attempt uuid,p_hash text,p_outcome text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
 IF p_account IS NULL OR p_lease IS NULL OR p_revision IS NULL OR p_revision<1 OR p_observation IS NULL
  OR p_attempt IS NULL OR coalesce(p_hash,'') !~ '^[0-9a-f]{64}$'
  OR p_effect IS NULL OR p_effect NOT IN ('ship','label') OR p_outcome IS NULL OR p_outcome NOT IN ('succeeded','uncertain')
  OR p_account IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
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

-- source: d11-intake-composition-candidate.sql
-- Disposable candidate: first transactional proof for exact official mappings.
-- No route or production migration. Do not use legacy alias or special sealed
-- presentation without a dedicated transaction proof.
CREATE FUNCTION public.commit_shopee_d11_intake(
 p_account uuid,p_lease uuid,p_revision integer,p_observation uuid,p_projection jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; e jsonb; o jsonb; raw_item jsonb; line jsonb;
 m public.marketplace_product_mappings%ROWTYPE; c record;
 items jsonb; sn text; item_id text; model_id text; pair text; seen text[]:=ARRAY[]::text[];
 account_name text; qty numeric; price numeric; expected_price numeric; n integer; expected_count integer:=0;
 x jsonb; oid uuid; sep uuid; requested_total numeric;
BEGIN
 IF p_account IS NULL OR p_lease IS NULL OR p_revision IS NULL OR p_revision<1 OR p_observation IS NULL
  OR p_account IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
  OR jsonb_typeof(p_projection) IS DISTINCT FROM 'object'
 THEN RETURN jsonb_build_object('status','intake_scope_refused'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR v.lease_id IS DISTINCT FROM p_lease OR v.lease_policy_revision IS DISTINCT FROM p_revision
  OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'intake')
 THEN RETURN jsonb_build_object('status','intake_scope_refused'); END IF;
 e:=public.read_shopee_cycle_observation(p_account,p_lease,p_revision,'intake');
 IF e IS NULL OR e->>'observation_id' IS DISTINCT FROM p_observation::text
 THEN RETURN jsonb_build_object('status','intake_observation_refused'); END IF;
 sn:=v.candidate_order_sn; o:=e#>'{payload,response,order_list,0}';
 items:=p_projection->'items';
 IF p_projection->>'channel_account_id' IS DISTINCT FROM p_account::text
  OR p_projection->>'order_number' IS DISTINCT FROM sn
  OR o->>'order_sn' IS DISTINCT FROM sn
  OR p_projection->>'external_status' IS DISTINCT FROM o->>'order_status'
  OR jsonb_typeof(items) IS DISTINCT FROM 'array'
  OR jsonb_typeof(o->'item_list') IS DISTINCT FROM 'array'
 THEN RETURN jsonb_build_object('status','intake_projection_refused'); END IF;
 IF jsonb_array_length(items) NOT BETWEEN 1 AND 120 OR jsonb_array_length(o->'item_list') NOT BETWEEN 1 AND 30
  OR coalesce(o->>'total_amount','') !~ '^[0-9]+([.][0-9]+)?$'
  OR coalesce(p_projection->>'total_value','') !~ '^[0-9]+([.][0-9]+)?$'
 THEN RETURN jsonb_build_object('status','intake_projection_refused'); END IF;
 requested_total:=(p_projection->>'total_value')::numeric;
 IF requested_total IS DISTINCT FROM (o->>'total_amount')::numeric
  OR p_projection->>'order_date' IS DISTINCT FROM to_char(to_timestamp((o->>'create_time')::bigint) AT TIME ZONE 'UTC','YYYY-MM-DD')
  OR nullif(btrim(p_projection->>'payment_method'),'') IS DISTINCT FROM nullif(btrim(o->>'payment_method'),'')
  OR nullif(btrim(p_projection->>'buyer_message'),'') IS DISTINCT FROM nullif(btrim(o->>'message_to_seller'),'')
 THEN RETURN jsonb_build_object('status','intake_projection_refused'); END IF;
 SELECT name INTO account_name FROM public.channel_accounts WHERE id=p_account AND is_active;
 IF NOT FOUND OR p_projection->>'marketplace_account' IS DISTINCT FROM account_name
 THEN RETURN jsonb_build_object('status','intake_scope_refused'); END IF;
 -- Same order lock as the canonical writer. Existing (including tombstones)
 -- is a reconciliation problem, never a fallback import.
 PERFORM pg_advisory_xact_lock(hashtext('shopee-api-order:'||p_account::text||':'||sn));
 IF EXISTS(SELECT 1 FROM public.orders WHERE channel='shopee' AND channel_account_id=p_account AND order_number=sn)
 THEN RETURN jsonb_build_object('status','intake_existing_requires_reconciliation'); END IF;
 -- The official scoped identity is unique in Core. Acquire mapping row locks
 -- in stable order; FK component insertions conflict with FOR UPDATE.
 -- This first proof refuses legacy-only mapping or presentation special cases.
 FOR raw_item IN SELECT value FROM jsonb_array_elements(o->'item_list') ORDER BY value->>'item_id',value->>'model_id' LOOP
  item_id:=raw_item->>'item_id'; model_id:=raw_item->>'model_id'; pair:=item_id||':'||model_id;
  IF coalesce(item_id,'') !~ '^[0-9]{1,19}$' OR coalesce(model_id,'') !~ '^[0-9]{1,19}$'
   OR pair=ANY(seen) OR coalesce(raw_item->>'model_quantity_purchased','') !~ '^[1-9][0-9]{0,9}$'
  THEN RETURN jsonb_build_object('status','intake_item_refused'); END IF;
  seen:=array_append(seen,pair); qty:=(raw_item->>'model_quantity_purchased')::numeric;
  price:=NULL;
  IF coalesce(raw_item->>'model_discounted_price','') ~ '^[0-9]+([.][0-9]+)?$' THEN price:=(raw_item->>'model_discounted_price')::numeric;
  ELSIF coalesce(raw_item->>'model_original_price','') ~ '^[0-9]+([.][0-9]+)?$' THEN price:=(raw_item->>'model_original_price')::numeric; END IF;
  SELECT * INTO m FROM public.marketplace_product_mappings
   WHERE marketplace='shopee' AND channel_account_id=p_account AND external_item_id=item_id AND external_model_id=model_id FOR UPDATE;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM public.marketplace_product_mappings z WHERE z.marketplace='shopee'
   AND z.channel_account_id IS NULL AND z.marketplace_account=account_name AND z.external_item_id=item_id AND z.external_model_id=model_id)
  THEN RETURN jsonb_build_object('status','intake_mapping_refused'); END IF;
  PERFORM 1 FROM public.marketplace_product_mapping_items WHERE mapping_id=m.id ORDER BY id FOR SHARE;
  IF EXISTS(SELECT 1 FROM public.marketplace_product_mapping_items WHERE mapping_id=m.id GROUP BY position HAVING count(*)>1)
  THEN RETURN jsonb_build_object('status','intake_mapping_refused'); END IF;
  FOR c IN
   SELECT product_id,variant_id,physical_multiplier,position FROM public.marketplace_product_mapping_items WHERE mapping_id=m.id
   UNION ALL SELECT m.product_id,m.variant_id,m.physical_multiplier,0 WHERE NOT EXISTS(SELECT 1 FROM public.marketplace_product_mapping_items WHERE mapping_id=m.id)
   ORDER BY position
  LOOP
   expected_count:=expected_count+1;
   IF c.product_id IS NULL OR c.physical_multiplier IS NULL OR c.physical_multiplier<=0 OR c.position IS NULL
   THEN RETURN jsonb_build_object('status','intake_mapping_refused'); END IF;
   -- Lock the physical catalog rows used by the canonical writer.
   PERFORM 1 FROM public.products WHERE id=c.product_id AND is_active AND deleted_at IS NULL FOR SHARE;
   IF NOT FOUND THEN RETURN jsonb_build_object('status','intake_mapping_refused'); END IF;
   IF c.variant_id IS NOT NULL THEN
    PERFORM 1 FROM public.product_variants WHERE id=c.variant_id AND product_id=c.product_id AND is_active FOR SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status','intake_mapping_refused'); END IF;
   END IF;
   SELECT count(*) INTO n FROM jsonb_array_elements(items) z WHERE z->>'item_id'=item_id AND z->>'model_id'=model_id
    AND z->>'composition_position'=c.position::text;
   IF n<>1 THEN RETURN jsonb_build_object('status','intake_composition_refused'); END IF;
   SELECT value INTO line FROM jsonb_array_elements(items) WHERE value->>'item_id'=item_id AND value->>'model_id'=model_id
    AND value->>'composition_position'=c.position::text;
   IF nullif(line->>'commercial_presentation_id','') IS NOT NULL
   THEN RETURN jsonb_build_object('status','intake_presentation_requires_proof'); END IF;
   expected_price:=CASE WHEN c.position=coalesce((SELECT min(position) FROM public.marketplace_product_mapping_items WHERE mapping_id=m.id),0) THEN price ELSE 0 END;
   IF line->>'mapping_id' IS DISTINCT FROM m.id::text OR line->>'product_id' IS DISTINCT FROM c.product_id::text
    OR nullif(line->>'variant_id','') IS DISTINCT FROM c.variant_id::text
    OR coalesce(line->>'commercial_quantity','') !~ '^[0-9]+([.][0-9]+)?$'
    OR coalesce(line->>'physical_multiplier','') !~ '^[0-9]+([.][0-9]+)?$'
    OR coalesce(line->>'quantity','') !~ '^[1-9][0-9]{0,9}$'
    OR (line->>'unit_price' IS NOT NULL AND line->>'unit_price' !~ '^[0-9]+([.][0-9]+)?$')
   THEN RETURN jsonb_build_object('status','intake_composition_refused'); END IF;
   IF (line->>'commercial_quantity')::numeric IS DISTINCT FROM qty OR (line->>'physical_multiplier')::numeric IS DISTINCT FROM c.physical_multiplier
    OR (line->>'quantity')::numeric IS DISTINCT FROM qty*c.physical_multiplier
    OR (line->>'unit_price')::numeric IS DISTINCT FROM expected_price
   THEN RETURN jsonb_build_object('status','intake_composition_refused'); END IF;
  END LOOP;
 END LOOP;
 IF expected_count<>jsonb_array_length(items) THEN RETURN jsonb_build_object('status','intake_composition_refused'); END IF;
 e:=public.read_shopee_cycle_observation(p_account,p_lease,p_revision,'intake');
 IF e IS NULL OR e->>'observation_id' IS DISTINCT FROM p_observation::text
 THEN RETURN jsonb_build_object('status','intake_observation_refused'); END IF;
 -- Call the SAME canonical writer. Any mismatch after writing raises and
 -- rolls back the whole RPC transaction, not a partial order or separation.
 x:=public.create_shopee_api_order(p_projection-'items',items);
 oid:=(x->>'order_id')::uuid; sep:=(x->>'separation_id')::uuid;
 IF oid IS NULL OR sep IS NULL OR x->>'already_registered' IS DISTINCT FROM 'false'
  OR NOT EXISTS(SELECT 1 FROM public.orders WHERE id=oid AND channel_account_id=p_account AND order_number=sn
   AND channel='shopee' AND sale_origin='shopee_open_platform' AND deleted_at IS NULL AND status='pendente'
   AND operational_status='todo' AND total_value=requested_total
   AND nullif(btrim(marketplace_metadata->>'buyer_message'),'') IS NOT DISTINCT FROM left(nullif(btrim(o->>'message_to_seller'),''),4000))
  OR NOT EXISTS(SELECT 1 FROM public.order_separation WHERE id=sep AND order_id=oid AND separation_status='todo')
  OR EXISTS(
   (SELECT product_id,variant_id,quantity,unit_price FROM public.order_items WHERE order_id=oid
    EXCEPT ALL SELECT (i->>'product_id')::uuid,nullif(i->>'variant_id','')::uuid,(i->>'quantity')::integer,
     round((i->>'commercial_quantity')::numeric*(i->>'unit_price')::numeric/(i->>'quantity')::numeric,10) FROM jsonb_array_elements(items) i)
   UNION ALL
   (SELECT (i->>'product_id')::uuid,nullif(i->>'variant_id','')::uuid,(i->>'quantity')::integer,
     round((i->>'commercial_quantity')::numeric*(i->>'unit_price')::numeric/(i->>'quantity')::numeric,10) FROM jsonb_array_elements(items) i
    EXCEPT ALL SELECT product_id,variant_id,quantity,unit_price FROM public.order_items WHERE order_id=oid))
 THEN RAISE EXCEPTION 'd11_intake_postwrite_integrity_failed'; END IF;
 RETURN jsonb_build_object('status','intake_written','order_id',oid,'separation_id',sep,'observation_id',p_observation);
END $$;
REVOKE ALL ON FUNCTION public.commit_shopee_d11_intake(uuid,uuid,integer,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commit_shopee_d11_intake(uuid,uuid,integer,uuid,jsonb) TO service_role;

-- source: d11-policy-authoring-candidate.sql
-- D11 authoring candidate, disposable CI ONLY. No production migration.
-- Reuse the existing administrative capability registry, with a separate
-- purpose. No owner, operator or service-role grant is seeded here.
ALTER TABLE public.app_admin_capabilities DROP CONSTRAINT app_admin_capabilities_capability_check;
ALTER TABLE public.app_admin_capabilities ADD CONSTRAINT app_admin_capabilities_capability_check
 CHECK(capability IN ('provision_users','nucleo_manage','shopee_manage_cycle_policy'));

ALTER TABLE public.shopee_cycle_policy_revisions
 ADD COLUMN request_id uuid UNIQUE;
-- New authoring records always have a request id; older fixture rows may not.
CREATE ROLE d11_policy_author NOLOGIN NOBYPASSRLS;
CREATE SCHEMA d11_policy_private;
REVOKE ALL ON SCHEMA d11_policy_private FROM PUBLIC;
GRANT USAGE ON SCHEMA d11_policy_private TO authenticated,d11_policy_author;
GRANT USAGE ON SCHEMA public TO d11_policy_author;
-- Supabase's auth schema is owned by supabase_admin; the migration role
-- cannot delegate its USAGE. Match the observed auth.uid() implementation
-- on the server's verified request context, without reading auth tables,
-- trusting caller parameters, or granting the author authenticated membership.
CREATE FUNCTION d11_policy_private.request_actor() RETURNS uuid
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
   nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
REVOKE ALL ON FUNCTION d11_policy_private.request_actor() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION d11_policy_private.request_actor() TO authenticated,d11_policy_author;
GRANT SELECT (auth_user_id,capability,active,revoked_at) ON public.app_admin_capabilities TO d11_policy_author;
GRANT UPDATE(active) ON public.app_admin_capabilities TO d11_policy_author;
GRANT SELECT (auth_user_id,is_active) ON public.app_users TO d11_policy_author;
GRANT UPDATE(is_active) ON public.app_users TO d11_policy_author;
GRANT SELECT (id,platform_id,is_active) ON public.channel_accounts TO d11_policy_author;
GRANT SELECT (id,group_type,parent_id,name,is_active) ON public.digital_platforms TO d11_policy_author;
GRANT SELECT (channel_account_id,environment,shop_id,partner_id,shop_status,authorization_expires_at)
 ON public.shopee_oauth_connections TO d11_policy_author;
GRANT SELECT,INSERT ON public.shopee_cycle_policy_revisions TO d11_policy_author;
GRANT SELECT,INSERT ON public.shopee_cycle_state TO d11_policy_author;
GRANT UPDATE(updated_at) ON public.shopee_cycle_state TO d11_policy_author;
CREATE POLICY d11_capability_author_read ON public.app_admin_capabilities FOR SELECT TO d11_policy_author
 USING(auth_user_id=(SELECT d11_policy_private.request_actor()) AND active AND revoked_at IS NULL);
-- Scope the definer's reads even when production source tables enforce RLS.
CREATE POLICY d11_capability_author_lock ON public.app_admin_capabilities FOR UPDATE TO d11_policy_author
 USING(auth_user_id=(SELECT d11_policy_private.request_actor()) AND active AND revoked_at IS NULL) WITH CHECK(false);
CREATE POLICY d11_app_user_author_read ON public.app_users FOR SELECT TO d11_policy_author
 USING(auth_user_id=(SELECT d11_policy_private.request_actor()) AND is_active);
CREATE POLICY d11_app_user_author_lock ON public.app_users FOR UPDATE TO d11_policy_author
 USING(auth_user_id=(SELECT d11_policy_private.request_actor()) AND is_active) WITH CHECK(false);
CREATE POLICY d11_oauth_author_identity_read ON public.shopee_oauth_connections FOR SELECT TO d11_policy_author
 USING(environment='live');
CREATE POLICY d11_channel_author_identity_read ON public.channel_accounts FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY d11_platform_author_identity_read ON public.digital_platforms FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY d11_policy_author_read ON public.shopee_cycle_policy_revisions FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY d11_policy_author_append ON public.shopee_cycle_policy_revisions FOR INSERT TO d11_policy_author
 WITH CHECK(authorized_by=(SELECT d11_policy_private.request_actor()) AND request_id IS NOT NULL);
CREATE POLICY d11_state_author_read ON public.shopee_cycle_state FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY d11_state_author_initialize ON public.shopee_cycle_state FOR INSERT TO d11_policy_author
 WITH CHECK(lease_id IS NULL AND lease_expires_at IS NULL AND candidate_order_sn IS NULL AND halted_code IS NULL);
-- Locking requires UPDATE visibility; WITH CHECK false forbids actual updates.
CREATE POLICY d11_state_author_lock ON public.shopee_cycle_state FOR UPDATE TO d11_policy_author USING(true) WITH CHECK(false);
-- The definer function below never writes existing cycle state.

CREATE FUNCTION d11_policy_private.append_revision(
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
   OR p_account IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid,'b4027369-5abf-4ac1-ab24-862334fae892'::uuid)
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
REVOKE ALL ON FUNCTION d11_policy_private.append_revision(uuid,integer,uuid,text,jsonb,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION d11_policy_private.append_revision(uuid,integer,uuid,text,jsonb,text) TO authenticated;
-- PostgreSQL 16+ role creators need explicit SET membership for OWNER TO.
-- Temporarily grant only SET and schema CREATE, then remove both.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
   EXECUTE format('GRANT d11_policy_author TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA d11_policy_private TO d11_policy_author;
ALTER FUNCTION d11_policy_private.append_revision(uuid,integer,uuid,text,jsonb,text) OWNER TO d11_policy_author;
REVOKE CREATE ON SCHEMA d11_policy_private FROM d11_policy_author;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
   EXECUTE format('REVOKE SET OPTION FOR d11_policy_author FROM %I',current_user);
   IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN
     RAISE EXCEPTION 'migration role retains author execution membership';
   END IF;
 END IF;
END $$;
-- A public INVOKER façade is the only candidate API. No actor argument.
CREATE FUNCTION public.append_shopee_cycle_policy_revision(
 p_account uuid,p_expected_revision integer,p_request uuid,p_operation text,p_config jsonb,p_evidence text)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN auth.uid() IS NOT NULL
   AND auth.uid()=d11_policy_private.request_actor()
 THEN d11_policy_private.append_revision($1,$2,$3,$4,$5,$6)
 ELSE jsonb_build_object('status','author_refused') END;
$$;
REVOKE ALL ON FUNCTION public.append_shopee_cycle_policy_revision(uuid,integer,uuid,text,jsonb,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.append_shopee_cycle_policy_revision(uuid,integer,uuid,text,jsonb,text) TO authenticated;
COMMIT;
