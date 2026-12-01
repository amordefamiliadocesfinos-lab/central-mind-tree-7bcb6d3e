-- Synthetic fixtures only. Reuse the official claim/observation SQL, no mock
-- writer, no Shopee transport. All rolled back by authority prototype.
ALTER TABLE public.orders ADD COLUMN status text, ADD COLUMN operational_status text;
\ir d11-observation-raw-fixture.sql
\ir ../../../../supabase/migrations/20261016220000_shopee_shipping_document_idempotency.sql
\ir ../../../../supabase/migrations/20261015233000_shopee_shipping_arrangement_idempotency.sql
\ir ../../../../supabase/migrations/20261111160000_f11_adao_shipping_claim_operational_state.sql
\ir ../../../../supabase/migrations/20261111180000_f11_adao_rejected_shipping_recovery.sql
\ir d11-observation-candidate.sql
\ir d11-policy-claim-candidate.sql
\ir d11-observation-fixture-helper.sql
ALTER TABLE public.shopee_oauth_connections ADD COLUMN id uuid DEFAULT gen_random_uuid() NOT NULL,
 ADD COLUMN access_token_ciphertext text, ADD COLUMN refresh_token_ciphertext text,
 ADD COLUMN access_token_expires_at timestamptz, ADD COLUMN refresh_token_expires_at timestamptz,
 ADD COLUMN last_refreshed_at timestamptz, ADD COLUMN updated_at timestamptz,
 ADD COLUMN last_authenticated_at timestamptz, ADD COLUMN shop_name text, ADD COLUMN region text,
 ADD COLUMN main_account_id bigint, ADD COLUMN merchant_id bigint;
CREATE TABLE public.shopee_oauth_states(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),state_hash text UNIQUE NOT NULL,
 channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),environment text NOT NULL,
 expires_at timestamptz NOT NULL,used_at timestamptz);
ALTER TABLE public.shopee_oauth_states ENABLE ROW LEVEL SECURITY;
\ir u03-engine-effects-candidate.sql
\ir u03-engine-direct-guards-candidate.sql
\ir u03-engine-rpc-candidate.sql
\ir u03-engine-consent-candidate.sql
DO $$ BEGIN
 IF has_table_privilege('service_role','shopee_engine_private.refresh_attempts','INSERT')
 OR has_table_privilege('service_role','shopee_engine_private.refresh_attempts','UPDATE')
 OR has_function_privilege('authenticated','public.claim_shopee_engine_refresh(uuid,uuid,integer,bigint,bigint,integer,timestamptz)','EXECUTE')
 OR has_function_privilege('anon','public.read_shopee_engine_lease(uuid,uuid,integer)','EXECUTE')
 OR pg_has_role('service_role','u03_refresh_executor','MEMBER')
 THEN RAISE EXCEPTION 'RPC privilege boundary failed'; END IF;
END $$;
UPDATE public.shopee_cycle_policy_revisions SET
 capabilities='{"discover":true,"intake":true,"ship":true,"label":true,"refresh":true}'::jsonb,
 fiscal_mode='cpf_no_invoice_step',shipping_mode='simple_dropoff',shipping_evidence_ref='fixture/logistics',
 document_type='NORMAL_AIR_WAYBILL',max_actions_per_cycle=2
 WHERE channel_account_id='d26c7a30-aa4a-4441-8012-600d70453689';
INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn)
 VALUES ('d26c7a30-aa4a-4441-8012-600d70453689','U03SYNTHETIC1');
INSERT INTO public.orders(id,channel_account_id,order_number,channel,sale_origin,deleted_at,status,operational_status)
 VALUES ('99999999-9999-4999-8999-999999999999','d26c7a30-aa4a-4441-8012-600d70453689','U03SYNTHETIC1','shopee','shopee_open_platform',null,'pendente','todo');
UPDATE public.shopee_cycle_state SET candidate_order_sn='U03SYNTHETIC1'
 WHERE channel_account_id='d26c7a30-aa4a-4441-8012-600d70453689';
INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload,payload_hash,observed_at)
 VALUES ('d26c7a30-aa4a-4441-8012-600d70453689','shopee_open_platform','live','order','/api/v2/order/get_order_detail','U03SYNTHETIC1',
 jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object(
 'order_sn','U03SYNTHETIC1','create_time',floor(extract(epoch FROM clock_timestamp()))::bigint-60,
 'order_status','READY_TO_SHIP','split_up',false,'package_list',jsonb_build_array(jsonb_build_object('package_number','PKG1','logistics_status','LOGISTICS_READY')))))),
 repeat('a',64),clock_timestamp());
