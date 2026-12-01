-- Disposable only. Keep the canonical writer body/owner; remove direct
-- service-role access to it. Both entrypoints acquire the same account lock.
-- No caller-controlled session flag can authorize an order.
ALTER FUNCTION public.create_shopee_api_order(jsonb,jsonb) SET SCHEMA shopee_engine_private;
REVOKE ALL ON FUNCTION shopee_engine_private.create_shopee_api_order(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE ROLE u03_intake_executor NOLOGIN NOBYPASSRLS;
GRANT USAGE ON SCHEMA public,shopee_engine_private TO u03_intake_executor;
GRANT SELECT ON public.channel_accounts,public.digital_platforms,public.shopee_cycle_policy_revisions,
 public.shopee_cycle_state,public.shopee_cycle_orders,public.shopee_cycle_observations,
 public.marketplace_raw_snapshots,public.marketplace_product_mappings,public.marketplace_product_mapping_items,
 public.products,public.product_variants,public.orders,public.order_items,public.order_separation,
 shopee_engine_private.transitions TO u03_intake_executor;
GRANT SELECT(channel_account_id,environment,shop_id,partner_id,shop_status,authorization_expires_at)
 ON public.shopee_oauth_connections TO u03_intake_executor;
GRANT UPDATE(updated_at) ON public.shopee_cycle_state TO u03_intake_executor;
GRANT INSERT(channel_account_id,time_from,time_to) ON public.shopee_cycle_state TO u03_intake_executor;
CREATE POLICY u03_intake_init ON public.shopee_cycle_state FOR INSERT TO u03_intake_executor
 WITH CHECK(lease_id IS NULL AND lease_expires_at IS NULL AND candidate_order_sn IS NULL AND halted_code IS NULL AND public.read_shopee_engine_scope(channel_account_id)->>'mode'='legacy');
GRANT UPDATE(id) ON public.marketplace_product_mappings,public.marketplace_product_mapping_items,
 public.products,public.product_variants TO u03_intake_executor;
-- Existing tables may enforce RLS. SELECT is limited to this non-login
-- executor, with row-lock privileges but no ability to edit catalog rows.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['channel_accounts','digital_platforms','shopee_cycle_policy_revisions',
 'shopee_cycle_state','shopee_cycle_orders','shopee_cycle_observations','marketplace_raw_snapshots',
 'marketplace_product_mappings','marketplace_product_mapping_items','products','product_variants','orders','order_items','order_separation','shopee_oauth_connections']
 LOOP
 EXECUTE format('CREATE POLICY u03_intake_read ON public.%I FOR SELECT TO u03_intake_executor USING(true)',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['shopee_cycle_state','marketplace_product_mappings','marketplace_product_mapping_items','products','product_variants']
 LOOP
 EXECUTE format('CREATE POLICY u03_intake_lock ON public.%I FOR UPDATE TO u03_intake_executor USING(true) WITH CHECK(false)',t);
 END LOOP;
END $$;
CREATE POLICY u03_intake_transition_read ON shopee_engine_private.transitions FOR SELECT TO u03_intake_executor USING(true);
GRANT EXECUTE ON FUNCTION public.read_shopee_engine_scope(uuid),
 public.read_shopee_cycle_policy(uuid),public.admit_shopee_cycle_policy(uuid,text),
 public.check_shopee_cycle_policy_lease(uuid,uuid,integer,text),public.read_shopee_cycle_observation(uuid,uuid,integer,text),
 shopee_engine_private.create_shopee_api_order(jsonb,jsonb) TO u03_intake_executor;

-- Legacy wrapper preserves the old input/output contract. No automatic
-- fallback to this wrapper from the universal D11 commit.
CREATE FUNCTION shopee_engine_private.create_legacy_order(p_order jsonb,p_items jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid; s jsonb; epoch_now bigint;
BEGIN
 a:=(p_order->>'channel_account_id')::uuid;
 s:=public.read_shopee_engine_scope(a);
 IF s IS NULL OR s->>'mode' IS DISTINCT FROM 'legacy' OR s->>'generation' IS DISTINCT FROM '0'
 THEN RAISE EXCEPTION 'legacy intake outside engine scope' USING ERRCODE='23514'; END IF;
 -- Some old Adão callers never acquired a generic cycle lease. Introduce
 -- only its lock row (no pending candidate or policy), atomically with intake.
 epoch_now:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 INSERT INTO public.shopee_cycle_state(channel_account_id,time_from,time_to)
 VALUES(a,epoch_now-604800,epoch_now-30) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=a FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'legacy intake missing cycle state' USING ERRCODE='23514'; END IF;
 s:=public.read_shopee_engine_scope(a);
 IF s IS NULL OR s->>'mode' IS DISTINCT FROM 'legacy' OR s->>'generation' IS DISTINCT FROM '0'
 THEN RAISE EXCEPTION 'legacy intake outside engine scope' USING ERRCODE='23514'; END IF;
 RETURN shopee_engine_private.create_shopee_api_order(p_order,p_items);
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.create_legacy_order(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION shopee_engine_private.create_legacy_order(jsonb,jsonb) TO service_role;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'u03_intake_executor','SET') OR pg_has_role(current_user,'u03_intake_executor','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT u03_intake_executor TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA shopee_engine_private TO u03_intake_executor;
ALTER FUNCTION shopee_engine_private.create_legacy_order(jsonb,jsonb) OWNER TO u03_intake_executor;
REVOKE CREATE ON SCHEMA shopee_engine_private FROM u03_intake_executor;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR u03_intake_executor FROM %I',current_user);
  IF pg_has_role(current_user,'u03_intake_executor','SET') OR pg_has_role(current_user,'u03_intake_executor','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;

CREATE FUNCTION public.create_shopee_api_order(p_order jsonb,p_items jsonb)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT shopee_engine_private.create_legacy_order($1,$2)
$$;
REVOKE ALL ON FUNCTION public.create_shopee_api_order(jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_shopee_api_order(jsonb,jsonb) TO service_role;
-- The D11 commit body is installed as a restricted private definer in the
-- next source file; the public API remains INVOKER.
