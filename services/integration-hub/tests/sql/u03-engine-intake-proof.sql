-- U03.3 disposable canonical commercial writer proof, using the existing P4 fixture.
-- No production database, credentials, or Shopee transport.
BEGIN;
\ir d11-intake-composition-fixture.sql
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users(id uuid PRIMARY KEY);
INSERT INTO auth.users(id) VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd') ON CONFLICT DO NOTHING;
\ir u03-engine-authority-candidate.sql
\ir u03-engine-fence-candidate.sql
\ir u03-engine-policy-fence-candidate.sql
\ir u03-engine-intake-direct-fence-candidate.sql
\ir u03-engine-intake-candidate.sql
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.channel_accounts WHERE id='b4027369-5abf-4ac1-ab24-862334fae892' AND name='SHOPEE ADÃO' AND is_active AND platform_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
 THEN RAISE EXCEPTION 'canonical fixture identity missing'; END IF;
END $$;
INSERT INTO public.shopee_oauth_connections VALUES('b4027369-5abf-4ac1-ab24-862334fae892',1156446003,2047685,'live','NORMAL',clock_timestamp()+interval '1 day');
INSERT INTO public.shopee_cycle_state(channel_account_id,time_from,time_to)
 VALUES('b4027369-5abf-4ac1-ab24-862334fae892',floor(extract(epoch FROM clock_timestamp()))::bigint-3600,floor(extract(epoch FROM clock_timestamp()))::bigint-30);
INSERT INTO shopee_engine_private.transitions(channel_account_id,generation,shop_id,partner_id,from_mode,to_mode,request_id,authorized_by,evidence_ref)
 VALUES('b4027369-5abf-4ac1-ab24-862334fae892',1,1156446003,2047685,'legacy','transitioning',gen_random_uuid(),'dddddddd-dddd-4ddd-8ddd-dddddddddddd','fixture/transition');
INSERT INTO public.shopee_cycle_policy_revisions(channel_account_id,revision,environment,shop_id,partner_id,history_cutoff,enabled,paused,capabilities,authorized_by,authorized_at,expires_at,evidence_ref)
 SELECT 'b4027369-5abf-4ac1-ab24-862334fae892',1,'live',1156446003,partner_id,history_cutoff,true,false,capabilities,authorized_by,authorized_at,expires_at,'fixture/migration'
 FROM public.shopee_cycle_policy_revisions WHERE channel_account_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
\ir u03-engine-mode-admission-candidate.sql
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF public.acquire_shopee_engine_preflight('b4027369-5abf-4ac1-ab24-862334fae892')->>'status' IS DISTINCT FROM 'account_refused'
 THEN RAISE EXCEPTION 'transition admitted before finalization'; END IF;
END $$;
RESET ROLE;
INSERT INTO shopee_engine_private.transitions(channel_account_id,generation,shop_id,partner_id,from_mode,to_mode,request_id,authorized_by,evidence_ref,drain_evidence_ref)
 VALUES('b4027369-5abf-4ac1-ab24-862334fae892',2,1156446003,2047685,'transitioning','d11',gen_random_uuid(),'dddddddd-dddd-4ddd-8ddd-dddddddddddd','fixture/final','fixture/drain');
-- Capture the fixture projection before moving its test data. No real order.
CREATE TEMP TABLE u03_projection AS SELECT jsonb_set(jsonb_set(public.d11_fixture_projection(),'{channel_account_id}',to_jsonb('b4027369-5abf-4ac1-ab24-862334fae892'::text)),'{marketplace_account}',to_jsonb('SHOPEE ADÃO'::text)) AS p;
GRANT SELECT ON u03_projection TO service_role;
UPDATE public.marketplace_product_mappings SET channel_account_id='b4027369-5abf-4ac1-ab24-862334fae892',marketplace_account='SHOPEE ADÃO' WHERE channel_account_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
UPDATE public.marketplace_raw_snapshots SET channel_account_id='b4027369-5abf-4ac1-ab24-862334fae892' WHERE channel_account_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
UPDATE public.shopee_cycle_orders SET channel_account_id='b4027369-5abf-4ac1-ab24-862334fae892' WHERE channel_account_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
SET LOCAL ROLE service_role;
DO $$ DECLARE a uuid:='b4027369-5abf-4ac1-ab24-862334fae892'; l uuid; obs uuid; x jsonb; projection jsonb; oid uuid;
BEGIN
 x:=public.acquire_shopee_engine_preflight(a);
 IF x->>'status' IS DISTINCT FROM 'acquired' THEN RAISE EXCEPTION 'migrated acquisition refused: %',x; END IF;
 l:=(x->>'lease_id')::uuid;
 obs:=public.d11_fixture_observe(a,'fixture_u03_intake');
 SELECT p INTO projection FROM u03_projection;
 IF has_function_privilege('service_role','shopee_engine_private.create_shopee_api_order(jsonb,jsonb)','EXECUTE')
 OR pg_has_role('service_role','u03_intake_executor','MEMBER') THEN RAISE EXCEPTION 'canonical writer directly accessible'; END IF;
 BEGIN
 PERFORM public.create_shopee_api_order(projection-'items',projection->'items');
 RAISE EXCEPTION 'legacy writer bypass accepted';
 EXCEPTION WHEN check_violation THEN
 IF SQLERRM<>'legacy intake outside engine scope' THEN RAISE; END IF;
 END;
 x:=public.commit_shopee_d11_intake(a,l,1,obs,projection);
 IF x->>'status' IS DISTINCT FROM 'intake_written' THEN RAISE EXCEPTION 'migrated canonical intake refused: %',x; END IF;
 oid:=(x->>'order_id')::uuid;
 IF (SELECT count(*) FROM public.orders WHERE channel_account_id=a)<>1
 OR (SELECT sum(quantity) FROM public.order_items WHERE order_id=oid)<>10
 OR (SELECT count(*) FROM public.order_separation WHERE order_id=oid AND separation_status='todo')<>1
 OR public.commit_shopee_d11_intake(a,l,1,obs,projection)->>'status' IS DISTINCT FROM 'intake_existing_requires_reconciliation'
 THEN RAISE EXCEPTION 'migrated intake postcondition failed'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo U03.3 migrated account canonical intake proof passed
