-- UNAPPLIED proposal. Private bookkeeping only; no runtime grants, route or commercial authority.
CREATE TABLE shopee_push_private.directed_read_attempt (
 event_key text PRIMARY KEY REFERENCES shopee_push_private.inbox(event_key),
 lease_id uuid NOT NULL UNIQUE,
 engine_generation integer NOT NULL CHECK(engine_generation>=0),
 policy_revision integer NOT NULL CHECK(policy_revision>0),
 reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 finished_at timestamptz,
 result_code text CHECK(result_code IN ('detail_exact_version','detail_older_version','detail_same_version_conflict','detail_newer_same_status','detail_newer_changed_status','detail_unconfirmed','read_unconfirmed','scope_changed')),
 CHECK ((finished_at IS NULL)=(result_code IS NULL))
);
ALTER TABLE shopee_push_private.directed_read_attempt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_push_private.directed_read_attempt FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION shopee_push_private.read_versioned_pilot_event(p_key text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('eventKey',i.event_key,'accountId',i.account_id,'shopId',i.shop_id,'partnerId',i.partner_id,
 'code',3,'schemaVersion',1,'orderSn',i.order_sn,'dispatchState',o.dispatch_state,'status',i.order_status,'updateTime',i.update_time)
 FROM shopee_push_private.inbox i JOIN shopee_push_private.outbox o USING(event_key)
 WHERE i.event_key=p_key AND i.account_id='d26c7a30-aa4a-4441-8012-600d70453689'::uuid
 AND i.shop_id=1357031949 AND i.partner_id=2047685 AND o.dispatch_state='dispatched'
 AND shopee_push_private.event_in_live_scope(i.event_key)
$$;

-- The lease MUST already have been issued by the existing D11 Core.
-- No lease creation, candidate change or window/cursor mutation is permitted.
CREATE FUNCTION shopee_push_private.directed_read_scope(p_key text,p_lease uuid,p_revision integer,p_generation integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE e jsonb; s jsonb; g jsonb; i jsonb;
BEGIN
 IF p_lease IS NULL OR p_revision IS NULL OR p_revision<1 OR p_generation IS NULL OR p_generation<0 THEN RETURN NULL; END IF;
 e:=shopee_push_private.read_versioned_pilot_event(p_key);
 IF e IS NULL OR (e->>'updateTime')::bigint>floor(extract(epoch FROM clock_timestamp())) THEN RETURN NULL; END IF;
 g:=public.read_shopee_engine_scope((e->>'accountId')::uuid);
 IF g->>'mode' IS DISTINCT FROM 'd11' OR g->>'generation' IS DISTINCT FROM p_generation::text
 OR g->>'account_id' IS DISTINCT FROM e->>'accountId' OR g->>'shop_id' IS DISTINCT FROM e->>'shopId'
 OR g->>'partner_id' IS DISTINCT FROM e->>'partnerId' THEN RETURN NULL; END IF;
 s:=public.read_shopee_d11_discovery_scope((e->>'accountId')::uuid,p_lease,p_revision);
 i:=public.admit_shopee_cycle_policy((e->>'accountId')::uuid,'intake');
 IF s IS NULL OR s->>'channel_account_id' IS DISTINCT FROM e->>'accountId'
 OR s->>'shop_id' IS DISTINCT FROM e->>'shopId' OR s->>'partner_id' IS DISTINCT FROM e->>'partnerId'
 OR s->>'lease_id' IS DISTINCT FROM p_lease::text OR s->>'revision' IS DISTINCT FROM p_revision::text
 OR i->>'revision' IS DISTINCT FROM p_revision::text
 OR coalesce((s->>'expires_at')::timestamptz, '-infinity'::timestamptz)<=clock_timestamp()+interval '6 seconds'
 THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('event',e,'leaseId',p_lease,'policyRevision',p_revision,'generation',p_generation,
 'leaseStartedAt',s->>'lease_started_at','expiresAt',s->>'expires_at');
END $$;

CREATE FUNCTION shopee_push_private.reserve_directed_read(p_key text,p_lease uuid,p_revision integer,p_generation integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; n integer;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RETURN NULL; END IF;
 -- Same canonical account-row lock used by D11 lease acquisition and policy authoring.
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id='d26c7a30-aa4a-4441-8012-600d70453689'::uuid FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 s:=shopee_push_private.directed_read_scope(p_key,p_lease,p_revision,p_generation);
 IF s IS NULL THEN RETURN NULL; END IF;
 INSERT INTO shopee_push_private.directed_read_attempt(event_key,lease_id,policy_revision,engine_generation)
 VALUES(p_key,p_lease,p_revision,p_generation) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RETURN NULL; END IF;
 -- If scope changed while waiting on a concurrent reservation, preserve the
 -- attempt as unresolved. Never grant another attempt on ambiguous outcome.
 RETURN shopee_push_private.directed_read_scope(p_key,p_lease,p_revision,p_generation);
END $$;

CREATE FUNCTION shopee_push_private.finish_directed_read(p_key text,p_lease uuid,p_revision integer,p_generation integer,p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 IF p_code IS NULL OR p_code NOT IN ('detail_exact_version','detail_older_version','detail_same_version_conflict','detail_newer_same_status','detail_newer_changed_status','detail_unconfirmed','read_unconfirmed','scope_changed') THEN RETURN false; END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RETURN false; END IF;
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id='d26c7a30-aa4a-4441-8012-600d70453689'::uuid FOR UPDATE;
 IF NOT FOUND OR shopee_push_private.directed_read_scope(p_key,p_lease,p_revision,p_generation) IS NULL THEN RETURN false; END IF;
 UPDATE shopee_push_private.directed_read_attempt SET finished_at=clock_timestamp(),result_code=p_code
 WHERE event_key=p_key AND lease_id=p_lease AND policy_revision=p_revision AND engine_generation=p_generation AND finished_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n=1;
END $$;
REVOKE ALL ON FUNCTION shopee_push_private.read_versioned_pilot_event(text),
 shopee_push_private.directed_read_scope(text,uuid,integer,integer),
 shopee_push_private.reserve_directed_read(text,uuid,integer,integer),
 shopee_push_private.finish_directed_read(text,uuid,integer,integer,text)
 FROM PUBLIC,anon,authenticated,service_role;
-- G6.5.5 UNAPPLIED. Trusted existing Core bridge only, no new login or commerce grant.
-- Depends on G6.5.4. Pilot selection is a read hint inside a canonical D11 lease.
CREATE FUNCTION shopee_push_private.pick_directed_event(p_since timestamptz)
RETURNS text LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT i.event_key FROM shopee_push_private.inbox i
 JOIN shopee_push_private.outbox o USING(event_key)
 JOIN shopee_push_private.shadow_work w USING(event_key)
 WHERE i.account_id='d26c7a30-aa4a-4441-8012-600d70453689'::uuid AND i.shop_id=1357031949 AND i.partner_id=2047685
 AND i.received_at>=greatest(p_since,clock_timestamp()-interval '60 minutes')
 AND o.dispatch_state='dispatched' AND w.status='completed' AND w.result_code='shadow_would_request_core_selection'
 AND NOT EXISTS(SELECT 1 FROM shopee_push_private.directed_read_attempt a WHERE a.event_key=i.event_key)
 ORDER BY i.received_at,i.event_key LIMIT 1
$$;
CREATE FUNCTION public.shopee_g655_directed(p_operation text,p_account uuid,p_lease uuid,p_revision integer,p_since timestamptz,p_until timestamptz,p_key text,p_generation integer,p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE k text; g integer; s jsonb; v jsonb;
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'directed_authority_denied' USING ERRCODE='42501'; END IF;
 IF p_account IS DISTINCT FROM 'd26c7a30-aa4a-4441-8012-600d70453689'::uuid OR p_lease IS NULL OR p_revision IS NULL OR p_revision<1
 OR p_since IS NULL OR p_until IS NULL OR p_since>clock_timestamp() OR p_until<=clock_timestamp()
 OR p_until<=p_since OR p_until-p_since>interval '24 hours'
 OR p_operation IS NULL OR p_operation NOT IN ('select','reserve','scope','finish')
 THEN RETURN jsonb_build_object('status','refused'); END IF;
 IF p_operation='select' THEN
  IF p_key IS NOT NULL OR p_generation IS NOT NULL OR p_code IS NOT NULL THEN RETURN jsonb_build_object('status','refused'); END IF;
 ELSE
  IF p_key IS NULL OR p_key !~ '^[0-9a-f]{64}$' OR p_generation IS NULL OR p_generation<0
  OR ((p_operation='finish') IS DISTINCT FROM (p_code IS NOT NULL)) THEN RETURN jsonb_build_object('status','refused'); END IF;
 END IF;
 v:=public.read_shopee_engine_scope(p_account);
 IF v->>'mode' IS DISTINCT FROM 'd11' OR v->>'shop_id' IS DISTINCT FROM '1357031949' OR v->>'partner_id' IS DISTINCT FROM '2047685' THEN RETURN jsonb_build_object('status','refused'); END IF;
 g:=(v->>'generation')::integer;
 IF p_operation='select' OR p_operation='reserve' THEN
  IF EXISTS(SELECT 1 FROM shopee_push_private.directed_read_attempt WHERE lease_id=p_lease) THEN RETURN jsonb_build_object('status','refused'); END IF;
  k:=shopee_push_private.pick_directed_event(p_since);
  IF k IS NULL THEN RETURN jsonb_build_object('status','idle'); END IF;
  IF p_operation='reserve' AND (k IS DISTINCT FROM p_key OR g IS DISTINCT FROM p_generation) THEN RETURN jsonb_build_object('status','refused'); END IF;
  s:=CASE WHEN p_operation='select' THEN shopee_push_private.directed_read_scope(k,p_lease,p_revision,g)
    ELSE shopee_push_private.reserve_directed_read(k,p_lease,p_revision,g) END;
 ELSE
  IF g IS DISTINCT FROM p_generation OR NOT EXISTS(SELECT 1 FROM shopee_push_private.directed_read_attempt
    WHERE event_key=p_key AND lease_id=p_lease AND policy_revision=p_revision AND engine_generation=g AND finished_at IS NULL)
  THEN RETURN jsonb_build_object('status','refused'); END IF;
  IF p_operation='finish' THEN
   RETURN jsonb_build_object('status',CASE WHEN shopee_push_private.finish_directed_read(p_key,p_lease,p_revision,g,p_code) THEN 'finished' ELSE 'refused' END);
  END IF;
  s:=shopee_push_private.directed_read_scope(p_key,p_lease,p_revision,g);
 END IF;
 IF s IS NULL THEN RETURN jsonb_build_object('status','refused'); END IF;
 RETURN jsonb_build_object('status','scope','scope',s);
END $$;
REVOKE ALL ON FUNCTION shopee_push_private.pick_directed_event(timestamptz),
 public.shopee_g655_directed(text,uuid,uuid,integer,timestamptz,timestamptz,text,integer,text)
 FROM PUBLIC,anon,authenticated,service_role;
-- No new direct role or effect privilege. Existing trusted Core service role only.
GRANT SELECT,INSERT(event_key,lease_id,engine_generation,policy_revision),UPDATE(finished_at,result_code)
 ON shopee_push_private.directed_read_attempt TO service_role;
GRANT EXECUTE ON FUNCTION shopee_push_private.pick_directed_event(timestamptz),
 shopee_push_private.read_versioned_pilot_event(text),shopee_push_private.directed_read_scope(text,uuid,integer,integer),
 shopee_push_private.reserve_directed_read(text,uuid,integer,integer),
 shopee_push_private.finish_directed_read(text,uuid,integer,integer,text),
 public.shopee_g655_directed(text,uuid,uuid,integer,timestamptz,timestamptz,text,integer,text) TO service_role;