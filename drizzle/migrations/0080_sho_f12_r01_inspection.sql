-- SHO-F12 R01. Intake inspection only. Claims remain authoritative.
CREATE FUNCTION public.read_shopee_cycle_inspection(a uuid,l uuid,rev integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE p jsonb; v public.shopee_cycle_state%ROWTYPE; e jsonb; q jsonb;
BEGIN
 p:=public.read_shopee_cycle_policy(a);
 IF p IS NULL OR NOT public.check_shopee_cycle_policy_lease(a,l,rev,'intake') THEN RETURN NULL; END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=a;
 IF NOT FOUND OR v.lease_id IS DISTINCT FROM l OR v.lease_policy_revision IS DISTINCT FROM rev
 OR v.halted_code IS NOT NULL OR v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp() THEN RETURN NULL; END IF;
 SELECT to_jsonb(x) INTO q FROM (SELECT channel_account_id,order_sn,state FROM public.shopee_cycle_orders
 WHERE channel_account_id=a AND order_sn=v.candidate_order_sn AND state='pending') x;
 IF q IS NULL THEN RETURN NULL; END IF;
 e:=public.read_shopee_cycle_observation(a,l,rev,'intake');
 IF e IS NULL OR e->>'order_sn' IS DISTINCT FROM v.candidate_order_sn
 OR NOT public.check_shopee_cycle_policy_lease(a,l,rev,'intake') THEN RETURN NULL; END IF;
 -- Recheck the captured context after receipt validation. This is an
 -- optimistic consistency fence, not a lock or a commercial authorization.
 IF public.read_shopee_cycle_policy(a) IS DISTINCT FROM p
 OR (SELECT to_jsonb(x) FROM public.shopee_cycle_state x WHERE x.channel_account_id=a) IS DISTINCT FROM to_jsonb(v)
 OR (SELECT to_jsonb(x) FROM (SELECT channel_account_id,order_sn,state FROM public.shopee_cycle_orders
 WHERE channel_account_id=a AND order_sn=v.candidate_order_sn AND state='pending') x) IS DISTINCT FROM q
 OR public.read_shopee_cycle_observation(a,l,rev,'intake') IS DISTINCT FROM e
 OR NOT public.check_shopee_cycle_policy_lease(a,l,rev,'intake') THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('policy',p,'state',to_jsonb(v),'candidate',q,'observation',e);
END $$;
REVOKE ALL ON FUNCTION public.read_shopee_cycle_inspection(uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_shopee_cycle_inspection(uuid,uuid,integer) TO service_role;
