-- U03.2c disposable candidate; not a hosted migration.
-- Shipping and label delegate to the same canonical durable claim transaction.
-- Existing D11 account exclusions stay in force until the full cutover contract.
CREATE FUNCTION shopee_engine_private.claim_engine_effect(
 p_account uuid,p_shop bigint,p_partner bigint,p_generation integer,p_lease uuid,p_revision integer,
 p_action text,p_order text,p_package text,p_hash text,p_observation uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('ship','label') OR
 NOT shopee_engine_private.lock_effect_scope(p_account,p_shop,p_partner,'d11',p_generation,p_lease,p_revision)
 THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
 RETURN public.claim_shopee_cycle_effect(p_account,p_lease,p_revision,p_action,p_shop,p_order,p_package,p_hash,p_observation);
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.claim_engine_effect(uuid,bigint,bigint,integer,uuid,integer,text,text,text,text,uuid)
 FROM PUBLIC,anon,authenticated,service_role;

-- Token rotation is an external mutation even without a queued order.
-- Unlike an order claim, it must be unique per ACCOUNT until resolved.
-- Store metadata only, never credentials or token material in the receipt.
CREATE TABLE shopee_engine_private.refresh_attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
 shop_id bigint NOT NULL CHECK(shop_id>0),
 partner_id bigint NOT NULL CHECK(partner_id=2047685),
 generation integer NOT NULL CHECK(generation>=0),
 lease_id uuid NOT NULL,
 policy_revision integer NOT NULL CHECK(policy_revision>0),
 connection_id uuid NOT NULL,
 before_refreshed_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'claimed' CHECK(state IN ('claimed','persisted','uncertain')),
 claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 resolved_at timestamptz,
 persisted_refreshed_at timestamptz,
 persisted_fingerprint text CHECK(persisted_fingerprint ~ '^[a-f0-9]{64}$'),
 CHECK((state='persisted' AND persisted_refreshed_at IS NOT NULL AND persisted_fingerprint IS NOT NULL)
 OR (state<>'persisted' AND persisted_refreshed_at IS NULL AND persisted_fingerprint IS NULL)),
 CHECK ((state='claimed' AND resolved_at IS NULL) OR (state<>'claimed' AND resolved_at IS NOT NULL))
);
CREATE UNIQUE INDEX engine_refresh_open ON shopee_engine_private.refresh_attempts(channel_account_id)
 WHERE state IN ('claimed','uncertain');
ALTER TABLE shopee_engine_private.refresh_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_engine_private.refresh_attempts FROM PUBLIC,anon,authenticated,service_role;

