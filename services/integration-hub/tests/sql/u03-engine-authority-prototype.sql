-- Standalone disposable proof. Never invoke on a hosted database.
\set ON_ERROR_STOP on
BEGIN;
\ir cycle-fixture.sql
\ir d11-policy-storage-schema.sql
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
INSERT INTO auth.users VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
INSERT INTO public.channel_accounts VALUES
 ('b4027369-5abf-4ac1-ab24-862334fae892','SHOPEE ADÃO',true,'11111111-1111-4111-8111-111111111111'),
 ('d26c7a30-aa4a-4441-8012-600d70453689','SHOPEE CELIVIO',true,'11111111-1111-4111-8111-111111111111'),
 ('f81cb160-badf-4382-863e-b8fd78bdfe7a','SHOPEE PRISCILA',true,'11111111-1111-4111-8111-111111111111'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Synthetic unconfigured',true,'11111111-1111-4111-8111-111111111111');
INSERT INTO public.shopee_oauth_connections VALUES
 ('b4027369-5abf-4ac1-ab24-862334fae892',1156446003,2047685,'live'),
 ('d26c7a30-aa4a-4441-8012-600d70453689',1357031949,2047685,'live'),
 ('f81cb160-badf-4382-863e-b8fd78bdfe7a',255964662,2047685,'live'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',12345,2047685,'live');
INSERT INTO public.shopee_cycle_policy_revisions
 (channel_account_id,revision,environment,shop_id,partner_id,enabled,paused,history_cutoff,authorized_by,authorized_at,expires_at,evidence_ref)
 SELECT channel_account_id,1,'live',shop_id,partner_id,true,false,1,
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',now(),now()+interval '1 day','fixture/policy'
 FROM public.shopee_oauth_connections WHERE channel_account_id IN
 ('d26c7a30-aa4a-4441-8012-600d70453689','f81cb160-badf-4382-863e-b8fd78bdfe7a');
\ir ../../../../supabase/migrations/20261020225826_shopee_minimum_cycle_state.sql
\ir d11-policy-lease-schema.sql
\ir d11-policy-acquire-candidate.sql
INSERT INTO public.shopee_cycle_state(channel_account_id,time_from,time_to)
 SELECT id,1,2 FROM public.channel_accounts;
\ir u03-engine-authority-candidate.sql
\ir u03-engine-fence-candidate.sql
\ir u03-engine-acquire-candidate.sql

SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF NOT public.check_shopee_engine_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'legacy',0)
 OR NOT public.check_shopee_engine_scope('b4027369-5abf-4ac1-ab24-862334fae892',1156446003,2047685,'legacy',0)
 OR NOT public.check_shopee_engine_scope('d26c7a30-aa4a-4441-8012-600d70453689',1357031949,2047685,'d11',0)
 OR NOT public.check_shopee_engine_scope('f81cb160-badf-4382-863e-b8fd78bdfe7a',255964662,2047685,'d11',0)
 THEN RAISE EXCEPTION 'baseline modes incorrect'; END IF;
 IF public.check_shopee_engine_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',1156446003,2047685,'legacy',0)
 OR public.check_shopee_engine_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'d11',0)
 OR public.check_shopee_engine_scope('d26c7a30-aa4a-4441-8012-600d70453689',1357031949,2047685,'d11',1)
 OR public.check_shopee_engine_scope('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',12345,2047685,'d11',0)
 OR public.check_shopee_engine_scope(NULL,NULL,NULL,NULL,NULL)
 THEN RAISE EXCEPTION 'incorrect scope admitted'; END IF;
 IF has_table_privilege(current_user,'shopee_engine_private.transitions','INSERT')
 OR has_table_privilege(current_user,'shopee_engine_private.transitions','UPDATE')
 OR has_table_privilege(current_user,'shopee_engine_private.transitions','DELETE')
 OR has_table_privilege(current_user,'shopee_engine_private.transitions','TRUNCATE')
 THEN RAISE EXCEPTION 'bridge must not author transition'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF has_schema_privilege('authenticated','shopee_engine_private','USAGE')
 OR has_schema_privilege('anon','shopee_engine_private','USAGE')
 OR has_function_privilege('authenticated','public.read_shopee_engine_scope(uuid)','EXECUTE')
 OR has_function_privilege('anon','public.check_shopee_engine_scope(uuid,bigint,bigint,text,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'unauthorized access'; END IF;
END $$;

-- Transaction fence: current lease, current engine, shop and generation all required.
UPDATE public.shopee_cycle_state SET lease_id='11111111-2222-4333-8444-555555555555',lease_expires_at=clock_timestamp()+interval '1 minute'
 WHERE channel_account_id='8a8ad166-0317-4597-8be6-e43fb46b4d1b';
DO $$ BEGIN
 IF NOT shopee_engine_private.lock_effect_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'legacy',0,'11111111-2222-4333-8444-555555555555',NULL)
 OR shopee_engine_private.lock_effect_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'legacy',1,'11111111-2222-4333-8444-555555555555',NULL)
 OR shopee_engine_private.lock_effect_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'d11',0,'11111111-2222-4333-8444-555555555555',1)
 OR shopee_engine_private.lock_effect_scope('b4027369-5abf-4ac1-ab24-862334fae892',1156446003,2047685,'legacy',0,'11111111-2222-4333-8444-555555555555',NULL)
 THEN RAISE EXCEPTION 'fence failed'; END IF;
 IF has_function_privilege('service_role','shopee_engine_private.lock_effect_scope(uuid,bigint,bigint,text,integer,uuid,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'fence exposed prematurely'; END IF;
END $$;
-- Owner-only fixture inserts exercise the structural guard; not an app writer.
CREATE FUNCTION pg_temp.transition(p_generation integer,p_from text,p_to text,p_shop bigint,p_drain text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
 INSERT INTO shopee_engine_private.transitions
 (channel_account_id,generation,shop_id,partner_id,from_mode,to_mode,request_id,authorized_by,evidence_ref,drain_evidence_ref)
 VALUES ('8a8ad166-0317-4597-8be6-e43fb46b4d1b',p_generation,p_shop,2047685,p_from,p_to,
 gen_random_uuid(),'cccccccc-cccc-4ccc-8ccc-cccccccccccc','fixture/decision',p_drain)
$$;
DO $$ BEGIN
 BEGIN PERFORM pg_temp.transition(1,'legacy','d11',531736366,'fixture/drain');
 RAISE EXCEPTION 'direct switch accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM pg_temp.transition(1,'legacy','transitioning',1156446003);
 RAISE EXCEPTION 'wrong shop accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM pg_temp.transition(1,'legacy','transitioning',531736366);
 IF public.read_shopee_engine_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b')->>'mode' IS DISTINCT FROM 'transitioning'
 OR public.check_shopee_engine_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'legacy',0)
 OR public.check_shopee_engine_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'d11',1)
 THEN RAISE EXCEPTION 'transition must refuse both engines'; END IF;
 BEGIN PERFORM pg_temp.transition(1,'legacy','transitioning',531736366);
 RAISE EXCEPTION 'stale generation accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF shopee_engine_private.lock_effect_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'legacy',0,'11111111-2222-4333-8444-555555555555',NULL)
 THEN RAISE EXCEPTION 'old lease accepted in transition'; END IF;
 BEGIN PERFORM pg_temp.transition(2,'transitioning','d11',531736366,'fixture/drain');
 RAISE EXCEPTION 'activation without policy accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
