-- Disposable only; install together with receipt-aware refresh and governed
-- reauthorization routes, never independently on live Core.
-- A blind update from the old bridge cannot commit for a D11 account.
CREATE FUNCTION shopee_engine_private.verify_refresh_receipt() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s jsonb; fp text;
BEGIN
 IF OLD.environment<>'live' AND NEW.environment<>'live' THEN RETURN NULL; END IF;
 IF ROW(OLD.access_token_ciphertext,OLD.refresh_token_ciphertext,OLD.access_token_expires_at,
 OLD.refresh_token_expires_at,OLD.last_refreshed_at,OLD.last_authenticated_at) IS NOT DISTINCT FROM
 ROW(NEW.access_token_ciphertext,NEW.refresh_token_ciphertext,NEW.access_token_expires_at,
 NEW.refresh_token_expires_at,NEW.last_refreshed_at,NEW.last_authenticated_at) THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=NEW.channel_account_id FOR UPDATE;
 s:=public.read_shopee_engine_scope(NEW.channel_account_id);
 IF s IS NULL THEN RAISE EXCEPTION 'refresh outside known engine scope' USING ERRCODE='23514'; END IF;
 IF s->>'mode'='legacy' AND (s->>'generation')::integer=0 THEN RETURN NULL; END IF;
 fp:=encode(sha256(convert_to(jsonb_build_array(NEW.access_token_ciphertext,NEW.refresh_token_ciphertext,
 extract(epoch FROM NEW.access_token_expires_at),extract(epoch FROM NEW.refresh_token_expires_at),
 extract(epoch FROM coalesce(NEW.last_refreshed_at,NEW.last_authenticated_at)))::text,'UTF8')),'hex');
 IF NOT EXISTS(SELECT 1 FROM shopee_engine_private.refresh_attempts a WHERE a.channel_account_id=NEW.channel_account_id
 AND a.connection_id=NEW.id AND a.shop_id=NEW.shop_id AND a.partner_id=NEW.partner_id
 AND a.before_refreshed_at=coalesce(OLD.last_refreshed_at,OLD.last_authenticated_at) AND a.state='persisted'
 AND a.persisted_refreshed_at=NEW.last_refreshed_at AND a.persisted_fingerprint=fp
 AND NEW.last_authenticated_at IS NOT DISTINCT FROM OLD.last_authenticated_at)
 AND NOT EXISTS(SELECT 1 FROM shopee_engine_private.consent_attempts a WHERE a.channel_account_id=NEW.channel_account_id
 AND a.connection_id=NEW.id AND a.shop_id=NEW.shop_id AND a.partner_id=NEW.partner_id
 AND a.before_updated_at=OLD.updated_at AND a.state='persisted'
 AND NEW.last_refreshed_at IS NULL AND a.persisted_at=NEW.last_authenticated_at AND a.persisted_fingerprint=fp)
 THEN RAISE EXCEPTION 'direct refresh without matching receipt' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.verify_refresh_receipt() FROM PUBLIC,anon,authenticated,service_role;
CREATE CONSTRAINT TRIGGER u03_oauth_receipt AFTER UPDATE ON public.shopee_oauth_connections
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.verify_refresh_receipt();
-- Consent must have its own state-bound receipt; a refresh receipt cannot
-- authorize re-consent or change the authentication timestamp.
-- Old transport POSTs remain an infrastructure drain problem, not SQL proof.
