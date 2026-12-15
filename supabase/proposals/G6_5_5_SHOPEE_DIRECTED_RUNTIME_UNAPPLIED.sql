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
