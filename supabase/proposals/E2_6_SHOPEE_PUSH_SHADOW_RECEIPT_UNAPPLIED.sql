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
