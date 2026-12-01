-- D01: atomic quick diary entry; reuse M5 item writer and existing access guard.
CREATE OR REPLACE FUNCTION public.health_m5_log_quick_meal(
 p_athlete_id uuid,p_log_date date,p_meal_type text,p_description text,p_client_event_id uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_day uuid; v_meal uuid; v_status text; v_existing record; v_name text := btrim(p_description);
BEGIN
 IF NOT public.health_can_write_athlete(p_athlete_id) THEN RAISE EXCEPTION 'not authorized for athlete'; END IF;
 IF p_log_date IS NULL OR p_client_event_id IS NULL OR v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 2000
    OR p_meal_type IS NULL OR p_meal_type NOT IN ('breakfast','lunch','dinner','snack','other') THEN
   RAISE EXCEPTION 'invalid quick meal';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_athlete_id::text || ':' || p_client_event_id::text,0));
 SELECT i.id,i.item_name_snapshot,i.estimation_method,m.meal_type,d.log_date INTO v_existing
 FROM public.health_meal_item_events e JOIN public.health_meal_items i ON i.id=e.meal_item_id
 JOIN public.health_meal_logs m ON m.id=i.meal_log_id JOIN public.health_food_log_days d ON d.id=m.food_log_day_id
 WHERE e.athlete_id=p_athlete_id AND e.client_event_id=p_client_event_id AND e.event_type='created';
 IF FOUND THEN
   IF v_existing.item_name_snapshot IS DISTINCT FROM v_name OR v_existing.meal_type IS DISTINCT FROM p_meal_type
      OR v_existing.log_date IS DISTINCT FROM p_log_date OR v_existing.estimation_method IS DISTINCT FROM 'approximate_description' THEN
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
 RETURN public.health_m5_log_meal_item(v_meal,p_client_event_id,v_name);
END;
$$;
REVOKE ALL ON FUNCTION public.health_m5_log_quick_meal(uuid,date,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.health_m5_log_quick_meal(uuid,date,text,text,uuid) TO authenticated;
