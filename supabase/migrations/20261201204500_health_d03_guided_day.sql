-- D03-A: initialize the first F18 day pattern and chosen meal slots atomically.
-- Existing F18 tables and draft guards remain authoritative. No targets or consumption created.
CREATE FUNCTION public.health_d03_start_day(p_athlete uuid,p_version uuid,p_request uuid,p_name text,p_day_type text,p_meal_types text[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_status text; existing public.health_nutrition_day_patterns%ROWTYPE; typ text; seq integer:=0; label text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.health_can_write_athlete(p_athlete) THEN RAISE EXCEPTION 'not authorized for athlete'; END IF;
 IF p_request IS NULL OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 100 OR p_day_type IS NULL OR p_day_type NOT IN ('default','training','rest','custom') OR p_meal_types IS NULL OR cardinality(p_meal_types) NOT BETWEEN 1 AND 7 OR array_ndims(p_meal_types)<>1 OR array_lower(p_meal_types,1)<>1 OR EXISTS(SELECT 1 FROM unnest(p_meal_types) t WHERE t IS NULL OR t NOT IN ('breakfast','lunch','dinner','snack','pre_workout','post_workout','other')) OR (SELECT count(DISTINCT t) FROM unnest(p_meal_types) t)<>cardinality(p_meal_types) THEN RAISE EXCEPTION 'invalid day structure'; END IF;
 SELECT status INTO v_status FROM public.health_nutrition_plan_versions WHERE id=p_version AND athlete_id=p_athlete FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'plan version unavailable'; END IF;
 SELECT * INTO existing FROM public.health_nutrition_day_patterns WHERE id=p_request;
 IF FOUND THEN
  IF existing.athlete_id IS DISTINCT FROM p_athlete OR existing.plan_version_id IS DISTINCT FROM p_version OR existing.name IS DISTINCT FROM btrim(p_name) OR existing.day_type IS DISTINCT FROM p_day_type OR (SELECT array_agg(m.meal_type ORDER BY m.sequence_order) FROM public.health_nutrition_planned_meals m WHERE m.day_pattern_id=p_request) IS DISTINCT FROM p_meal_types THEN RAISE EXCEPTION 'request conflict'; END IF;
  RETURN existing.id;
 END IF;
 IF v_status<>'draft' THEN RAISE EXCEPTION 'only draft plans can be edited'; END IF;
 IF EXISTS(SELECT 1 FROM public.health_nutrition_day_patterns WHERE plan_version_id=p_version) THEN RAISE EXCEPTION 'day structure already exists; review plan'; END IF;
 INSERT INTO public.health_nutrition_day_patterns(id,plan_version_id,athlete_id,code,name,day_type,sequence_order,is_default) VALUES(p_request,p_version,p_athlete,'DEFAULT',btrim(p_name),p_day_type,1,true);
 FOREACH typ IN ARRAY p_meal_types LOOP
  seq:=seq+1;
  label:=CASE typ WHEN 'breakfast' THEN 'Café da manhã' WHEN 'lunch' THEN 'Almoço' WHEN 'dinner' THEN 'Jantar' WHEN 'snack' THEN 'Lanche' WHEN 'pre_workout' THEN 'Pré-treino' WHEN 'post_workout' THEN 'Pós-treino' ELSE 'Outra refeição' END;
  INSERT INTO public.health_nutrition_planned_meals(day_pattern_id,plan_version_id,athlete_id,meal_type,name,sequence_order) VALUES(p_request,p_version,p_athlete,typ,label,seq);
 END LOOP;
 RETURN p_request;
END $$;
REVOKE ALL ON FUNCTION public.health_d03_start_day(uuid,uuid,uuid,text,text,text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.health_d03_start_day(uuid,uuid,uuid,text,text,text[]) TO authenticated;
