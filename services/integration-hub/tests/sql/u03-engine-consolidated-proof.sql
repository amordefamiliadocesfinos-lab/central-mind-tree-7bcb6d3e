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
\ir ../../../../drizzle/migrations/0022_sho_u04_u05_simplify_cutover.sql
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
DO $$ DECLARE a uuid; x jsonb; cut bigint; BEGIN
 FOREACH a IN ARRAY ARRAY['8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid,'b4027369-5abf-4ac1-ab24-862334fae892'::uuid] LOOP
  SET LOCAL ROLE authenticated;
  x:=public.begin_shopee_engine_transition(a,0,gen_random_uuid(),'fixture/migration');
  IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'begin failed: %',x; END IF;
  cut:=floor(extract(epoch FROM clock_timestamp()))::bigint-120;
  x:=public.append_shopee_cycle_policy_revision(a,0,gen_random_uuid(),'configure',jsonb_build_object(
  'capabilities',jsonb_build_object('discover',true,'intake',true,'ship',false,'label',false,'refresh',false),
  'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',cut,'expires_at',clock_timestamp()+interval '1 day',
  'fiscal_mode',CASE WHEN a='8a8ad166-0317-4597-8be6-e43fb46b4d1b' THEN 'pj_shopee_issuer' ELSE 'cpf_no_invoice_step' END,'shipping_mode','simple_dropoff','shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL'),'fixture/policy');
  IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'policy failed: %',x; END IF;
  x:=public.finish_shopee_engine_transition(a,1,gen_random_uuid(),NULL,'fixture/final');
  IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'finish failed: %',x; END IF;
  RESET ROLE;
 END LOOP;
END $$;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM shopee_engine_private.cutover_receipts) THEN RAISE EXCEPTION 'unexpected cutover receipt'; END IF; END $$;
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
-- U06: apply the actual incremental SQL after the old cutover proof.
\ir ../../../../drizzle/migrations/0024_sho_u06_permanent_cycle_policy.sql
-- Only disposable historical fixtures: make all old policy deadlines elapsed.
UPDATE public.shopee_cycle_policy_revisions SET authorized_at=clock_timestamp()-interval '60 days',expires_at=clock_timestamp()-interval '30 days';
SET LOCAL ROLE service_role;
DO $$ DECLARE a uuid; x jsonb; l uuid; seen uuid[]:='{}'; i integer; BEGIN
 FOR i IN 1..4 LOOP
  x:=public.select_shopee_engine_account(); a:=(x->>'account_id')::uuid;
  IF a IS NULL OR a=ANY(seen) THEN RAISE EXCEPTION 'permanent fairness failed %',x; END IF;
  seen:=array_append(seen,a);
  x:=public.acquire_shopee_engine_preflight(a); l:=(x->>'lease_id')::uuid;
  IF x->>'status' IS DISTINCT FROM 'acquired' OR (x->>'expires_at')::timestamptz>clock_timestamp()+interval '5 minutes' THEN RAISE EXCEPTION 'permanent lease invalid %',x; END IF;
  IF public.finish_shopee_d11_preflight(a,l,1,NULL,'d11_preflight_no_candidate')->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'release failed'; END IF;
 END LOOP;
END $$;
RESET ROLE;
-- R1.09: exercise exact incremental migration inside disposable transaction.
\ir ../../../../drizzle/migrations/0034_sho_f12_r109_terminal_discovery.sql
DO $$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; b uuid:='f81cb160-badf-4382-863e-b8fd78bdfe7a';
 l uuid; x jsonb; w text; t bigint; h jsonb:='{}'; sn text; st text; ph text; n bigint;
BEGIN
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state) VALUES
 (a,'R109SHIPPED','pending'),(a,'R109DELIVERED','pending'),(a,'R109COMPLETED','pending'),
 (a,'R109READY','pending'),(a,'R109BLOCKED','blocked'),(b,'R109SHIPPED','pending');
 x:=public.acquire_shopee_engine_preflight(a);
 ASSERT x->>'status'='acquired',x::text;
 l:=(x->>'lease_id')::uuid;
 SELECT 'update_time:'||time_from||'-'||time_to||':cursor:'||coalesce(cursor,'root') INTO w
 FROM public.shopee_cycle_state WHERE channel_account_id=a;
 SELECT (public.admit_shopee_cycle_policy(a,'discover')->>'history_cutoff')::bigint+1 INTO t;
 SELECT count(*) INTO n FROM public.orders;
 INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
 VALUES(a,'shopee_open_platform','live','order_list','/api/v2/order/get_order_list',w,repeat('a',64),clock_timestamp(),
 '{"response":{"more":false,"order_list":[{"order_sn":"R109SHIPPED"},{"order_sn":"R109DELIVERED"},{"order_sn":"R109COMPLETED"},{"order_sn":"R109READY"},{"order_sn":"R109BLOCKED"}]}}');
 FOR sn,st,ph IN SELECT * FROM (VALUES
 ('R109SHIPPED','SHIPPED',repeat('b',64)),('R109DELIVERED','TO_CONFIRM_RECEIVE',repeat('c',64)),
 ('R109COMPLETED','COMPLETED',repeat('d',64)),('R109READY','READY_TO_SHIP',repeat('e',64)),
 ('R109BLOCKED','SHIPPED',repeat('f',64))) v LOOP
 INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
 VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,clock_timestamp(),
 jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object('order_sn',sn,'order_status',st,'create_time',t)))));
 h:=h||jsonb_build_object(sn,ph);
 END LOOP;
 ASSERT public.finish_shopee_d11_discovery(a,l,1,repeat('a',64),h-'R109SHIPPED')->>'status'='discovery_detail_refused';
 ASSERT (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn='R109SHIPPED')='pending';
 x:=public.finish_shopee_d11_discovery(a,l,1,repeat('a',64),h);
 ASSERT x->>'status'='finished',x::text;
 ASSERT (SELECT count(*) FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn IN ('R109SHIPPED','R109DELIVERED','R109COMPLETED') AND state='complete' AND last_code='external_order_terminal')=3;
 ASSERT (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn='R109READY')='pending';
 ASSERT (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn='R109BLOCKED')='blocked';
 ASSERT (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=b AND order_sn='R109SHIPPED')='pending';
 ASSERT (SELECT count(*) FROM public.orders)=n;
 ASSERT public.finish_shopee_d11_discovery(a,l,1,repeat('a',64),h)->>'status' IS DISTINCT FROM 'finished';
END $$;
\echo SHO_F12_R109_TERMINAL_DISCOVERY_PASS

-- R1.11 actual function-only migration in a disposable savepoint.
SAVEPOINT r111;
\ir ../../../../drizzle/migrations/0061_sho_f12_r111_terminal_candidate.sql
DO $r111$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; b uuid:='f81cb160-badf-4382-863e-b8fd78bdfe7a';
 l uuid; x jsonb; sn text; st text; ph text; payload jsonb; t timestamptz; cut bigint; shop bigint; n bigint;
