-- Loaded only inside the rolled-back U03 fixture, after structural tests.
-- Reuse exact existing D11 capability and author role contract.
ALTER TABLE public.shopee_oauth_connections ADD COLUMN shop_status text, ADD COLUMN authorization_expires_at timestamptz;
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
\ir u03-engine-author-candidate.sql
-- Adão can lack the generic D11 state row before migration.
DELETE FROM public.shopee_cycle_state WHERE channel_account_id='b4027369-5abf-4ac1-ab24-862334fae892';
DO $$ BEGIN
 IF has_function_privilege('anon','public.begin_shopee_engine_transition(uuid,integer,uuid,text)','EXECUTE')
 OR has_function_privilege('service_role','public.begin_shopee_engine_transition(uuid,integer,uuid,text)','EXECUTE')
 OR has_function_privilege('service_role','d11_policy_private.begin_engine_transition(uuid,integer,uuid,text)','EXECUTE')
 OR has_table_privilege('d11_policy_author','shopee_engine_private.transitions','UPDATE')
 OR has_table_privilege('d11_policy_author','shopee_engine_private.transitions','DELETE')
 OR has_table_privilege('authenticated','shopee_engine_private.transitions','INSERT')
 THEN RAISE EXCEPTION 'author privilege boundary failed'; END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.begin_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',0,'10000000-0000-4000-8000-000000000001','fixture/author')->>'status' IS DISTINCT FROM 'author_refused'
 THEN RAISE EXCEPTION 'missing auth accepted'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',true);
DO $$ BEGIN
 IF public.begin_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',0,'10000000-0000-4000-8000-000000000001','fixture/author')->>'status' IS DISTINCT FROM 'author_refused'
 THEN RAISE EXCEPTION 'unrelated capability accepted'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',true);
DO $$ BEGIN
 IF public.begin_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',0,'10000000-0000-4000-8000-000000000001','fixture/author')->>'status' IS DISTINCT FROM 'author_refused'
 THEN RAISE EXCEPTION 'inactive author accepted'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ DECLARE r jsonb; BEGIN
 IF public.begin_shopee_engine_transition('d26c7a30-aa4a-4441-8012-600d70453689',0,'10000000-0000-4000-8000-000000000001','fixture/author')->>'status' IS DISTINCT FROM 'invalid_request'
 THEN RAISE EXCEPTION 'out of migration scope accepted'; END IF;
 IF public.begin_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',1,'10000000-0000-4000-8000-000000000001','fixture/author')->>'status' IS DISTINCT FROM 'account_state_missing'
 THEN RAISE EXCEPTION 'stale generation accepted on missing state'; END IF;
 r:=public.begin_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',0,'10000000-0000-4000-8000-000000000001','fixture/author');
 IF r->>'status' IS DISTINCT FROM 'recorded' OR r->>'generation' IS DISTINCT FROM '1'
 THEN RAISE EXCEPTION 'authoring failed: %',r; END IF;
 IF public.begin_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',0,'10000000-0000-4000-8000-000000000001','fixture/author')->>'status' IS DISTINCT FROM 'already_recorded'
 OR public.begin_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',0,'10000000-0000-4000-8000-000000000001','fixture/changed')->>'status' IS DISTINCT FROM 'request_collision'
 OR public.begin_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',1,'10000000-0000-4000-8000-000000000002','fixture/author')->>'status' IS DISTINCT FROM 'transition_in_progress'
 THEN RAISE EXCEPTION 'replay or collision contract failed'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM shopee_engine_private.transitions WHERE channel_account_id='b4027369-5abf-4ac1-ab24-862334fae892' AND authorized_by='cccccccc-cccc-4ccc-8ccc-cccccccccccc')<>1
 OR public.read_shopee_engine_scope('b4027369-5abf-4ac1-ab24-862334fae892')->>'mode' IS DISTINCT FROM 'transitioning'
 OR NOT EXISTS(SELECT 1 FROM public.shopee_cycle_state WHERE channel_account_id='b4027369-5abf-4ac1-ab24-862334fae892' AND lease_id IS NULL AND candidate_order_sn IS NULL)
 OR EXISTS(SELECT 1 FROM public.shopee_cycle_policy_revisions WHERE channel_account_id='b4027369-5abf-4ac1-ab24-862334fae892')
 THEN RAISE EXCEPTION 'unexpected side effects'; END IF;
END $$;
UPDATE public.app_admin_capabilities SET active=false,revoked_at=clock_timestamp() WHERE auth_user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.begin_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',0,'10000000-0000-4000-8000-000000000001','fixture/author')->>'status' IS DISTINCT FROM 'author_refused'
 THEN RAISE EXCEPTION 'revoked author accepted'; END IF;
END $$;
RESET ROLE;

-- Canonical acquisition is invoked through the new private fence.
UPDATE public.shopee_oauth_connections SET shop_status='NORMAL',authorization_expires_at=clock_timestamp()+interval '1 day'
 WHERE channel_account_id='d26c7a30-aa4a-4441-8012-600d70453689';
UPDATE public.shopee_cycle_policy_revisions SET capabilities='{"discover":true,"intake":true,"ship":false,"label":false,"refresh":false}'::jsonb
 WHERE channel_account_id='d26c7a30-aa4a-4441-8012-600d70453689';
DO $$ DECLARE r jsonb; BEGIN
 IF shopee_engine_private.acquire_engine_cycle('b4027369-5abf-4ac1-ab24-862334fae892',1156446003,2047685,'legacy',0)->>'status' IS DISTINCT FROM 'engine_scope_refused'
 OR shopee_engine_private.acquire_engine_cycle('d26c7a30-aa4a-4441-8012-600d70453689',1357031949,2047685,'d11',1)->>'status' IS DISTINCT FROM 'engine_scope_refused'
 THEN RAISE EXCEPTION 'transition/stale generation acquisition accepted'; END IF;
 r:=shopee_engine_private.acquire_engine_cycle('d26c7a30-aa4a-4441-8012-600d70453689',1357031949,2047685,'d11',0);
 IF r->>'status' IS DISTINCT FROM 'acquired' OR r->>'engine_generation' IS DISTINCT FROM '0'
 OR r->>'policy_revision' IS DISTINCT FROM '1'
 THEN RAISE EXCEPTION 'canonical D11 acquisition not preserved: %',r; END IF;
 IF has_function_privilege('service_role','shopee_engine_private.acquire_engine_cycle(uuid,bigint,bigint,text,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'candidate acquisition exposed'; END IF;
END $$;
