-- U03.3: reject policy-bound work during transition or legacy mode.
CREATE OR REPLACE FUNCTION public.check_shopee_cycle_policy_lease(
  p_channel_account_id uuid,p_lease_id uuid,p_revision integer,p_action text
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; p jsonb;
BEGIN
  SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id;
  IF NOT FOUND OR public.read_shopee_engine_scope(p_channel_account_id)->>'mode' IS DISTINCT FROM 'd11' OR p_lease_id IS NULL OR p_revision IS NULL
    OR v.lease_id IS DISTINCT FROM p_lease_id
    OR v.lease_policy_revision IS DISTINCT FROM p_revision
    OR v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp()
  THEN RETURN false; END IF;
  p:=public.admit_shopee_cycle_policy(p_channel_account_id,p_action);
  RETURN coalesce((p->>'revision')::integer=p_revision,false);
END $$;
REVOKE ALL ON FUNCTION public.check_shopee_cycle_policy_lease(uuid,uuid,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.check_shopee_cycle_policy_lease(uuid,uuid,integer,text) TO service_role;