DO $$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; l uuid; obs uuid; x jsonb; attempt uuid;
BEGIN
 SELECT lease_id INTO l FROM public.shopee_cycle_state WHERE channel_account_id=a;
 obs:=public.d11_fixture_observe(a,'fixture_u03_ship');
 SET LOCAL ROLE service_role;
 IF public.read_shopee_engine_lease(a,l,1)->>'generation' IS DISTINCT FROM '0'
 OR public.read_shopee_engine_lease(a,l,2) IS NOT NULL
 THEN RAISE EXCEPTION 'RPC scope read failed'; END IF;
 IF public.claim_shopee_engine_effect(a,l,1,1357031949,2047685,1,'ship','U03SYNTHETIC1','PKG1',repeat('a',64),obs)->>'status' IS DISTINCT FROM 'engine_scope_refused'
 THEN RAISE EXCEPTION 'stale engine claim admitted'; END IF;
 IF public.claim_shopee_engine_effect(a,l,1,255964662,2047685,0,'ship','U03SYNTHETIC1','PKG1',repeat('a',64),obs)->>'status' IS DISTINCT FROM 'engine_scope_refused'
 THEN RAISE EXCEPTION 'wrong shop claim admitted'; END IF;
 x:=public.claim_shopee_engine_effect(a,l,1,1357031949,2047685,0,'ship','U03SYNTHETIC1','PKG1',repeat('a',64),obs);
 IF x->>'status' IS DISTINCT FROM 'claimed' OR x->>'fresh' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'canonical shipment claim failed: %',x; END IF;
 attempt:=(x->>'attempt_id')::uuid;
 IF public.claim_shopee_engine_effect(a,l,1,1357031949,2047685,0,'ship','U03SYNTHETIC1','PKG1',repeat('a',64),obs)->>'status' IS DISTINCT FROM 'already_claimed'
 THEN RAISE EXCEPTION 'shipment replay failed'; END IF;
 IF public.resolve_shopee_d11_effect(a,l,1,obs,'ship',attempt,repeat('a',64),'uncertain')->>'state' IS DISTINCT FROM 'uncertain'
 THEN RAISE EXCEPTION 'resolution of existing attempt failed'; END IF;
 SET CONSTRAINTS u03_ship_binding IMMEDIATE;
 SET CONSTRAINTS u03_ship_binding DEFERRED;
 RESET ROLE;
END $$;
INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload,payload_hash,observed_at)
 SELECT channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,
 jsonb_set(jsonb_set(payload,'{response,order_list,0,order_status}','"PROCESSED"'),'{response,order_list,0,package_list,0,logistics_status}','"LOGISTICS_REQUEST_CREATED"'),
 repeat('b',64),clock_timestamp() FROM public.marketplace_raw_snapshots WHERE payload_hash=repeat('a',64);
DO $$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; l uuid; obs uuid; x jsonb;
BEGIN
 SELECT lease_id INTO l FROM public.shopee_cycle_state WHERE channel_account_id=a;
 obs:=public.d11_fixture_observe(a,'fixture_u03_label');
 SET LOCAL ROLE service_role;
 x:=public.claim_shopee_engine_effect(a,l,1,1357031949,2047685,0,'label','U03SYNTHETIC1','PKG1',repeat('b',64),obs);
 IF x->>'status' IS DISTINCT FROM 'claimed' OR x->>'fresh' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'canonical document claim failed: %',x; END IF;
 IF public.claim_shopee_engine_effect(a,l,1,1357031949,2047685,0,'label','U03SYNTHETIC1','PKG1',repeat('b',64),obs)->>'status' IS DISTINCT FROM 'already_claimed'
 OR (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=a)<>1
 OR (SELECT count(*) FROM public.shopee_shipping_document_attempts WHERE channel_account_id=a)<>1
 THEN RAISE EXCEPTION 'duplicate effect'; END IF;
 SET CONSTRAINTS u03_label_binding IMMEDIATE;
 SET CONSTRAINTS u03_label_binding DEFERRED;
 RESET ROLE;
END $$;
-- Force the deferred ledger proof before the fixture pauses its policy.
SET CONSTRAINTS u03_ship_binding,u03_label_binding IMMEDIATE;
SET CONSTRAINTS u03_ship_binding,u03_label_binding DEFERRED;
INSERT INTO public.orders(id,channel_account_id,order_number,channel,sale_origin,deleted_at,status,operational_status)
 VALUES ('88888888-8888-4888-8888-888888888888','d26c7a30-aa4a-4441-8012-600d70453689','U03DIRECT001','shopee','shopee_open_platform',null,'pendente','todo');
DO $$ DECLARE x jsonb; BEGIN
 BEGIN
 x:=public.claim_shopee_shipping_document('d26c7a30-aa4a-4441-8012-600d70453689',1357031949,'U03DIRECT001','PKG1','NORMAL_AIR_WAYBILL',repeat('c',64));
 IF x->>'status' IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'direct claim fixture refused unexpectedly: %',x; END IF;
 SET CONSTRAINTS u03_label_binding IMMEDIATE;
 RAISE EXCEPTION 'unbound direct label accepted';
 EXCEPTION WHEN check_violation THEN
 IF SQLERRM<>'direct unbound D11 claim' THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts WHERE order_sn='U03DIRECT001')
 THEN RAISE EXCEPTION 'direct claim not rolled back'; END IF;
