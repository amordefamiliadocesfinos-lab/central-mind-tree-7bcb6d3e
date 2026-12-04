-- U03.5 proof of the EXACT consolidated candidate. Existing P4 baseline
-- from CI, no real credentials, no application of hosted migrations.
\set ON_ERROR_STOP on
BEGIN;
\ir d11-intake-composition-fixture.sql
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users(id uuid PRIMARY KEY);
INSERT INTO auth.users VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc') ON CONFLICT DO NOTHING;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
-- Loaded only inside the rolled-back U03 fixture, after structural tests.
-- Reuse exact existing D11 capability and author role contract.

CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
INSERT INTO auth.users VALUES ('dddddddd-dddd-4ddd-8ddd-dddddddddddd'),('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
CREATE TABLE public.app_users(id uuid PRIMARY KEY,auth_user_id uuid,role text,is_active boolean);
INSERT INTO public.app_users SELECT id,id,'Administrador',id<>'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' FROM auth.users;
CREATE TABLE public.app_admin_capabilities(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),auth_user_id uuid NOT NULL REFERENCES auth.users(id),
 capability text NOT NULL CHECK(capability IN ('provision_users','nucleo_manage')),
 active boolean NOT NULL DEFAULT true,revoked_at timestamptz);
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_admin_capabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.digital_platforms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shopee_oauth_connections ENABLE ROW LEVEL SECURITY;
\ir d11-policy-authoring-candidate.sql
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','shopee_manage_cycle_policy'),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','provision_users'),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','shopee_manage_cycle_policy');

-- Synthetic fixtures only. Reuse the official claim/observation SQL, no mock
-- writer, no Shopee transport. All rolled back by authority prototype.


\ir ../../../../supabase/migrations/20261016220000_shopee_shipping_document_idempotency.sql
\ir ../../../../supabase/migrations/20261015233000_shopee_shipping_arrangement_idempotency.sql
\ir ../../../../supabase/migrations/20261111160000_f11_adao_shipping_claim_operational_state.sql
\ir ../../../../supabase/migrations/20261111180000_f11_adao_rejected_shipping_recovery.sql

\ir d11-policy-claim-candidate.sql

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