BEGIN
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 SELECT (p->>'history_cutoff')::bigint,(p->>'shop_id')::bigint INTO cut,shop FROM (SELECT public.admit_shopee_cycle_policy(a,'intake') p) v;
 SELECT count(*) INTO n FROM public.orders;
 FOR sn,st,ph IN SELECT * FROM (VALUES
 ('R111SHIPPED','SHIPPED',repeat('1',64)),('R111CONFIRM','TO_CONFIRM_RECEIVE',repeat('2',64)),
 ('R111COMPLETE','COMPLETED',repeat('3',64)),('R111CANCELLED','CANCELLED',repeat('4',64))) v LOOP
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state) VALUES(a,sn,'pending'),(b,sn,'pending');
 x:=public.acquire_shopee_engine_preflight(a);
 ASSERT x->>'status'='acquired' AND x->>'candidate_order_sn'=sn,x::text;
 l:=(x->>'lease_id')::uuid;
 t:=clock_timestamp();
 payload:=jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object('order_sn',sn,'order_status',st,'create_time',cut+1))));
 INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
 VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,t,payload);
 ASSERT public.record_shopee_cycle_observation(a,l,1,shop,sn,ph,payload,'old_'||sn,t-interval '1 hour',t)->>'status'='observation_time_refused';
 ASSERT (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=sn)='pending';
 x:=public.record_shopee_cycle_observation(a,l,1,shop,sn,ph,payload,'fresh_'||sn,t,clock_timestamp());
 ASSERT x->>'status'='terminal_closed',x::text;
 ASSERT (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=sn)='complete';
 ASSERT (SELECT last_code FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=sn)='external_order_terminal';
 ASSERT (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=b AND order_sn=sn)='pending';
 ASSERT (SELECT lease_id FROM public.shopee_cycle_state WHERE channel_account_id=a) IS NULL;
 ASSERT public.read_shopee_cycle_observation(a,l,1,'intake') IS NULL;
 ASSERT public.record_shopee_cycle_observation(a,l,1,shop,sn,ph,payload,'fresh_'||sn,t,clock_timestamp())->>'status'<>'terminal_closed';
 END LOOP;
 ASSERT (SELECT count(*) FROM public.orders)=n;
END $r111$;
ROLLBACK TO SAVEPOINT r111;
\echo SHO_F12_R111_TERMINAL_CANDIDATE_PASS

-- R1.13: exact migration; synthetic 24-minute steady demand, no production writes.
SAVEPOINT r113;
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
DO $r113$
DECLARE ids uuid[]:=ARRAY['b4027369-5abf-4ac1-ab24-862334fae892','8a8ad166-0317-4597-8be6-e43fb46b4d1b','d26c7a30-aa4a-4441-8012-600d70453689','f81cb160-badf-4382-863e-b8fd78bdfe7a']::uuid[];
 base timestamptz:=clock_timestamp()-interval '1 hour'; a uuid; x jsonb; i integer; k integer;
 cnt integer[]:=ARRAY[0,0,0,0]; last_seen integer[]:=ARRAY[-4,-3,-2,-1]; turn boolean;
BEGIN
 IF NOT has_function_privilege('service_role','public.select_shopee_engine_account()','EXECUTE')
 OR has_function_privilege('anon','public.select_shopee_engine_account()','EXECUTE')
 OR has_function_privilege('authenticated','public.select_shopee_engine_account()','EXECUTE') THEN
  RAISE EXCEPTION 'selector ACL changed'; END IF;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE state='pending' AND channel_account_id=ANY(ids);
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state) VALUES
 (ids[1],'R113BLOCKED','blocked'),(ids[2],'R113PENDING1','pending'),(ids[4],'R113PENDING2','pending');
 FOR i IN 1..4 LOOP
  UPDATE public.shopee_cycle_state SET updated_at=base+last_seen[i]*interval '1 minute',
   d11_next_discovery=(i%2=0) WHERE channel_account_id=ids[i];
 END LOOP;
 FOR i IN 0..23 LOOP
  SET LOCAL ROLE service_role;
  x:=public.select_shopee_engine_account();
  RESET ROLE;
  a:=(x->>'account_id')::uuid;
  k:=array_position(ids,a);
  IF x->>'status' IS DISTINCT FROM 'selected' OR k IS NULL THEN RAISE EXCEPTION 'selection failed %',x; END IF;
  SELECT d11_next_discovery INTO turn FROM public.shopee_cycle_state WHERE channel_account_id=a;
  IF (x->>'discovery_turn')::boolean IS DISTINCT FROM turn THEN RAISE EXCEPTION 'turn changed %',x; END IF;
  IF i-last_seen[k]>6 THEN RAISE EXCEPTION 'fixture starvation % at %',a,i; END IF;
  cnt[k]:=cnt[k]+1; last_seen[k]:=i;
  UPDATE public.shopee_cycle_state SET updated_at=base+i*interval '1 minute',d11_next_discovery=NOT turn WHERE channel_account_id=a;
 END LOOP;
 IF cnt[2]<7 OR cnt[4]<7 OR cnt[1]<4 OR cnt[3]<4 THEN RAISE EXCEPTION 'unbalanced demand distribution %',cnt; END IF;
 -- Busy accounts excluded when halted or leased. Blocked history cannot gain priority.
 UPDATE public.shopee_cycle_state SET halted_code='worker_lost_requires_review' WHERE channel_account_id=ids[2];
 UPDATE public.shopee_cycle_state SET lease_id=gen_random_uuid(),lease_expires_at=clock_timestamp()+interval '1 minute',lease_policy_revision=1 WHERE channel_account_id=ids[4];
 UPDATE public.shopee_cycle_state SET updated_at=base+interval '1 minute' WHERE channel_account_id=ids[1];
 UPDATE public.shopee_cycle_state SET updated_at=base WHERE channel_account_id=ids[3];
 SET LOCAL ROLE service_role;
 x:=public.select_shopee_engine_account();
 RESET ROLE;
 IF x->>'account_id' IS DISTINCT FROM ids[3]::text THEN RAISE EXCEPTION 'blocked/lease/halt exclusion failed %',x; END IF;
 RAISE NOTICE 'R1.13 24-round distribution %',cnt;
END $r113$;

-- R1.13 queue fairness: discovery never consumes the processing candidate.
-- Four persistent pending orders and alternating exact official discovery
-- checkpoints must all receive a processing lease (not just odd positions).
DO $r113_queue$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689';
 l uuid; x jsonb; w text; h text; i integer; sn text; seen text[]:='{}';
 before_queue jsonb; after_queue jsonb; base timestamptz:=clock_timestamp()-interval '1 hour';
