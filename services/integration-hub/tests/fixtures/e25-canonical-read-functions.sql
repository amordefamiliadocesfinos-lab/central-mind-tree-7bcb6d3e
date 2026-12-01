-- Exact function definitions read from official Core on 2026-12-01.
-- Disposable test fixture only, not a migration. Synthetic table subset below.
CREATE OR REPLACE FUNCTION public.admit_shopee_cycle_policy(p_channel_account_id uuid, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$
;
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
  RETURN jsonb_build_object('policy',to_jsonb(p),'channel',c,'connection',o);
END $function$
;
CREATE OR REPLACE FUNCTION public.read_shopee_engine_scope(p_account uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
END $function$
;
