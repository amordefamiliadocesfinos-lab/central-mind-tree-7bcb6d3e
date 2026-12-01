-- E2.7 alternative UNAPPLIED. Do not combine with direct SQL login proposal.
-- Trust boundary: existing Core backend service_role, never disclosed to Cloud Run.
CREATE TABLE shopee_push_private.accept_scope (
 account_id uuid PRIMARY KEY REFERENCES public.channel_accounts(id),
 shop_id bigint UNIQUE NOT NULL CHECK(shop_id>0)
);
ALTER TABLE shopee_push_private.accept_scope ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_push_private.accept_scope FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA shopee_push_private TO service_role;
GRANT SELECT ON shopee_push_private.accept_scope TO service_role;
GRANT SELECT,INSERT ON shopee_push_private.inbox,shopee_push_private.outbox TO service_role;
GRANT EXECUTE ON FUNCTION shopee_push_private.accept_order_status(text,bigint,bigint,text,text,bigint,bigint) TO service_role;
-- Gateway RPC is invoker, explicit role and allowlist. No user JWT or new DB login.
CREATE FUNCTION public.accept_shopee_push_shadow_event(p_key text,p_partner bigint,p_shop bigint,p_order text,p_status text,p_update bigint,p_delivery bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a uuid; n bigint; receipt jsonb;
BEGIN
 IF current_user<>'service_role' OR p_partner IS DISTINCT FROM 2047685::bigint THEN RAISE EXCEPTION 'push_scope_denied'; END IF;
 SELECT count(*),(array_agg(c.id))[1] INTO n,a FROM public.channel_accounts c
 JOIN public.shopee_oauth_connections o ON o.channel_account_id=c.id
 WHERE c.is_active AND o.environment='live' AND o.partner_id=p_partner AND o.shop_id=p_shop;
 IF n<>1 THEN RAISE EXCEPTION 'push_scope_denied'; END IF;
 -- Scope is checked here; pause ingress before administrative scope changes.
 PERFORM 1 FROM shopee_push_private.accept_scope s WHERE s.account_id=a AND s.shop_id=p_shop;
 IF NOT FOUND THEN RAISE EXCEPTION 'push_scope_denied'; END IF;
 receipt:=shopee_push_private.accept_order_status(p_key,p_partner,p_shop,p_order,p_status,p_update,p_delivery);
 -- Recheck committed row identity before returning. Any mismatch rolls back transaction.
 IF NOT EXISTS(SELECT 1 FROM shopee_push_private.inbox i JOIN shopee_push_private.accept_scope s ON s.account_id=i.account_id AND s.shop_id=i.shop_id WHERE i.event_key=p_key AND i.account_id=a AND i.shop_id=p_shop) THEN RAISE EXCEPTION 'push_scope_changed'; END IF;
 RETURN receipt;
END; $$;
-- Scope updates are an administrative operation, never a gateway RPC.
REVOKE ALL ON FUNCTION public.accept_shopee_push_shadow_event(text,bigint,bigint,text,text,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.accept_shopee_push_shadow_event(text,bigint,bigint,text,text,bigint,bigint) TO service_role;
-- Empty allowlist denies all. No production grant or migration performed.