\ir ../../../../supabase/migrations/20261112180000_shopee_adao_f12_resumable_checkpoint.sql
\ir ../../../../supabase/migrations/20261112220000_shopee_adao_f12_ack_core_reconciliation.sql
\ir ../../../../supabase/migrations/20261112233000_shopee_adao_f12_staged_lease_recovery.sql
-- Genuine baseline identity contracts, synthetic tokens and policies.
INSERT INTO public.channel_accounts(id,name,platform_id,is_active) VALUES
 ('d26c7a30-aa4a-4441-8012-600d70453689','SHOPEE CELIVIO','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
 ('f81cb160-badf-4382-863e-b8fd78bdfe7a','SHOPEE PRISCILA','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
INSERT INTO public.shopee_oauth_connections(channel_account_id,shop_id,partner_id,environment,shop_status,authorization_expires_at,access_token_expires_at,refresh_token_expires_at,last_authenticated_at,last_refreshed_at,updated_at)
 SELECT id,shop,2047685,'live','NORMAL',clock_timestamp()+interval '1 day',clock_timestamp()+interval '3 hours',
 clock_timestamp()+interval '20 days',clock_timestamp()-interval '2 hours',clock_timestamp()-interval '1 hour',clock_timestamp()-interval '1 hour'
 FROM (VALUES ('b4027369-5abf-4ac1-ab24-862334fae892'::uuid,1156446003),('8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid,531736366),('d26c7a30-aa4a-4441-8012-600d70453689'::uuid,1357031949),('f81cb160-badf-4382-863e-b8fd78bdfe7a'::uuid,255964662))v(id,shop);
INSERT INTO public.shopee_cycle_policy_revisions(channel_account_id,revision,environment,shop_id,partner_id,history_cutoff,enabled,paused,capabilities,authorized_by,authorized_at,expires_at,evidence_ref)
 SELECT channel_account_id,1,'live',shop_id,partner_id,floor(extract(epoch FROM clock_timestamp()))::bigint-3600,true,false,
 '{"discover":true,"intake":true,"ship":false,"label":false,"refresh":false}','cccccccc-cccc-4ccc-8ccc-cccccccccccc',clock_timestamp(),clock_timestamp()+interval '1 day','fixture/baseline'
 FROM public.shopee_oauth_connections WHERE channel_account_id IN ('d26c7a30-aa4a-4441-8012-600d70453689','f81cb160-badf-4382-863e-b8fd78bdfe7a');
INSERT INTO public.shopee_cycle_state(channel_account_id,time_from,time_to)
 SELECT id,floor(extract(epoch FROM clock_timestamp()))::bigint-3600,floor(extract(epoch FROM clock_timestamp()))::bigint-30
 FROM public.channel_accounts WHERE id IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','d26c7a30-aa4a-4441-8012-600d70453689','f81cb160-badf-4382-863e-b8fd78bdfe7a');
-- Apply the actual proposal inside this disposable transaction.
\ir ../../../../supabase/proposals/U03_SHOPEE_ENGINE_UNIVERSAL_UNAPPLIED.sql
-- Prove F12 legacy acquisition and drain via exact official ACK. No staged
-- orders here: an empty completed page is reconciled by the original ACK.
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
SET LOCAL ROLE service_role;
DO $$ DECLARE a uuid:='b4027369-5abf-4ac1-ab24-862334fae892'; x jsonb; BEGIN
 x:=public.acquire_shopee_adao_f12_discovery(a);
 IF x->>'status' IS DISTINCT FROM 'acquired' THEN RAISE EXCEPTION 'F12 compatibility failed: %',x; END IF;
 IF public.stage_shopee_adao_f12_discovery(a,(x->>'lease_id')::uuid,(x->>'generation')::bigint,NULL,'[[]]',true)->>'status' IS DISTINCT FROM 'staged'
 THEN RAISE EXCEPTION 'F12 stage failed'; END IF;
 IF public.ack_shopee_adao_f12_discovery(a,(x->>'lease_id')::uuid,(x->>'generation')::bigint)->>'status' IS DISTINCT FROM 'acknowledged'
 THEN RAISE EXCEPTION 'F12 canonical ACK failed'; END IF;
END $$;
RESET ROLE;
-- Two controlled, synthetic migrations through the authenticated author.
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ DECLARE a uuid; x jsonb; q uuid; cut bigint; BEGIN
 FOREACH a IN ARRAY ARRAY['8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid,'b4027369-5abf-4ac1-ab24-862334fae892'::uuid] LOOP
  SET LOCAL ROLE authenticated;
  x:=public.begin_shopee_engine_transition(a,0,gen_random_uuid(),'fixture/migration');
  IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'begin failed: %',x; END IF;
  cut:=floor(extract(epoch FROM clock_timestamp()))::bigint-120;
  x:=public.append_shopee_cycle_policy_revision(a,0,gen_random_uuid(),'configure',jsonb_build_object(
  'capabilities',jsonb_build_object('discover',true,'intake',true,'ship',false,'label',false,'refresh',false),
  'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',cut,'expires_at',clock_timestamp()+interval '1 day',
  'fiscal_mode','cpf_no_invoice_step','shipping_mode','simple_dropoff','shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL'),'fixture/policy');
  IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'policy failed: %',x; END IF;
  RESET ROLE;
  -- Proof issuer is synthetic owner only. No production receipt created.
  INSERT INTO shopee_engine_private.cutover_receipts(channel_account_id,generation,policy_revision,history_cutoff,runtime_digest,evidence_ref,verified_at,expires_at)
   VALUES(a,1,1,cut,repeat('a',64),'fixture/drained',clock_timestamp(),clock_timestamp()+interval '5 minutes') RETURNING id INTO q;
  SET LOCAL ROLE authenticated;
  x:=public.finish_shopee_engine_transition(a,1,gen_random_uuid(),q,'fixture/final');
  IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'finish failed: %',x; END IF;
  RESET ROLE;
 END LOOP;
END $$;
-- Four account selector fairness and independence, same scheduler contract.
UPDATE public.shopee_cycle_state SET updated_at=clock_timestamp()-interval '1 hour'
 WHERE channel_account_id IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892','d26c7a30-aa4a-4441-8012-600d70453689','f81cb160-badf-4382-863e-b8fd78bdfe7a');
SET LOCAL ROLE service_role;
DO $$ DECLARE seen uuid[]:='{}'; a uuid; x jsonb; l uuid; rev integer; i integer; BEGIN
 FOR i IN 1..4 LOOP
  x:=public.select_shopee_engine_account(); a:=(x->>'account_id')::uuid;
  IF a IS NULL OR a=ANY(seen) THEN RAISE EXCEPTION 'four-account fairness failed: %',x; END IF;
  seen:=array_append(seen,a);
  x:=public.acquire_shopee_engine_preflight(a); l:=(x->>'lease_id')::uuid; rev:=(x->>'policy_revision')::integer;
  IF x->>'status' IS DISTINCT FROM 'acquired' OR public.read_shopee_engine_lease(a,l,rev)->>'account_id' IS DISTINCT FROM a::text
  THEN RAISE EXCEPTION 'universal lease failed: %',x; END IF;
  IF public.acquire_shopee_engine_preflight(a)->>'status' IS DISTINCT FROM 'busy'
  THEN RAISE EXCEPTION 'duplicate lease acquired'; END IF;
  IF public.finish_shopee_d11_preflight(a,l,rev,NULL,'d11_preflight_no_candidate')->>'status' IS DISTINCT FROM 'finished'
  THEN RAISE EXCEPTION 'universal release failed'; END IF;
 END LOOP;
 IF cardinality(seen)<>4 THEN RAISE EXCEPTION 'four accounts not processed'; END IF;
 IF public.acquire_shopee_adao_f12_discovery('b4027369-5abf-4ac1-ab24-862334fae892')->>'status' IS DISTINCT FROM 'engine_scope_refused'
 OR public.resume_shopee_adao_f12_staged('b4027369-5abf-4ac1-ab24-862334fae892')->>'status' IS DISTINCT FROM 'engine_scope_refused'
 THEN RAISE EXCEPTION 'legacy F12 bypass'; END IF;
END $$;
RESET ROLE;
-- G6.5.4B: exact committed Push and U03/D11 contracts, disposable owner only.
\ir ../../../../drizzle/migrations/0009_e2_7_shopee_push_persistence.sql
\ir ../../../../drizzle/migrations/0015_e2_8_g35_shopee_push_core_runtime_monitor.sql
\ir ../../../../supabase/proposals/G6_5_4_SHOPEE_PUSH_DIRECTED_READ_UNAPPLIED.sql
INSERT INTO shopee_push_private.accept_scope VALUES
 ('d26c7a30-aa4a-4441-8012-600d70453689',1357031949),
 ('f81cb160-badf-4382-863e-b8fd78bdfe7a',255964662);
DO $
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; other uuid:='f81cb160-badf-4382-863e-b8fd78bdfe7a';
 k text:=repeat('a',64); j text:=repeat('b',64); z text:=repeat('c',64);
 x jsonb; l uuid; l2 uuid; r integer; g integer; t bigint:=floor(extract(epoch FROM clock_timestamp()))::bigint-1;
 before_state jsonb; before_orders bigint; before_raw bigint;
BEGIN
 -- Synthetic observations only. No production account, credentials or API traffic.
 PERFORM shopee_push_private.accept_order_status(k,2047685,1357031949,'FIXTURE653A','PROCESSED',t,t);
 PERFORM shopee_push_private.accept_order_status(j,2047685,1357031949,'FIXTURE653B','PROCESSED',t,t);
 PERFORM shopee_push_private.accept_order_status(z,2047685,255964662,'FIXTURE653C','PROCESSED',t,t);
 UPDATE shopee_push_private.outbox SET dispatch_state='dispatched',dispatched_at=clock_timestamp() WHERE event_key IN(k,j,z);
 IF shopee_push_private.read_versioned_pilot_event(z) IS NOT NULL THEN RAISE EXCEPTION 'nonpilot accepted'; END IF;
 IF shopee_push_private.read_versioned_pilot_event(k)->>'updateTime' IS DISTINCT FROM t::text THEN RAISE EXCEPTION 'version projection missing'; END IF;
 g:=(public.read_shopee_engine_scope(a)->>'generation')::integer;
 IF shopee_push_private.reserve_directed_read(k,gen_random_uuid(),1,g) IS NOT NULL THEN RAISE EXCEPTION 'unissued lease accepted'; END IF;
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'acquired' THEN RAISE EXCEPTION 'canonical acquire failed: %',x; END IF;
 l:=(x->>'lease_id')::uuid;r:=(x->>'policy_revision')::integer;
 SELECT to_jsonb(v) INTO before_state FROM public.shopee_cycle_state v WHERE channel_account_id=a;
 SELECT count(*) INTO before_orders FROM public.orders;
 SELECT count(*) INTO before_raw FROM public.marketplace_raw_snapshots;
 IF shopee_push_private.reserve_directed_read(k,l,r,g+1) IS NOT NULL OR shopee_push_private.reserve_directed_read(k,l,r+1,g) IS NOT NULL THEN RAISE EXCEPTION 'stale scope accepted'; END IF;
 IF shopee_push_private.reserve_directed_read(k,l,r,g) IS NULL THEN RAISE EXCEPTION 'canonical scope refused'; END IF;
 IF shopee_push_private.reserve_directed_read(k,l,r,g) IS NOT NULL OR shopee_push_private.reserve_directed_read(j,l,r,g) IS NOT NULL THEN RAISE EXCEPTION 'duplicate event or lease accepted'; END IF;
 IF NOT shopee_push_private.finish_directed_read(k,l,r,g,'detail_exact_version') THEN RAISE EXCEPTION 'canonical receipt refused'; END IF;
 IF shopee_push_private.finish_directed_read(k,l,r,g,'detail_exact_version') THEN RAISE EXCEPTION 'duplicate finish accepted'; END IF;
 IF before_state IS DISTINCT FROM (SELECT to_jsonb(v) FROM public.shopee_cycle_state v WHERE channel_account_id=a)
 OR before_orders<>(SELECT count(*) FROM public.orders) OR before_raw<>(SELECT count(*) FROM public.marketplace_raw_snapshots)
 THEN RAISE EXCEPTION 'directed read changed business or discovery state'; END IF;
 SET LOCAL ROLE service_role;
 x:=public.finish_shopee_d11_preflight(a,l,r,NULL,'d11_preflight_no_candidate');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'canonical release failed: %',x; END IF;
 IF shopee_push_private.directed_read_scope(k,l,r,g) IS NOT NULL THEN RAISE EXCEPTION 'released lease accepted'; END IF;
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'acquired' THEN RAISE EXCEPTION 'second acquire failed: %',x; END IF;
 l2:=(x->>'lease_id')::uuid;
 IF shopee_push_private.reserve_directed_read(k,l2,r,g) IS NOT NULL THEN RAISE EXCEPTION 'completed event replayed'; END IF;
 IF shopee_push_private.reserve_directed_read(j,l2,r,g) IS NULL THEN RAISE EXCEPTION 'second event refused'; END IF;
 -- Official authenticated policy pause, no synthetic policy mutation.
 SET LOCAL ROLE authenticated;
 x:=public.append_shopee_cycle_policy_revision(a,r,gen_random_uuid(),'pause',NULL,'fixture/g654-pause');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'canonical pause failed: %',x; END IF;
 IF shopee_push_private.directed_read_scope(j,l2,r,g) IS NOT NULL OR shopee_push_private.finish_directed_read(j,l2,r,g,'detail_exact_version')
 THEN RAISE EXCEPTION 'paused policy admitted old work'; END IF;
 IF (SELECT count(*) FROM shopee_push_private.directed_read_attempt)<>2 OR
 (SELECT count(*) FROM shopee_push_private.directed_read_attempt WHERE finished_at IS NULL)<>1 THEN RAISE EXCEPTION 'uncertain reservation lost'; END IF;
 IF has_function_privilege('service_role','shopee_push_private.reserve_directed_read(text,uuid,integer,integer)','EXECUTE')
 OR has_function_privilege('authenticated','shopee_push_private.read_versioned_pilot_event(text)','EXECUTE')
 OR has_table_privilege('anon','shopee_push_private.directed_read_attempt','SELECT') THEN RAISE EXCEPTION 'unexpected runtime grant'; END IF;
END $;
\echo G654_CANONICAL_AUTHORITY_PASS
ROLLBACK;
\echo U03.5 exact consolidated proposal and four-account scheduler proof passed
