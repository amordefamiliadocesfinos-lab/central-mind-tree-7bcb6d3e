-- U03.2a disposable candidate; never apply to hosted Core.
-- Must be loaded after canonical cycle state and U03.1.
-- Shared row lock order: cycle_state -> authority -> effect rows.
-- This is an in-transaction fence, NOT an RPC permission to send an external
-- request after commit. Future claim writers must call it in their own tx.
CREATE FUNCTION shopee_engine_private.lock_effect_scope(
 p_account uuid,p_shop bigint,p_partner bigint,p_mode text,p_generation integer,
 p_lease uuid,p_revision integer
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE;
BEGIN
 IF p_account IS NULL OR p_lease IS NULL OR p_generation IS NULL
 OR p_mode IS NULL OR p_mode NOT IN ('legacy','d11') THEN RETURN false; END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR v.halted_code IS NOT NULL OR v.lease_id IS DISTINCT FROM p_lease
 OR v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp()
 OR NOT public.check_shopee_engine_scope(p_account,p_shop,p_partner,p_mode,p_generation)
 THEN RETURN false; END IF;
 IF p_mode='d11' THEN
  IF p_revision IS NULL OR v.lease_policy_revision IS DISTINCT FROM p_revision THEN RETURN false; END IF;
  -- Reuse current admission. This function only verifies routing+lease, not
  -- action-specific policy, observation, claim, cutoff or physical mapping.
  IF NOT EXISTS(SELECT 1 FROM public.shopee_cycle_policy_revisions p
   WHERE p.channel_account_id=p_account AND p.revision=p_revision
    AND p.enabled AND NOT p.paused AND p.expires_at>clock_timestamp()
    AND p.revision=(SELECT max(r.revision) FROM public.shopee_cycle_policy_revisions r WHERE r.channel_account_id=p_account))
  THEN RETURN false; END IF;
 ELSE
  IF p_revision IS NOT NULL OR v.lease_policy_revision IS NOT NULL THEN RETURN false; END IF;
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.lock_effect_scope(uuid,bigint,bigint,text,integer,uuid,integer)
 FROM PUBLIC,anon,authenticated,service_role;
-- No grant yet: internal candidate is tested by the disposable owner only.

-- Replace the candidate trigger, NOT existing production functions.
-- Same cycle lock for migration, policy and effect work. No reset of a
-- candidate or lease; an expired but uncleared lease still blocks cutover.
CREATE OR REPLACE FUNCTION shopee_engine_private.guard_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; p public.shopee_cycle_policy_revisions%ROWTYPE; v public.shopee_cycle_state%ROWTYPE;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'engine history is append-only' USING ERRCODE='42501'; END IF;
 IF NEW.channel_account_id NOT IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
 THEN RAISE EXCEPTION 'engine transition not in migration scope' USING ERRCODE='42501'; END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=NEW.channel_account_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'canonical cycle state missing' USING ERRCODE='23514'; END IF;
 s:=public.read_shopee_engine_scope(NEW.channel_account_id);
 IF s IS NULL OR NEW.shop_id IS DISTINCT FROM (s->>'shop_id')::bigint
 OR NEW.partner_id IS DISTINCT FROM (s->>'partner_id')::bigint
 OR NEW.generation IS DISTINCT FROM (s->>'generation')::integer+1
 OR NEW.from_mode IS DISTINCT FROM s->>'mode'
 THEN RAISE EXCEPTION 'engine scope or generation conflict' USING ERRCODE='23514'; END IF;
 SELECT * INTO p FROM public.shopee_cycle_policy_revisions WHERE channel_account_id=NEW.channel_account_id
 ORDER BY revision DESC LIMIT 1;
 IF NEW.from_mode='transitioning' AND (v.lease_id IS NOT NULL OR v.lease_expires_at IS NOT NULL OR v.candidate_order_sn IS NOT NULL OR v.halted_code IS NOT NULL)
 THEN RAISE EXCEPTION 'cycle not drained or halted' USING ERRCODE='23514'; END IF;
 IF NEW.to_mode='d11' AND NOT coalesce(p.enabled AND NOT p.paused AND p.expires_at>clock_timestamp(),false)
 THEN RAISE EXCEPTION 'active D11 policy required' USING ERRCODE='23514'; END IF;
 IF NEW.from_mode='transitioning' AND NEW.to_mode='legacy' AND p.revision IS NOT NULL
 AND NOT coalesce(p.paused AND NOT p.enabled,false)
 THEN RAISE EXCEPTION 'pause D11 policy before legacy return' USING ERRCODE='23514'; END IF;
 NEW.recorded_at:=clock_timestamp();
 RETURN NEW;
END $$;
-- A reference to drain evidence still is NOT verification of old runtime or
-- external calls. No authenticated transition writer exposed by this unit.
