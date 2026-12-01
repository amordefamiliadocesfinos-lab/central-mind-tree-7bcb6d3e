-- Disposable U03.2 residual candidate. Do not apply to hosted Core.
-- Defense at the ledger, including calls through old claim RPCs. D11 creates
-- a claim and binds it to observation/lease in one transaction. A deferred
-- check rejects the unbound direct claim before the RPC can return success.
CREATE FUNCTION shopee_engine_private.guard_new_claim() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; v public.shopee_cycle_state%ROWTYPE;
BEGIN
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=NEW.channel_account_id FOR UPDATE;
 s:=public.read_shopee_engine_scope(NEW.channel_account_id);
 IF NOT FOUND OR s IS NULL OR s->>'mode'='transitioning'
 OR (s->>'shop_id')::bigint IS DISTINCT FROM NEW.shop_id
 THEN RAISE EXCEPTION 'new claim outside engine scope' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_new_claim() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION shopee_engine_private.verify_claim_binding() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; b jsonb; v public.shopee_cycle_state%ROWTYPE; act text;
BEGIN
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=NEW.channel_account_id FOR UPDATE;
 s:=public.read_shopee_engine_scope(NEW.channel_account_id);
 IF s IS NULL OR s->>'mode'='transitioning' THEN
 RAISE EXCEPTION 'new claim outside engine scope' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='shopee_shipping_arrangement_attempts' THEN
  SELECT to_jsonb(t) INTO b FROM public.shopee_shipping_arrangement_attempts t WHERE t.id=NEW.id;
  act:='ship';
 ELSE
  SELECT to_jsonb(t) INTO b FROM public.shopee_shipping_document_attempts t WHERE t.id=NEW.id;
  act:='label';
 END IF;
 IF b IS NULL THEN RAISE EXCEPTION 'claim disappeared' USING ERRCODE='23514'; END IF;
 IF s->>'mode'='d11' AND (
  b->>'d11_observation_id' IS NULL OR b->>'d11_lease_id' IS NULL OR b->>'d11_policy_revision' IS NULL
  OR NOT public.check_shopee_cycle_policy_lease(NEW.channel_account_id,(b->>'d11_lease_id')::uuid,(b->>'d11_policy_revision')::integer,act)
 ) THEN RAISE EXCEPTION 'direct unbound D11 claim' USING ERRCODE='23514'; END IF;
 IF s->>'mode'='legacy' AND (b->>'d11_observation_id' IS NOT NULL OR b->>'d11_lease_id' IS NOT NULL OR b->>'d11_policy_revision' IS NOT NULL)
 THEN RAISE EXCEPTION 'D11 binding in legacy mode' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.verify_claim_binding() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER u03_ship_mode BEFORE INSERT ON public.shopee_shipping_arrangement_attempts
 FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_new_claim();
CREATE TRIGGER u03_label_mode BEFORE INSERT ON public.shopee_shipping_document_attempts
 FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_new_claim();
CREATE CONSTRAINT TRIGGER u03_ship_binding AFTER INSERT ON public.shopee_shipping_arrangement_attempts
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.verify_claim_binding();
CREATE CONSTRAINT TRIGGER u03_label_binding AFTER INSERT ON public.shopee_shipping_document_attempts
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.verify_claim_binding();

-- Finalization must distinguish historical uncertainty (do not retry) from
-- still claimed/in-flight work. This gate does not infer external completion.
CREATE FUNCTION shopee_engine_private.guard_effect_drain() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.from_mode='transitioning' AND (
 EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=NEW.channel_account_id AND state='claimed')
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts WHERE channel_account_id=NEW.channel_account_id AND state='claimed')
 OR EXISTS(SELECT 1 FROM public.shopee_cycle_orders WHERE channel_account_id=NEW.channel_account_id AND state='pending'))
 THEN RAISE EXCEPTION 'effect or queue not drained' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_effect_drain() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER z_engine_effect_drain BEFORE INSERT ON shopee_engine_private.transitions
 FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_effect_drain();
-- No new runtime grants. This is a candidate only: the trigger must be
-- validated with actual service/definer roles and lock order before publication.
