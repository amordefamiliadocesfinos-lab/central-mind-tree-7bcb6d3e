-- Disposable database only; actual M5 core and item RPC are loaded by CI.
DO $$
DECLARE a uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
 req uuid:=gen_random_uuid(); first_id uuid; second_id uuid; d date:=DATE '2026-12-01';
BEGIN
 INSERT INTO auth.users(id) VALUES(u),(outsider);
 INSERT INTO public.health_athletes(id,owner_auth_user_id) VALUES(a,u);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 first_id:=public.health_m5_log_quick_meal(a,d,'lunch','Arroz e frango',req);
 second_id:=public.health_m5_log_quick_meal(a,d,'lunch','Arroz e frango',req);
 IF first_id IS NULL OR first_id<>second_id OR (SELECT count(*) FROM public.health_meal_logs WHERE athlete_id=a)<>1 OR (SELECT count(*) FROM public.health_meal_item_events WHERE athlete_id=a)<>1 THEN RAISE EXCEPTION 'replay failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_meal_items WHERE id=first_id AND item_name_snapshot='Arroz e frango' AND quantity IS NULL AND food_id IS NULL AND energy_kcal_snapshot IS NULL AND confidence='low') THEN RAISE EXCEPTION 'description not preserved'; END IF;
 BEGIN
  PERFORM public.health_m5_log_quick_meal(a,d,'lunch','different',req);
  RAISE EXCEPTION 'expected rejection';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'request conflict' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 BEGIN
  PERFORM public.health_m5_log_quick_meal(a,d,'lunch','unauthorized',gen_random_uuid());
  RAISE EXCEPTION 'expected rejection';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'not authorized for athlete' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 UPDATE public.health_food_log_days SET completeness_status='complete',completed_at=now(),completion_confirmed_by='user' WHERE athlete_id=a AND log_date=d;
 BEGIN
  PERFORM public.health_m5_log_quick_meal(a,d,'lunch','closed',gen_random_uuid());
  RAISE EXCEPTION 'expected rejection';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'food log day completed' THEN RAISE; END IF; END;
END $$;
CREATE FUNCTION public.d01_injected_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected event failure'; END $$;
CREATE TRIGGER d01_injected_failure BEFORE INSERT ON public.health_meal_item_events FOR EACH ROW EXECUTE FUNCTION public.d01_injected_failure();
DO $$
DECLARE a uuid; u uuid; d date:=DATE '2026-12-02';
BEGIN
 SELECT id,owner_auth_user_id INTO a,u FROM public.health_athletes LIMIT 1;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 BEGIN
  PERFORM public.health_m5_log_quick_meal(a,d,'lunch','must rollback',gen_random_uuid());
  RAISE EXCEPTION 'expected rejection';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'injected event failure' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM public.health_food_log_days WHERE athlete_id=a AND log_date=d)
 OR (SELECT count(*) FROM public.health_meal_logs WHERE athlete_id=a)<>1
 OR (SELECT count(*) FROM public.health_meal_items WHERE athlete_id=a)<>1 THEN RAISE EXCEPTION 'partial write'; END IF;
 IF has_function_privilege('anon','public.health_m5_log_quick_meal(uuid,date,text,text,uuid)','EXECUTE') OR NOT has_function_privilege('authenticated','public.health_m5_log_quick_meal(uuid,date,text,text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'ACL failed'; END IF;
END $$;
DROP TRIGGER d01_injected_failure ON public.health_meal_item_events;
DROP FUNCTION public.d01_injected_failure();