-- Reserve before POST. Current policy and token revision both matter.
-- No automatic retry even when the lease expires or the result is unknown.
CREATE FUNCTION shopee_engine_private.claim_engine_refresh(
 p_account uuid,p_shop bigint,p_partner bigint,p_generation integer,p_lease uuid,p_revision integer,
 p_before timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE c public.shopee_oauth_connections%ROWTYPE; a uuid;
BEGIN
 IF p_before IS NULL OR NOT shopee_engine_private.lock_effect_scope(p_account,p_shop,p_partner,'d11',p_generation,p_lease,p_revision)
 OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'refresh')
 THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
 SELECT * INTO c FROM public.shopee_oauth_connections
 WHERE channel_account_id=p_account AND environment='live' FOR UPDATE;
 IF NOT FOUND OR c.shop_id IS DISTINCT FROM p_shop OR c.partner_id IS DISTINCT FROM p_partner
 OR coalesce(c.last_refreshed_at,c.last_authenticated_at) IS DISTINCT FROM p_before OR c.refresh_token_expires_at IS NULL
 OR c.refresh_token_expires_at<=clock_timestamp()
 OR c.access_token_expires_at IS NULL OR c.access_token_expires_at>clock_timestamp()+interval '60 seconds'
 THEN RETURN jsonb_build_object('status','engine_connection_refused'); END IF;
 INSERT INTO shopee_engine_private.refresh_attempts(channel_account_id,shop_id,partner_id,generation,
 lease_id,policy_revision,connection_id,before_refreshed_at)
 VALUES(p_account,p_shop,p_partner,p_generation,p_lease,p_revision,c.id,p_before)
 ON CONFLICT (channel_account_id) WHERE state IN ('claimed','uncertain') DO NOTHING RETURNING id INTO a;
 IF a IS NULL THEN RETURN jsonb_build_object('status','refresh_requires_reconciliation'); END IF;
 RETURN jsonb_build_object('status','claimed','attempt_id',a,'fresh',true);
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.claim_engine_refresh(uuid,bigint,bigint,integer,uuid,integer,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role;

-- Persistence is NOT another effect: accept only the exact outstanding
-- receipt and old connection version, even after policy pause/lease expiry.
-- Atomically store encrypted tokens and resolve receipt, or store neither.
-- This candidate replaces the blind update only when wired in U03.3.
CREATE FUNCTION shopee_engine_private.persist_engine_refresh(
 p_account uuid,p_attempt uuid,p_access_ciphertext text,p_refresh_ciphertext text,
 p_access_expires timestamptz,p_refresh_expires timestamptz,p_refreshed timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a shopee_engine_private.refresh_attempts%ROWTYPE; n bigint;
BEGIN
 IF p_account IS NULL OR p_attempt IS NULL OR coalesce(length(p_access_ciphertext),0)=0
 OR coalesce(length(p_refresh_ciphertext),0)=0 OR p_refreshed IS NULL
 OR p_access_expires IS NULL OR p_refresh_expires IS NULL
 OR p_access_expires<=p_refreshed OR p_refresh_expires<=p_refreshed
 OR p_refreshed>clock_timestamp()+interval '60 seconds'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
 SELECT * INTO a FROM shopee_engine_private.refresh_attempts WHERE id=p_attempt AND channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR a.state<>'claimed' OR p_refreshed<=a.before_refreshed_at OR p_refreshed<a.claimed_at
 THEN RETURN jsonb_build_object('status','refresh_receipt_refused'); END IF;
 UPDATE public.shopee_oauth_connections SET access_token_ciphertext=p_access_ciphertext,
 refresh_token_ciphertext=p_refresh_ciphertext,access_token_expires_at=p_access_expires,
 refresh_token_expires_at=p_refresh_expires,last_refreshed_at=p_refreshed,updated_at=p_refreshed
 WHERE id=a.connection_id AND channel_account_id=p_account AND environment='live'
 AND shop_id=a.shop_id AND partner_id=a.partner_id AND coalesce(last_refreshed_at,last_authenticated_at)=a.before_refreshed_at;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RETURN jsonb_build_object('status','refresh_version_conflict'); END IF;
 UPDATE shopee_engine_private.refresh_attempts SET state='persisted',resolved_at=clock_timestamp(),
 persisted_refreshed_at=p_refreshed,
 persisted_fingerprint=encode(sha256(convert_to(jsonb_build_array(p_access_ciphertext,p_refresh_ciphertext,
 extract(epoch FROM p_access_expires),extract(epoch FROM p_refresh_expires),extract(epoch FROM p_refreshed))::text,'UTF8')),'hex')
 WHERE id=a.id;
 RETURN jsonb_build_object('status','persisted');
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.persist_engine_refresh(uuid,uuid,text,text,timestamptz,timestamptz,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION shopee_engine_private.mark_engine_refresh_uncertain(p_account uuid,p_attempt uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE n bigint;
BEGIN
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE shopee_engine_private.refresh_attempts SET state='uncertain',resolved_at=clock_timestamp()
 WHERE id=p_attempt AND channel_account_id=p_account AND state='claimed';
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n=1;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.mark_engine_refresh_uncertain(uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
-- Guard cutover against unresolved token rotation, including stale claims.
-- This does not attest old routes unreachable: that remains a runtime gate.
CREATE FUNCTION shopee_engine_private.guard_refresh_drain() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.from_mode='transitioning' AND EXISTS(SELECT 1 FROM shopee_engine_private.refresh_attempts
 WHERE channel_account_id=NEW.channel_account_id AND state IN ('claimed','uncertain'))
 THEN RAISE EXCEPTION 'refresh not reconciled' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_refresh_drain() FROM PUBLIC,anon,authenticated,service_role;
-- Run after engine_transition_history (same account lock already obtained).
CREATE TRIGGER z_engine_refresh_drain BEFORE INSERT ON shopee_engine_private.transitions
 FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_refresh_drain();
-- The authenticated author needs only to begin, and no refresh ledger access
-- is granted here. Finalization remains intentionally unavailable.