BEGIN
 UPDATE public.shopee_cycle_state SET d11_next_discovery=true WHERE channel_account_id=a;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 FOR i IN 1..4 LOOP
  INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_checked_at,last_code)
  VALUES(a,'R113QUEUE'||i,'pending',base+i*interval '1 second','fixture_waiting');
 END LOOP;
 FOR i IN 1..4 LOOP
  SELECT jsonb_agg(jsonb_build_array(order_sn,last_checked_at,last_code) ORDER BY order_sn)
    INTO before_queue FROM public.shopee_cycle_orders WHERE channel_account_id=a AND state='pending';
  SET LOCAL ROLE service_role;
  x:=public.acquire_shopee_engine_preflight(a);
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'candidate_order_sn' IS NOT NULL
    THEN RAISE EXCEPTION 'discovery reserved processing candidate %',x; END IF;
  l:=(x->>'lease_id')::uuid;
  SELECT 'update_time:'||time_from||'-'||time_to||':cursor:'||coalesce(cursor,'root') INTO w
   FROM public.shopee_cycle_state WHERE channel_account_id=a;
  h:=lpad(to_hex(i+200),64,'0');
  INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
   VALUES(a,'shopee_open_platform','live','order_list','/api/v2/order/get_order_list',w,h,clock_timestamp(),
   '{"response":{"more":false,"order_list":[]}}');
  SET LOCAL ROLE service_role;
  x:=public.finish_shopee_d11_discovery(a,l,1,h,'{}'::jsonb);
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'discovery failed %',x; END IF;
  SELECT jsonb_agg(jsonb_build_array(order_sn,last_checked_at,last_code) ORDER BY order_sn)
    INTO after_queue FROM public.shopee_cycle_orders WHERE channel_account_id=a AND state='pending';
  IF before_queue IS DISTINCT FROM after_queue THEN RAISE EXCEPTION 'discovery moved pending queue'; END IF;
  SET LOCAL ROLE service_role;
  x:=public.acquire_shopee_engine_preflight(a);
  RESET ROLE;
  sn:=x->>'candidate_order_sn'; l:=(x->>'lease_id')::uuid;
  IF x->>'status' IS DISTINCT FROM 'acquired' OR sn IS DISTINCT FROM 'R113QUEUE'||i
    THEN RAISE EXCEPTION 'processing fairness failed % at %',x,i; END IF;
  seen:=array_append(seen,sn);
  SET LOCAL ROLE service_role;
  x:=public.finish_shopee_d11_preflight(a,l,1,sn,'d11_effect_pending');
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'processing release failed %',x; END IF;
 END LOOP;
 IF cardinality(seen)<>4 OR (SELECT count(*) FROM public.shopee_cycle_orders WHERE channel_account_id=a AND state='pending')<>4
   THEN RAISE EXCEPTION 'queue preservation failed %',seen; END IF;
 RAISE NOTICE 'R1.13 distinct processing candidates %',seen;
END $r113_queue$;
\echo SHO_F12_R113_QUEUE_FAIRNESS_PASS
ROLLBACK TO SAVEPOINT r113;
\echo SHO_F12_R113_DEMAND_SELECTOR_PASS

-- R1.13.2: exact migration, synthetic clock ages without sleeping.
SAVEPOINT r1132;
\ir ../../../../drizzle/migrations/0066_sho_f12_r1132_label_observation_window.sql
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $r1132$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; l uuid; x jsonb;
 sn text:='R1132LABEL1'; ph text:=repeat('9',64); shop bigint; cut bigint;
 payload jsonb; t timestamptz; raw uuid; obs uuid; cfg jsonb;
BEGIN
 cfg:=jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',true,'label',true,'refresh',false),
 'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',floor(extract(epoch FROM clock_timestamp()))::bigint-120,
 'expires_at','infinity','fiscal_mode','cpf_no_invoice_step','shipping_mode','simple_dropoff',
 'shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL');
 SET LOCAL ROLE authenticated;
 x:=public.append_shopee_cycle_policy_revision(a,1,gen_random_uuid(),'configure',cfg,'fixture/r1132');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'policy failed %',x; END IF;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state) VALUES(a,sn,'pending');
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'candidate_order_sn' IS DISTINCT FROM sn
 THEN RAISE EXCEPTION 'lease failed %',x; END IF;
 l:=(x->>'lease_id')::uuid;
 SELECT (p->>'shop_id')::bigint,(p->>'history_cutoff')::bigint INTO shop,cut
 FROM (SELECT public.admit_shopee_cycle_policy(a,'label') p)v;
 IF shop IS NULL THEN RAISE EXCEPTION 'label capability missing'; END IF;
 t:=clock_timestamp();
 -- Disposable fixture only: simulate elapsed time since an otherwise valid observation.
 UPDATE public.shopee_cycle_state SET updated_at=t-interval '55 seconds' WHERE channel_account_id=a;
 payload:=jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object(
 'order_sn',sn,'order_status','PROCESSED','create_time',cut+1,'split_up',false,
 'package_list',jsonb_build_array(jsonb_build_object('package_number','PKG1','logistics_status','LOGISTICS_REQUEST_CREATED'))))));
 INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
 VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,t-interval '55 seconds',payload) RETURNING id INTO raw;
 x:=public.record_shopee_cycle_observation(a,l,2,shop,sn,ph,payload,'r1132_old',t-interval '54 seconds',t-interval '31 seconds');
 IF x->>'status' IS DISTINCT FROM 'observation_time_refused' THEN RAISE EXCEPTION 'record freshness widened %',x; END IF;
 x:=public.record_shopee_cycle_observation(a,l,2,shop,sn,ph,payload,'r1132_fresh',t-interval '54 seconds',t-interval '20 seconds');
 IF x->>'status' IS DISTINCT FROM 'observation_recorded' THEN RAISE EXCEPTION 'record failed %',x; END IF;
 obs:=(x->>'observation_id')::uuid;
 SET LOCAL ROLE service_role;
 IF public.read_shopee_cycle_observation(a,l,2,'label') IS NULL OR public.read_shopee_cycle_observation(a,l,2,'intake') IS NULL OR public.read_shopee_cycle_observation(a,l,2,'ship') IS NULL
 THEN RAISE EXCEPTION 'fresh observation unavailable'; END IF;
 RESET ROLE;
 UPDATE public.shopee_cycle_observations SET response_received_at=clock_timestamp()-interval '35 seconds' WHERE id=obs;
 SET LOCAL ROLE service_role;
 IF public.read_shopee_cycle_observation(a,l,2,'label')->>'observation_id' IS DISTINCT FROM obs::text
 OR public.read_shopee_cycle_observation(a,l,2,'intake') IS NOT NULL OR public.read_shopee_cycle_observation(a,l,2,'ship') IS NOT NULL
 OR public.read_shopee_cycle_observation(a,gen_random_uuid(),2,'label') IS NOT NULL
 THEN RAISE EXCEPTION '35s label-only/lease boundary failed'; END IF;
 RESET ROLE;
 UPDATE public.shopee_cycle_observations SET response_received_at=clock_timestamp()-interval '49 seconds' WHERE id=obs;
 SET LOCAL ROLE service_role;
 IF public.read_shopee_cycle_observation(a,l,2,'label') IS NOT NULL THEN RAISE EXCEPTION 'expired label admitted'; END IF;
 RESET ROLE;
 IF NOT has_function_privilege('service_role','public.read_shopee_cycle_observation(uuid,uuid,integer,text)','EXECUTE')
 OR has_function_privilege('anon','public.read_shopee_cycle_observation(uuid,uuid,integer,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.read_shopee_cycle_observation(uuid,uuid,integer,text)','EXECUTE')
 THEN RAISE EXCEPTION 'observation ACL changed'; END IF;
