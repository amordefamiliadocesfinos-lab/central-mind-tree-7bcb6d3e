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
  evidence_ref text NOT NULL CHECK(length(evidence_ref) BETWEEN 1 AND 300 AND evidence_ref ~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*,
  drain_evidence_ref text CHECK(length(drain_evidence_ref) BETWEEN 1 AND 300 AND drain_evidence_ref ~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*,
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
),
  drain_evidence_ref text CHECK(drain_evidence_ref ~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]{0,299}$'),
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
),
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
),
  drain_evidence_ref text CHECK(drain_evidence_ref ~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]{0,299}$'),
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
