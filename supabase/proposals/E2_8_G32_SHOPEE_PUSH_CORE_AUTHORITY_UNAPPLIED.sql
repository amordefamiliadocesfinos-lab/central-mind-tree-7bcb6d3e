-- G3.2 UNAPPLIED candidate; trust boundary is the existing Core backend.
-- Apply only through versioned migration after approval and isolated proof.
-- No new login, no SECURITY DEFINER, no grant to the Cloud Run runtime.
-- Pause/drain ingress and consumers before any administrative scope change.

CREATE FUNCTION shopee_push_private.event_in_live_scope(p_key text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(EXISTS (
  SELECT 1 FROM shopee_push_private.inbox i
  JOIN shopee_push_private.accept_scope s ON s.account_id=i.account_id AND s.shop_id=i.shop_id
  JOIN public.channel_accounts c ON c.id=i.account_id AND c.is_active
  WHERE i.event_key=p_key AND i.partner_id=2047685
   AND (SELECT count(*) FROM public.shopee_oauth_connections o
        WHERE o.environment='live' AND o.channel_account_id=i.account_id)=1
   AND (SELECT count(*) FROM public.shopee_oauth_connections o
        JOIN public.channel_accounts a ON a.id=o.channel_account_id AND a.is_active
        WHERE o.environment='live' AND o.partner_id=i.partner_id AND o.shop_id=i.shop_id)=1
   AND EXISTS(SELECT 1 FROM public.shopee_oauth_connections o
        WHERE o.environment='live' AND o.channel_account_id=i.account_id AND o.shop_id=i.shop_id AND o.partner_id=i.partner_id)
 ),false)
$$;

-- Only Push bookkeeping columns. No changes to existing D11/commercial grants or RLS.
GRANT SELECT ON shopee_push_private.dispatch_account,shopee_push_private.shadow_work TO service_role;
GRANT INSERT(account_id),UPDATE(next_dispatch_at,last_dispatch_at) ON shopee_push_private.dispatch_account TO service_role;
GRANT UPDATE(dispatch_state,available_at,attempt_count,generation,lease_until,dispatched_at) ON shopee_push_private.outbox TO service_role;
GRANT INSERT(event_key,generation,status,observed_at,lease_until),
 UPDATE(generation,status,observed_at,lease_until,result_code) ON shopee_push_private.shadow_work TO service_role;
GRANT EXECUTE ON FUNCTION shopee_push_private.claim_dispatch(),shopee_push_private.finish_dispatch(text,bigint,text),
 shopee_push_private.claim_shadow_work(text),shopee_push_private.finish_shadow_work(text,bigint,text),
 shopee_push_private.read_shadow_event(text),shopee_push_private.read_shadow_admission(text) TO service_role;

CREATE FUNCTION public.shopee_push_dispatch_claim()
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 -- Fail closed for any unadmitted backlog. Scope changes require drain/reconciliation;
 -- do not silently discard or skip old records; G3.4 must surface this condition.
 IF EXISTS(SELECT 1 FROM shopee_push_private.outbox o
  WHERE o.dispatch_state IN ('pending','leased') AND NOT shopee_push_private.event_in_live_scope(o.event_key))
 THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 r:=shopee_push_private.claim_dispatch();
 IF r IS NOT NULL AND NOT shopee_push_private.event_in_live_scope(r->>'eventKey')
 THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 RETURN r;
END; $$;

CREATE FUNCTION public.shopee_push_dispatch_finish(p_key text,p_generation bigint,p_outcome text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r boolean;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF p_key IS NULL OR p_key !~ '^[0-9a-f]{64}$' OR p_generation IS NULL OR p_generation<=0
 OR p_outcome IS NULL OR p_outcome NOT IN ('accepted','retry','review') THEN RETURN false; END IF;
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 r:=shopee_push_private.finish_dispatch(p_key,p_generation,p_outcome);
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 RETURN r;
END; $$;

CREATE FUNCTION public.shopee_push_worker_claim(p_key text)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r bigint;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RETURN NULL; END IF;
 r:=shopee_push_private.claim_shadow_work(p_key);
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 RETURN r;
END; $$;

CREATE FUNCTION public.shopee_push_worker_event(p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RETURN NULL; END IF;
 RETURN shopee_push_private.read_shadow_event(p_key);
END; $$;
CREATE FUNCTION public.shopee_push_worker_admission(p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RETURN NULL; END IF;
 RETURN shopee_push_private.read_shadow_admission(p_key);
END; $$;
CREATE FUNCTION public.shopee_push_worker_finish(p_key text,p_generation bigint,p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r boolean;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF p_generation IS NULL OR p_generation<=0 OR NOT shopee_push_private.event_in_live_scope(p_key) THEN RETURN false; END IF;
 r:=shopee_push_private.finish_shadow_work(p_key,p_generation,p_code);
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RAISE EXCEPTION 'push_scope_divergence'; END IF;
 RETURN r;
END; $$;
CREATE FUNCTION public.shopee_push_worker_receipt(p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF NOT shopee_push_private.event_in_live_scope(p_key) THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('eventKey',w.event_key,'status',w.status)
 INTO r FROM shopee_push_private.shadow_work w
 JOIN shopee_push_private.outbox o USING(event_key)
 WHERE w.event_key=p_key AND o.dispatch_state='dispatched';
 RETURN r;
END; $$;

REVOKE ALL ON FUNCTION shopee_push_private.event_in_live_scope(text),
 public.shopee_push_dispatch_claim(),public.shopee_push_dispatch_finish(text,bigint,text),
 public.shopee_push_worker_claim(text),public.shopee_push_worker_event(text),
 public.shopee_push_worker_admission(text),public.shopee_push_worker_finish(text,bigint,text),
 public.shopee_push_worker_receipt(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION shopee_push_private.event_in_live_scope(text),
 public.shopee_push_dispatch_claim(),public.shopee_push_dispatch_finish(text,bigint,text),
 public.shopee_push_worker_claim(text),public.shopee_push_worker_event(text),
 public.shopee_push_worker_admission(text),public.shopee_push_worker_finish(text,bigint,text),
 public.shopee_push_worker_receipt(text) TO service_role;
-- No recovery/redrive grant. No authorization to call commercial writers.