END $r1132$;
ROLLBACK TO SAVEPOINT r1132;
\echo SHO_F12_R1132_LABEL_WINDOW_PASS

-- R1.13.3: exact migration, ship and label share the bounded effect window.
SAVEPOINT r1133;
\ir ../../../../drizzle/migrations/0067_sho_f12_r1133_ship_observation_window.sql
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
\ir ../../../../drizzle/migrations/0080_sho_f12_r01_inspection.sql
DO $r1133$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; l uuid; x jsonb;
 sn text:='R1133SHIP01'; ph text:=repeat('9',64); shop bigint; cut bigint;
 payload jsonb; t timestamptz; raw uuid; obs uuid; cfg jsonb;
BEGIN
 cfg:=jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',true,'label',true,'refresh',false),
 'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',floor(extract(epoch FROM clock_timestamp()))::bigint-120,
 'expires_at','infinity','fiscal_mode','cpf_no_invoice_step','shipping_mode','simple_dropoff',
 'shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL');
 SET LOCAL ROLE authenticated;
 x:=public.append_shopee_cycle_policy_revision(a,1,gen_random_uuid(),'configure',cfg,'fixture/r1133');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'policy failed %',x; END IF;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state) VALUES(a,sn,'pending');
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'candidate_order_sn' IS DISTINCT FROM sn
 THEN RAISE EXCEPTION 'lease failed %',x; END IF;
 l:=(x->>'lease_id')::uuid;
 SELECT (p->>'shop_id')::bigint,(p->>'history_cutoff')::bigint INTO shop,cut
 FROM (SELECT public.admit_shopee_cycle_policy(a,'label') p)v;
 IF shop IS NULL THEN RAISE EXCEPTION 'label capability missing'; END IF;
 t:=clock_timestamp();
 -- Disposable fixture only: simulate elapsed time since an otherwise valid observation.
 UPDATE public.shopee_cycle_state SET updated_at=t-interval '55 seconds' WHERE channel_account_id=a;
 payload:=jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object(
 'order_sn',sn,'order_status','READY_TO_SHIP','create_time',cut+1,'split_up',false,
 'package_list',jsonb_build_array(jsonb_build_object('package_number','PKG1','logistics_status','LOGISTICS_READY'))))));
 INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
 VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,t-interval '55 seconds',payload) RETURNING id INTO raw;
 x:=public.record_shopee_cycle_observation(a,l,2,shop,sn,ph,payload,'r1133_old',t-interval '54 seconds',t-interval '31 seconds');
 IF x->>'status' IS DISTINCT FROM 'observation_time_refused' THEN RAISE EXCEPTION 'record freshness widened %',x; END IF;
 x:=public.record_shopee_cycle_observation(a,l,2,shop,sn,ph,payload,'r1133_fresh',t-interval '54 seconds',t-interval '20 seconds');
 IF x->>'status' IS DISTINCT FROM 'observation_recorded' THEN RAISE EXCEPTION 'record failed %',x; END IF;
 obs:=(x->>'observation_id')::uuid;
 SET LOCAL ROLE service_role;
 IF public.read_shopee_cycle_observation(a,l,2,'label') IS NULL OR public.read_shopee_cycle_observation(a,l,2,'intake') IS NULL OR public.read_shopee_cycle_observation(a,l,2,'ship') IS NULL
 THEN RAISE EXCEPTION 'fresh observation unavailable'; END IF;
 RESET ROLE;
 SET LOCAL ROLE service_role;
 x:=public.read_shopee_cycle_inspection(a,l,2);
 IF x IS NULL OR x->'observation' IS DISTINCT FROM public.read_shopee_cycle_observation(a,l,2,'intake')
 OR x->'policy' IS DISTINCT FROM public.read_shopee_cycle_policy(a)
 OR x->'candidate'->>'order_sn' IS DISTINCT FROM sn
 OR public.read_shopee_cycle_inspection(a,gen_random_uuid(),2) IS NOT NULL
 OR public.read_shopee_cycle_inspection(a,l,1) IS NOT NULL
 OR public.read_shopee_cycle_inspection(gen_random_uuid(),l,2) IS NOT NULL
 THEN RAISE EXCEPTION 'R01 candidate parity or identity failed'; END IF;
 RESET ROLE;
 IF has_function_privilege('anon','public.read_shopee_cycle_inspection(uuid,uuid,integer)','EXECUTE')
 OR has_function_privilege('authenticated','public.read_shopee_cycle_inspection(uuid,uuid,integer)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.read_shopee_cycle_inspection(uuid,uuid,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'R01 ACL failed'; END IF;
 UPDATE public.shopee_cycle_orders SET state='blocked' WHERE channel_account_id=a AND order_sn=sn;
 IF public.read_shopee_cycle_inspection(a,l,2) IS NOT NULL THEN RAISE EXCEPTION 'R01 blocked candidate admitted'; END IF;
 UPDATE public.shopee_cycle_orders SET state='pending' WHERE channel_account_id=a AND order_sn=sn;
 UPDATE public.shopee_cycle_observations SET response_received_at=clock_timestamp()-interval '35 seconds' WHERE id=obs;
 SET LOCAL ROLE service_role;
 IF public.read_shopee_cycle_observation(a,l,2,'label')->>'observation_id' IS DISTINCT FROM obs::text
 OR public.read_shopee_cycle_observation(a,l,2,'intake') IS NOT NULL OR public.read_shopee_cycle_inspection(a,l,2) IS NOT NULL OR public.read_shopee_cycle_observation(a,l,2,'ship')->>'observation_id' IS DISTINCT FROM obs::text
 OR public.read_shopee_cycle_observation(a,gen_random_uuid(),2,'label') IS NOT NULL
 OR public.read_shopee_cycle_observation(a,gen_random_uuid(),2,'ship') IS NOT NULL
 THEN RAISE EXCEPTION '35s ship/label-only and lease boundary failed'; END IF;
 RESET ROLE;
 UPDATE public.shopee_cycle_observations SET response_received_at=clock_timestamp()-interval '49 seconds' WHERE id=obs;
 SET LOCAL ROLE service_role;
 IF public.read_shopee_cycle_observation(a,l,2,'label') IS NOT NULL OR public.read_shopee_cycle_observation(a,l,2,'ship') IS NOT NULL THEN RAISE EXCEPTION 'expired effect admitted'; END IF;
 RESET ROLE;
 IF NOT has_function_privilege('service_role','public.read_shopee_cycle_observation(uuid,uuid,integer,text)','EXECUTE')
 OR has_function_privilege('anon','public.read_shopee_cycle_observation(uuid,uuid,integer,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.read_shopee_cycle_observation(uuid,uuid,integer,text)','EXECUTE')
 THEN RAISE EXCEPTION 'observation ACL changed'; END IF;
END $r1133$;
ROLLBACK TO SAVEPOINT r1133;
\echo SHO_F12_R1133_EFFECT_WINDOW_PASS
\echo SHO_F12_R01_INSPECTION_SQL_CANDIDATE_PASS

-- SHO-F12: exact 0069 selection, synthetic attempt records only (no external POST).
SAVEPOINT f12_completion;
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0069_sho_f12_prioridade_conclusao_etiquetas.sql
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $f12_completion$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; b uuid:='f81cb160-badf-4382-863e-b8fd78bdfe7a';
 x jsonb; cfg jsonb; shop bigint; other_shop bigint; fixture_account uuid; l uuid; sn text; oid uuid; base timestamptz:=clock_timestamp();
BEGIN
 cfg:=jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',true,'label',true,'refresh',false),
 'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',floor(extract(epoch FROM clock_timestamp()))::bigint-120,
 'expires_at','infinity','fiscal_mode','cpf_no_invoice_step','shipping_mode','simple_dropoff',
 'shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL');
 SET LOCAL ROLE authenticated;
 x:=public.append_shopee_cycle_policy_revision(a,1,gen_random_uuid(),'configure',cfg,'fixture/f12completion');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'policy failed %',x; END IF;
 shop:=(public.admit_shopee_cycle_policy(a,'label')->>'shop_id')::bigint;
 other_shop:=(public.read_shopee_engine_scope(b)->>'shop_id')::bigint;
 IF shop IS NULL OR other_shop IS NULL THEN RAISE EXCEPTION 'fixture scope missing'; END IF;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_checked_at) VALUES
 (a,'F12NORMAL1','pending',base-interval '70 minutes'),
 (a,'F12SHIPPED','pending',base-interval '50 minutes'),
 (a,'F12TASKPDF','pending',base-interval '10 minutes'),
 (a,'F12UNSEEN1','pending',base-interval '140 minutes'),
 (a,'F12BLOCKED','blocked',base-interval '200 minutes'),
 (a,'F12FOREIGN','pending',base-interval '5 minutes'),
 (a,'F12DELETED','pending',base-interval '5 minutes'),
 (a,'F12UNCERTAIN','pending',base-interval '5 minutes');
 -- Disposable fixtures intentionally seed ledger evidence; no production writer.
 FOREACH sn IN ARRAY ARRAY['F12SHIPPED','F12TASKPDF','F12BLOCKED','F12FOREIGN','F12DELETED','F12UNCERTAIN'] LOOP
  fixture_account:=CASE WHEN sn='F12FOREIGN' THEN b ELSE a END;
  INSERT INTO public.orders(channel_account_id,order_number,channel,sale_origin,status,operational_status,deleted_at)
  VALUES(fixture_account,sn,'shopee','shopee_open_platform','pendente','todo',CASE WHEN sn='F12DELETED' THEN base ELSE NULL END)
  RETURNING id INTO oid;
  IF sn='F12SHIPPED' THEN
   INSERT INTO public.shopee_shipping_arrangement_attempts(channel_account_id,order_id,shop_id,order_sn,package_number,request_hash,state,resolved_at,outcome_source)
   VALUES(a,oid,shop,sn,'PKG1',repeat('a',64),'succeeded',base-interval '50 minutes','api_success');
  ELSE
   INSERT INTO public.shopee_shipping_document_attempts(channel_account_id,order_id,shop_id,order_sn,package_number,document_type,request_hash,state,resolved_at,outcome_source)
   VALUES(fixture_account,oid,CASE WHEN sn='F12FOREIGN' THEN other_shop ELSE shop END,sn,'PKG1','NORMAL_AIR_WAYBILL',repeat('b',64),
   CASE WHEN sn='F12UNCERTAIN' THEN 'uncertain' ELSE 'succeeded' END,base-interval '10 minutes',
   CASE WHEN sn='F12UNCERTAIN' THEN 'transport_uncertain' ELSE 'api_success' END);
  END IF;
 END LOOP;
 -- Old ordinary work is never displaced beyond the finite age bonus.
 -- Afterwards a task wins over organized shipment and ordinary checked work.
 FOREACH sn IN ARRAY ARRAY['F12UNSEEN1','F12TASKPDF','F12SHIPPED','F12NORMAL1'] LOOP
  SET LOCAL ROLE service_role;
  x:=public.acquire_shopee_engine_preflight(a);
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'candidate_order_sn' IS DISTINCT FROM sn THEN
   RAISE EXCEPTION 'completion selection expected % got %',sn,x; END IF;
  l:=(x->>'lease_id')::uuid;
  SET LOCAL ROLE service_role;
  IF public.acquire_shopee_engine_preflight(a)->>'status' IS DISTINCT FROM 'busy' THEN RAISE EXCEPTION 'duplicate lease'; END IF;
  x:=public.finish_shopee_d11_preflight(a,l,2,sn,'d11_effect_pending');
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'release failed %',x; END IF;
  UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 END LOOP;
 -- Finite age bonus: sufficiently old ordinary work wins even if a label
 -- remains pending. The priority does not depend on a claim or new observation.
 UPDATE public.shopee_cycle_orders SET last_checked_at=base-interval '3 hours' WHERE channel_account_id=a AND order_sn='F12NORMAL1';
 UPDATE public.shopee_cycle_orders SET last_checked_at=base-interval '10 minutes' WHERE channel_account_id=a AND order_sn='F12TASKPDF';
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'candidate_order_sn' IS DISTINCT FROM 'F12NORMAL1' THEN RAISE EXCEPTION 'finite aging failed %',x; END IF;
 l:=(x->>'lease_id')::uuid;
 SET LOCAL ROLE service_role;
 x:=public.finish_shopee_d11_preflight(a,l,2,'F12NORMAL1','d11_effect_pending');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'release failed %',x; END IF;
 -- Actual next turn remains discovery with no processing candidate.
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'candidate_order_sn' IS NOT NULL THEN RAISE EXCEPTION 'discovery changed %',x; END IF;
 IF (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn='F12BLOCKED') IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'blocked changed'; END IF;
