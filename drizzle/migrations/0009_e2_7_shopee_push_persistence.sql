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
-- E2.4 UNAPPLIED proposal; apply only after E2.3 in disposable tests.
-- Dispatch intent only: does NOT authorize commerce or Shopee API calls.
ALTER TABLE shopee_push_private.outbox
 ADD COLUMN dispatch_state text NOT NULL DEFAULT 'pending' CHECK(dispatch_state IN ('pending','leased','dispatched','review')),
 ADD COLUMN available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 ADD COLUMN attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count BETWEEN 0 AND 8),
 ADD COLUMN generation bigint NOT NULL DEFAULT 0 CHECK(generation>=0),
 ADD COLUMN lease_until timestamptz,
 ADD COLUMN dispatched_at timestamptz,
 ADD CONSTRAINT push_dispatch_lease_shape CHECK((dispatch_state='leased')=(lease_until IS NOT NULL)),
 ADD CONSTRAINT push_dispatch_receipt_shape CHECK((dispatch_state='dispatched')=(dispatched_at IS NOT NULL));
CREATE INDEX push_dispatch_due ON shopee_push_private.outbox(available_at,created_at,event_key) WHERE dispatch_state='pending';
CREATE TABLE shopee_push_private.dispatch_account (
 account_id uuid PRIMARY KEY REFERENCES public.channel_accounts(id),
 next_dispatch_at timestamptz NOT NULL DEFAULT '-infinity',
 last_dispatch_at timestamptz
);
ALTER TABLE shopee_push_private.dispatch_account ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_push_private.dispatch_account FROM PUBLIC,anon,authenticated,service_role;

-- Candidate: one dispatch lease per account; account row locks serialize claim.
-- FIFO by due age within account; rotation by last dispatch across accounts.
-- 1s spacing is a local fixture policy, NOT an official Shopee API quota.
CREATE FUNCTION shopee_push_private.claim_dispatch() RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a uuid; k text; g bigint; tries integer; t timestamptz:=clock_timestamp();
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'push_dispatch_requires_read_committed'; END IF;
 INSERT INTO shopee_push_private.dispatch_account(account_id)
 SELECT DISTINCT i.account_id FROM shopee_push_private.inbox i
 JOIN shopee_push_private.outbox o USING(event_key)
 WHERE o.dispatch_state IN ('pending','leased') AND NOT EXISTS(SELECT 1 FROM shopee_push_private.dispatch_account d WHERE d.account_id=i.account_id) ON CONFLICT DO NOTHING;
 SELECT d.account_id INTO a FROM shopee_push_private.dispatch_account d
 JOIN public.channel_accounts c ON c.id=d.account_id AND c.is_active
 WHERE d.next_dispatch_at<=t
 AND NOT EXISTS(SELECT 1 FROM shopee_push_private.outbox o JOIN shopee_push_private.inbox i USING(event_key)
 WHERE i.account_id=d.account_id AND o.dispatch_state='leased' AND o.lease_until>t)
 AND EXISTS(SELECT 1 FROM shopee_push_private.outbox o JOIN shopee_push_private.inbox i USING(event_key)
 WHERE i.account_id=d.account_id AND ((o.dispatch_state='pending' AND o.available_at<=t)
 OR (o.dispatch_state='leased' AND o.lease_until<=t)))
 ORDER BY d.last_dispatch_at NULLS FIRST,d.account_id LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 -- Recheck in a fresh READ COMMITTED statement after acquiring account lock.
 t:=clock_timestamp();
 IF NOT EXISTS(SELECT 1 FROM shopee_push_private.dispatch_account d
 JOIN public.channel_accounts c ON c.id=d.account_id AND c.is_active
 WHERE d.account_id=a AND d.next_dispatch_at<=t)
 OR EXISTS(SELECT 1 FROM shopee_push_private.outbox o JOIN shopee_push_private.inbox i USING(event_key)
 WHERE i.account_id=a AND o.dispatch_state='leased' AND o.lease_until>t)
 THEN RETURN NULL; END IF;
 -- Exhausted abandoned leases become review, never silently discarded.
 UPDATE shopee_push_private.outbox o SET dispatch_state='review',lease_until=NULL
 FROM shopee_push_private.inbox i WHERE i.event_key=o.event_key AND i.account_id=a
 AND o.dispatch_state='leased' AND o.lease_until<=t AND o.attempt_count>=8;
 SELECT o.event_key INTO k FROM shopee_push_private.outbox o JOIN shopee_push_private.inbox i USING(event_key)
 WHERE i.account_id=a AND o.attempt_count<8 AND ((o.dispatch_state='pending' AND o.available_at<=t)
 OR (o.dispatch_state='leased' AND o.lease_until<=t))
 ORDER BY o.available_at,o.created_at,o.event_key LIMIT 1 FOR UPDATE OF o SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE shopee_push_private.outbox SET dispatch_state='leased',lease_until=t+interval '30 seconds',
 generation=generation+1,attempt_count=attempt_count+1 WHERE event_key=k
 RETURNING generation,attempt_count INTO g,tries;
 UPDATE shopee_push_private.dispatch_account SET last_dispatch_at=t,next_dispatch_at=t+interval '1 second' WHERE account_id=a;
 RETURN jsonb_build_object('eventKey',k,'generation',g,'attempt',tries);
