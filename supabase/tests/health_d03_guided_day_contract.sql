-- Disposable Gate B for F18 + D03-A. No hosted identity or personal data.
DO $$
DECLARE u uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); v uuid; v2 uuid; req uuid:=gen_random_uuid(); m uuid; f uuid; item uuid; alt uuid; n bigint;
BEGIN
 INSERT INTO auth.users(id) VALUES(u),(outsider);
 INSERT INTO public.health_athletes(id,owner_auth_user_id) VALUES(a,u),(b,outsider);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 SELECT plan_version_id INTO v FROM public.health_m5_create_nutrition_plan_draft(a,'Plano teste',NULL,NULL,'custom','V1');
 SELECT plan_version_id INTO v2 FROM public.health_m5_create_nutrition_plan_draft(a,'Outro teste',NULL,NULL,'custom','V1');
 PERFORM public.health_d03_start_day(a,v,req,'Dia de treino','training',ARRAY['breakfast','lunch','dinner']);
 PERFORM public.health_d03_start_day(a,v,req,'Dia de treino','training',ARRAY['breakfast','lunch','dinner']);
 IF (SELECT count(*) FROM public.health_nutrition_day_patterns WHERE plan_version_id=v)<>1 OR (SELECT array_agg(meal_type ORDER BY sequence_order) FROM public.health_nutrition_planned_meals WHERE day_pattern_id=req) IS DISTINCT FROM ARRAY['breakfast','lunch','dinner'] THEN RAISE EXCEPTION 'starter structure or replay failed'; END IF;
 IF EXISTS(SELECT 1 FROM public.health_nutrition_targets WHERE athlete_id=a) OR EXISTS(SELECT 1 FROM public.health_food_log_days WHERE athlete_id=a) OR EXISTS(SELECT 1 FROM public.health_nutrition_planned_items WHERE athlete_id=a) THEN RAISE EXCEPTION 'invented target, item or consumption'; END IF;
 BEGIN PERFORM public.health_d03_start_day(a,v,req,'Dia alterado','training',ARRAY['breakfast']); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'request conflict' THEN RAISE; END IF; END;
 BEGIN PERFORM public.health_d03_start_day(a,v,gen_random_uuid(),'Dia novo','rest',ARRAY['lunch']); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'day structure already exists; review plan' THEN RAISE; END IF; END;
 BEGIN PERFORM public.health_d03_start_day(a,v2,gen_random_uuid(),'Dia inválido','rest',ARRAY['lunch','lunch']); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'invalid day structure' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM public.health_nutrition_day_patterns WHERE plan_version_id=v2) THEN RAISE EXCEPTION 'invalid request created data'; END IF;
 SELECT id INTO m FROM public.health_nutrition_planned_meals WHERE day_pattern_id=req AND meal_type='lunch';
 SELECT id INTO f FROM public.health_foods WHERE source_food_key='3' LIMIT 1;
 IF f IS NULL THEN RAISE EXCEPTION 'fixture reference missing'; END IF;
 INSERT INTO public.health_nutrition_planned_items(planned_meal_id,plan_version_id,athlete_id,sequence_order,source_kind,food_id,quantity,unit_code) VALUES(m,v,a,1,'food',f,150,'g') RETURNING id INTO item;
 INSERT INTO public.health_nutrition_item_alternatives(planned_item_id,plan_version_id,athlete_id,sequence_order,source_kind,food_id,quantity,unit_code) VALUES(item,v,a,1,'food',f,100,'g') RETURNING id INTO alt;
 IF NOT EXISTS(SELECT 1 FROM public.health_nutrition_planned_items WHERE id=item AND energy_kcal_snapshot=192 AND protein_g_snapshot=3.75) OR NOT EXISTS(SELECT 1 FROM public.health_nutrition_item_alternatives WHERE id=alt AND energy_kcal_snapshot=128) THEN RAISE EXCEPTION 'F18 snapshot failed'; END IF;
 INSERT INTO public.health_nutrition_targets(plan_version_id,athlete_id,energy_kcal_min) VALUES(v,a,2000);
 PERFORM public.health_m5_publish_nutrition_plan_version(v);
 BEGIN UPDATE public.health_nutrition_planned_items SET quantity=200 WHERE id=item; RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'published nutrition prescription is immutable%' THEN RAISE; END IF; END;
 BEGIN PERFORM public.health_d03_start_day(a,v,gen_random_uuid(),'Dia novo','rest',ARRAY['lunch']); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'only draft plans can be edited' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 BEGIN PERFORM public.health_d03_start_day(a,v2,gen_random_uuid(),'Dia invasor','rest',ARRAY['lunch']); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'not authorized for athlete' THEN RAISE; END IF; END;
 IF has_function_privilege('anon','public.health_d03_start_day(uuid,uuid,uuid,text,text,text[])','EXECUTE') OR NOT has_function_privilege('authenticated','public.health_d03_start_day(uuid,uuid,uuid,text,text,text[])','EXECUTE') THEN RAISE EXCEPTION 'starter ACL failed'; END IF;
 SELECT count(*) INTO n FROM pg_class WHERE oid IN ('public.health_nutrition_day_patterns'::regclass,'public.health_nutrition_planned_meals'::regclass,'public.health_nutrition_planned_items'::regclass,'public.health_nutrition_item_alternatives'::regclass) AND relrowsecurity;
 IF n<>4 THEN RAISE EXCEPTION 'F18 RLS missing'; END IF;
END $$;
