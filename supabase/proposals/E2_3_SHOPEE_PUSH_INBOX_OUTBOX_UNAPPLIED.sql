-- E2.3 UNAPPLIED candidate. Only disposable PostgreSQL until authorized.
-- No grants to runtime principals; owner/ACL design remains a deployment gate.
CREATE SCHEMA shopee_push_private;
REVOKE ALL ON SCHEMA shopee_push_private FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE shopee_push_private.inbox (
 event_key text PRIMARY KEY CHECK (event_key ~ '^[0-9a-f]{64}$'),
 account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
 partner_id bigint NOT NULL CHECK (partner_id > 0),
 shop_id bigint NOT NULL CHECK (shop_id > 0),
 order_sn text NOT NULL CHECK (order_sn ~ '^[A-Za-z0-9]{1,100}$'),
 order_status text NOT NULL CHECK (order_status ~ '^[A-Z][A-Z0-9_]{0,63}$'),
 update_time bigint NOT NULL CHECK (update_time BETWEEN 1 AND 9007199254740991),
 delivery_time bigint NOT NULL CHECK (delivery_time BETWEEN 1 AND 9007199254740991),
 received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (partner_id,shop_id,order_sn,order_status,update_time)
);
CREATE TABLE shopee_push_private.outbox (
 event_key text PRIMARY KEY REFERENCES shopee_push_private.inbox(event_key),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE shopee_push_private.inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE shopee_push_private.outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA shopee_push_private FROM PUBLIC, anon, authenticated, service_role;

-- Invoker only. No public RPC, no runtime grant, no commercial effects.
-- Caller must commit before forwarding receipt to HTTP receiver.
CREATE FUNCTION shopee_push_private.accept_order_status(
 p_key text,p_partner bigint,p_shop bigint,p_order text,p_status text,p_update bigint,p_delivery bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE a uuid; n integer; inserted integer; existing shopee_push_private.inbox%ROWTYPE;
BEGIN
 IF p_key IS NULL OR p_key !~ '^[0-9a-f]{64}$' OR p_partner IS NULL OR p_partner<=0
 OR p_shop IS NULL OR p_shop<=0 OR p_order IS NULL OR p_order !~ '^[A-Za-z0-9]{1,100}$'
 OR p_status IS NULL OR p_status !~ '^[A-Z][A-Z0-9_]{0,63}$'
 OR p_update IS NULL OR p_update NOT BETWEEN 1 AND 9007199254740991
 OR p_delivery IS NULL OR p_delivery NOT BETWEEN 1 AND 9007199254740991
 THEN RAISE EXCEPTION 'push_invalid_event'; END IF;
 -- Canonical live OAuth association, no tokens read. No admission to writers.
 SELECT count(*), (array_agg(c.id))[1] INTO n,a
 FROM public.channel_accounts c JOIN public.shopee_oauth_connections o ON o.channel_account_id=c.id
 WHERE c.is_active AND o.environment='live' AND o.partner_id=p_partner AND o.shop_id=p_shop;
 IF n<>1 THEN RAISE EXCEPTION 'push_unknown_or_ambiguous_shop'; END IF;
 INSERT INTO shopee_push_private.inbox(event_key,account_id,partner_id,shop_id,order_sn,order_status,update_time,delivery_time)
 VALUES(p_key,a,p_partner,p_shop,p_order,p_status,p_update,p_delivery)
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS inserted = ROW_COUNT;
 IF inserted=1 THEN
  INSERT INTO shopee_push_private.outbox(event_key) VALUES(p_key);
  RETURN jsonb_build_object('status','stored','eventKey',p_key);
 END IF;
 -- Reject key collision or different key for same business version.
 SELECT * INTO existing FROM shopee_push_private.inbox WHERE event_key=p_key;
 IF NOT FOUND OR ROW(existing.account_id,existing.partner_id,existing.shop_id,existing.order_sn,existing.order_status,existing.update_time)
 IS DISTINCT FROM ROW(a,p_partner,p_shop,p_order,p_status,p_update)
 OR NOT EXISTS(SELECT 1 FROM shopee_push_private.outbox WHERE event_key=p_key)
 THEN RAISE EXCEPTION 'push_identity_or_outbox_conflict'; END IF;
 RETURN jsonb_build_object('status','duplicate','eventKey',p_key);
END;
$$;
REVOKE ALL ON FUNCTION shopee_push_private.accept_order_status(text,bigint,bigint,text,text,bigint,bigint) FROM PUBLIC, anon, authenticated, service_role;