END $f12_completion$;
ROLLBACK TO SAVEPOINT f12_completion;
\echo SHO_F12_BOUNDED_COMPLETION_PRIORITY_PASS

SAVEPOINT f12_journey;
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $f12_journey$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; b uuid:='f81cb160-badf-4382-863e-b8fd78bdfe7a';
 x jsonb; cfg jsonb; shop bigint; other_shop bigint; fixture_account uuid; l uuid; sn text; oid uuid; base timestamptz:=clock_timestamp();
BEGIN
 cfg:=jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',true,'label',true,'refresh',false),
 'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',floor(extract(epoch FROM clock_timestamp()))::bigint-120,
 'expires_at','infinity','fiscal_mode','cpf_no_invoice_step','shipping_mode','simple_dropoff',
 'shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL');
 SET LOCAL ROLE authenticated;
 x:=public.append_shopee_cycle_policy_revision(a,1,gen_random_uuid(),'configure',cfg,'fixture/f12journey');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'policy failed %',x; END IF;
 shop:=(public.admit_shopee_cycle_policy(a,'label')->>'shop_id')::bigint;
 other_shop:=(public.read_shopee_engine_scope(b)->>'shop_id')::bigint;
 IF shop IS NULL OR other_shop IS NULL THEN RAISE EXCEPTION 'fixture scope missing'; END IF;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_checked_at) VALUES
 (a,'F12NORMAL1','pending',base-interval '70 minutes'),
 (a,'F12SHIPPED','pending',base-interval '50 minutes'),
 (a,'F12TASKPDF','pending',base-interval '10 minutes'),
 (a,'F12UNSEEN1','pending',base-interval '140 minutes'),
 (a,'F12BLOCKED','blocked',base-interval '200 minutes'),
 (a,'F12FOREIGN','pending',base-interval '5 minutes'),
 (a,'F12DELETED','pending',base-interval '5 minutes'),
 (a,'F12UNCERTAIN','pending',base-interval '5 minutes');
 -- Disposable fixtures intentionally seed ledger evidence; no production writer.
 FOREACH sn IN ARRAY ARRAY['F12SHIPPED','F12TASKPDF','F12BLOCKED','F12FOREIGN','F12DELETED','F12UNCERTAIN'] LOOP
  fixture_account:=CASE WHEN sn='F12FOREIGN' THEN b ELSE a END;
  INSERT INTO public.orders(channel_account_id,order_number,channel,sale_origin,status,operational_status,deleted_at)
  VALUES(fixture_account,sn,'shopee','shopee_open_platform','pendente','todo',CASE WHEN sn='F12DELETED' THEN base ELSE NULL END)
  RETURNING id INTO oid;
  IF sn='F12SHIPPED' THEN
   INSERT INTO public.shopee_shipping_arrangement_attempts(channel_account_id,order_id,shop_id,order_sn,package_number,request_hash,state,resolved_at,outcome_source)
   VALUES(a,oid,shop,sn,'PKG1',repeat('a',64),'succeeded',base-interval '50 minutes','api_success');
  ELSE
   INSERT INTO public.shopee_shipping_document_attempts(channel_account_id,order_id,shop_id,order_sn,package_number,document_type,request_hash,state,resolved_at,outcome_source)
   VALUES(fixture_account,oid,CASE WHEN sn='F12FOREIGN' THEN other_shop ELSE shop END,sn,'PKG1','NORMAL_AIR_WAYBILL',repeat('b',64),
   CASE WHEN sn='F12UNCERTAIN' THEN 'uncertain' ELSE 'succeeded' END,base-interval '10 minutes',
   CASE WHEN sn='F12UNCERTAIN' THEN 'transport_uncertain' ELSE 'api_success' END);
  END IF;
 END LOOP;
 -- All selections below run through the existing U03 lease, never a Shopee call.
 -- Initially isolate fresh shipment, fresh task wait, and ordinary work.
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND order_sn IN ('F12UNSEEN1','F12FOREIGN','F12DELETED','F12UNCERTAIN');
 UPDATE public.shopee_cycle_orders SET last_checked_at=base-interval '20 minutes' WHERE channel_account_id=a AND order_sn='F12NORMAL1';
 UPDATE public.shopee_cycle_orders SET last_checked_at=base WHERE channel_account_id=a AND order_sn IN ('F12SHIPPED','F12TASKPDF');
 UPDATE public.shopee_shipping_arrangement_attempts SET resolved_at=base WHERE channel_account_id=a AND order_sn='F12SHIPPED';
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'candidate_order_sn' IS DISTINCT FROM 'F12SHIPPED' THEN RAISE EXCEPTION 'fresh continuation expected %',x; END IF;
 l:=(x->>'lease_id')::uuid;
 SET LOCAL ROLE service_role;
 IF public.acquire_shopee_engine_preflight(a)->>'status' IS DISTINCT FROM 'busy' THEN RAISE EXCEPTION 'duplicate lease'; END IF;
 x:=public.finish_shopee_d11_preflight(a,l,2,'F12SHIPPED','d11_effect_pending');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'release failed %',x; END IF;
 -- Discovery turn remains independent. Advance the synthetic fixture only.
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 UPDATE public.shopee_cycle_orders SET last_checked_at=base-interval '65 seconds' WHERE channel_account_id=a AND order_sn='F12TASKPDF';
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'candidate_order_sn' IS DISTINCT FROM 'F12TASKPDF' THEN RAISE EXCEPTION 'document recheck expected %',x; END IF;
 l:=(x->>'lease_id')::uuid;
 SET LOCAL ROLE service_role;
 x:=public.finish_shopee_d11_preflight(a,l,2,'F12TASKPDF','d11_effect_pending');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'release failed %',x; END IF;
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 UPDATE public.shopee_cycle_orders SET state='pending',last_checked_at=base-interval '4 hours' WHERE channel_account_id=a AND order_sn='F12UNSEEN1';
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'candidate_order_sn' IS DISTINCT FROM 'F12UNSEEN1' THEN RAISE EXCEPTION 'finite aging expected %',x; END IF;
 l:=(x->>'lease_id')::uuid;
 SET LOCAL ROLE service_role;
 x:=public.finish_shopee_d11_preflight(a,l,2,'F12UNSEEN1','d11_effect_pending');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'release failed %',x; END IF;
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'candidate_order_sn' IS NOT NULL THEN RAISE EXCEPTION 'discovery changed %',x; END IF;
 IF (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn='F12BLOCKED') IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'blocked changed'; END IF;
