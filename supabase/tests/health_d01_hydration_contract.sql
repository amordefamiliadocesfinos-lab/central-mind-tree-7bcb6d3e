-- Disposable test; no production data.
DO $$
DECLARE a uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); q uuid:=gen_random_uuid(); k uuid:=gen_random_uuid(); ts timestamptz; d date:=date '2026-12-05'; n bigint;
BEGIN
 INSERT INTO auth.users(id) VALUES(u),(outsider);
 INSERT INTO public.health_athletes(id,owner_auth_user_id) VALUES(a,u);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 SELECT count(*) INTO n FROM public.health_meal_items;
 PERFORM public.health_d01_log_hydration(a,d,'water',200,'Copo',q);
 PERFORM public.health_d01_log_hydration(a,d,'water',200,'Copo',q);
 PERFORM public.health_d01_log_hydration(a,d,'coffee',150,NULL,k);
 IF (SELECT count(*) FROM public.health_d01_hydration_logs WHERE athlete_id=a)<>2 OR (SELECT sum(volume_ml) FROM public.health_d01_hydration_logs WHERE athlete_id=a AND voided_at IS NULL)<>350 OR (SELECT sum(volume_ml) FROM public.health_d01_hydration_logs WHERE athlete_id=a AND beverage IN ('water','sparkling_water') AND voided_at IS NULL)<>200 THEN RAISE EXCEPTION 'hydration totals/replay failed'; END IF;
 IF (SELECT count(*) FROM public.health_meal_items)<>n OR EXISTS(SELECT 1 FROM public.health_food_log_days WHERE athlete_id=a) THEN RAISE EXCEPTION 'hydration wrote nutrition'; END IF;
 BEGIN PERFORM public.health_d01_log_hydration(a,d,'water',300,'Copo',q); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'request conflict' THEN RAISE; END IF; END;
 BEGIN PERFORM public.health_d01_log_hydration(a,d,'water',0,NULL,gen_random_uuid()); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'invalid hydration entry' THEN RAISE; END IF; END;
 PERFORM public.health_d01_void_hydration(a,k,d,'Correção');
 PERFORM public.health_d01_void_hydration(a,k,d,'Correção');
 IF NOT EXISTS(SELECT 1 FROM public.health_d01_hydration_logs WHERE id=k AND voided_at IS NOT NULL AND voided_by=u AND void_reason='Correção') THEN RAISE EXCEPTION 'void history lost'; END IF;
 ts:=public.health_d01_save_hydration_preferences(a,NULL,'[{"label":"Minha garrafa","ml":1000}]'::jsonb,NULL);
 IF ts IS NULL OR NOT EXISTS(SELECT 1 FROM public.health_d01_hydration_preferences WHERE athlete_id=a AND water_goal_ml IS NULL AND favorites->0->>'ml'='1000') THEN RAISE EXCEPTION 'optional prefs failed'; END IF;
 PERFORM public.health_d01_save_hydration_preferences(a,2000,'[{"label":"Minha garrafa","ml":750}]'::jsonb,ts);
 BEGIN PERFORM public.health_d01_save_hydration_preferences(a,2500,'[]'::jsonb,ts); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'preferences changed; reload' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 BEGIN PERFORM public.health_d01_log_hydration(a,d,'water',200,NULL,gen_random_uuid()); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'not authorized for athlete' THEN RAISE; END IF; END;
 BEGIN PERFORM public.health_d01_void_hydration(a,q,d,'Unauthorized'); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'not authorized for athlete' THEN RAISE; END IF; END;
 IF has_table_privilege('anon','public.health_d01_hydration_logs','SELECT') OR has_table_privilege('authenticated','public.health_d01_hydration_logs','INSERT') OR has_table_privilege('authenticated','public.health_d01_hydration_logs','UPDATE') OR NOT has_table_privilege('authenticated','public.health_d01_hydration_logs','SELECT') OR has_function_privilege('anon','public.health_d01_log_hydration(uuid,date,text,integer,text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'ACL failed'; END IF;
END $$;
