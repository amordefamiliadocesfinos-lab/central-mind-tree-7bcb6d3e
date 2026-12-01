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