END $f12_journey$;
ROLLBACK TO SAVEPOINT f12_journey;
\echo SHO_F12_CONTINUOUS_JOURNEY_PASS

-- Dedicated savepoint, same U03 baseline. The financial migrations are unrelated.
SAVEPOINT f12_recovery;
\ir ../../../../drizzle/migrations/0061_sho_f12_r111_terminal_candidate.sql
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0067_sho_f12_r1133_ship_observation_window.sql
\ir ../../../../drizzle/migrations/0069_sho_f12_prioridade_conclusao_etiquetas.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir sho12-recovery.sql
ROLLBACK TO SAVEPOINT f12_recovery;
\echo SHO_F12_RECOVERY_78_PASS

SAVEPOINT f12_commercial;
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir ../../../../drizzle/migrations/0073_sho_f12_prioridade_comercial.sql
\ir sho12-commercial-priority.sql
ROLLBACK TO SAVEPOINT f12_commercial;
\echo SHO_F12_COMMERCIAL_PRIORITY_PASS

SAVEPOINT f12_wait_fairness;
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir ../../../../drizzle/migrations/0073_sho_f12_prioridade_comercial.sql
\ir ../../../../drizzle/migrations/0075_sho_f12_espera_externa_justa.sql
\ir sho12-external-wait-fairness.sql
ROLLBACK TO SAVEPOINT f12_wait_fairness;
\echo SHO_F12_EXTERNAL_WAIT_FAIRNESS_PASS

