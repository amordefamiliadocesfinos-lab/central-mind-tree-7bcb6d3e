-- Disposable only. Existing D01 atomic contract precedes this test.
DO $$
DECLARE a uuid; u uuid; outsider uuid; q uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); d date:=DATE '2026-12-03'; n bigint;
BEGIN
 SELECT id,owner_auth_user_id INTO a,u FROM public.health_athletes LIMIT 1;
 SELECT id INTO outsider FROM auth.users WHERE id<>u LIMIT 1;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 SELECT count(*) INTO n FROM public.health_meal_items WHERE athlete_id=a;
 IF public.health_d01_plan_meal(a,d,'other','Arroz e frango',q)<>q OR public.health_d01_plan_meal(a,d,'other','Arroz e frango',q)<>q THEN RAISE EXCEPTION 'plan replay failed'; END IF;
 IF (SELECT count(*) FROM public.health_meal_items WHERE athlete_id=a)<>n OR EXISTS(SELECT 1 FROM public.health_food_log_days WHERE athlete_id=a AND log_date=d) THEN RAISE EXCEPTION 'planning became consumption'; END IF;
 PERFORM public.health_d01_plan_meal(a,d,'other','cancel me',c);
 PERFORM public.health_d01_resolve_meal(a,c,d,'cancelled');
 IF NOT EXISTS(SELECT 1 FROM public.health_d01_meal_intentions WHERE id=c AND status='cancelled' AND consumed_item_id IS NULL) THEN RAISE EXCEPTION 'cancellation failed'; END IF;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 BEGIN
  PERFORM public.health_d01_resolve_meal(a,q,d,'consumed');
  RAISE EXCEPTION 'expected rejection';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'not authorized for athlete' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.health_d01_resolve_meal(a,q,d,'consumed');
 PERFORM public.health_d01_resolve_meal(a,q,d,'consumed');
 IF (SELECT count(*) FROM public.health_meal_items WHERE athlete_id=a)<>n+1 OR NOT EXISTS(SELECT 1 FROM public.health_d01_meal_intentions i JOIN public.health_meal_items m ON m.id=i.consumed_item_id WHERE i.id=q AND i.status='consumed' AND m.athlete_id=a AND m.item_name_snapshot='Arroz e frango' AND m.energy_kcal_snapshot IS NULL) THEN RAISE EXCEPTION 'consumption conversion failed'; END IF;
 IF has_table_privilege('anon','public.health_d01_meal_intentions','SELECT') OR has_table_privilege('authenticated','public.health_d01_meal_intentions','INSERT') OR has_table_privilege('authenticated','public.health_d01_meal_intentions','UPDATE') OR NOT has_table_privilege('authenticated','public.health_d01_meal_intentions','SELECT') THEN RAISE EXCEPTION 'ACL failure'; END IF;
 IF has_function_privilege('anon','public.health_d01_plan_meal(uuid,date,text,text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'RPC ACL failure'; END IF;
END $$;
