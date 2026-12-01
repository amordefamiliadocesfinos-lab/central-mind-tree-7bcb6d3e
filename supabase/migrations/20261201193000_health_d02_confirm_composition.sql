-- D02-B: confirm a reviewed composition in one transaction; never overwrite original description.
CREATE FUNCTION public.health_d02_confirm_composition(p_athlete uuid,p_original uuid,p_date date,p_request uuid,p_parts jsonb)
RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE o public.health_meal_items%ROWTYPE; d uuid; ds text; prior record; part jsonb; f uuid; grams numeric; origin text; item uuid; ids uuid[]:='{}'; method text; fat text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.health_can_write_athlete(p_athlete) THEN RAISE EXCEPTION 'not authorized for athlete'; END IF;
 IF p_request IS NULL OR p_date IS NULL OR p_parts IS NULL OR jsonb_typeof(p_parts)<>'array' THEN RAISE EXCEPTION 'invalid composition'; END IF;
 IF jsonb_array_length(p_parts) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'invalid composition'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_athlete::text||':'||p_request::text,0));
 SELECT meal_item_id,payload,event_type INTO prior FROM public.health_meal_item_events WHERE athlete_id=p_athlete AND client_event_id=p_request;
 IF FOUND THEN
  IF prior.event_type<>'corrected' OR prior.payload->>'original_id' IS DISTINCT FROM p_original::text OR prior.payload->>'date' IS DISTINCT FROM p_date::text OR prior.payload->'parts' IS DISTINCT FROM p_parts THEN RAISE EXCEPTION 'request conflict'; END IF;
  RETURN ARRAY(SELECT jsonb_array_elements_text(prior.payload->'new_ids')::uuid);
 END IF;
 SELECT m.food_log_day_id INTO d FROM public.health_meal_items i JOIN public.health_meal_logs m ON m.id=i.meal_log_id AND m.athlete_id=i.athlete_id WHERE i.id=p_original AND i.athlete_id=p_athlete;
 SELECT completeness_status INTO ds FROM public.health_food_log_days WHERE id=d AND athlete_id=p_athlete AND log_date=p_date FOR UPDATE;
 IF NOT FOUND OR ds='complete' THEN RAISE EXCEPTION 'diary unavailable or completed'; END IF;
 SELECT * INTO STRICT o FROM public.health_meal_items WHERE id=p_original AND athlete_id=p_athlete FOR UPDATE;
 IF o.status<>'active' OR o.estimation_method<>'approximate_description' OR o.food_id IS NOT NULL OR o.recipe_version_id IS NOT NULL OR o.quantity IS NOT NULL OR o.energy_kcal_snapshot IS NOT NULL THEN RAISE EXCEPTION 'original not eligible'; END IF;
 FOR part IN SELECT value FROM jsonb_array_elements(p_parts) LOOP
  IF jsonb_typeof(part)<>'object' OR jsonb_typeof(part->'food_id') IS DISTINCT FROM 'string' OR jsonb_typeof(part->'grams') IS DISTINCT FROM 'number' OR jsonb_typeof(part->'origin') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'invalid part'; END IF;
  f:=(part->>'food_id')::uuid; grams:=(part->>'grams')::numeric; origin:=part->>'origin';
  IF grams<=0 OR grams>10000 OR scale(grams)>3 OR origin NOT IN ('declared_quantity','weighed','visual_estimate') THEN RAISE EXCEPTION 'invalid part'; END IF;
  method:=coalesce(part->>'method','unknown'); fat:=coalesce(part->>'fat','unknown');
  -- Catalog writer validates reference, unit, method and fat; calculations use frozen M5 snapshots.
  item:=public.health_d01_log_catalog_preparation(o.meal_log_id,gen_random_uuid(),f,grams,'g',origin,method,fat);
  UPDATE public.health_meal_items SET supersedes_item_id=o.id,correction_reason='Composição revisada pelo usuário' WHERE id=item AND athlete_id=p_athlete;
  ids:=array_append(ids,item);
 END LOOP;
 UPDATE public.health_meal_items SET status='superseded',correction_reason='Composição revisada pelo usuário' WHERE id=o.id AND athlete_id=p_athlete AND status='active';
 INSERT INTO public.health_meal_item_events(athlete_id,meal_item_id,event_type,payload,client_event_id)
 VALUES(p_athlete,o.id,'superseded',jsonb_build_object('superseded_by',to_jsonb(ids)),NULL),
 (p_athlete,ids[1],'corrected',jsonb_build_object('original_id',o.id,'date',p_date,'parts',p_parts,'new_ids',to_jsonb(ids),'reason','D02 confirmed composition'),p_request);
 RETURN ids;
END $$;
REVOKE ALL ON FUNCTION public.health_d02_confirm_composition(uuid,uuid,date,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.health_d02_confirm_composition(uuid,uuid,date,uuid,jsonb) TO authenticated;
