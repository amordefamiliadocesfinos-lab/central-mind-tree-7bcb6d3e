-- E2.7 UNAPPLIED proposal. Direct PostgreSQL principal, not a JWT/Data API role.
-- No LOGIN/password/provisioning; requires E2.3 and explicit authority review.
CREATE ROLE shopee_push_accept_owner NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE shopee_push_accept_runtime NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE TABLE shopee_push_private.accept_scope (
 account_id uuid PRIMARY KEY REFERENCES public.channel_accounts(id),
 shop_id bigint UNIQUE NOT NULL CHECK(shop_id>0)
);
ALTER TABLE shopee_push_private.accept_scope ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_push_private.accept_scope FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA shopee_push_private TO shopee_push_accept_owner,shopee_push_accept_runtime;
GRANT SELECT ON shopee_push_private.accept_scope TO shopee_push_accept_owner;
CREATE POLICY push_accept_scope_read ON shopee_push_private.accept_scope FOR SELECT TO shopee_push_accept_owner USING (true);
GRANT USAGE ON SCHEMA public TO shopee_push_accept_owner;
GRANT SELECT(id,is_active) ON public.channel_accounts TO shopee_push_accept_owner;
GRANT SELECT(channel_account_id,environment,partner_id,shop_id) ON public.shopee_oauth_connections TO shopee_push_accept_owner;
-- Count all active matching associations, including ambiguity outside allowlist.
CREATE POLICY push_accept_account_read ON public.channel_accounts FOR SELECT TO shopee_push_accept_owner USING (is_active);
CREATE POLICY push_accept_oauth_read ON public.shopee_oauth_connections FOR SELECT TO shopee_push_accept_owner USING (environment='live' AND partner_id=2047685);
GRANT SELECT,INSERT ON shopee_push_private.inbox,shopee_push_private.outbox TO shopee_push_accept_owner;
CREATE POLICY push_accept_inbox_read ON shopee_push_private.inbox FOR SELECT TO shopee_push_accept_owner USING (true);
CREATE POLICY push_accept_inbox_insert ON shopee_push_private.inbox FOR INSERT TO shopee_push_accept_owner WITH CHECK (partner_id=2047685 AND EXISTS(SELECT 1 FROM shopee_push_private.accept_scope s WHERE s.account_id=inbox.account_id AND s.shop_id=inbox.shop_id));
CREATE POLICY push_accept_outbox_read ON shopee_push_private.outbox FOR SELECT TO shopee_push_accept_owner USING (true);
CREATE POLICY push_accept_outbox_insert ON shopee_push_private.outbox FOR INSERT TO shopee_push_accept_owner WITH CHECK (EXISTS(SELECT 1 FROM shopee_push_private.inbox i JOIN shopee_push_private.accept_scope s ON s.account_id=i.account_id AND s.shop_id=i.shop_id WHERE i.event_key=outbox.event_key));
GRANT EXECUTE ON FUNCTION shopee_push_private.accept_order_status(text,bigint,bigint,text,text,bigint,bigint) TO shopee_push_accept_owner;

-- Narrow exception to invoker: owner has only the above grants, no bypass RLS.
-- Direct dedicated database session only; not callable via anonymous/authenticated RPC.
CREATE FUNCTION shopee_push_private.accept_scoped_order_status(p_key text,p_partner bigint,p_shop bigint,p_order text,p_status text,p_update bigint,p_delivery bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid; n bigint;
BEGIN
 IF session_user<>'shopee_push_accept_runtime' OR current_user<>'shopee_push_accept_owner' OR p_partner IS DISTINCT FROM 2047685::bigint THEN
 RAISE EXCEPTION 'push_scope_denied'; END IF;
 SELECT count(*),(array_agg(c.id))[1] INTO n,a FROM public.channel_accounts c
 JOIN public.shopee_oauth_connections o ON o.channel_account_id=c.id
 WHERE c.is_active AND o.environment='live' AND o.partner_id=p_partner AND o.shop_id=p_shop;
 IF n<>1 OR NOT EXISTS(SELECT 1 FROM shopee_push_private.accept_scope s WHERE s.account_id=a AND s.shop_id=p_shop) THEN
 RAISE EXCEPTION 'push_scope_denied'; END IF;
 RETURN shopee_push_private.accept_order_status(p_key,p_partner,p_shop,p_order,p_status,p_update,p_delivery);
END; $$;
REVOKE ALL ON FUNCTION shopee_push_private.accept_scoped_order_status(text,bigint,bigint,text,text,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT CREATE ON SCHEMA shopee_push_private TO shopee_push_accept_owner;
ALTER FUNCTION shopee_push_private.accept_scoped_order_status(text,bigint,bigint,text,text,bigint,bigint) OWNER TO shopee_push_accept_owner;
REVOKE CREATE ON SCHEMA shopee_push_private FROM shopee_push_accept_owner;
GRANT EXECUTE ON FUNCTION shopee_push_private.accept_scoped_order_status(text,bigint,bigint,text,text,bigint,bigint) TO shopee_push_accept_runtime;
-- Empty scope denies all until an authorized decision. Review inherited PUBLIC privileges
-- and actual connection mode/session_user before any LOGIN or production grant.