-- Synthetic policy insertion only; the actual authenticated authoring change
-- and atomic cursor/lease fencing remain for U03.2, not this test fixture.
INSERT INTO public.shopee_cycle_policy_revisions
 (channel_account_id,revision,environment,shop_id,partner_id,enabled,paused,history_cutoff,authorized_by,authorized_at,expires_at,evidence_ref)
 VALUES ('8a8ad166-0317-4597-8be6-e43fb46b4d1b',1,'live',531736366,2047685,true,false,1,
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',now(),now()+interval '1 day','fixture/policy');
DO $$ BEGIN
 BEGIN PERFORM pg_temp.transition(2,'transitioning','d11',531736366,'fixture/drain');
 RAISE EXCEPTION 'activation with uncleared lease accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE public.shopee_cycle_state SET lease_expires_at=clock_timestamp()-interval '1 minute' WHERE channel_account_id='8a8ad166-0317-4597-8be6-e43fb46b4d1b';
 BEGIN PERFORM pg_temp.transition(2,'transitioning','d11',531736366,'fixture/drain');
 RAISE EXCEPTION 'activation with expired uncleared lease accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE public.shopee_cycle_state SET lease_id=NULL,lease_expires_at=NULL WHERE channel_account_id='8a8ad166-0317-4597-8be6-e43fb46b4d1b';
 BEGIN PERFORM pg_temp.transition(2,'transitioning','d11',531736366);
 RAISE EXCEPTION 'activation without drain reference accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM pg_temp.transition(2,'transitioning','d11',531736366,'fixture/drain');
 IF NOT public.check_shopee_engine_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'d11',2)
 OR public.check_shopee_engine_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'legacy',0)
 THEN RAISE EXCEPTION 'exclusive D11 routing failed'; END IF;
 IF shopee_engine_private.acquire_engine_cycle('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'d11',2)->>'status' IS DISTINCT FROM 'engine_migrated_acquire_not_ready'
 THEN RAISE EXCEPTION 'migrated legacy fallback not blocked'; END IF;
 PERFORM pg_temp.transition(3,'d11','transitioning',531736366);
 BEGIN PERFORM pg_temp.transition(4,'transitioning','legacy',531736366,'fixture/drain');
 RAISE EXCEPTION 'return with active D11 policy accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
INSERT INTO public.shopee_cycle_policy_revisions
 (channel_account_id,revision,environment,shop_id,partner_id,history_cutoff)
 VALUES ('8a8ad166-0317-4597-8be6-e43fb46b4d1b',2,'live',531736366,2047685,1);
DO $$ BEGIN
 PERFORM pg_temp.transition(4,'transitioning','legacy',531736366,'fixture/drain');
 IF NOT public.check_shopee_engine_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'legacy',4)
 OR public.check_shopee_engine_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b',531736366,2047685,'d11',2)
 OR NOT public.check_shopee_engine_scope('b4027369-5abf-4ac1-ab24-862334fae892',1156446003,2047685,'legacy',0)
 OR NOT public.check_shopee_engine_scope('d26c7a30-aa4a-4441-8012-600d70453689',1357031949,2047685,'d11',0)
 OR NOT public.check_shopee_engine_scope('f81cb160-badf-4382-863e-b8fd78bdfe7a',255964662,2047685,'d11',0)
 OR (SELECT count(*) FROM shopee_engine_private.transitions)<>4
 THEN RAISE EXCEPTION 'rollback or other-account regression'; END IF;
 BEGIN UPDATE shopee_engine_private.transitions SET evidence_ref='fixture/altered';
 RAISE EXCEPTION 'history update accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM shopee_engine_private.transitions;
 RAISE EXCEPTION 'history delete accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN TRUNCATE shopee_engine_private.transitions;
 RAISE EXCEPTION 'history truncate accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
