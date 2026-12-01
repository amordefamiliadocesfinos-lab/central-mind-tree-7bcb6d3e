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
