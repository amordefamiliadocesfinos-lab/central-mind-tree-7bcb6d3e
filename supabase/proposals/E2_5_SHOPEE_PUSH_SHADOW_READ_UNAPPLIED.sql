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