UPDATE public.shopee_oauth_connections SET shop_id=999
 WHERE channel_account_id='8a8ad166-0317-4597-8be6-e43fb46b4d1b';
DO $$ BEGIN
 IF public.read_shopee_engine_scope('8a8ad166-0317-4597-8be6-e43fb46b4d1b') IS NOT NULL
 THEN RAISE EXCEPTION 'changed shop accepted'; END IF;
END $$;
INSERT INTO public.shopee_oauth_connections VALUES ('f81cb160-badf-4382-863e-b8fd78bdfe7a',255964662,2047685,'live');
DO $$ BEGIN
 IF public.read_shopee_engine_scope('f81cb160-badf-4382-863e-b8fd78bdfe7a') IS NOT NULL
 THEN RAISE EXCEPTION 'duplicate connection accepted'; END IF;
END $$;
\ir u03-engine-author-assertions.sql
\ir u03-engine-effects-assertions.sql
\ir u03-engine-mode-lifecycle-candidate.sql
\ir u03-engine-finalize-assertions.sql
\ir u03-engine-mode-admission-candidate.sql
SET LOCAL ROLE service_role;
DO $$ DECLARE x jsonb; a uuid:='b4027369-5abf-4ac1-ab24-862334fae892'; BEGIN
 IF public.select_shopee_engine_account()->>'account_id' IS DISTINCT FROM a::text
 OR public.acquire_shopee_cycle(a)->>'status' IS DISTINCT FROM 'engine_scope_refused'
 THEN RAISE EXCEPTION 'mode-based selection or old entrypoint fence failed'; END IF;
 x:=public.acquire_shopee_engine_preflight(a);
 IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'engine_generation' IS DISTINCT FROM '2'
 OR x->>'policy_revision' IS DISTINCT FROM '1'
 THEN RAISE EXCEPTION 'mode-based acquisition failed: %',x; END IF;
 IF public.read_shopee_d11_discovery_scope(a,(x->>'lease_id')::uuid,1)->>'channel_account_id' IS DISTINCT FROM a::text
 THEN RAISE EXCEPTION 'migrated discovery scope refused'; END IF;
 IF public.acquire_shopee_engine_preflight(a)->>'status' IS DISTINCT FROM 'busy'
 THEN RAISE EXCEPTION 'duplicate acquisition admitted'; END IF;
END $$;
RESET ROLE;
\ir u03-engine-admin-reader-candidate.sql
SET LOCAL ROLE authenticated;
DO $$ DECLARE x jsonb; BEGIN
 x:=public.read_shopee_engine_admin_accounts();
 IF x->>'status' IS DISTINCT FROM 'ok' OR jsonb_array_length(x->'accounts')<>5
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(x->'accounts') a WHERE a->>'name'='SHOPEE ADÃO' AND a->>'mode'='d11' AND a->>'generation'='2')
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(x->'accounts') a WHERE a->>'name'='SHOPEE PRISCILA' AND a->>'mode'='unknown')
 OR x::text LIKE '%ciphertext%' THEN RAISE EXCEPTION 'admin projection mismatch: %',x; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',true);
DO $$ BEGIN
 IF public.read_shopee_engine_admin_accounts()->>'status' IS DISTINCT FROM 'author_refused' THEN RAISE EXCEPTION 'unauthorized admin projection'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo U03.1 candidate: baseline, exclusive transition, generation, rollback, history and ACL assertions passed