SAVEPOINT f12_progression;
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir ../../../../drizzle/migrations/0073_sho_f12_prioridade_comercial.sql
\ir ../../../../drizzle/migrations/0075_sho_f12_espera_externa_justa.sql
\ir ../../../../drizzle/migrations/0076_sho_f12_progressao_inteligente.sql
\ir ../../../../drizzle/migrations/0081_sho_f12_historical_terminal_queue.sql
\ir ../../../../drizzle/migrations/0083_sho_f12_fiscal_wait_reason.sql
\ir sho12-intelligent-progression.sql
\ir sho12-fiscal-wait-reason.sql
SAVEPOINT a3_fiscal_cap;
\ir ../../../../drizzle/migrations/0098_sho_f12_a3_fiscal_wait_cap.sql
\ir sho12-a3-fiscal-wait-cap.sql
ROLLBACK TO SAVEPOINT a3_fiscal_cap;
\ir sho12-historical-terminal-queue.sql
ROLLBACK TO SAVEPOINT f12_progression;
\echo SHO_F12_INTELLIGENT_PROGRESSION_PASS

SAVEPOINT f12_external_recovery;
\ir ../../../../drizzle/migrations/0061_sho_f12_r111_terminal_candidate.sql
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0067_sho_f12_r1133_ship_observation_window.sql
\ir ../../../../drizzle/migrations/0069_sho_f12_prioridade_conclusao_etiquetas.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir ../../../../drizzle/migrations/0073_sho_f12_prioridade_comercial.sql
\ir ../../../../drizzle/migrations/0075_sho_f12_espera_externa_justa.sql
\ir ../../../../drizzle/migrations/0076_sho_f12_progressao_inteligente.sql
\ir ../../../../drizzle/migrations/0078_sho_f12_recuperacao_evidencia_externa.sql
\ir sho12-external-evidence-recovery.sql
ROLLBACK TO SAVEPOINT f12_external_recovery;
\echo SHO_F12_EXTERNAL_EVIDENCE_RECOVERY_PASS

SAVEPOINT f063_recovery;
\ir ../../../../drizzle/migrations/0061_sho_f12_r111_terminal_candidate.sql
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0067_sho_f12_r1133_ship_observation_window.sql
\ir ../../../../drizzle/migrations/0069_sho_f12_prioridade_conclusao_etiquetas.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir ../../../../drizzle/migrations/0073_sho_f12_prioridade_comercial.sql
\ir ../../../../drizzle/migrations/0075_sho_f12_espera_externa_justa.sql
\ir ../../../../drizzle/migrations/0076_sho_f12_progressao_inteligente.sql
\ir ../../../../drizzle/migrations/0078_sho_f12_recuperacao_evidencia_externa.sql
\ir ../../../../drizzle/migrations/0086_sho_f12_resolved_uncertain_reconciliation.sql
\ir sho12-resolved-uncertain-reconciliation.sql
ROLLBACK TO SAVEPOINT f063_recovery;
\echo SHO_F12_RESOLVED_UNCERTAIN_RECONCILIATION_PASS

SAVEPOINT f064_probe;
\ir ../../../../drizzle/migrations/0061_sho_f12_r111_terminal_candidate.sql
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0067_sho_f12_r1133_ship_observation_window.sql
\ir ../../../../drizzle/migrations/0069_sho_f12_prioridade_conclusao_etiquetas.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir ../../../../drizzle/migrations/0073_sho_f12_prioridade_comercial.sql
\ir ../../../../drizzle/migrations/0075_sho_f12_espera_externa_justa.sql
\ir ../../../../drizzle/migrations/0076_sho_f12_progressao_inteligente.sql
\ir ../../../../drizzle/migrations/0078_sho_f12_recuperacao_evidencia_externa.sql
\ir ../../../../drizzle/migrations/0086_sho_f12_resolved_uncertain_reconciliation.sql
\ir ../../../../drizzle/migrations/0087_sho_f12_directed_blocked_probe.sql
\ir sho12-directed-blocked-probe.sql
ROLLBACK TO SAVEPOINT f064_probe;
\echo SHO_F12_DIRECTED_BLOCKED_PROBE_PASS

SAVEPOINT a3_retry;
\ir ../../../../drizzle/migrations/0061_sho_f12_r111_terminal_candidate.sql
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0067_sho_f12_r1133_ship_observation_window.sql
\ir ../../../../drizzle/migrations/0069_sho_f12_prioridade_conclusao_etiquetas.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir ../../../../drizzle/migrations/0073_sho_f12_prioridade_comercial.sql
\ir ../../../../drizzle/migrations/0075_sho_f12_espera_externa_justa.sql
\ir ../../../../drizzle/migrations/0076_sho_f12_progressao_inteligente.sql
\ir ../../../../drizzle/migrations/0078_sho_f12_recuperacao_evidencia_externa.sql
\ir ../../../../drizzle/migrations/0086_sho_f12_resolved_uncertain_reconciliation.sql
\ir ../../../../drizzle/migrations/0087_sho_f12_directed_blocked_probe.sql
\ir ../../../../drizzle/migrations/0085_sho_f12_fiscal_rejection_evidence.sql
\ir ../../../../drizzle/migrations/0093_sho_f12_a3_approved_retry.sql
\ir sho12-a3-approved-retry.sql
ROLLBACK TO SAVEPOINT a3_retry;
\echo SHO_F12_A3_APPROVED_RETRY_PASS

SAVEPOINT a3_retry_receipt;
\ir ../../../../drizzle/migrations/0061_sho_f12_r111_terminal_candidate.sql
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0067_sho_f12_r1133_ship_observation_window.sql
\ir ../../../../drizzle/migrations/0069_sho_f12_prioridade_conclusao_etiquetas.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir ../../../../drizzle/migrations/0073_sho_f12_prioridade_comercial.sql
\ir ../../../../drizzle/migrations/0075_sho_f12_espera_externa_justa.sql
\ir ../../../../drizzle/migrations/0076_sho_f12_progressao_inteligente.sql
\ir ../../../../drizzle/migrations/0078_sho_f12_recuperacao_evidencia_externa.sql
\ir ../../../../drizzle/migrations/0086_sho_f12_resolved_uncertain_reconciliation.sql
\ir ../../../../drizzle/migrations/0087_sho_f12_directed_blocked_probe.sql
\ir ../../../../drizzle/migrations/0085_sho_f12_fiscal_rejection_evidence.sql
\ir ../../../../drizzle/migrations/0093_sho_f12_a3_approved_retry.sql
\ir ../../../../drizzle/migrations/0094_sho_f12_a3_retry_fresh_receipt.sql
SELECT set_config('d11.test_dedup','on',true);
\ir sho12-a3-approved-retry.sql
ROLLBACK TO SAVEPOINT a3_retry_receipt;
\echo SHO_F12_A3_FRESH_RECEIPT_PASS

