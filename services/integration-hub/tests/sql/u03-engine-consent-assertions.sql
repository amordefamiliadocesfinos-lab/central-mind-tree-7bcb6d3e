-- The previous synthetic refresh was successfully persisted after policy pause.
-- Explicit fixture-only lease drain. No actual seller authentication or token.
UPDATE public.shopee_cycle_state SET lease_id=NULL,lease_expires_at=NULL,candidate_order_sn=NULL,lease_policy_revision=NULL
 WHERE channel_account_id='d26c7a30-aa4a-4441-8012-600d70453689';
INSERT INTO public.shopee_oauth_states(state_hash,channel_account_id,environment,expires_at)
 VALUES(repeat('d',64),'d26c7a30-aa4a-4441-8012-600d70453689','live',clock_timestamp()+interval '10 minutes'),
 (repeat('e',64),'d26c7a30-aa4a-4441-8012-600d70453689','live',clock_timestamp()+interval '10 minutes');
SET LOCAL ROLE service_role;
DO $$ DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; x jsonb; receipt uuid; t timestamptz; p jsonb;
BEGIN
 x:=public.claim_shopee_engine_consent(repeat('d',64));
 IF x->>'status' IS DISTINCT FROM 'claimed' OR x->>'channel_account_id' IS DISTINCT FROM a::text THEN RAISE EXCEPTION 'consent claim refused: %',x; END IF;
 receipt:=(x->>'attempt_id')::uuid;
 IF public.claim_shopee_engine_consent(repeat('d',64))->>'status' IS DISTINCT FROM 'consent_state_refused'
 OR public.claim_shopee_engine_consent(repeat('e',64))->>'status' IS DISTINCT FROM 'consent_drain_required'
 THEN RAISE EXCEPTION 'duplicate or parallel consent admitted'; END IF;
 t:=clock_timestamp();
 p:=jsonb_build_object('channel_account_id',a,'shop_id',1357031949,'partner_id',2047685,
 'access_token_ciphertext','fixture-consent-access','refresh_token_ciphertext','fixture-consent-refresh',
 'access_token_expires_at',t+interval '4 hours','refresh_token_expires_at',t+interval '30 days',
 'last_authenticated_at',t,'last_refreshed_at',null,'authorization_expires_at',t+interval '1 day','shop_status','NORMAL');
 IF public.persist_shopee_engine_consent(a,receipt,jsonb_set(p,'{shop_id}','255964662'))->>'status' IS DISTINCT FROM 'consent_receipt_refused'
 THEN RAISE EXCEPTION 'wrong consent shop admitted'; END IF;
 IF public.persist_shopee_engine_consent(a,receipt,p)->>'status' IS DISTINCT FROM 'persisted'
 OR public.persist_shopee_engine_consent(a,receipt,p)->>'status' IS DISTINCT FROM 'consent_receipt_refused'
 THEN RAISE EXCEPTION 'consent persistence or replay failed'; END IF;
 SET CONSTRAINTS u03_oauth_receipt IMMEDIATE;
 IF EXISTS(SELECT 1 FROM public.shopee_oauth_connections WHERE channel_account_id=a AND last_refreshed_at IS NOT NULL)
 THEN RAISE EXCEPTION 'consent incorrectly recorded as refresh'; END IF;
END $$;
RESET ROLE;
\echo U03 consent receipt, replay, identity and encrypted persistence passed
