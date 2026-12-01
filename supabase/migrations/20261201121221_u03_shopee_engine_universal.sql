BEGIN;
-- U03.5 CONSOLIDATED CANDIDATE — UNAPPLIED — 2026-11-30
-- NOT a migration in the automatic migration directory. Do not execute on hosted Core.
-- Requires existing D11 and F12 contracts, actual canonical writer and drained runtime.
-- CI calls this exact file inside an outer transaction. No fixture data, COMMIT, grants to people, or flags.
-- Source order and blob fingerprints are recorded below; obsolete acquire_engine_cycle prototype excluded.

-- ===== authority | 6d0787378f8a43cc72c1d8e6d3c7070860deeb26 =====
-- U03.1 candidate for DISPOSABLE PostgreSQL only. Not a production migration.
-- No writer is exposed; no existing D11 or legacy function is replaced here.
-- Mode history must exist independently of policy revisions: legacy accounts have
-- no D11 policy at the start, and the transition must be durable before authoring one.
CREATE SCHEMA shopee_engine_private;
REVOKE ALL ON SCHEMA shopee_engine_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE shopee_engine_private.transitions (
  channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
  generation integer NOT NULL CHECK(generation>0),
  shop_id bigint NOT NULL CHECK(shop_id>0),
  partner_id bigint NOT NULL CHECK(partner_id=2047685),
  from_mode text NOT NULL CHECK(from_mode IN ('legacy','transitioning','d11')),
  to_mode text NOT NULL CHECK(to_mode IN ('legacy','transitioning','d11')),
  request_id uuid NOT NULL UNIQUE,
  authorized_by uuid NOT NULL REFERENCES auth.users(id),
  evidence_ref text NOT NULL CHECK(length(evidence_ref) BETWEEN 1 AND 300 AND evidence_ref ~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$'),
  drain_evidence_ref text CHECK(length(drain_evidence_ref) BETWEEN 1 AND 300 AND drain_evidence_ref ~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(channel_account_id,generation),
  CHECK ((from_mode IN ('legacy','d11') AND to_mode='transitioning' AND drain_evidence_ref IS NULL)
      OR (from_mode='transitioning' AND to_mode IN ('legacy','d11') AND drain_evidence_ref IS NOT NULL))
);
ALTER TABLE shopee_engine_private.transitions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_engine_private.transitions FROM PUBLIC,anon,authenticated,service_role;
-- Reader only; no direct authoring even by the existing bridge service role.
GRANT USAGE ON SCHEMA shopee_engine_private TO service_role;
GRANT SELECT ON shopee_engine_private.transitions TO service_role;

-- Routing mode is not permission to perform an effect. Caller must still
-- validate current policy, connection, lease, generation and claim at boundary.
CREATE FUNCTION public.read_shopee_engine_scope(p_account uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  n text; v_shop bigint; v_partner bigint; v_count bigint;
  v_legacy boolean; p public.shopee_cycle_policy_revisions%ROWTYPE;
  e shopee_engine_private.transitions%ROWTYPE; m text; g integer;
BEGIN
  SELECT ca.name INTO n FROM public.channel_accounts ca
    JOIN public.digital_platforms dp ON dp.id=ca.platform_id
    WHERE ca.id=p_account AND ca.is_active AND dp.is_active
      AND dp.group_type='marketplace' AND dp.parent_id IS NULL AND lower(dp.name) LIKE 'shopee%';
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT count(*),min(shop_id),min(partner_id) INTO v_count,v_shop,v_partner
    FROM public.shopee_oauth_connections WHERE channel_account_id=p_account AND environment='live';
  IF v_count<>1 OR v_shop IS NULL OR v_shop<=0 OR v_partner IS DISTINCT FROM 2047685 THEN RETURN NULL; END IF;
  v_legacy:=p_account IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892');
  IF v_legacy AND NOT coalesce(
      (p_account='8a8ad166-0317-4597-8be6-e43fb46b4d1b' AND n='SHOPEE VIVIANE' AND v_shop=531736366)
      OR (p_account='b4027369-5abf-4ac1-ab24-862334fae892' AND n='SHOPEE ADÃO' AND v_shop=1156446003),false)
  THEN RETURN NULL; END IF;
  SELECT * INTO p FROM public.shopee_cycle_policy_revisions WHERE channel_account_id=p_account
    ORDER BY revision DESC LIMIT 1;
  IF p.revision IS NOT NULL AND (p.environment IS DISTINCT FROM 'live'
      OR p.shop_id IS DISTINCT FROM v_shop OR p.partner_id IS DISTINCT FROM v_partner)
  THEN RETURN NULL; END IF;
  SELECT * INTO e FROM shopee_engine_private.transitions WHERE channel_account_id=p_account
    ORDER BY generation DESC LIMIT 1;
  IF FOUND THEN
    IF NOT v_legacy OR e.shop_id IS DISTINCT FROM v_shop OR e.partner_id IS DISTINCT FROM v_partner
      OR (e.to_mode='d11' AND p.revision IS NULL)
    THEN RETURN NULL; END IF;
    m:=e.to_mode; g:=e.generation;
  ELSIF v_legacy AND p.revision IS NULL THEN m:='legacy'; g:=0;
  ELSIF NOT v_legacy AND p.revision IS NOT NULL THEN m:='d11'; g:=0;
  ELSE RETURN NULL; END IF;
  RETURN jsonb_build_object('account_id',p_account,'shop_id',v_shop,'partner_id',v_partner,
    'mode',m,'generation',g);
END $$;
REVOKE ALL ON FUNCTION public.read_shopee_engine_scope(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.read_shopee_engine_scope(uuid) TO service_role;

-- Read fence only, never a claim or sufficient authorization. The later U03.2
-- writer adapters must bind this to their locks/leases; old runtimes need draining.
CREATE FUNCTION public.check_shopee_engine_scope(p_account uuid,p_shop bigint,p_partner bigint,p_mode text,p_generation integer)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(p_mode IN ('legacy','d11') AND p_generation>=0
  AND (s->>'account_id')::uuid=p_account AND (s->>'shop_id')::bigint=p_shop
  AND (s->>'partner_id')::bigint=p_partner AND s->>'mode'=p_mode
  AND (s->>'generation')::integer=p_generation,false)
 FROM (SELECT public.read_shopee_engine_scope(p_account) AS s) q
$$;
REVOKE ALL ON FUNCTION public.check_shopee_engine_scope(uuid,bigint,bigint,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.check_shopee_engine_scope(uuid,bigint,bigint,text,integer) TO service_role;

-- Structural guard for future authenticated transition writer. No application
-- role can insert. Fixture owner inserts are synthetic, NOT production authority.
-- Account row lock serializes candidate transitions; U03.2 must unify lock order
-- with policy/lease/claims before a writer can be exposed.
CREATE FUNCTION shopee_engine_private.guard_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; p public.shopee_cycle_policy_revisions%ROWTYPE;
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'engine history is append-only' USING ERRCODE='42501'; END IF;
  IF NEW.channel_account_id NOT IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
  THEN RAISE EXCEPTION 'engine transition not in migration scope' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.channel_accounts WHERE id=NEW.channel_account_id FOR UPDATE;
  s:=public.read_shopee_engine_scope(NEW.channel_account_id);
  IF s IS NULL OR NEW.shop_id IS DISTINCT FROM (s->>'shop_id')::bigint
    OR NEW.partner_id IS DISTINCT FROM (s->>'partner_id')::bigint
    OR NEW.generation IS DISTINCT FROM (s->>'generation')::integer+1
    OR NEW.from_mode IS DISTINCT FROM s->>'mode'
  THEN RAISE EXCEPTION 'engine scope or generation conflict' USING ERRCODE='23514'; END IF;
  SELECT * INTO p FROM public.shopee_cycle_policy_revisions WHERE channel_account_id=NEW.channel_account_id
    ORDER BY revision DESC LIMIT 1;
  IF NEW.to_mode='d11' AND NOT coalesce(p.enabled AND NOT p.paused AND p.expires_at>clock_timestamp(),false)
  THEN RAISE EXCEPTION 'active D11 policy required' USING ERRCODE='23514'; END IF;
  IF NEW.from_mode='transitioning' AND NEW.to_mode='legacy' AND p.revision IS NOT NULL
    AND NOT coalesce(p.paused AND NOT p.enabled,false)
  THEN RAISE EXCEPTION 'pause D11 policy before legacy return' USING ERRCODE='23514'; END IF;
  NEW.recorded_at:=clock_timestamp();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_transition() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER engine_transition_history BEFORE INSERT OR UPDATE OR DELETE ON shopee_engine_private.transitions
  FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_transition();
CREATE TRIGGER engine_transition_no_truncate BEFORE TRUNCATE ON shopee_engine_private.transitions
  FOR EACH STATEMENT EXECUTE FUNCTION shopee_engine_private.guard_transition();
-- A referenced evidence string is not a drain proof. No transition writer will
-- be granted until the authenticated author, atomic fences and runtime cutover
-- gate are implemented and independently verified.

-- ===== fence | 9def2749762c9511f8de67ddeb61d0312eaa1a82 =====
-- U03.2a disposable candidate; never apply to hosted Core.
-- Must be loaded after canonical cycle state and U03.1.
-- Shared row lock order: cycle_state -> authority -> effect rows.
-- This is an in-transaction fence, NOT an RPC permission to send an external
-- request after commit. Future claim writers must call it in their own tx.
CREATE FUNCTION shopee_engine_private.lock_effect_scope(
 p_account uuid,p_shop bigint,p_partner bigint,p_mode text,p_generation integer,
 p_lease uuid,p_revision integer
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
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
    AND p.enabled AND NOT p.paused AND p.expires_at>clock_timestamp()
    AND p.revision=(SELECT max(r.revision) FROM public.shopee_cycle_policy_revisions r WHERE r.channel_account_id=p_account))
  THEN RETURN false; END IF;
 ELSE
  IF p_revision IS NOT NULL OR v.lease_policy_revision IS NOT NULL THEN RETURN false; END IF;
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.lock_effect_scope(uuid,bigint,bigint,text,integer,uuid,integer)
 FROM PUBLIC,anon,authenticated,service_role;
-- No grant yet: internal candidate is tested by the disposable owner only.

-- Replace the candidate trigger, NOT existing production functions.
-- Same cycle lock for migration, policy and effect work. No reset of a
-- candidate or lease; an expired but uncleared lease still blocks cutover.
CREATE OR REPLACE FUNCTION shopee_engine_private.guard_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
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
 IF NEW.to_mode='d11' AND NOT coalesce(p.enabled AND NOT p.paused AND p.expires_at>clock_timestamp(),false)
 THEN RAISE EXCEPTION 'active D11 policy required' USING ERRCODE='23514'; END IF;
 IF NEW.from_mode='transitioning' AND NEW.to_mode='legacy' AND p.revision IS NOT NULL
 AND NOT coalesce(p.paused AND NOT p.enabled,false)
 THEN RAISE EXCEPTION 'pause D11 policy before legacy return' USING ERRCODE='23514'; END IF;
 NEW.recorded_at:=clock_timestamp();
 RETURN NEW;
END $$;
-- A reference to drain evidence still is NOT verification of old runtime or
-- external calls. No authenticated transition writer exposed by this unit.

-- ===== author | 138d77aaa1c7222774c0f18f7c2c4a5fcbbecb5d =====
-- Disposable U03.2b candidate. Requires existing D11 authoring contract.
-- Only BEGIN transition is exposed in the fixture. No finalization or runtime
-- activation; a string reference is not proof of drain or legacy isolation.
GRANT USAGE ON SCHEMA shopee_engine_private TO d11_policy_author;
GRANT SELECT,INSERT ON shopee_engine_private.transitions TO d11_policy_author;
GRANT SELECT(name) ON public.channel_accounts TO d11_policy_author;
GRANT EXECUTE ON FUNCTION public.read_shopee_engine_scope(uuid) TO d11_policy_author;
CREATE POLICY engine_author_read ON shopee_engine_private.transitions FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY engine_author_begin ON shopee_engine_private.transitions FOR INSERT TO d11_policy_author
 WITH CHECK(authorized_by=(SELECT d11_policy_private.request_actor()) AND to_mode='transitioning'
 AND drain_evidence_ref IS NULL);
-- No UPDATE/DELETE/TRUNCATE privilege or new capability grant.
CREATE FUNCTION d11_policy_private.begin_engine_transition(
 p_account uuid,p_expected_generation integer,p_request uuid,p_evidence text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=d11_policy_private.request_actor();
 s jsonb; prior shopee_engine_private.transitions%ROWTYPE; n bigint; initialized boolean:=false; epoch_now bigint;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities
   WHERE auth_user_id=actor AND capability='shopee_manage_cycle_policy' AND active AND revoked_at IS NULL)
 OR (SELECT count(*) FROM public.app_users WHERE auth_user_id=actor AND is_active)<>1
 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 IF p_account IS NULL OR p_account NOT IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
 OR p_expected_generation IS NULL OR p_expected_generation<0 OR p_expected_generation=2147483647
 OR p_request IS NULL OR p_evidence IS NULL OR length(p_evidence) NOT BETWEEN 1 AND 300
 OR p_evidence !~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 -- Preserve canonical cycle lock order. The state must already exist; no
 -- caller-supplied cursor, lease, actor, shop, mode or time is accepted.
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN
  -- Adão may have no generic cycle row yet. Initialize only the exact
  -- verified legacy identity, before any policy or lease exists.
  s:=public.read_shopee_engine_scope(p_account);
  IF p_expected_generation<>0 OR s IS NULL OR s->>'mode' IS DISTINCT FROM 'legacy' OR s->>'generation' IS DISTINCT FROM '0'
  THEN RETURN jsonb_build_object('status','account_state_missing'); END IF;
  epoch_now:=floor(extract(epoch FROM clock_timestamp()))::bigint;
  INSERT INTO public.shopee_cycle_state(channel_account_id,time_from,time_to)
   VALUES(p_account,epoch_now-604800,epoch_now-30) ON CONFLICT DO NOTHING;
  initialized:=FOUND;
  PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','account_state_missing'); END IF;
 END IF;
 PERFORM 1 FROM public.app_admin_capabilities
 WHERE auth_user_id=actor AND capability='shopee_manage_cycle_policy' AND active AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN
  IF initialized THEN RAISE EXCEPTION 'author revoked during initialization' USING ERRCODE='23514'; END IF;
  RETURN jsonb_build_object('status','author_refused'); END IF;
 PERFORM 1 FROM public.app_users WHERE auth_user_id=actor AND is_active FOR SHARE;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN
  IF initialized THEN RAISE EXCEPTION 'author inactive during initialization' USING ERRCODE='23514'; END IF;
  RETURN jsonb_build_object('status','author_refused'); END IF;
 s:=public.read_shopee_engine_scope(p_account);
 IF s IS NULL THEN RETURN jsonb_build_object('status','account_refused'); END IF;
 SELECT * INTO prior FROM shopee_engine_private.transitions WHERE request_id=p_request;
 IF FOUND THEN
   IF prior.channel_account_id=p_account AND prior.authorized_by=actor
     AND prior.generation=p_expected_generation+1 AND prior.to_mode='transitioning'
     AND prior.evidence_ref=p_evidence
   THEN RETURN jsonb_build_object('status','already_recorded','generation',prior.generation,
     'current_generation',(s->>'generation')::integer,'current_mode',s->>'mode'); END IF;
   RETURN jsonb_build_object('status','request_collision');
 END IF;
 IF (s->>'generation')::integer<>p_expected_generation THEN
 RETURN jsonb_build_object('status','generation_conflict','current_generation',(s->>'generation')::integer); END IF;
 IF s->>'mode' NOT IN ('legacy','d11') THEN RETURN jsonb_build_object('status','transition_in_progress'); END IF;
 INSERT INTO shopee_engine_private.transitions(channel_account_id,generation,shop_id,partner_id,from_mode,to_mode,
 request_id,authorized_by,evidence_ref)
 VALUES(p_account,p_expected_generation+1,(s->>'shop_id')::bigint,(s->>'partner_id')::bigint,
 s->>'mode','transitioning',p_request,actor,p_evidence);
 RETURN jsonb_build_object('status','recorded','generation',p_expected_generation+1,'current_mode','transitioning');
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('status','request_collision');
 WHEN check_violation OR foreign_key_violation THEN RETURN jsonb_build_object('status','transition_refused');
END $$;
REVOKE ALL ON FUNCTION d11_policy_private.begin_engine_transition(uuid,integer,uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION d11_policy_private.begin_engine_transition(uuid,integer,uuid,text) TO authenticated;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT d11_policy_author TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA d11_policy_private TO d11_policy_author;
ALTER FUNCTION d11_policy_private.begin_engine_transition(uuid,integer,uuid,text) OWNER TO d11_policy_author;
REVOKE CREATE ON SCHEMA d11_policy_private FROM d11_policy_author;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR d11_policy_author FROM %I',current_user);
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;
CREATE FUNCTION public.begin_shopee_engine_transition(p_account uuid,p_expected_generation integer,p_request uuid,p_evidence text)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN auth.uid() IS NOT NULL AND auth.uid()=d11_policy_private.request_actor()
 THEN d11_policy_private.begin_engine_transition($1,$2,$3,$4)
 ELSE jsonb_build_object('status','author_refused') END;
$$;
REVOKE ALL ON FUNCTION public.begin_shopee_engine_transition(uuid,integer,uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.begin_shopee_engine_transition(uuid,integer,uuid,text) TO authenticated;
-- Do not deploy: legacy runtime is not yet fenced; this candidate cannot be
-- used as an operational pause, grant of migration authority, or drain proof.

-- ===== effects | 963cdd143c9691c2b4a20f537f1a42d0a3fb081c =====
-- U03.2c disposable candidate; not a hosted migration.
-- Shipping and label delegate to the same canonical durable claim transaction.
-- Existing D11 account exclusions stay in force until the full cutover contract.
CREATE FUNCTION shopee_engine_private.claim_engine_effect(
 p_account uuid,p_shop bigint,p_partner bigint,p_generation integer,p_lease uuid,p_revision integer,
 p_action text,p_order text,p_package text,p_hash text,p_observation uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('ship','label') OR
 NOT shopee_engine_private.lock_effect_scope(p_account,p_shop,p_partner,'d11',p_generation,p_lease,p_revision)
 THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
 RETURN public.claim_shopee_cycle_effect(p_account,p_lease,p_revision,p_action,p_shop,p_order,p_package,p_hash,p_observation);
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.claim_engine_effect(uuid,bigint,bigint,integer,uuid,integer,text,text,text,text,uuid)
 FROM PUBLIC,anon,authenticated,service_role;

-- Token rotation is an external mutation even without a queued order.
-- Unlike an order claim, it must be unique per ACCOUNT until resolved.
-- Store metadata only, never credentials or token material in the receipt.
CREATE TABLE shopee_engine_private.refresh_attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
 shop_id bigint NOT NULL CHECK(shop_id>0),
 partner_id bigint NOT NULL CHECK(partner_id=2047685),
 generation integer NOT NULL CHECK(generation>=0),
 lease_id uuid NOT NULL,
 policy_revision integer NOT NULL CHECK(policy_revision>0),
 connection_id uuid NOT NULL,
 before_refreshed_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'claimed' CHECK(state IN ('claimed','persisted','uncertain')),
 claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 resolved_at timestamptz,
 persisted_refreshed_at timestamptz,
 persisted_fingerprint text CHECK(persisted_fingerprint ~ '^[a-f0-9]{64}$'),
 CHECK((state='persisted' AND persisted_refreshed_at IS NOT NULL AND persisted_fingerprint IS NOT NULL)
 OR (state<>'persisted' AND persisted_refreshed_at IS NULL AND persisted_fingerprint IS NULL)),
 CHECK ((state='claimed' AND resolved_at IS NULL) OR (state<>'claimed' AND resolved_at IS NOT NULL))
);
CREATE UNIQUE INDEX engine_refresh_open ON shopee_engine_private.refresh_attempts(channel_account_id)
 WHERE state IN ('claimed','uncertain');
ALTER TABLE shopee_engine_private.refresh_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_engine_private.refresh_attempts FROM PUBLIC,anon,authenticated,service_role;

-- Reserve before POST. Current policy and token revision both matter.
-- No automatic retry even when the lease expires or the result is unknown.
CREATE FUNCTION shopee_engine_private.claim_engine_refresh(
 p_account uuid,p_shop bigint,p_partner bigint,p_generation integer,p_lease uuid,p_revision integer,
 p_before timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE c public.shopee_oauth_connections%ROWTYPE; a uuid;
BEGIN
 IF p_before IS NULL OR NOT shopee_engine_private.lock_effect_scope(p_account,p_shop,p_partner,'d11',p_generation,p_lease,p_revision)
 OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'refresh')
 THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
 SELECT * INTO c FROM public.shopee_oauth_connections
 WHERE channel_account_id=p_account AND environment='live' FOR UPDATE;
 IF NOT FOUND OR c.shop_id IS DISTINCT FROM p_shop OR c.partner_id IS DISTINCT FROM p_partner
 OR coalesce(c.last_refreshed_at,c.last_authenticated_at) IS DISTINCT FROM p_before OR c.refresh_token_expires_at IS NULL
 OR c.refresh_token_expires_at<=clock_timestamp()
 OR c.access_token_expires_at IS NULL OR c.access_token_expires_at>clock_timestamp()+interval '60 seconds'
 THEN RETURN jsonb_build_object('status','engine_connection_refused'); END IF;
 INSERT INTO shopee_engine_private.refresh_attempts(channel_account_id,shop_id,partner_id,generation,
 lease_id,policy_revision,connection_id,before_refreshed_at)
 VALUES(p_account,p_shop,p_partner,p_generation,p_lease,p_revision,c.id,p_before)
 ON CONFLICT (channel_account_id) WHERE state IN ('claimed','uncertain') DO NOTHING RETURNING id INTO a;
 IF a IS NULL THEN RETURN jsonb_build_object('status','refresh_requires_reconciliation'); END IF;
 RETURN jsonb_build_object('status','claimed','attempt_id',a,'fresh',true);
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.claim_engine_refresh(uuid,bigint,bigint,integer,uuid,integer,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role;

-- Persistence is NOT another effect: accept only the exact outstanding
-- receipt and old connection version, even after policy pause/lease expiry.
-- Atomically store encrypted tokens and resolve receipt, or store neither.
-- This candidate replaces the blind update only when wired in U03.3.
CREATE FUNCTION shopee_engine_private.persist_engine_refresh(
 p_account uuid,p_attempt uuid,p_access_ciphertext text,p_refresh_ciphertext text,
 p_access_expires timestamptz,p_refresh_expires timestamptz,p_refreshed timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a shopee_engine_private.refresh_attempts%ROWTYPE; n bigint;
BEGIN
 IF p_account IS NULL OR p_attempt IS NULL OR coalesce(length(p_access_ciphertext),0)=0
 OR coalesce(length(p_refresh_ciphertext),0)=0 OR p_refreshed IS NULL
 OR p_access_expires IS NULL OR p_refresh_expires IS NULL
 OR p_access_expires<=p_refreshed OR p_refresh_expires<=p_refreshed
 OR p_refreshed>clock_timestamp()+interval '60 seconds'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
 SELECT * INTO a FROM shopee_engine_private.refresh_attempts WHERE id=p_attempt AND channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR a.state<>'claimed' OR p_refreshed<=a.before_refreshed_at OR p_refreshed<a.claimed_at
 THEN RETURN jsonb_build_object('status','refresh_receipt_refused'); END IF;
 UPDATE public.shopee_oauth_connections SET access_token_ciphertext=p_access_ciphertext,
 refresh_token_ciphertext=p_refresh_ciphertext,access_token_expires_at=p_access_expires,
 refresh_token_expires_at=p_refresh_expires,last_refreshed_at=p_refreshed,updated_at=p_refreshed
 WHERE id=a.connection_id AND channel_account_id=p_account AND environment='live'
 AND shop_id=a.shop_id AND partner_id=a.partner_id AND coalesce(last_refreshed_at,last_authenticated_at)=a.before_refreshed_at;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RETURN jsonb_build_object('status','refresh_version_conflict'); END IF;
 UPDATE shopee_engine_private.refresh_attempts SET state='persisted',resolved_at=clock_timestamp(),
 persisted_refreshed_at=p_refreshed,
 persisted_fingerprint=encode(sha256(convert_to(jsonb_build_array(p_access_ciphertext,p_refresh_ciphertext,
 extract(epoch FROM p_access_expires),extract(epoch FROM p_refresh_expires),extract(epoch FROM p_refreshed))::text,'UTF8')),'hex')
 WHERE id=a.id;
 RETURN jsonb_build_object('status','persisted');
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.persist_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION shopee_engine_private.mark_engine_refresh_uncertain(p_account uuid,p_attempt uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE n bigint;
BEGIN
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE shopee_engine_private.refresh_attempts SET state='uncertain',resolved_at=clock_timestamp()
 WHERE id=p_attempt AND channel_account_id=p_account AND state='claimed';
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n=1;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.mark_engine_refresh_uncertain(uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
-- Guard cutover against unresolved token rotation, including stale claims.
-- This does not attest old routes unreachable: that remains a runtime gate.
CREATE FUNCTION shopee_engine_private.guard_refresh_drain() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.from_mode='transitioning' AND EXISTS(SELECT 1 FROM shopee_engine_private.refresh_attempts
 WHERE channel_account_id=NEW.channel_account_id AND state IN ('claimed','uncertain'))
 THEN RAISE EXCEPTION 'refresh not reconciled' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_refresh_drain() FROM PUBLIC,anon,authenticated,service_role;
-- Run after engine_transition_history (same account lock already obtained).
CREATE TRIGGER z_engine_refresh_drain BEFORE INSERT ON shopee_engine_private.transitions
 FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_refresh_drain();
-- The authenticated author needs only to begin, and no refresh ledger access
-- is granted here. Finalization remains intentionally unavailable.

-- ===== direct-guards | d1a89113ecb37f1fe8639f707ba8a410ad9c2732 =====
-- Disposable U03.2 residual candidate. Do not apply to hosted Core.
-- Defense at the ledger, including calls through old claim RPCs. D11 creates
-- a claim and binds it to observation/lease in one transaction. A deferred
-- check rejects the unbound direct claim before the RPC can return success.
CREATE FUNCTION shopee_engine_private.guard_new_claim() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; v public.shopee_cycle_state%ROWTYPE;
BEGIN
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=NEW.channel_account_id FOR UPDATE;
 s:=public.read_shopee_engine_scope(NEW.channel_account_id);
 IF NOT FOUND OR s IS NULL OR s->>'mode'='transitioning'
 OR (s->>'shop_id')::bigint IS DISTINCT FROM NEW.shop_id
 THEN RAISE EXCEPTION 'new claim outside engine scope' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_new_claim() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION shopee_engine_private.verify_claim_binding() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; b jsonb; v public.shopee_cycle_state%ROWTYPE; act text;
BEGIN
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=NEW.channel_account_id FOR UPDATE;
 s:=public.read_shopee_engine_scope(NEW.channel_account_id);
 IF s IS NULL OR s->>'mode'='transitioning' THEN
 RAISE EXCEPTION 'new claim outside engine scope' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='shopee_shipping_arrangement_attempts' THEN
  SELECT to_jsonb(t) INTO b FROM public.shopee_shipping_arrangement_attempts t WHERE t.id=NEW.id;
  act:='ship';
 ELSE
  SELECT to_jsonb(t) INTO b FROM public.shopee_shipping_document_attempts t WHERE t.id=NEW.id;
  act:='label';
 END IF;
 IF b IS NULL THEN RAISE EXCEPTION 'claim disappeared' USING ERRCODE='23514'; END IF;
 IF s->>'mode'='d11' AND (
  b->>'d11_observation_id' IS NULL OR b->>'d11_lease_id' IS NULL OR b->>'d11_policy_revision' IS NULL
  OR NOT public.check_shopee_cycle_policy_lease(NEW.channel_account_id,(b->>'d11_lease_id')::uuid,(b->>'d11_policy_revision')::integer,act)
 ) THEN RAISE EXCEPTION 'direct unbound D11 claim' USING ERRCODE='23514'; END IF;
 IF s->>'mode'='legacy' AND (b->>'d11_observation_id' IS NOT NULL OR b->>'d11_lease_id' IS NOT NULL OR b->>'d11_policy_revision' IS NOT NULL)
 THEN RAISE EXCEPTION 'D11 binding in legacy mode' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.verify_claim_binding() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER u03_ship_mode BEFORE INSERT ON public.shopee_shipping_arrangement_attempts
 FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_new_claim();
CREATE TRIGGER u03_label_mode BEFORE INSERT ON public.shopee_shipping_document_attempts
 FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_new_claim();
CREATE CONSTRAINT TRIGGER u03_ship_binding AFTER INSERT ON public.shopee_shipping_arrangement_attempts
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.verify_claim_binding();
CREATE CONSTRAINT TRIGGER u03_label_binding AFTER INSERT ON public.shopee_shipping_document_attempts
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.verify_claim_binding();

-- Finalization must distinguish historical uncertainty (do not retry) from
-- still claimed/in-flight work. This gate does not infer external completion.
CREATE FUNCTION shopee_engine_private.guard_effect_drain() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.from_mode='transitioning' AND (
 EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=NEW.channel_account_id AND state='claimed')
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts WHERE channel_account_id=NEW.channel_account_id AND state='claimed')
 OR EXISTS(SELECT 1 FROM public.shopee_cycle_orders WHERE channel_account_id=NEW.channel_account_id AND state='pending'))
 THEN RAISE EXCEPTION 'effect or queue not drained' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_effect_drain() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER z_engine_effect_drain BEFORE INSERT ON shopee_engine_private.transitions
 FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_effect_drain();
-- No new runtime grants. This is a candidate only: the trigger must be
-- validated with actual service/definer roles and lock order before publication.

-- ===== rpc | 6e97802e68166c3d199b019cb63df997659d1c57 =====
-- U03.3 disposable RPC contract. No production grants or migration.
-- Existing service_role can invoke only these façades. Token receipt mutation
-- is owned by a dedicated no-login, non-bypass role, not exposed to browsers.
CREATE FUNCTION public.read_shopee_engine_lease(p_account uuid,p_lease uuid,p_revision integer)
 RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; v public.shopee_cycle_state%ROWTYPE;
BEGIN
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account;
 s:=public.read_shopee_engine_scope(p_account);
 IF s IS NULL OR s->>'mode' IS DISTINCT FROM 'd11' OR v.channel_account_id IS NULL OR v.halted_code IS NOT NULL
 OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'discover')
 THEN RETURN NULL; END IF;
 RETURN s||jsonb_build_object('lease_id',p_lease,'revision',p_revision);
END $$;
CREATE FUNCTION public.claim_shopee_engine_effect(p_account uuid,p_lease uuid,p_revision integer,p_shop bigint,p_partner bigint,p_generation integer,
 p_action text,p_order text,p_package text,p_hash text,p_observation uuid)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.claim_engine_effect($1,$4,$5,$6,$2,$3,$7,$8,$9,$10,$11)
$$;
GRANT EXECUTE ON FUNCTION shopee_engine_private.lock_effect_scope(uuid,bigint,bigint,text,integer,uuid,integer),
 shopee_engine_private.claim_engine_effect(uuid,bigint,bigint,integer,uuid,integer,text,text,text,text,uuid) TO service_role;
-- Deferred trigger executes under service_role at commit. Read-only receipt
-- metadata is necessary; never grant direct receipt mutation.
GRANT SELECT ON shopee_engine_private.refresh_attempts TO service_role;

CREATE ROLE u03_refresh_executor NOLOGIN NOBYPASSRLS;
GRANT USAGE ON SCHEMA public,shopee_engine_private TO u03_refresh_executor;
GRANT SELECT(id,name,is_active,platform_id) ON public.channel_accounts TO u03_refresh_executor;
GRANT SELECT(id,name,is_active,parent_id,group_type) ON public.digital_platforms TO u03_refresh_executor;
GRANT SELECT ON public.shopee_cycle_policy_revisions,public.shopee_cycle_state TO u03_refresh_executor;
GRANT UPDATE(updated_at) ON public.shopee_cycle_state TO u03_refresh_executor;
-- SELECT * in the existing private refresh function reads the connection
-- within the definer only. No login or direct client membership exists.
GRANT SELECT ON public.shopee_oauth_connections TO u03_refresh_executor;
GRANT UPDATE(access_token_ciphertext,refresh_token_ciphertext,access_token_expires_at,refresh_token_expires_at,last_refreshed_at,updated_at)
 ON public.shopee_oauth_connections TO u03_refresh_executor;
GRANT SELECT ON shopee_engine_private.transitions TO u03_refresh_executor;
GRANT SELECT,INSERT ON shopee_engine_private.refresh_attempts TO u03_refresh_executor;
GRANT UPDATE(state,resolved_at,persisted_refreshed_at,persisted_fingerprint) ON shopee_engine_private.refresh_attempts TO u03_refresh_executor;
CREATE POLICY u03_exec_account ON public.channel_accounts FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_platform ON public.digital_platforms FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_policy ON public.shopee_cycle_policy_revisions FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_state_read ON public.shopee_cycle_state FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_state_lock ON public.shopee_cycle_state FOR UPDATE TO u03_refresh_executor USING(true) WITH CHECK(false);
CREATE POLICY u03_exec_oauth_read ON public.shopee_oauth_connections FOR SELECT TO u03_refresh_executor USING(environment='live');
CREATE POLICY u03_exec_oauth_write ON public.shopee_oauth_connections FOR UPDATE TO u03_refresh_executor USING(environment='live') WITH CHECK(environment='live');
CREATE POLICY u03_exec_transitions ON shopee_engine_private.transitions FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_receipt_read ON shopee_engine_private.refresh_attempts FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_exec_receipt_insert ON shopee_engine_private.refresh_attempts FOR INSERT TO u03_refresh_executor WITH CHECK(state='claimed');
CREATE POLICY u03_exec_receipt_resolve ON shopee_engine_private.refresh_attempts FOR UPDATE TO u03_refresh_executor USING(state='claimed') WITH CHECK(state IN ('persisted','uncertain'));
GRANT EXECUTE ON FUNCTION public.read_shopee_engine_scope(uuid),public.check_shopee_engine_scope(uuid,bigint,bigint,text,integer),
 public.read_shopee_cycle_policy(uuid),public.admit_shopee_cycle_policy(uuid,text),public.check_shopee_cycle_policy_lease(uuid,uuid,integer,text),
 shopee_engine_private.lock_effect_scope(uuid,bigint,bigint,text,integer,uuid,integer) TO u03_refresh_executor;
GRANT EXECUTE ON FUNCTION shopee_engine_private.claim_engine_refresh(uuid,bigint,bigint,integer,uuid,integer,timestamptz),
 shopee_engine_private.persist_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz),
 shopee_engine_private.mark_engine_refresh_uncertain(uuid,uuid) TO service_role;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'u03_refresh_executor','SET') OR pg_has_role(current_user,'u03_refresh_executor','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT u03_refresh_executor TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA shopee_engine_private TO u03_refresh_executor;
ALTER FUNCTION shopee_engine_private.claim_engine_refresh(uuid,bigint,bigint,integer,uuid,integer,timestamptz) SECURITY DEFINER;
ALTER FUNCTION shopee_engine_private.persist_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz) SECURITY DEFINER;
ALTER FUNCTION shopee_engine_private.mark_engine_refresh_uncertain(uuid,uuid) SECURITY DEFINER;
ALTER FUNCTION shopee_engine_private.claim_engine_refresh(uuid,bigint,bigint,integer,uuid,integer,timestamptz) OWNER TO u03_refresh_executor;
ALTER FUNCTION shopee_engine_private.persist_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz) OWNER TO u03_refresh_executor;
ALTER FUNCTION shopee_engine_private.mark_engine_refresh_uncertain(uuid,uuid) OWNER TO u03_refresh_executor;
REVOKE CREATE ON SCHEMA shopee_engine_private FROM u03_refresh_executor;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR u03_refresh_executor FROM %I',current_user);
  IF pg_has_role(current_user,'u03_refresh_executor','SET') OR pg_has_role(current_user,'u03_refresh_executor','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;

CREATE FUNCTION public.claim_shopee_engine_refresh(p_account uuid,p_lease uuid,p_revision integer,p_shop bigint,p_partner bigint,p_generation integer,p_before timestamptz)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.claim_engine_refresh($1,$4,$5,$6,$2,$3,$7)
$$;
CREATE FUNCTION public.persist_shopee_engine_refresh(p_account uuid,p_attempt uuid,p_access_ciphertext text,p_refresh_ciphertext text,p_access_expires timestamptz,p_refresh_expires timestamptz,p_refreshed timestamptz)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.persist_engine_refresh($1,$2,$3,$4,$5,$6,$7)
$$;
CREATE FUNCTION public.mark_shopee_engine_refresh_uncertain(p_account uuid,p_attempt uuid)
 RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.mark_engine_refresh_uncertain($1,$2)
$$;
REVOKE ALL ON FUNCTION public.read_shopee_engine_lease(uuid,uuid,integer),
 public.claim_shopee_engine_effect(uuid,uuid,integer,bigint,bigint,integer,text,text,text,text,uuid),
 public.claim_shopee_engine_refresh(uuid,uuid,integer,bigint,bigint,integer,timestamptz),
 public.persist_shopee_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz),
 public.mark_shopee_engine_refresh_uncertain(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.read_shopee_engine_lease(uuid,uuid,integer),
 public.claim_shopee_engine_effect(uuid,uuid,integer,bigint,bigint,integer,text,text,text,text,uuid),
 public.claim_shopee_engine_refresh(uuid,uuid,integer,bigint,bigint,integer,timestamptz),
 public.persist_shopee_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz),
 public.mark_shopee_engine_refresh_uncertain(uuid,uuid) TO service_role;
-- Production role ownership/membership and real RLS need separate preflight.

-- ===== consent | 20803b9150db04e54dba2d9318f44836cddd41df =====
-- U03.3 candidate, disposable only. Existing anti-CSRF state, exact shop,
-- exclusive reservation BEFORE code exchange. No token or code in receipt.
CREATE TABLE shopee_engine_private.consent_attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
 state_id uuid NOT NULL UNIQUE REFERENCES public.shopee_oauth_states(id),
 connection_id uuid NOT NULL,
 shop_id bigint NOT NULL, partner_id bigint NOT NULL CHECK(partner_id=2047685),
 generation integer NOT NULL CHECK(generation>=0),
 before_updated_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'claimed' CHECK(state IN ('claimed','persisted')),
 claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 persisted_at timestamptz,
 persisted_fingerprint text CHECK(persisted_fingerprint ~ '^[a-f0-9]{64}$'),
 CHECK ((state='claimed' AND persisted_at IS NULL AND persisted_fingerprint IS NULL)
 OR (state='persisted' AND persisted_at IS NOT NULL AND persisted_fingerprint IS NOT NULL))
);
CREATE UNIQUE INDEX u03_one_open_consent ON shopee_engine_private.consent_attempts(channel_account_id) WHERE state='claimed';
ALTER TABLE shopee_engine_private.consent_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_engine_private.consent_attempts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON shopee_engine_private.consent_attempts TO service_role,d11_policy_author,u03_refresh_executor;
GRANT INSERT ON shopee_engine_private.consent_attempts TO u03_refresh_executor;
GRANT UPDATE(state,persisted_at,persisted_fingerprint) ON shopee_engine_private.consent_attempts TO u03_refresh_executor;
CREATE POLICY u03_consent_executor_read ON shopee_engine_private.consent_attempts FOR SELECT TO u03_refresh_executor USING(true);
CREATE POLICY u03_consent_executor_insert ON shopee_engine_private.consent_attempts FOR INSERT TO u03_refresh_executor WITH CHECK(state='claimed');
CREATE POLICY u03_consent_executor_resolve ON shopee_engine_private.consent_attempts FOR UPDATE TO u03_refresh_executor USING(state='claimed') WITH CHECK(state='persisted');
CREATE POLICY u03_consent_author_read ON shopee_engine_private.consent_attempts FOR SELECT TO d11_policy_author USING(true);
GRANT SELECT ON public.shopee_oauth_states TO u03_refresh_executor;
GRANT UPDATE(used_at) ON public.shopee_oauth_states TO u03_refresh_executor;
CREATE POLICY u03_consent_state_read ON public.shopee_oauth_states FOR SELECT TO u03_refresh_executor USING(environment='live');
CREATE POLICY u03_consent_state_consume ON public.shopee_oauth_states FOR UPDATE TO u03_refresh_executor USING(environment='live' AND used_at IS NULL) WITH CHECK(environment='live' AND used_at IS NOT NULL);
GRANT UPDATE(last_authenticated_at,authorization_expires_at,shop_status,shop_name,region,main_account_id,merchant_id)
 ON public.shopee_oauth_connections TO u03_refresh_executor;

CREATE FUNCTION shopee_engine_private.claim_engine_consent(p_hash text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid; st uuid; s jsonb; v public.shopee_cycle_state%ROWTYPE; c public.shopee_oauth_connections%ROWTYPE; p public.shopee_cycle_policy_revisions%ROWTYPE; receipt uuid;
BEGIN
 IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 SELECT channel_account_id INTO a FROM public.shopee_oauth_states WHERE state_hash=p_hash AND environment='live' AND used_at IS NULL AND expires_at>clock_timestamp();
 IF NOT FOUND THEN RETURN jsonb_build_object('status','consent_state_refused'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=a FOR UPDATE;
 s:=public.read_shopee_engine_scope(a);
 IF s IS NULL THEN RETURN jsonb_build_object('status','consent_scope_refused'); END IF;
 IF s->>'mode'='legacy' AND s->>'generation'='0' THEN RETURN jsonb_build_object('status','legacy'); END IF;
 IF v.channel_account_id IS NULL OR s->>'mode' NOT IN ('d11','transitioning')
 OR v.lease_id IS NOT NULL OR v.lease_expires_at IS NOT NULL OR v.candidate_order_sn IS NOT NULL
 OR EXISTS(SELECT 1 FROM shopee_engine_private.refresh_attempts WHERE channel_account_id=a AND state IN ('claimed','uncertain'))
 OR EXISTS(SELECT 1 FROM shopee_engine_private.consent_attempts WHERE channel_account_id=a AND state='claimed')
 THEN RETURN jsonb_build_object('status','consent_drain_required'); END IF;
 SELECT * INTO p FROM public.shopee_cycle_policy_revisions WHERE channel_account_id=a ORDER BY revision DESC LIMIT 1;
 IF (s->>'mode'='d11' AND p.revision IS NULL) OR (p.revision IS NOT NULL AND NOT (p.paused AND NOT p.enabled))
 THEN RETURN jsonb_build_object('status','consent_pause_required'); END IF;
 SELECT * INTO c FROM public.shopee_oauth_connections WHERE channel_account_id=a AND environment='live' FOR UPDATE;
 IF NOT FOUND OR c.shop_id IS DISTINCT FROM (s->>'shop_id')::bigint OR c.partner_id IS DISTINCT FROM (s->>'partner_id')::bigint OR c.updated_at IS NULL
 THEN RETURN jsonb_build_object('status','consent_scope_refused'); END IF;
 UPDATE public.shopee_oauth_states SET used_at=clock_timestamp() WHERE state_hash=p_hash AND channel_account_id=a AND environment='live' AND used_at IS NULL AND expires_at>clock_timestamp()
 RETURNING id INTO st;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','consent_state_refused'); END IF;
 INSERT INTO shopee_engine_private.consent_attempts(channel_account_id,state_id,connection_id,shop_id,partner_id,generation,before_updated_at)
 VALUES(a,st,c.id,c.shop_id,c.partner_id,(s->>'generation')::integer,c.updated_at) RETURNING id INTO receipt;
 RETURN jsonb_build_object('status','claimed','channel_account_id',a,'attempt_id',receipt);
END $$;
CREATE FUNCTION shopee_engine_private.persist_engine_consent(p_account uuid,p_attempt uuid,p jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a shopee_engine_private.consent_attempts%ROWTYPE; t timestamptz; ae timestamptz; re timestamptz; n bigint; fp text;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR p->>'channel_account_id' IS DISTINCT FROM p_account::text
 OR coalesce(length(p->>'access_token_ciphertext'),0)=0 OR coalesce(length(p->>'refresh_token_ciphertext'),0)=0
 OR p->>'last_refreshed_at' IS NOT NULL THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 t:=(p->>'last_authenticated_at')::timestamptz; ae:=(p->>'access_token_expires_at')::timestamptz; re:=(p->>'refresh_token_expires_at')::timestamptz;
 IF t IS NULL OR ae IS NULL OR re IS NULL OR ae<=t OR re<=t OR t>clock_timestamp()+interval '60 seconds'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','consent_scope_refused'); END IF;
 SELECT * INTO a FROM shopee_engine_private.consent_attempts WHERE id=p_attempt AND channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR a.state<>'claimed' OR t<a.claimed_at OR (p->>'shop_id')::bigint IS DISTINCT FROM a.shop_id OR (p->>'partner_id')::bigint IS DISTINCT FROM a.partner_id
 THEN RETURN jsonb_build_object('status','consent_receipt_refused'); END IF;
 UPDATE public.shopee_oauth_connections SET access_token_ciphertext=p->>'access_token_ciphertext',refresh_token_ciphertext=p->>'refresh_token_ciphertext',
 access_token_expires_at=ae,refresh_token_expires_at=re,last_authenticated_at=t,last_refreshed_at=NULL,
 authorization_expires_at=(p->>'authorization_expires_at')::timestamptz,shop_status=p->>'shop_status',shop_name=p->>'shop_name',region=p->>'region',
 main_account_id=(p->>'main_account_id')::bigint,merchant_id=(p->>'merchant_id')::bigint,updated_at=clock_timestamp()
 WHERE id=a.connection_id AND channel_account_id=p_account AND environment='live' AND shop_id=a.shop_id AND partner_id=a.partner_id AND updated_at=a.before_updated_at;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RETURN jsonb_build_object('status','consent_version_conflict'); END IF;
 fp:=encode(sha256(convert_to(jsonb_build_array(p->>'access_token_ciphertext',p->>'refresh_token_ciphertext',extract(epoch FROM ae),extract(epoch FROM re),extract(epoch FROM t))::text,'UTF8')),'hex');
 UPDATE shopee_engine_private.consent_attempts SET state='persisted',persisted_at=t,persisted_fingerprint=fp WHERE id=a.id;
 RETURN jsonb_build_object('status','persisted');
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.claim_engine_consent(text),shopee_engine_private.persist_engine_consent(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION shopee_engine_private.claim_engine_consent(text),shopee_engine_private.persist_engine_consent(uuid,uuid,jsonb) TO service_role;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'u03_refresh_executor','SET') OR pg_has_role(current_user,'u03_refresh_executor','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT u03_refresh_executor TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA shopee_engine_private TO u03_refresh_executor;
ALTER FUNCTION shopee_engine_private.claim_engine_consent(text) OWNER TO u03_refresh_executor;
ALTER FUNCTION shopee_engine_private.persist_engine_consent(uuid,uuid,jsonb) OWNER TO u03_refresh_executor;
REVOKE CREATE ON SCHEMA shopee_engine_private FROM u03_refresh_executor;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR u03_refresh_executor FROM %I',current_user);
  IF pg_has_role(current_user,'u03_refresh_executor','SET') OR pg_has_role(current_user,'u03_refresh_executor','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;

CREATE FUNCTION public.claim_shopee_engine_consent(p_hash text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.claim_engine_consent($1)
$$;
CREATE FUNCTION public.persist_shopee_engine_consent(p_account uuid,p_attempt uuid,p jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.persist_engine_consent($1,$2,$3)
$$;
REVOKE ALL ON FUNCTION public.claim_shopee_engine_consent(text),public.persist_shopee_engine_consent(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.claim_shopee_engine_consent(text),public.persist_shopee_engine_consent(uuid,uuid,jsonb) TO service_role;

-- Outstanding consent blocks acquisition/finalization, even on expired state.
-- No automatic retry/reconciliation on an ambiguous external result.
CREATE FUNCTION shopee_engine_private.guard_consent_drain() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.from_mode='transitioning' AND EXISTS(SELECT 1 FROM shopee_engine_private.consent_attempts WHERE channel_account_id=NEW.channel_account_id AND state='claimed')
 THEN RAISE EXCEPTION 'consent not reconciled' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_consent_drain() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER z_engine_consent_drain BEFORE INSERT ON shopee_engine_private.transitions FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_consent_drain();

CREATE FUNCTION shopee_engine_private.guard_consent_work() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_TABLE_NAME='shopee_cycle_state' THEN
  IF NEW.lease_id IS NULL OR NEW.lease_id IS NOT DISTINCT FROM OLD.lease_id THEN RETURN NEW; END IF;
 ELSE
  IF NOT NEW.enabled OR NEW.paused THEN RETURN NEW; END IF;
  -- Author and consent use the same account row lock before admission.
  PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=NEW.channel_account_id FOR UPDATE;
 END IF;
 IF EXISTS(SELECT 1 FROM shopee_engine_private.consent_attempts WHERE channel_account_id=NEW.channel_account_id AND state='claimed')
 THEN RAISE EXCEPTION 'open consent blocks new work' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_consent_work() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER u03_consent_lease_guard BEFORE UPDATE ON public.shopee_cycle_state FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_consent_work();
CREATE TRIGGER u03_consent_policy_guard BEFORE INSERT ON public.shopee_cycle_policy_revisions FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_consent_work();

-- ===== oauth-guard | ef8c9731ff6e6417383afceb31fe0af64af05cbd =====
-- Disposable only; install together with receipt-aware refresh and governed
-- reauthorization routes, never independently on live Core.
-- A blind update from the old bridge cannot commit for a D11 account.
CREATE FUNCTION shopee_engine_private.verify_refresh_receipt() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; fp text;
BEGIN
 IF OLD.environment<>'live' AND NEW.environment<>'live' THEN RETURN NULL; END IF;
 IF ROW(OLD.access_token_ciphertext,OLD.refresh_token_ciphertext,OLD.access_token_expires_at,
 OLD.refresh_token_expires_at,OLD.last_refreshed_at,OLD.last_authenticated_at) IS NOT DISTINCT FROM
 ROW(NEW.access_token_ciphertext,NEW.refresh_token_ciphertext,NEW.access_token_expires_at,
 NEW.refresh_token_expires_at,NEW.last_refreshed_at,NEW.last_authenticated_at) THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=NEW.channel_account_id FOR UPDATE;
 s:=public.read_shopee_engine_scope(NEW.channel_account_id);
 IF s IS NULL THEN RAISE EXCEPTION 'refresh outside known engine scope' USING ERRCODE='23514'; END IF;
 IF s->>'mode'='legacy' AND (s->>'generation')::integer=0 THEN RETURN NULL; END IF;
 fp:=encode(sha256(convert_to(jsonb_build_array(NEW.access_token_ciphertext,NEW.refresh_token_ciphertext,
 extract(epoch FROM NEW.access_token_expires_at),extract(epoch FROM NEW.refresh_token_expires_at),
 extract(epoch FROM coalesce(NEW.last_refreshed_at,NEW.last_authenticated_at)))::text,'UTF8')),'hex');
 IF NOT EXISTS(SELECT 1 FROM shopee_engine_private.refresh_attempts a WHERE a.channel_account_id=NEW.channel_account_id
 AND a.connection_id=NEW.id AND a.shop_id=NEW.shop_id AND a.partner_id=NEW.partner_id
 AND a.before_refreshed_at=coalesce(OLD.last_refreshed_at,OLD.last_authenticated_at) AND a.state='persisted'
 AND a.persisted_refreshed_at=NEW.last_refreshed_at AND a.persisted_fingerprint=fp
 AND NEW.last_authenticated_at IS NOT DISTINCT FROM OLD.last_authenticated_at)
 AND NOT EXISTS(SELECT 1 FROM shopee_engine_private.consent_attempts a WHERE a.channel_account_id=NEW.channel_account_id
 AND a.connection_id=NEW.id AND a.shop_id=NEW.shop_id AND a.partner_id=NEW.partner_id
 AND a.before_updated_at=OLD.updated_at AND a.state='persisted'
 AND NEW.last_refreshed_at IS NULL AND a.persisted_at=NEW.last_authenticated_at AND a.persisted_fingerprint=fp)
 THEN RAISE EXCEPTION 'direct refresh without matching receipt' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.verify_refresh_receipt() FROM PUBLIC,anon,authenticated,service_role;
CREATE CONSTRAINT TRIGGER u03_oauth_receipt AFTER UPDATE ON public.shopee_oauth_connections
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.verify_refresh_receipt();
-- Consent must have its own state-bound receipt; a refresh receipt cannot
-- authorize re-consent or change the authentication timestamp.
-- Old transport POSTs remain an infrastructure drain problem, not SQL proof.

-- ===== mode-lifecycle | 6c1ae74cf5e00072d2803512d13b3391cf4909c4 =====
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

-- ===== policy-fence | fcb534b44a4ba9a0d00aa493b7d51324873f141d =====
-- U03.3: reject policy-bound work during transition or legacy mode.
CREATE OR REPLACE FUNCTION public.check_shopee_cycle_policy_lease(
  p_channel_account_id uuid,p_lease_id uuid,p_revision integer,p_action text
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; p jsonb;
BEGIN
  SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id;
  IF NOT FOUND OR public.read_shopee_engine_scope(p_channel_account_id)->>'mode' IS DISTINCT FROM 'd11' OR p_lease_id IS NULL OR p_revision IS NULL
    OR v.lease_id IS DISTINCT FROM p_lease_id
    OR v.lease_policy_revision IS DISTINCT FROM p_revision
    OR v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp()
  THEN RETURN false; END IF;
  p:=public.admit_shopee_cycle_policy(p_channel_account_id,p_action);
  RETURN coalesce((p->>'revision')::integer=p_revision,false);
END $$;
REVOKE ALL ON FUNCTION public.check_shopee_cycle_policy_lease(uuid,uuid,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.check_shopee_cycle_policy_lease(uuid,uuid,integer,text) TO service_role;

-- ===== finalize | 7bd050586cb7049cdfe8aef8f57d1d92a1506330 =====
-- U03.2 candidate only. No production receipt issuer, no cutover approval.
-- Receipt is independent of the requesting operator. A URL typed into a form
-- cannot authorize finalization. No application role may insert a receipt.
CREATE TABLE shopee_engine_private.cutover_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
 generation integer NOT NULL CHECK(generation>0),
 policy_revision integer NOT NULL CHECK(policy_revision>0),
 history_cutoff bigint NOT NULL CHECK(history_cutoff>0),
 runtime_digest text NOT NULL CHECK(runtime_digest ~ '^[a-f0-9]{64}$'),
 evidence_ref text NOT NULL CHECK(length(evidence_ref) BETWEEN 1 AND 300 AND evidence_ref ~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$'),
 verified_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>verified_at AND expires_at<=verified_at+interval '15 minutes'),
 UNIQUE(channel_account_id,generation)
);
ALTER TABLE shopee_engine_private.cutover_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_engine_private.cutover_receipts FROM PUBLIC,anon,authenticated,service_role,d11_policy_author;
GRANT SELECT ON shopee_engine_private.cutover_receipts TO d11_policy_author;
CREATE POLICY engine_receipt_author_read ON shopee_engine_private.cutover_receipts FOR SELECT TO d11_policy_author USING(true);
-- Only metadata needed for drain checks, never ciphertext.
GRANT SELECT(channel_account_id,state) ON shopee_engine_private.refresh_attempts TO d11_policy_author;
GRANT SELECT(channel_account_id,state) ON public.shopee_shipping_arrangement_attempts,public.shopee_shipping_document_attempts,public.shopee_cycle_orders TO d11_policy_author;
CREATE POLICY engine_refresh_author_read ON shopee_engine_private.refresh_attempts FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY engine_ship_author_read ON public.shopee_shipping_arrangement_attempts FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY engine_label_author_read ON public.shopee_shipping_document_attempts FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY engine_queue_author_read ON public.shopee_cycle_orders FOR SELECT TO d11_policy_author USING(true);
GRANT EXECUTE ON FUNCTION public.read_shopee_cycle_policy(uuid),public.admit_shopee_cycle_policy(uuid,text) TO d11_policy_author;
-- State cursor adjustment is allowed only via the finalizer below. Existing
-- policy-author role has no login; no user or role membership is added.
GRANT UPDATE(time_from,time_to,cursor,d11_next_discovery) ON public.shopee_cycle_state TO d11_policy_author;
CREATE POLICY engine_state_cutover_update ON public.shopee_cycle_state FOR UPDATE TO d11_policy_author
 USING(public.read_shopee_engine_scope(channel_account_id)->>'mode'='transitioning')
 WITH CHECK(public.read_shopee_engine_scope(channel_account_id)->>'mode'='transitioning' AND lease_id IS NULL
 AND lease_expires_at IS NULL AND candidate_order_sn IS NULL AND cursor IS NULL);
CREATE POLICY engine_author_finish ON shopee_engine_private.transitions FOR INSERT TO d11_policy_author
 WITH CHECK(authorized_by=(SELECT d11_policy_private.request_actor()) AND from_mode='transitioning' AND to_mode='d11'
 AND EXISTS(SELECT 1 FROM shopee_engine_private.cutover_receipts q
 WHERE q.channel_account_id=transitions.channel_account_id AND q.generation=transitions.generation-1
 AND q.evidence_ref=transitions.drain_evidence_ref AND q.expires_at>clock_timestamp()));

CREATE FUNCTION d11_policy_private.finish_engine_transition(
 p_account uuid,p_expected_generation integer,p_request uuid,p_receipt uuid,p_evidence text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=d11_policy_private.request_actor(); s jsonb; p jsonb; v public.shopee_cycle_state%ROWTYPE;
 q shopee_engine_private.cutover_receipts%ROWTYPE; prior shopee_engine_private.transitions%ROWTYPE; n bigint; epoch_now bigint;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities WHERE auth_user_id=actor
 AND capability='shopee_manage_cycle_policy' AND active AND revoked_at IS NULL)
 OR (SELECT count(*) FROM public.app_users WHERE auth_user_id=actor AND is_active)<>1
 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 IF p_account IS NULL OR p_account NOT IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
 OR p_expected_generation IS NULL OR p_expected_generation NOT BETWEEN 1 AND 2147483646
 OR p_request IS NULL OR p_receipt IS NULL OR p_evidence IS NULL OR length(p_evidence) NOT BETWEEN 1 AND 300
 OR p_evidence !~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','account_state_missing'); END IF;
 PERFORM 1 FROM public.app_admin_capabilities WHERE auth_user_id=actor AND capability='shopee_manage_cycle_policy'
 AND active AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 PERFORM 1 FROM public.app_users WHERE auth_user_id=actor AND is_active FOR SHARE;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 s:=public.read_shopee_engine_scope(p_account);
 IF s IS NULL THEN RETURN jsonb_build_object('status','account_refused'); END IF;
 SELECT * INTO q FROM shopee_engine_private.cutover_receipts WHERE id=p_receipt AND channel_account_id=p_account
 AND generation=p_expected_generation;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','drain_receipt_required'); END IF;
 SELECT * INTO prior FROM shopee_engine_private.transitions WHERE request_id=p_request;
 IF FOUND THEN
 IF prior.channel_account_id=p_account AND prior.authorized_by=actor AND prior.generation=p_expected_generation+1
 AND prior.to_mode='d11' AND prior.evidence_ref=p_evidence AND prior.drain_evidence_ref=q.evidence_ref
 THEN RETURN jsonb_build_object('status','already_recorded','generation',prior.generation,'current_mode',s->>'mode'); END IF;
 RETURN jsonb_build_object('status','request_collision');
 END IF;
 IF s->>'mode' IS DISTINCT FROM 'transitioning' OR (s->>'generation')::integer<>p_expected_generation
 THEN RETURN jsonb_build_object('status','generation_conflict'); END IF;
 IF q.verified_at>clock_timestamp() OR q.expires_at<=clock_timestamp()
 OR NOT EXISTS(SELECT 1 FROM shopee_engine_private.transitions t WHERE t.channel_account_id=p_account
 AND t.generation=p_expected_generation AND t.to_mode='transitioning' AND t.recorded_at<=q.verified_at)
 THEN RETURN jsonb_build_object('status','drain_receipt_expired_or_stale'); END IF;
 IF v.lease_id IS NOT NULL OR v.lease_expires_at IS NOT NULL OR v.candidate_order_sn IS NOT NULL OR v.halted_code IS NOT NULL
 OR EXISTS(SELECT 1 FROM shopee_engine_private.refresh_attempts WHERE channel_account_id=p_account AND state IN ('claimed','uncertain'))
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=p_account AND state='claimed')
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts WHERE channel_account_id=p_account AND state='claimed')
 OR EXISTS(SELECT 1 FROM public.shopee_cycle_orders WHERE channel_account_id=p_account AND state='pending')
 THEN RETURN jsonb_build_object('status','drain_not_complete'); END IF;
 p:=public.admit_shopee_cycle_policy(p_account,'discover');
 epoch_now:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF p IS NULL OR (p->>'revision')::integer IS DISTINCT FROM q.policy_revision
 OR (p->>'history_cutoff')::bigint IS DISTINCT FROM q.history_cutoff
 OR q.history_cutoff NOT BETWEEN epoch_now-86400 AND epoch_now-31
 THEN RETURN jsonb_build_object('status','policy_cutoff_refused'); END IF;
 -- Keep every order, claim and mapping. Only the now-drained discovery
 -- cursor is reset, to a bounded current window strictly after the cutoff.
 UPDATE public.shopee_cycle_state SET time_from=q.history_cutoff,time_to=epoch_now-30,
 cursor=NULL,d11_next_discovery=true,updated_at=clock_timestamp() WHERE channel_account_id=p_account;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'cursor reset refused' USING ERRCODE='23514'; END IF;
 INSERT INTO shopee_engine_private.transitions(channel_account_id,generation,shop_id,partner_id,from_mode,to_mode,
 request_id,authorized_by,evidence_ref,drain_evidence_ref)
 VALUES(p_account,p_expected_generation+1,(s->>'shop_id')::bigint,(s->>'partner_id')::bigint,'transitioning','d11',
 p_request,actor,p_evidence,q.evidence_ref);
 RETURN jsonb_build_object('status','recorded','generation',p_expected_generation+1,'current_mode','d11');
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('status','request_collision');
 WHEN check_violation OR foreign_key_violation THEN RETURN jsonb_build_object('status','transition_refused');
END $$;
REVOKE ALL ON FUNCTION d11_policy_private.finish_engine_transition(uuid,integer,uuid,uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION d11_policy_private.finish_engine_transition(uuid,integer,uuid,uuid,text) TO authenticated;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT d11_policy_author TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA d11_policy_private TO d11_policy_author;
ALTER FUNCTION d11_policy_private.finish_engine_transition(uuid,integer,uuid,uuid,text) OWNER TO d11_policy_author;
REVOKE CREATE ON SCHEMA d11_policy_private FROM d11_policy_author;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR d11_policy_author FROM %I',current_user);
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;
CREATE FUNCTION public.finish_shopee_engine_transition(p_account uuid,p_expected_generation integer,p_request uuid,p_receipt uuid,p_evidence text)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN auth.uid() IS NOT NULL AND auth.uid()=d11_policy_private.request_actor()
 THEN d11_policy_private.finish_engine_transition($1,$2,$3,$4,$5)
 ELSE jsonb_build_object('status','author_refused') END;
$$;
REVOKE ALL ON FUNCTION public.finish_shopee_engine_transition(uuid,integer,uuid,uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.finish_shopee_engine_transition(uuid,integer,uuid,uuid,text) TO authenticated;
-- Rollback-to-legacy authoring remains OFF until legacy cutoffs/fences exist.
-- No receipt issuer or deployment is authorized here. Tests synthesize proof.

-- ===== mode-admission | 4cae80b56ae45cecdbcd97d67f299bd7551642a3 =====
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

-- ===== intake-direct-fence | dd31229b43d09532b036fcf576a55b799724537b =====
-- Disposable only. Keep the canonical writer body/owner; remove direct
-- service-role access to it. Both entrypoints acquire the same account lock.
-- No caller-controlled session flag can authorize an order.
ALTER FUNCTION public.create_shopee_api_order(jsonb,jsonb) SET SCHEMA shopee_engine_private;
REVOKE ALL ON FUNCTION shopee_engine_private.create_shopee_api_order(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE ROLE u03_intake_executor NOLOGIN NOBYPASSRLS;
GRANT USAGE ON SCHEMA public,shopee_engine_private TO u03_intake_executor;
GRANT SELECT ON public.channel_accounts,public.digital_platforms,public.shopee_cycle_policy_revisions,
 public.shopee_cycle_state,public.shopee_cycle_orders,public.shopee_cycle_observations,
 public.marketplace_raw_snapshots,public.marketplace_product_mappings,public.marketplace_product_mapping_items,
 public.products,public.product_variants,public.orders,public.order_items,public.order_separation,
 shopee_engine_private.transitions TO u03_intake_executor;
GRANT SELECT(channel_account_id,environment,shop_id,partner_id,shop_status,authorization_expires_at)
 ON public.shopee_oauth_connections TO u03_intake_executor;
GRANT UPDATE(updated_at) ON public.shopee_cycle_state TO u03_intake_executor;
GRANT INSERT(channel_account_id,time_from,time_to) ON public.shopee_cycle_state TO u03_intake_executor;
CREATE POLICY u03_intake_init ON public.shopee_cycle_state FOR INSERT TO u03_intake_executor
 WITH CHECK(lease_id IS NULL AND lease_expires_at IS NULL AND candidate_order_sn IS NULL AND halted_code IS NULL AND public.read_shopee_engine_scope(channel_account_id)->>'mode'='legacy');
GRANT UPDATE(id) ON public.marketplace_product_mappings,public.marketplace_product_mapping_items,
 public.products,public.product_variants TO u03_intake_executor;
-- Existing tables may enforce RLS. SELECT is limited to this non-login
-- executor, with row-lock privileges but no ability to edit catalog rows.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['channel_accounts','digital_platforms','shopee_cycle_policy_revisions',
 'shopee_cycle_state','shopee_cycle_orders','shopee_cycle_observations','marketplace_raw_snapshots',
 'marketplace_product_mappings','marketplace_product_mapping_items','products','product_variants','orders','order_items','order_separation','shopee_oauth_connections']
 LOOP
 EXECUTE format('CREATE POLICY u03_intake_read ON public.%I FOR SELECT TO u03_intake_executor USING(true)',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['shopee_cycle_state','marketplace_product_mappings','marketplace_product_mapping_items','products','product_variants']
 LOOP
 EXECUTE format('CREATE POLICY u03_intake_lock ON public.%I FOR UPDATE TO u03_intake_executor USING(true) WITH CHECK(false)',t);
 END LOOP;
END $$;
CREATE POLICY u03_intake_transition_read ON shopee_engine_private.transitions FOR SELECT TO u03_intake_executor USING(true);
GRANT EXECUTE ON FUNCTION public.read_shopee_engine_scope(uuid),
 public.read_shopee_cycle_policy(uuid),public.admit_shopee_cycle_policy(uuid,text),
 public.check_shopee_cycle_policy_lease(uuid,uuid,integer,text),public.read_shopee_cycle_observation(uuid,uuid,integer,text),
 shopee_engine_private.create_shopee_api_order(jsonb,jsonb) TO u03_intake_executor;

-- Legacy wrapper preserves the old input/output contract. No automatic
-- fallback to this wrapper from the universal D11 commit.
CREATE FUNCTION shopee_engine_private.create_legacy_order(p_order jsonb,p_items jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid; s jsonb; epoch_now bigint;
BEGIN
 a:=(p_order->>'channel_account_id')::uuid;
 s:=public.read_shopee_engine_scope(a);
 IF s IS NULL OR s->>'mode' IS DISTINCT FROM 'legacy' OR s->>'generation' IS DISTINCT FROM '0'
 THEN RAISE EXCEPTION 'legacy intake outside engine scope' USING ERRCODE='23514'; END IF;
 -- Some old Adão callers never acquired a generic cycle lease. Introduce
 -- only its lock row (no pending candidate or policy), atomically with intake.
 epoch_now:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 INSERT INTO public.shopee_cycle_state(channel_account_id,time_from,time_to)
 VALUES(a,epoch_now-604800,epoch_now-30) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=a FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'legacy intake missing cycle state' USING ERRCODE='23514'; END IF;
 s:=public.read_shopee_engine_scope(a);
 IF s IS NULL OR s->>'mode' IS DISTINCT FROM 'legacy' OR s->>'generation' IS DISTINCT FROM '0'
 THEN RAISE EXCEPTION 'legacy intake outside engine scope' USING ERRCODE='23514'; END IF;
 RETURN shopee_engine_private.create_shopee_api_order(p_order,p_items);
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.create_legacy_order(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION shopee_engine_private.create_legacy_order(jsonb,jsonb) TO service_role;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'u03_intake_executor','SET') OR pg_has_role(current_user,'u03_intake_executor','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT u03_intake_executor TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA shopee_engine_private TO u03_intake_executor;
ALTER FUNCTION shopee_engine_private.create_legacy_order(jsonb,jsonb) OWNER TO u03_intake_executor;
REVOKE CREATE ON SCHEMA shopee_engine_private FROM u03_intake_executor;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR u03_intake_executor FROM %I',current_user);
  IF pg_has_role(current_user,'u03_intake_executor','SET') OR pg_has_role(current_user,'u03_intake_executor','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;

CREATE FUNCTION public.create_shopee_api_order(p_order jsonb,p_items jsonb)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.create_legacy_order($1,$2)
$$;
REVOKE ALL ON FUNCTION public.create_shopee_api_order(jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_shopee_api_order(jsonb,jsonb) TO service_role;
-- The D11 commit body is installed as a restricted private definer in the
-- next source file; the public API remains INVOKER.

-- ===== intake | b5f788862cb9b998e668d834b7605428639ebf76 =====
-- U03.3 candidate. Load after actual commercial schema and authority.
-- Disposable candidate: first transactional proof for exact official mappings.
-- No route or production migration. Do not use legacy alias or special sealed
-- presentation without a dedicated transaction proof.
CREATE FUNCTION shopee_engine_private.commit_shopee_d11_intake(
 p_account uuid,p_lease uuid,p_revision integer,p_observation uuid,p_projection jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; e jsonb; o jsonb; raw_item jsonb; line jsonb;
 m public.marketplace_product_mappings%ROWTYPE; c record;
 items jsonb; sn text; item_id text; model_id text; pair text; seen text[]:=ARRAY[]::text[];
 account_name text; qty numeric; price numeric; expected_price numeric; n integer; expected_count integer:=0;
 x jsonb; oid uuid; sep uuid; requested_total numeric;
BEGIN
 IF p_account IS NULL OR p_lease IS NULL OR p_revision IS NULL OR p_revision<1 OR p_observation IS NULL

  OR jsonb_typeof(p_projection) IS DISTINCT FROM 'object'
 THEN RETURN jsonb_build_object('status','intake_scope_refused'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR public.read_shopee_engine_scope(p_account)->>'mode' IS DISTINCT FROM 'd11' OR v.lease_id IS DISTINCT FROM p_lease OR v.lease_policy_revision IS DISTINCT FROM p_revision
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
 x:=shopee_engine_private.create_shopee_api_order(p_projection-'items',items);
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
REVOKE ALL ON FUNCTION shopee_engine_private.commit_shopee_d11_intake(uuid,uuid,integer,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION shopee_engine_private.commit_shopee_d11_intake(uuid,uuid,integer,uuid,jsonb) TO service_role;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'u03_intake_executor','SET') OR pg_has_role(current_user,'u03_intake_executor','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT u03_intake_executor TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA shopee_engine_private TO u03_intake_executor;
ALTER FUNCTION shopee_engine_private.commit_shopee_d11_intake(uuid,uuid,integer,uuid,jsonb) OWNER TO u03_intake_executor;
REVOKE CREATE ON SCHEMA shopee_engine_private FROM u03_intake_executor;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR u03_intake_executor FROM %I',current_user);
  IF pg_has_role(current_user,'u03_intake_executor','SET') OR pg_has_role(current_user,'u03_intake_executor','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;

CREATE OR REPLACE FUNCTION public.commit_shopee_d11_intake(p_account uuid,p_lease uuid,p_revision integer,p_observation uuid,p_projection jsonb)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.commit_shopee_d11_intake($1,$2,$3,$4,$5)
$$;
REVOKE ALL ON FUNCTION public.commit_shopee_d11_intake(uuid,uuid,integer,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commit_shopee_d11_intake(uuid,uuid,integer,uuid,jsonb) TO service_role;

-- ===== f12 | 1164ba7b80bbf6b1fb68acaf36f4bb9ff3bce6b2 =====
-- U03.5 disposable F12 compatibility. Baseline bodies from the effective Core.
-- Same canonical account lock BEFORE touching the separate legacy F12 row.
-- Never discard the staged checkpoint; ACK still requires real reconciled orders.
CREATE OR REPLACE FUNCTION public.ack_shopee_adao_f12_discovery(p_channel_account_id uuid, p_lease_id uuid, p_generation bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
 v public.shopee_adao_f12_discovery_state%ROWTYPE;
 v_staged_count integer;
 v_reconciled_count integer;
 v_distinct_count integer;
BEGIN
 IF p_channel_account_id IS DISTINCT FROM 'b4027369-5abf-4ac1-ab24-862334fae892'::uuid
   OR coalesce(auth.jwt()->>'role','') IS DISTINCT FROM 'service_role' THEN
  RETURN jsonb_build_object('status','account_refused');
 END IF;
   PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.read_shopee_engine_scope(p_channel_account_id)->>'mode' IN ('legacy','transitioning'),false)
  THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
SELECT * INTO v FROM public.shopee_adao_f12_discovery_state
   WHERE channel_account_id=p_channel_account_id FOR UPDATE;
 IF NOT FOUND OR v.phase<>'staged' OR v.lease_id IS DISTINCT FROM p_lease_id
   OR v.generation IS DISTINCT FROM p_generation
   OR v.lease_expires_at <= clock_timestamp() THEN
  RETURN jsonb_build_object('status','stale_or_staged_requires_reconciliation');
 END IF;
 IF v.staged_pages IS NULL OR jsonb_typeof(v.staged_pages) IS DISTINCT FROM 'array' THEN
  RETURN jsonb_build_object('status','staged_pages_invalid');
 END IF;
 -- All staged IDs must be canonical orders, with exact Adão identity and
 -- non-tombstoned Shopee Open Platform provenance. A raw listing alone
 -- is not durable canonical reconciliation.
 WITH staged AS (
   SELECT id.value AS sn
     FROM jsonb_array_elements(v.staged_pages) AS pg(page)
     CROSS JOIN LATERAL jsonb_array_elements_text(pg.page) AS id(value)
 ), counts AS (
   SELECT
     count(*) AS staged_count,
     count(DISTINCT sn) AS distinct_count,
     count(*) FILTER (WHERE
       (SELECT count(*) FROM public.orders o
         WHERE o.channel_account_id=p_channel_account_id
           AND o.channel='shopee'
           AND o.order_number=staged.sn
           AND o.sale_origin='shopee_open_platform'
           AND o.deleted_at IS NULL) = 1) AS reconciled_count
   FROM staged
 )
 SELECT staged_count,distinct_count,reconciled_count
 INTO v_staged_count,v_distinct_count,v_reconciled_count FROM counts;
 IF v_staged_count IS NULL OR v_staged_count > 20
   OR v_staged_count IS DISTINCT FROM v_distinct_count
   OR v_reconciled_count IS DISTINCT FROM v_staged_count THEN
   RETURN jsonb_build_object('status','reconciliation_required',
     'expected',coalesce(v_staged_count,0),
     'confirmed',coalesce(v_reconciled_count,0));
 END IF;
 UPDATE public.shopee_adao_f12_discovery_state
 SET phase='idle',lease_id=NULL,lease_expires_at=NULL,
     staged_pages=NULL,staged_complete=false,updated_at=clock_timestamp()
 WHERE channel_account_id=p_channel_account_id;
 RETURN jsonb_build_object('status','acknowledged','completed',v.staged_complete,
   'reconciled',v_reconciled_count);
END $function$;

CREATE OR REPLACE FUNCTION public.acquire_shopee_adao_f12_discovery(p_channel_account_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_adao_f12_discovery_state%ROWTYPE;
BEGIN
  IF p_channel_account_id IS DISTINCT FROM 'b4027369-5abf-4ac1-ab24-862334fae892'::uuid
     OR coalesce(auth.jwt()->>'role', '') IS DISTINCT FROM 'service_role' THEN
    RETURN jsonb_build_object('status','account_refused');
  END IF;
  INSERT INTO public.shopee_cycle_state(channel_account_id,time_from,time_to)
  VALUES(p_channel_account_id,floor(extract(epoch FROM clock_timestamp()))::bigint-604800,
    floor(extract(epoch FROM clock_timestamp()))::bigint-30) ON CONFLICT DO NOTHING;
  PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.read_shopee_engine_scope(p_channel_account_id)->>'mode' IN ('legacy'),false)
  THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
  INSERT INTO public.shopee_adao_f12_discovery_state(channel_account_id)
    VALUES(p_channel_account_id) ON CONFLICT DO NOTHING;
  SELECT * INTO v FROM public.shopee_adao_f12_discovery_state
    WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF v.phase='staged' THEN RETURN jsonb_build_object('status','staged_requires_ack'); END IF;
  IF v.lease_expires_at > clock_timestamp() THEN
    RETURN jsonb_build_object('status','busy');
  END IF;
  UPDATE public.shopee_adao_f12_discovery_state
    SET generation=generation+1,lease_id=gen_random_uuid(),
      lease_expires_at=clock_timestamp()+interval '3 minutes',
      phase='reading',updated_at=clock_timestamp()
    WHERE channel_account_id=p_channel_account_id RETURNING * INTO v;
  RETURN jsonb_build_object('status','acquired','lease_id',v.lease_id,
    'generation',v.generation,'checkpoint',v.checkpoint);
END $function$;

CREATE OR REPLACE FUNCTION public.resume_shopee_adao_f12_staged(p_channel_account_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_adao_f12_discovery_state%ROWTYPE;
BEGIN
  IF p_channel_account_id IS DISTINCT FROM 'b4027369-5abf-4ac1-ab24-862334fae892'::uuid
    OR coalesce(auth.jwt()->>'role','') IS DISTINCT FROM 'service_role' THEN
    RETURN jsonb_build_object('status','account_refused');
  END IF;
  PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.read_shopee_engine_scope(p_channel_account_id)->>'mode' IN ('legacy'),false)
  THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
  SELECT * INTO v FROM public.shopee_adao_f12_discovery_state
    WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR v.phase IS DISTINCT FROM 'staged' THEN
    RETURN jsonb_build_object('status','nothing_staged');
  END IF;
  IF v.staged_pages IS NULL OR jsonb_typeof(v.staged_pages) IS DISTINCT FROM 'array'
    OR jsonb_array_length(v.staged_pages) NOT BETWEEN 1 AND 2 THEN
    RETURN jsonb_build_object('status','staged_pages_invalid');
  END IF;
  IF v.lease_expires_at > clock_timestamp() THEN
    RETURN jsonb_build_object('status','busy');
  END IF;
  UPDATE public.shopee_adao_f12_discovery_state
    SET generation=generation+1,lease_id=gen_random_uuid(),
      lease_expires_at=clock_timestamp()+interval '3 minutes',
      updated_at=clock_timestamp()
    WHERE channel_account_id=p_channel_account_id RETURNING * INTO v;
  RETURN jsonb_build_object('status','resumed','lease_id',v.lease_id,
    'generation',v.generation,'checkpoint',v.checkpoint,
    'staged_pages',v.staged_pages,'completed',v.staged_complete);
END $function$;

CREATE OR REPLACE FUNCTION public.stage_shopee_adao_f12_discovery(p_channel_account_id uuid, p_lease_id uuid, p_generation bigint, p_checkpoint jsonb, p_pages jsonb, p_completed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_adao_f12_discovery_state%ROWTYPE;
        page_item jsonb; sn text; total_count integer:=0;
        distinct_count integer:=0;
BEGIN
  IF p_channel_account_id IS DISTINCT FROM 'b4027369-5abf-4ac1-ab24-862334fae892'::uuid
     OR coalesce(auth.jwt()->>'role', '') IS DISTINCT FROM 'service_role' THEN
    RETURN jsonb_build_object('status','account_refused');
  END IF;
  PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.read_shopee_engine_scope(p_channel_account_id)->>'mode' IN ('legacy','transitioning'),false)
  THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
  SELECT * INTO v FROM public.shopee_adao_f12_discovery_state
    WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR v.phase<>'reading' OR v.lease_id IS DISTINCT FROM p_lease_id
    OR v.generation IS DISTINCT FROM p_generation OR v.lease_expires_at<=clock_timestamp()
    THEN RETURN jsonb_build_object('status','stale_lease'); END IF;
  -- Checkpoint must be the monotonic successor of the last ACKed state.
  -- Fail closed on SQL NULL / missing JSON keys and forged metadata.
  IF p_completed IS NULL OR (p_completed AND p_checkpoint IS NOT NULL)
    OR (NOT p_completed AND (
      p_checkpoint IS NULL
      OR jsonb_typeof(p_checkpoint) IS DISTINCT FROM 'object'
      OR (p_checkpoint->>'account') IS DISTINCT FROM p_channel_account_id::text
      OR (p_checkpoint->>'shop') IS DISTINCT FROM '1156446003'
      OR (p_checkpoint->>'version') IS DISTINCT FROM '1'
      OR COALESCE((p_checkpoint->>'timeFrom') ~ '^[0-9]{1,12}$',false)=false
      OR COALESCE((p_checkpoint->>'timeTo') ~ '^[0-9]{1,12}$',false)=false
      OR COALESCE((p_checkpoint->>'pages') ~ '^[0-9]{1,2}$',false)=false
      OR COALESCE((p_checkpoint->>'orders') ~ '^[0-9]{1,3}$',false)=false
      OR COALESCE((p_checkpoint->>'pages')::integer BETWEEN 1 AND 9,false)=false
      OR COALESCE((p_checkpoint->>'orders')::integer BETWEEN 0 AND 100,false)=false
      OR jsonb_typeof(p_checkpoint->'visited') IS DISTINCT FROM 'array'
      OR jsonb_typeof(p_checkpoint->'cursor') IS DISTINCT FROM 'string'
      OR COALESCE(length(p_checkpoint->>'cursor') BETWEEN 1 AND 2048,false)=false
      OR CASE WHEN jsonb_typeof(p_checkpoint->'visited')='array' THEN
        jsonb_array_length(p_checkpoint->'visited') IS DISTINCT FROM (p_checkpoint->>'pages')::integer
        ELSE true END
      OR (p_checkpoint->'visited'->>-1) IS DISTINCT FROM p_checkpoint->>'cursor'
      OR CASE WHEN jsonb_typeof(p_checkpoint->'visited')='array' THEN
        (SELECT count(*) FROM jsonb_array_elements_text(p_checkpoint->'visited')) IS DISTINCT FROM
        (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(p_checkpoint->'visited') AS v(value))
        ELSE true END
    )) THEN RETURN jsonb_build_object('status','invalid_checkpoint'); END IF;
  IF p_pages IS NULL OR jsonb_typeof(p_pages) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_pages) NOT BETWEEN 1 AND 2 THEN
    RETURN jsonb_build_object('status','invalid_pages'); END IF;
  FOR page_item IN SELECT value FROM jsonb_array_elements(p_pages) LOOP
    IF jsonb_typeof(page_item) IS DISTINCT FROM 'array'
       OR jsonb_array_length(page_item)>10 THEN
      RETURN jsonb_build_object('status','invalid_pages'); END IF;
    FOR sn IN SELECT value FROM jsonb_array_elements_text(page_item) LOOP
      IF coalesce(sn,'') !~ '^[A-Za-z0-9]{8,100}$' THEN
        RETURN jsonb_build_object('status','invalid_pages'); END IF;
      total_count:=total_count+1;
    END LOOP;
  END LOOP;
  SELECT count(DISTINCT item.value) INTO distinct_count
  FROM jsonb_array_elements(p_pages) AS page(value)
       CROSS JOIN LATERAL jsonb_array_elements_text(page.value) AS item(value);
  IF distinct_count IS DISTINCT FROM total_count THEN
    RETURN jsonb_build_object('status','invalid_pages'); END IF;
  IF p_completed=false AND (
    (v.checkpoint IS NULL AND (
      (p_checkpoint->>'pages')::integer IS DISTINCT FROM jsonb_array_length(p_pages)
      OR (p_checkpoint->>'orders')::integer IS DISTINCT FROM total_count))
    OR (v.checkpoint IS NOT NULL AND (
      (p_checkpoint->>'timeFrom') IS DISTINCT FROM v.checkpoint->>'timeFrom'
      OR (p_checkpoint->>'timeTo') IS DISTINCT FROM v.checkpoint->>'timeTo'
      OR (p_checkpoint->>'pages')::integer IS DISTINCT FROM
        (v.checkpoint->>'pages')::integer+jsonb_array_length(p_pages)
      OR (p_checkpoint->>'orders')::integer IS DISTINCT FROM
        (v.checkpoint->>'orders')::integer+total_count
      OR (p_checkpoint->'visited'->0) IS DISTINCT FROM (v.checkpoint->'visited'->0)
      OR (p_checkpoint->'visited') @> (v.checkpoint->'visited') IS NOT TRUE))
    ) THEN RETURN jsonb_build_object('status','checkpoint_not_monotonic'); END IF;
  IF p_completed=false AND (
    (p_checkpoint->>'timeTo')::bigint-(p_checkpoint->>'timeFrom')::bigint
       IS DISTINCT FROM 172800
    OR (p_checkpoint->>'timeTo')::bigint >
       floor(extract(epoch from clock_timestamp()))::bigint
    ) THEN RETURN jsonb_build_object('status','invalid_checkpoint'); END IF;
  UPDATE public.shopee_adao_f12_discovery_state
    SET phase='staged',checkpoint=p_checkpoint,staged_pages=p_pages,
      staged_complete=p_completed,updated_at=clock_timestamp()
    WHERE channel_account_id=p_channel_account_id;
  RETURN jsonb_build_object('status','staged','pages',jsonb_array_length(p_pages),
    'orders',total_count,'generation',v.generation);
END $function$;

-- Stop cutover until F12 is idle and free of staged/in-flight work.
GRANT SELECT(channel_account_id,phase,lease_id,lease_expires_at,staged_pages) ON public.shopee_adao_f12_discovery_state TO d11_policy_author;
CREATE POLICY u03_f12_author_read ON public.shopee_adao_f12_discovery_state FOR SELECT TO d11_policy_author USING(true);
CREATE FUNCTION shopee_engine_private.guard_f12_drain() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.from_mode='transitioning' AND EXISTS(SELECT 1 FROM public.shopee_adao_f12_discovery_state
 WHERE channel_account_id=NEW.channel_account_id AND (phase<>'idle' OR lease_id IS NOT NULL OR lease_expires_at IS NOT NULL OR staged_pages IS NOT NULL))
 THEN RAISE EXCEPTION 'F12 not drained' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_f12_drain() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER z_engine_f12_drain BEFORE INSERT ON shopee_engine_private.transitions FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_f12_drain();

-- ===== admin-reader | efd66242c3858db1464a8faa4fcb3cab90a4a658 =====
-- U03.4 first administrative projection, disposable only.
-- Reuse existing restricted policy-author role and capability. No writes,
-- token data, caller-supplied actor, or client access to private tables.
GRANT SELECT(access_token_expires_at,refresh_token_expires_at) ON public.shopee_oauth_connections TO d11_policy_author;
CREATE FUNCTION d11_policy_private.read_engine_admin_accounts()
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=d11_policy_private.request_actor(); rows jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities WHERE auth_user_id=actor
 AND capability='shopee_manage_cycle_policy' AND active AND revoked_at IS NULL)
 OR (SELECT count(*) FROM public.app_users WHERE auth_user_id=actor AND is_active)<>1
 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,
 'mode',coalesce(s.scope->>'mode','unknown'),'generation',(s.scope->>'generation')::integer,
 'shop_id',(s.scope->>'shop_id')::bigint,'policy_revision',p.revision,'enabled',p.enabled,'paused',p.paused,
 'expires_at',p.expires_at,'history_cutoff',p.history_cutoff,
 'fiscal_mode',p.fiscal_mode,'shipping_mode',p.shipping_mode,
 'lease_present',v.lease_id IS NOT NULL,'halted',v.halted_code IS NOT NULL,
 'cutover_receipt_id',q.id,'cutover_receipt_expires_at',q.expires_at,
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
 LEFT JOIN LATERAL(SELECT id,expires_at FROM shopee_engine_private.cutover_receipts
 WHERE channel_account_id=a.id AND generation=(s.scope->>'generation')::integer AND policy_revision=p.revision
 AND history_cutoff=p.history_cutoff AND expires_at>clock_timestamp() AND verified_at<=clock_timestamp()
 AND s.scope->>'mode'='transitioning')q ON true
 LEFT JOIN LATERAL(SELECT count(*) AS pending FROM public.shopee_cycle_orders WHERE channel_account_id=a.id AND state='pending')qs ON true
 LEFT JOIN LATERAL(SELECT count(*) AS open_count FROM shopee_engine_private.refresh_attempts WHERE channel_account_id=a.id AND state IN ('claimed','uncertain'))rs ON true
 LEFT JOIN LATERAL(SELECT count(*) AS open_count FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=a.id AND state='claimed')ss ON true
 LEFT JOIN LATERAL(SELECT count(*) AS open_count FROM public.shopee_shipping_document_attempts WHERE channel_account_id=a.id AND state='claimed')ls ON true
 WHERE a.is_active AND d.is_active AND d.group_type='marketplace' AND d.parent_id IS NULL AND lower(d.name) LIKE 'shopee%';
 RETURN jsonb_build_object('status','ok','accounts',rows,'checked_at',clock_timestamp());
END $$;
REVOKE ALL ON FUNCTION d11_policy_private.read_engine_admin_accounts() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION d11_policy_private.read_engine_admin_accounts() TO authenticated;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT d11_policy_author TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA d11_policy_private TO d11_policy_author;
ALTER FUNCTION d11_policy_private.read_engine_admin_accounts() OWNER TO d11_policy_author;
REVOKE CREATE ON SCHEMA d11_policy_private FROM d11_policy_author;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR d11_policy_author FROM %I',current_user);
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;
CREATE FUNCTION public.read_shopee_engine_admin_accounts() RETURNS jsonb
 LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN auth.uid() IS NOT NULL AND auth.uid()=d11_policy_private.request_actor()
 THEN d11_policy_private.read_engine_admin_accounts()
 ELSE jsonb_build_object('status','author_refused') END
$$;
REVOKE ALL ON FUNCTION public.read_shopee_engine_admin_accounts() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.read_shopee_engine_admin_accounts() TO authenticated;
COMMIT;
