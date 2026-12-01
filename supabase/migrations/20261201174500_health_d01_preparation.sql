-- D01 optional user-declared preparation; unknown is never an inferred value.
ALTER TABLE public.health_meal_items ADD COLUMN preparation_method text NOT NULL DEFAULT 'unknown' CHECK(preparation_method IN ('unknown','grilled','boiled','fried','roasted','air_fryer','raw','sauteed','steamed','mixed','other')), ADD COLUMN added_fat text NOT NULL DEFAULT 'unknown' CHECK(added_fat IN ('unknown','none','added'));
ALTER TABLE public.health_d01_meal_intentions ADD COLUMN preparation_method text NOT NULL DEFAULT 'unknown' CHECK(preparation_method IN ('unknown','grilled','boiled','fried','roasted','air_fryer','raw','sauteed','steamed','mixed','other')), ADD COLUMN added_fat text NOT NULL DEFAULT 'unknown' CHECK(added_fat IN ('unknown','none','added'));
CREATE OR REPLACE FUNCTION public.health_d01_log_quick_meal_preparation(
 p_athlete_id uuid,p_log_date date,p_meal_type text,p_description text,p_client_event_id uuid,p_method text,p_fat text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_day uuid; v_meal uuid; v_status text; v_existing record; v_item uuid; v_name text := btrim(p_description);
BEGIN
 IF NOT public.health_can_write_athlete(p_athlete_id) THEN RAISE EXCEPTION 'not authorized for athlete'; END IF;
 IF p_log_date IS NULL OR p_client_event_id IS NULL OR v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 2000
    OR p_meal_type IS NULL OR p_meal_type NOT IN ('breakfast','lunch','dinner','snack','other') THEN
   RAISE EXCEPTION 'invalid quick meal';
 END IF;
 IF p_method IS NULL OR p_method NOT IN ('unknown','grilled','boiled','fried','roasted','air_fryer','raw','sauteed','steamed','mixed','other') OR p_fat IS NULL OR p_fat NOT IN ('unknown','none','added') THEN RAISE EXCEPTION 'invalid preparation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_athlete_id::text || ':' || p_client_event_id::text,0));
 SELECT i.id,i.item_name_snapshot,i.estimation_method,i.preparation_method,i.added_fat,m.meal_type,d.log_date INTO v_existing
 FROM public.health_meal_item_events e JOIN public.health_meal_items i ON i.id=e.meal_item_id
 JOIN public.health_meal_logs m ON m.id=i.meal_log_id JOIN public.health_food_log_days d ON d.id=m.food_log_day_id
 WHERE e.athlete_id=p_athlete_id AND e.client_event_id=p_client_event_id AND e.event_type='created';
 IF FOUND THEN
   IF v_existing.item_name_snapshot IS DISTINCT FROM v_name OR v_existing.meal_type IS DISTINCT FROM p_meal_type
      OR v_existing.log_date IS DISTINCT FROM p_log_date OR v_existing.estimation_method IS DISTINCT FROM 'approximate_description' OR v_existing.preparation_method IS DISTINCT FROM p_method OR v_existing.added_fat IS DISTINCT FROM p_fat THEN
     RAISE EXCEPTION 'request conflict';
   END IF;
   RETURN v_existing.id;
 END IF;
 INSERT INTO public.health_food_log_days(athlete_id,log_date,completeness_status,registration_level,confidence)
 VALUES(p_athlete_id,p_log_date,'partial','intermediate','moderate') ON CONFLICT(athlete_id,log_date) DO NOTHING;
 SELECT id,completeness_status INTO STRICT v_day,v_status FROM public.health_food_log_days
 WHERE athlete_id=p_athlete_id AND log_date=p_log_date FOR UPDATE;
 IF v_status='complete' THEN RAISE EXCEPTION 'food log day completed'; END IF;
 INSERT INTO public.health_meal_logs(food_log_day_id,athlete_id,meal_type,occurred_at,data_source)
 VALUES(v_day,p_athlete_id,p_meal_type,now(),'USER_REPORTED') RETURNING id INTO v_meal;
 v_item:=public.health_m5_log_meal_item(p_meal_log_id=>v_meal,p_client_event_id=>p_client_event_id,p_item_name=>v_name,p_preparation_state=>CASE WHEN p_method='raw' THEN 'raw' WHEN p_method IN ('grilled','boiled','fried','roasted','air_fryer','sauteed','steamed') THEN 'cooked' ELSE 'unknown' END);
 UPDATE public.health_meal_items SET preparation_method=p_method,added_fat=p_fat WHERE id=v_item AND athlete_id=p_athlete_id;
 UPDATE public.health_meal_item_events SET payload=coalesce(payload,'{}'::jsonb)||jsonb_build_object('preparation_method',p_method,'added_fat',p_fat) WHERE athlete_id=p_athlete_id AND client_event_id=p_client_event_id AND event_type='created';
 RETURN v_item;
END;
$$;

CREATE FUNCTION public.health_d01_plan_meal_preparation(p_athlete_id uuid,p_date date,p_meal_type text,p_description text,p_request uuid,p_method text,p_fat text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.health_d01_meal_intentions%ROWTYPE;
BEGIN
 IF NOT public.health_can_write_athlete(p_athlete_id) THEN RAISE EXCEPTION 'not authorized for athlete'; END IF;
 IF p_request IS NULL OR p_date IS NULL OR p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 2000 OR p_meal_type IS NULL OR p_meal_type NOT IN ('breakfast','lunch','dinner','snack','other') THEN RAISE EXCEPTION 'invalid meal intention'; END IF;
 IF p_method IS NULL OR p_method NOT IN ('unknown','grilled','boiled','fried','roasted','air_fryer','raw','sauteed','steamed','mixed','other') OR p_fat IS NULL OR p_fat NOT IN ('unknown','none','added') THEN RAISE EXCEPTION 'invalid preparation'; END IF;
 INSERT INTO public.health_d01_meal_intentions(id,athlete_id,planned_date,meal_type,description,preparation_method,added_fat)
 VALUES(p_request,p_athlete_id,p_date,p_meal_type,btrim(p_description),p_method,p_fat) ON CONFLICT(id) DO NOTHING;
 SELECT * INTO STRICT v FROM public.health_d01_meal_intentions WHERE id=p_request;
 IF v.athlete_id IS DISTINCT FROM p_athlete_id OR v.planned_date IS DISTINCT FROM p_date OR v.meal_type IS DISTINCT FROM p_meal_type OR v.description IS DISTINCT FROM btrim(p_description) OR v.preparation_method IS DISTINCT FROM p_method OR v.added_fat IS DISTINCT FROM p_fat THEN RAISE EXCEPTION 'request conflict'; END IF;
 RETURN v.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.health_d01_resolve_meal(p_athlete_id uuid,p_intention uuid,p_date date,p_action text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.health_d01_meal_intentions%ROWTYPE; v_item uuid;
BEGIN
 IF NOT public.health_can_write_athlete(p_athlete_id) THEN RAISE EXCEPTION 'not authorized for athlete'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('consumed','cancelled') OR p_date IS NULL THEN RAISE EXCEPTION 'invalid action'; END IF;
 SELECT * INTO STRICT v FROM public.health_d01_meal_intentions WHERE id=p_intention AND athlete_id=p_athlete_id AND planned_date=p_date FOR UPDATE;
 IF v.status=p_action THEN RETURN v.id; END IF;
 IF v.status<>'planned' THEN RAISE EXCEPTION 'intention already resolved'; END IF;
 IF p_action='consumed' THEN
   v_item:=public.health_d01_log_quick_meal_preparation(p_athlete_id,p_date,v.meal_type,v.description,v.id,v.preparation_method,v.added_fat);
 END IF;
 UPDATE public.health_d01_meal_intentions SET status=p_action,consumed_item_id=v_item,resolved_at=now() WHERE id=v.id;
 RETURN v.id;
END;
$$;

REVOKE ALL ON FUNCTION public.health_d01_log_quick_meal_preparation(uuid,date,text,text,uuid,text,text),public.health_d01_plan_meal_preparation(uuid,date,text,text,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.health_d01_log_quick_meal_preparation(uuid,date,text,text,uuid,text,text),public.health_d01_plan_meal_preparation(uuid,date,text,text,uuid,text,text) TO authenticated;