END $$;
UPDATE public.shopee_oauth_connections SET access_token_ciphertext='fixture-old-access',refresh_token_ciphertext='fixture-old-refresh',
 access_token_expires_at=clock_timestamp()-interval '1 minute',refresh_token_expires_at=clock_timestamp()+interval '1 day',
 last_refreshed_at=clock_timestamp()-interval '4 hours',updated_at=clock_timestamp()-interval '4 hours'
 WHERE channel_account_id='d26c7a30-aa4a-4441-8012-600d70453689';
\ir u03-engine-oauth-guard-candidate.sql
DO $$ BEGIN
 BEGIN
 UPDATE public.shopee_oauth_connections SET access_token_ciphertext='fixture-blind' WHERE channel_account_id='d26c7a30-aa4a-4441-8012-600d70453689';
 SET CONSTRAINTS u03_oauth_receipt IMMEDIATE;
 RAISE EXCEPTION 'blind refresh accepted';
 EXCEPTION WHEN check_violation THEN
 IF SQLERRM<>'direct refresh without matching receipt' THEN RAISE; END IF;
 END;
END $$;
DO $$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; l uuid; b timestamptz; t timestamptz; x jsonb; attempt uuid;
BEGIN
 SELECT lease_id INTO l FROM public.shopee_cycle_state WHERE channel_account_id=a;
 SELECT last_refreshed_at INTO b FROM public.shopee_oauth_connections WHERE channel_account_id=a;
 SET LOCAL ROLE service_role;
 IF public.claim_shopee_engine_refresh(a,l,1,1357031949,2047685,1,b)->>'status' IS DISTINCT FROM 'engine_scope_refused'
 OR public.claim_shopee_engine_refresh(a,l,1,1357031949,2047685,0,b-interval '1 second')->>'status' IS DISTINCT FROM 'engine_connection_refused'
 THEN RAISE EXCEPTION 'stale refresh admitted'; END IF;
 x:=public.claim_shopee_engine_refresh(a,l,1,1357031949,2047685,0,b);
 IF x->>'status' IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'refresh claim failed: %',x; END IF;
 attempt:=(x->>'attempt_id')::uuid;
 IF public.claim_shopee_engine_refresh(a,l,1,1357031949,2047685,0,b)->>'status' IS DISTINCT FROM 'refresh_requires_reconciliation'
 THEN RAISE EXCEPTION 'duplicate refresh admitted'; END IF;
 RESET ROLE;
 -- Simulate pause and lease expiry AFTER POST (no transport). Persistence
 -- must be allowed only on matching receipt, never a second external action.
 INSERT INTO public.shopee_cycle_policy_revisions(channel_account_id,revision,environment,shop_id,partner_id,history_cutoff)
 VALUES(a,2,'live',1357031949,2047685,1);
 UPDATE public.shopee_cycle_state SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE channel_account_id=a;
 t:=clock_timestamp();
 SET LOCAL ROLE service_role;
 IF public.persist_shopee_engine_refresh('f81cb160-badf-4382-863e-b8fd78bdfe7a',attempt,'fixture-access','fixture-refresh',t+interval '4 hours',t+interval '30 days',t)->>'status' IS DISTINCT FROM 'refresh_receipt_refused'
 THEN RAISE EXCEPTION 'cross-account persistence accepted'; END IF;
 IF public.persist_shopee_engine_refresh(a,attempt,'fixture-access','fixture-refresh',t+interval '4 hours',t+interval '30 days',t)->>'status' IS DISTINCT FROM 'persisted'
 THEN RAISE EXCEPTION 'post-pause persistence failed'; END IF;
 IF public.persist_shopee_engine_refresh(a,attempt,'fixture-different','fixture-different',t+interval '4 hours',t+interval '30 days',t)->>'status' IS DISTINCT FROM 'refresh_receipt_refused'
 OR (SELECT access_token_ciphertext FROM public.shopee_oauth_connections WHERE channel_account_id=a) IS DISTINCT FROM 'fixture-access'
 THEN RAISE EXCEPTION 'repeat persistence overwrote tokens'; END IF;
 SET CONSTRAINTS u03_oauth_receipt IMMEDIATE;
 RESET ROLE;
END $$;
SET CONSTRAINTS u03_oauth_receipt IMMEDIATE;
SET CONSTRAINTS u03_oauth_receipt DEFERRED;
\ir u03-engine-consent-assertions.sql
\echo U03.2 canonical ship/label claim and OAuth receipt assertions passed
