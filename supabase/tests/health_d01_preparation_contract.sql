-- Disposable only. Extend the minimal catalog fixture with columns used by the M5 writer.
ALTER TABLE public.health_foods ADD COLUMN canonical_name text, ADD COLUMN is_active boolean DEFAULT true, ADD COLUMN basis_amount numeric, ADD COLUMN basis_unit text, ADD COLUMN energy_kcal numeric, ADD COLUMN protein_g numeric, ADD COLUMN carbohydrate_g numeric, ADD COLUMN fat_g numeric, ADD COLUMN fiber_g numeric, ADD COLUMN sodium_mg numeric, ADD COLUMN source_id uuid, ADD COLUMN source_version text, ADD COLUMN data_quality text;
DO $$
DECLARE a uuid; u uuid; outsider uuid; q uuid:=gen_random_uuid(); k uuid:=gen_random_uuid(); food uuid:=gen_random_uuid(); cr uuid:=gen_random_uuid(); item uuid; meal uuid; converted uuid; d date:=DATE '2026-12-04'; n bigint;
BEGIN
 SELECT id,owner_auth_user_id INTO a,u FROM public.health_athletes LIMIT 1;
 SELECT id INTO outsider FROM auth.users WHERE id<>u LIMIT 1;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 SELECT count(*) INTO n FROM public.health_meal_items WHERE athlete_id=a;
 IF EXISTS(SELECT 1 FROM public.health_meal_items WHERE preparation_method<>'unknown' OR added_fat<>'unknown') THEN RAISE EXCEPTION 'legacy data altered'; END IF;
 item:=public.health_d01_log_quick_meal_preparation(a,d,'other','2 coxas e sobrecoxas',q,'grilled','unknown');
 IF item IS NULL OR public.health_d01_log_quick_meal_preparation(a,d,'other','2 coxas e sobrecoxas',q,'grilled','unknown')<>item THEN RAISE EXCEPTION 'quick replay failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_meal_items WHERE id=item AND item_name_snapshot='2 coxas e sobrecoxas' AND preparation_state='cooked' AND preparation_method='grilled' AND added_fat='unknown' AND energy_kcal_snapshot IS NULL) THEN RAISE EXCEPTION 'preparation lost or invented'; END IF;
 BEGIN
  PERFORM public.health_d01_log_quick_meal_preparation(a,d,'other','2 coxas e sobrecoxas',q,'fried','added');
  RAISE EXCEPTION 'expected rejection';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'request conflict' THEN RAISE; END IF; END;
 PERFORM public.health_d01_plan_meal_preparation(a,d,'other','Frango',k,'roasted','none');
 IF (SELECT count(*) FROM public.health_meal_items WHERE athlete_id=a)<>n+1 THEN RAISE EXCEPTION 'planning became consumption'; END IF;
 PERFORM public.health_d01_resolve_meal(a,k,d,'consumed');
 PERFORM public.health_d01_resolve_meal(a,k,d,'consumed');
 SELECT consumed_item_id INTO converted FROM public.health_d01_meal_intentions WHERE id=k;
 IF NOT EXISTS(SELECT 1 FROM public.health_meal_items WHERE id=converted AND preparation_method='roasted' AND added_fat='none' AND energy_kcal_snapshot IS NULL) THEN RAISE EXCEPTION 'conversion lost preparation'; END IF;
 SELECT meal_log_id INTO meal FROM public.health_meal_items WHERE id=item;
 INSERT INTO public.health_foods(id,canonical_name,basis_amount,basis_unit,energy_kcal,protein_g,fat_g) VALUES(food,'Synthetic food',100,'g',200,15,10);
 item:=public.health_d01_log_catalog_preparation(meal,cr,food,100,'g','weighed','fried','added');
 IF item IS NULL OR public.health_d01_log_catalog_preparation(meal,cr,food,100,'g','weighed','fried','added')<>item THEN RAISE EXCEPTION 'catalog replay failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_meal_items WHERE id=item AND preparation_method='fried' AND added_fat='added' AND energy_kcal_snapshot=200) THEN RAISE EXCEPTION 'catalog preparation or basis incorrect'; END IF;
 IF (SELECT count(*) FROM public.health_meal_items WHERE athlete_id=a)<>n+3 THEN RAISE EXCEPTION 'duplicate writes'; END IF;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 BEGIN
  PERFORM public.health_d01_log_quick_meal_preparation(a,d,'other','unauthorized',gen_random_uuid(),'grilled','none');
  RAISE EXCEPTION 'expected rejection';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'not authorized for athlete' THEN RAISE; END IF; END;
 IF has_function_privilege('anon','public.health_d01_log_quick_meal_preparation(uuid,date,text,text,uuid,text,text)','EXECUTE') OR has_function_privilege('anon','public.health_d01_plan_meal_preparation(uuid,date,text,text,uuid,text,text)','EXECUTE') OR has_function_privilege('anon','public.health_d01_log_catalog_preparation(uuid,uuid,uuid,numeric,text,text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'ACL failure'; END IF;
END $$;
