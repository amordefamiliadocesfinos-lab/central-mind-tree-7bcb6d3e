-- SHO U06: permanent internal operating authorization, owner-approved 2026-12-04.
-- No policy rows, historical decisions, tokens or queues are modified.
-- Latest enabled/non-paused decisions remain active; previously disabled decisions stay disabled.
-- Existing current accounts retain the same revision, author, cutoff and capabilities.
-- The wire expiry now reflects Shopee authorization; leases remain short-lived.
CREATE OR REPLACE FUNCTION public.read_shopee_cycle_policy(p_channel_account_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  -- Existing decisions remain immutable. Operational admission is permanent until pause.
  -- The existing runtime wire deadline is bounded by real Shopee authorization,
  -- not by the obsolete monthly policy deadline (finite ISO timestamp for JS).
  RETURN jsonb_build_object('policy',CASE WHEN p.enabled AND NOT p.paused
    THEN jsonb_set(to_jsonb(p),'{expires_at}',coalesce(o->'authorization_expires_at','null'::jsonb))
    ELSE to_jsonb(p) END,'channel',c,'connection',o);
END $function$;
CREATE OR REPLACE FUNCTION shopee_engine_private.guard_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE s jsonb; p public.shopee_cycle_policy_revisions%ROWTYPE; v public.shopee_cycle_state%ROWTYPE;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'engine history is append-only' USING ERRCODE='42501'; END IF;
 IF NEW.channel_account_id NOT IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
 THEN RAISE EXCEPTION 'engine transition not in migration scope' USING ERRCODE='42501'; END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=NEW.channel_account_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'canonical cycle state missing' USING ERRCODE='23514'; END IF;
 s:=public.read_shopee_engine_scope(NEW.channel_account_id);
 IF s IS NULL OR NEW.shop_id IS DISTINCT FROM (s->>'shop_id')::bigint
 OR NEW.partner_id IS DISTINCT FROM (s->>'partner_id')::bigint
 OR NEW.generation IS DISTINCT FROM (s->>'generation')::integer+1
 OR NEW.from_mode IS DISTINCT FROM s->>'mode'
 THEN RAISE EXCEPTION 'engine scope or generation conflict' USING ERRCODE='23514'; END IF;
 SELECT * INTO p FROM public.shopee_cycle_policy_revisions WHERE channel_account_id=NEW.channel_account_id
 ORDER BY revision DESC LIMIT 1;
 IF NEW.from_mode='transitioning' AND (v.lease_id IS NOT NULL OR v.lease_expires_at IS NOT NULL OR v.candidate_order_sn IS NOT NULL OR v.halted_code IS NOT NULL)
 THEN RAISE EXCEPTION 'cycle not drained or halted' USING ERRCODE='23514'; END IF;
 IF NEW.to_mode='d11' AND NOT coalesce(p.enabled AND NOT p.paused AND (public.read_shopee_cycle_policy(NEW.channel_account_id)->'connection'->>'authorization_expires_at')::timestamptz>clock_timestamp(),false)
 THEN RAISE EXCEPTION 'active D11 policy required' USING ERRCODE='23514'; END IF;
 IF NEW.from_mode='transitioning' AND NEW.to_mode='legacy' AND p.revision IS NOT NULL
 AND NOT coalesce(p.paused AND NOT p.enabled,false)
 THEN RAISE EXCEPTION 'pause D11 policy before legacy return' USING ERRCODE='23514'; END IF;
 NEW.recorded_at:=clock_timestamp();
 RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION shopee_engine_private.lock_effect_scope(p_account uuid, p_shop bigint, p_partner bigint, p_mode text, p_generation integer, p_lease uuid, p_revision integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v public.shopee_cycle_state%ROWTYPE;
BEGIN
 IF p_account IS NULL OR p_lease IS NULL OR p_generation IS NULL
 OR p_mode IS NULL OR p_mode NOT IN ('legacy','d11') THEN RETURN false; END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR v.halted_code IS NOT NULL OR v.lease_id IS DISTINCT FROM p_lease
 OR v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp()
 OR NOT public.check_shopee_engine_scope(p_account,p_shop,p_partner,p_mode,p_generation)
 THEN RETURN false; END IF;
 IF p_mode='d11' THEN
  IF p_revision IS NULL OR v.lease_policy_revision IS DISTINCT FROM p_revision THEN RETURN false; END IF;
  -- Reuse current admission. This function only verifies routing+lease, not
  -- action-specific policy, observation, claim, cutoff or physical mapping.
  IF NOT EXISTS(SELECT 1 FROM public.shopee_cycle_policy_revisions p
   WHERE p.channel_account_id=p_account AND p.revision=p_revision
    AND p.enabled AND NOT p.paused AND (public.read_shopee_cycle_policy(p_account)->'connection'->>'authorization_expires_at')::timestamptz>clock_timestamp()
    AND p.revision=(SELECT max(r.revision) FROM public.shopee_cycle_policy_revisions r WHERE r.channel_account_id=p_account))
  THEN RETURN false; END IF;
 ELSE
  IF p_revision IS NOT NULL OR v.lease_policy_revision IS NOT NULL THEN RETURN false; END IF;
 END IF;
 RETURN true;
END $function$;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT d11_policy_author TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA d11_policy_private TO d11_policy_author;
SET LOCAL ROLE d11_policy_author;
CREATE OR REPLACE FUNCTION d11_policy_private.append_revision(p_account uuid, p_expected_revision integer, p_request uuid, p_operation text, p_config jsonb, p_evidence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
       =jsonb_set(p_config,'{expires_at}',to_jsonb(CASE WHEN prior.expires_at='infinity'::timestamptz THEN prior.expires_at ELSE (p_config->>'expires_at')::timestamptz END))))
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
   -- Accept the legacy field for rolling clients; persist an indefinite decision.
   -- Parsing still rejects malformed timestamps. Actual authorization is checked separately.
   v_expiry:=(p_config->>'expires_at')::timestamptz;
   IF v_expiry IS NULL OR v_expiry<=v_now
     OR (p_config->>'history_cutoff')::bigint>floor(extract(epoch FROM v_now))
     OR (old.revision IS NOT NULL AND (p_config->>'history_cutoff')::bigint<old.history_cutoff)
     OR (p_config->'capabilities'->>'ship'='true' AND
       coalesce(p_config->>'shipping_evidence_ref','') !~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$')
   THEN RETURN jsonb_build_object('status','invalid_config'); END IF;
   v_expiry:='infinity'::timestamptz;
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
END $function$;
CREATE OR REPLACE FUNCTION d11_policy_private.read_engine_admin_accounts()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=d11_policy_private.request_actor(); rows jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities WHERE auth_user_id=actor
 AND capability='shopee_manage_cycle_policy' AND active AND revoked_at IS NULL)
 OR (SELECT count(*) FROM public.app_users WHERE auth_user_id=actor AND is_active)<>1
 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,
 'mode',coalesce(s.scope->>'mode','unknown'),'generation',(s.scope->>'generation')::integer,
 'shop_id',(s.scope->>'shop_id')::bigint,'policy_revision',p.revision,'enabled',p.enabled,'paused',p.paused,
 'expires_at',CASE WHEN p.enabled AND NOT p.paused THEN NULL ELSE p.expires_at END,
 'policy_permanent',coalesce(p.enabled AND NOT p.paused,false),'history_cutoff',p.history_cutoff,
 'fiscal_mode',p.fiscal_mode,'shipping_mode',p.shipping_mode,
 'lease_present',v.lease_id IS NOT NULL,'halted',v.halted_code IS NOT NULL,
 'pending_orders',coalesce(qs.pending,0),'open_refresh',coalesce(rs.open_count,0),
 'open_ship',coalesce(ss.open_count,0),'open_label',coalesce(ls.open_count,0),
 'access_current',coalesce(c.access_token_expires_at>clock_timestamp(),false),
 'refresh_current',coalesce(c.refresh_token_expires_at>clock_timestamp(),false),
 'authorization_current',coalesce(c.authorization_expires_at>clock_timestamp(),false)
 ) ORDER BY a.name),'[]'::jsonb) INTO rows
 FROM public.channel_accounts a JOIN public.digital_platforms d ON d.id=a.platform_id
 CROSS JOIN LATERAL(SELECT public.read_shopee_engine_scope(a.id) AS scope) s
 LEFT JOIN LATERAL(SELECT revision,enabled,paused,expires_at,history_cutoff,fiscal_mode,shipping_mode
 FROM public.shopee_cycle_policy_revisions WHERE channel_account_id=a.id ORDER BY revision DESC LIMIT 1)p ON true
 LEFT JOIN LATERAL(SELECT access_token_expires_at,refresh_token_expires_at,authorization_expires_at
 FROM public.shopee_oauth_connections WHERE channel_account_id=a.id AND environment='live'
 AND s.scope IS NOT NULL LIMIT 1)c ON true
 LEFT JOIN public.shopee_cycle_state v ON v.channel_account_id=a.id
 LEFT JOIN LATERAL(SELECT count(*) AS pending FROM public.shopee_cycle_orders WHERE channel_account_id=a.id AND state='pending')qs ON true
 LEFT JOIN LATERAL(SELECT count(*) AS open_count FROM shopee_engine_private.refresh_attempts WHERE channel_account_id=a.id AND state IN ('claimed','uncertain'))rs ON true
 LEFT JOIN LATERAL(SELECT count(*) AS open_count FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=a.id AND state='claimed')ss ON true
 LEFT JOIN LATERAL(SELECT count(*) AS open_count FROM public.shopee_shipping_document_attempts WHERE channel_account_id=a.id AND state='claimed')ls ON true
 WHERE a.is_active AND d.is_active AND d.group_type='marketplace' AND d.parent_id IS NULL AND lower(d.name) LIKE 'shopee%';
 RETURN jsonb_build_object('status','ok','accounts',rows,'checked_at',clock_timestamp());
END $function$;
RESET ROLE;
REVOKE CREATE ON SCHEMA d11_policy_private FROM d11_policy_author;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR d11_policy_author FROM %I',current_user);
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;
NOTIFY pgrst, 'reload schema';