END; $$;

-- Finalize only current unexpired generation. 'accepted' means queue receipt,
-- never completed order. Ambiguous enqueue must use deterministic task identity.
CREATE FUNCTION shopee_push_private.finish_dispatch(p_key text,p_generation bigint,p_outcome text) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE changed integer; t timestamptz:=clock_timestamp();
BEGIN
 IF p_outcome IS NULL OR p_outcome NOT IN ('accepted','retry','review') THEN RETURN false; END IF;
 UPDATE shopee_push_private.outbox SET
 dispatch_state=CASE WHEN p_outcome='accepted' THEN 'dispatched' WHEN p_outcome='review' OR attempt_count>=8 THEN 'review' ELSE 'pending' END,
 lease_until=NULL,dispatched_at=CASE WHEN p_outcome='accepted' THEN t ELSE NULL END,
 available_at=CASE WHEN p_outcome='retry' THEN t+make_interval(secs=>LEAST(900,5*(2^LEAST(attempt_count-1,7))::integer)) ELSE available_at END
 WHERE event_key=p_key AND generation=p_generation AND dispatch_state='leased' AND lease_until>t;
 GET DIAGNOSTICS changed=ROW_COUNT;RETURN changed=1;
END; $$;
REVOKE ALL ON FUNCTION shopee_push_private.claim_dispatch() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION shopee_push_private.finish_dispatch(text,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
-- E2.5 UNAPPLIED candidate, depends on E2.3/E2.4 and canonical U03/D11 functions.
-- Private invoker read only; no runtime grant. No selector, claim or writer call.
CREATE FUNCTION shopee_push_private.read_shadow_admission(p_event_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE e shopee_push_private.inbox%ROWTYPE; s jsonb; p jsonb; i jsonb; d jsonb; v public.shopee_cycle_state%ROWTYPE; t timestamptz;
BEGIN
 IF p_event_key IS NULL OR p_event_key !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 SELECT x.* INTO e FROM shopee_push_private.inbox x
 JOIN shopee_push_private.outbox o USING(event_key)
 WHERE x.event_key=p_event_key AND o.dispatch_state='dispatched';
 IF NOT FOUND THEN RETURN NULL; END IF;
 s:=public.read_shopee_engine_scope(e.account_id);
 IF s IS NULL OR s->>'account_id' IS DISTINCT FROM e.account_id::text
 OR s->>'shop_id' IS DISTINCT FROM e.shop_id::text
 OR s->>'partner_id' IS DISTINCT FROM e.partner_id::text THEN RETURN NULL; END IF;
 p:=public.read_shopee_cycle_policy(e.account_id)->'policy';
 i:=public.admit_shopee_cycle_policy(e.account_id,'intake');
 d:=public.admit_shopee_cycle_policy(e.account_id,'discover');
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=e.account_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 t:=clock_timestamp();
 RETURN jsonb_build_object('accountId',e.account_id,'shopId',e.shop_id,'partnerId',e.partner_id,
 'generation',(s->>'generation')::integer,'mode',s->>'mode','active',true,
 'enabled',coalesce((p->>'enabled')::boolean,false),'paused',coalesce((p->>'paused')::boolean,true),
 'policyRevision',(p->>'revision')::integer,'halted',v.halted_code IS NOT NULL,
 'leaseActive',coalesce(v.lease_expires_at>t,false),
 'checkedAt',floor(extract(epoch FROM t)*1000)::bigint,
 'intakeAdmitted',coalesce(i IS NOT NULL AND i->>'revision'=p->>'revision',false),
 'discoverAdmitted',coalesce(d IS NOT NULL AND d->>'revision'=p->>'revision',false),
 'discoverExpiresAt',floor(extract(epoch FROM (d->>'expires_at')::timestamptz)*1000)::bigint);
END; $$;
CREATE FUNCTION shopee_push_private.read_shadow_event(p_event_key text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('eventKey',i.event_key,'accountId',i.account_id,'shopId',i.shop_id,
 'partnerId',i.partner_id,'code',3,'schemaVersion',1,'orderSn',i.order_sn,'dispatchState',o.dispatch_state)
 FROM shopee_push_private.inbox i JOIN shopee_push_private.outbox o USING(event_key)
 WHERE i.event_key=p_event_key AND o.dispatch_state='dispatched'
$$;
REVOKE ALL ON FUNCTION shopee_push_private.read_shadow_admission(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION shopee_push_private.read_shadow_event(text) FROM PUBLIC,anon,authenticated,service_role;
-- E2.6 UNAPPLIED. Shadow-only durable receipt; no D11 commercial authority.
CREATE TABLE shopee_push_private.shadow_work (
 event_key text PRIMARY KEY REFERENCES shopee_push_private.outbox(event_key),
 generation bigint NOT NULL CHECK(generation>0),
 status text NOT NULL CHECK(status IN ('running','completed','review')),
 observed_at timestamptz NOT NULL,
 lease_until timestamptz,
 result_code text CHECK(result_code IN ('shadow_would_request_core_selection','shadow_not_admitted','shadow_busy','shadow_policy_unconfirmed','shadow_scope_mismatch','shadow_scope_changed','shadow_event_refused')),
 CHECK((status='completed')=(result_code IS NOT NULL)),
 CHECK((status='running')=(lease_until IS NOT NULL))
);
ALTER TABLE shopee_push_private.shadow_work ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_push_private.shadow_work FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION shopee_push_private.claim_shadow_work(p_key text) RETURNS bigint
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE g bigint; t timestamptz;
BEGIN
 -- Serialize on outbox before touching worker receipt; never requeue a commercial effect.
 PERFORM 1 FROM shopee_push_private.outbox WHERE event_key=p_key AND dispatch_state='dispatched' FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 t:=clock_timestamp();
 INSERT INTO shopee_push_private.shadow_work AS w(event_key,generation,status,observed_at,lease_until)
 VALUES(p_key,1,'running',t,t+interval '30 seconds')
 ON CONFLICT(event_key) DO UPDATE SET generation=w.generation+1,status='running',observed_at=t,lease_until=t+interval '30 seconds'
 WHERE w.status='running' AND w.lease_until<=t AND w.generation<8
 RETURNING generation INTO g;
 IF g IS NULL THEN
 UPDATE shopee_push_private.shadow_work SET status='review',observed_at=t,lease_until=NULL
 WHERE event_key=p_key AND status='running' AND lease_until<=t AND generation>=8;
 END IF;
 RETURN g;
END; $$;
CREATE FUNCTION shopee_push_private.finish_shadow_work(p_key text,p_generation bigint,p_code text) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 IF p_code IS NULL OR p_code NOT IN ('shadow_would_request_core_selection','shadow_not_admitted','shadow_busy','shadow_policy_unconfirmed','shadow_scope_mismatch','shadow_scope_changed','shadow_event_refused') THEN RETURN false; END IF;
 UPDATE shopee_push_private.shadow_work SET status='completed',observed_at=clock_timestamp(),lease_until=NULL,result_code=p_code
 WHERE event_key=p_key AND generation=p_generation AND status='running' AND lease_until>clock_timestamp();
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n=1;
END; $$;
REVOKE ALL ON FUNCTION shopee_push_private.claim_shadow_work(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION shopee_push_private.finish_shadow_work(text,bigint,text) FROM PUBLIC,anon,authenticated,service_role;

-- Bounded consultative discovery of absent/abandoned shadow receipts. No mutation.
CREATE FUNCTION shopee_push_private.read_shadow_recovery_candidates(p_limit integer)
RETURNS TABLE(event_key text) LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT o.event_key FROM shopee_push_private.outbox o
 LEFT JOIN shopee_push_private.shadow_work w ON w.event_key=o.event_key
 WHERE o.dispatch_state='dispatched' AND (w.event_key IS NULL OR (w.status='running' AND w.lease_until<=clock_timestamp()))
 ORDER BY o.dispatched_at,o.event_key
 LIMIT greatest(0,least(coalesce(p_limit,0),20))
$$;
REVOKE ALL ON FUNCTION shopee_push_private.read_shadow_recovery_candidates(integer) FROM PUBLIC,anon,authenticated,service_role;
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