SAVEPOINT a2_push_d11;
\ir ../../../../drizzle/migrations/0061_sho_f12_r111_terminal_candidate.sql
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0067_sho_f12_r1133_ship_observation_window.sql
\ir ../../../../drizzle/migrations/0069_sho_f12_prioridade_conclusao_etiquetas.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir ../../../../drizzle/migrations/0073_sho_f12_prioridade_comercial.sql
\ir ../../../../drizzle/migrations/0075_sho_f12_espera_externa_justa.sql
\ir ../../../../drizzle/migrations/0076_sho_f12_progressao_inteligente.sql
\ir ../../../../drizzle/migrations/0083_sho_f12_fiscal_wait_reason.sql
\ir ../../../../drizzle/migrations/0009_e2_7_shopee_push_persistence.sql
\ir ../../../../drizzle/migrations/0015_e2_8_g35_shopee_push_core_runtime_monitor.sql
\ir ../../../../drizzle/migrations/0090_sho_f12_a2_push_d11.sql
\ir sho12-a2-push-d11.sql
ROLLBACK TO SAVEPOINT a2_push_d11;
\echo SHO_F12_A2_PUSH_D11_PASS

SAVEPOINT a3_push_recovery;
\ir ../../../../drizzle/migrations/0061_sho_f12_r111_terminal_candidate.sql
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0067_sho_f12_r1133_ship_observation_window.sql
\ir ../../../../drizzle/migrations/0069_sho_f12_prioridade_conclusao_etiquetas.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir ../../../../drizzle/migrations/0073_sho_f12_prioridade_comercial.sql
\ir ../../../../drizzle/migrations/0075_sho_f12_espera_externa_justa.sql
\ir ../../../../drizzle/migrations/0076_sho_f12_progressao_inteligente.sql
\ir ../../../../drizzle/migrations/0078_sho_f12_recuperacao_evidencia_externa.sql
\ir ../../../../drizzle/migrations/0086_sho_f12_resolved_uncertain_reconciliation.sql
\ir ../../../../drizzle/migrations/0087_sho_f12_directed_blocked_probe.sql
\ir ../../../../drizzle/migrations/0085_sho_f12_fiscal_rejection_evidence.sql
\ir ../../../../drizzle/migrations/0093_sho_f12_a3_approved_retry.sql
\ir ../../../../drizzle/migrations/0094_sho_f12_a3_retry_fresh_receipt.sql
\ir ../../../../drizzle/migrations/0009_e2_7_shopee_push_persistence.sql
\ir ../../../../drizzle/migrations/0015_e2_8_g35_shopee_push_core_runtime_monitor.sql
\ir ../../../../drizzle/migrations/0090_sho_f12_a2_push_d11.sql
\ir ../../../../drizzle/migrations/0095_sho_f12_a3_push_blocked_label_continuity.sql
\ir sho12-a3-push-blocked-label.sql
ROLLBACK TO SAVEPOINT a3_push_recovery;
\echo SHO_F12_A3_PUSH_BLOCKED_LABEL_PASS


SAVEPOINT f062_fiscal;
\ir ../../../../drizzle/migrations/0061_sho_f12_r111_terminal_candidate.sql
\ir ../../../../drizzle/migrations/0065_sho_f12_r113_demand_selector.sql
\ir ../../../../drizzle/migrations/0067_sho_f12_r1133_ship_observation_window.sql
\ir ../../../../drizzle/migrations/0069_sho_f12_prioridade_conclusao_etiquetas.sql
\ir ../../../../drizzle/migrations/0070_sho_f12_jornada_continua.sql
\ir ../../../../drizzle/migrations/0072_sho_f12_recovery.sql
\ir ../../../../drizzle/migrations/0073_sho_f12_prioridade_comercial.sql
\ir ../../../../drizzle/migrations/0075_sho_f12_espera_externa_justa.sql
\ir ../../../../drizzle/migrations/0076_sho_f12_progressao_inteligente.sql
\ir ../../../../drizzle/migrations/0078_sho_f12_recuperacao_evidencia_externa.sql
\ir ../../../../drizzle/migrations/0085_sho_f12_fiscal_rejection_evidence.sql
\ir sho12-fiscal-rejection-evidence.sql
ROLLBACK TO SAVEPOINT f062_fiscal;
\echo SHO_F12_FISCAL_REJECTION_EVIDENCE_PASS









SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; r jsonb; q uuid:=gen_random_uuid(); cfg jsonb; BEGIN
 r:=public.read_shopee_engine_admin_accounts();
 IF (SELECT count(*) FROM jsonb_array_elements(r->'accounts') x WHERE x->>'policy_permanent'='true' AND x->'expires_at'='null'::jsonb AND x->>'name' IN ('SHOPEE ADÃO','SHOPEE VIVIANE','SHOPEE CELIVIO','SHOPEE PRISCILA'))<>4 THEN RAISE EXCEPTION 'permanent admin projection mismatch %',r; END IF;
 cfg:=jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',false,'label',false,'refresh',false),'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',floor(extract(epoch FROM clock_timestamp()))::bigint-60,'expires_at','infinity','fiscal_mode','cpf_no_invoice_step','shipping_mode','simple_dropoff','shipping_evidence_ref','SHO-D11/fixture','document_type','NORMAL_AIR_WAYBILL');
 r:=public.append_shopee_cycle_policy_revision(a,1,q,'configure',cfg,'SHO-D11/fixture');
 IF r->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'permanent authoring failed %',r; END IF;
 IF public.append_shopee_cycle_policy_revision(a,1,q,'configure',cfg,'SHO-D11/fixture')->>'status' IS DISTINCT FROM 'already_recorded' THEN RAISE EXCEPTION 'replay refused'; END IF;
 r:=public.append_shopee_cycle_policy_revision(a,2,gen_random_uuid(),'pause',NULL,'SHO-D11/pause');
 IF r->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'pause refused %',r; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF public.admit_shopee_cycle_policy('d26c7a30-aa4a-4441-8012-600d70453689','intake') IS NOT NULL THEN RAISE EXCEPTION 'paused account admitted'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.shopee_cycle_policy_revisions WHERE channel_account_id='d26c7a30-aa4a-4441-8012-600d70453689' AND revision=2 AND expires_at='infinity'::timestamptz) THEN RAISE EXCEPTION 'indefinite decision missing'; END IF;
END $$;
UPDATE public.shopee_oauth_connections SET authorization_expires_at=clock_timestamp()-interval '1 second' WHERE channel_account_id='f81cb160-badf-4382-863e-b8fd78bdfe7a';
DO $$ BEGIN IF public.admit_shopee_cycle_policy('f81cb160-badf-4382-863e-b8fd78bdfe7a','intake') IS NOT NULL THEN RAISE EXCEPTION 'expired Shopee authorization admitted'; END IF; END $$;
\echo SHO_U06_PERMANENT_POLICY_FOUR_ACCOUNTS_PASS
ROLLBACK;
\echo U03.5 exact consolidated proposal and four-account scheduler proof passed
\echo SHO_U04_U05_FOUR_ACCOUNT_NO_RECEIPT_PASS
