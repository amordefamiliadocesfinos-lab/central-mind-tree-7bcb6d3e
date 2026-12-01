-- D02-C: preserve D02-B; validate optional household reference in the same transaction.
CREATE OR REPLACE FUNCTION public.health_d02_confirm_composition(p_athlete uuid,p_original uuid,p_date date,p_request uuid,p_parts jsonb)
RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE o public.health_meal_items%ROWTYPE; d uuid; ds text; prior record; part jsonb; f uuid; grams numeric; origin text; item uuid; ids uuid[]:='{}'; method text; fat text; household record; portion_count numeric; household_text text;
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
  household_text:=NULL;
  IF part ? 'portion' THEN
   IF jsonb_typeof(part->'portion') IS DISTINCT FROM 'object' OR jsonb_typeof(part->'portion'->'code') IS DISTINCT FROM 'string' OR jsonb_typeof(part->'portion'->'count') IS DISTINCT FROM 'number' OR origin<>'visual_estimate' THEN RAISE EXCEPTION 'invalid household portion'; END IF;
   portion_count:=(part->'portion'->>'count')::numeric;
   SELECT r.* INTO household FROM (VALUES
   ('rice-white-spoon','3','Arroz, tipo 1, cozido','BRC0018A','Colher de sopa cheia',20,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=2AzHNNWifINK%2Bp7xdNbzVA%3D%3D'),
  ('rice-white-serving','3','Arroz, tipo 1, cozido','BRC0018A','Colher de servir cheia',55,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=2AzHNNWifINK%2Bp7xdNbzVA%3D%3D'),
  ('rice-white-skimmer','3','Arroz, tipo 1, cozido','BRC0018A','Escumadeira cheia',85,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=2AzHNNWifINK%2Bp7xdNbzVA%3D%3D'),
  ('rice-brown-spoon','1','Arroz, integral, cozido','BRC0016A','Colher de sopa cheia',20,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=xUx7kaGWvtxyEPd9EX4wAg%3D%3D'),
  ('rice-brown-serving','1','Arroz, integral, cozido','BRC0016A','Colher de servir cheia',55,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=xUx7kaGWvtxyEPd9EX4wAg%3D%3D'),
  ('rice-brown-skimmer','1','Arroz, integral, cozido','BRC0016A','Escumadeira cheia',85,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=xUx7kaGWvtxyEPd9EX4wAg%3D%3D'),
  ('bean-ladle-full','561','Feijão, carioca, cozido','BRC0001T','Concha cheia',140,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=pIqRrKBm8h1amgooDYSLHw%3D%3D'),
  ('bean-ladle-shallow','561','Feijão, carioca, cozido','BRC0001T','Concha rasa',80,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=pIqRrKBm8h1amgooDYSLHw%3D%3D'),
  ('bean-serving','561','Feijão, carioca, cozido','BRC0001T','Colher de servir cheia',35,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=pIqRrKBm8h1amgooDYSLHw%3D%3D'),
  ('bean-spoon','561','Feijão, carioca, cozido','BRC0001T','Colher de sopa cheia',17,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=pIqRrKBm8h1amgooDYSLHw%3D%3D'),
  ('banana-unit','182','Banana, prata, crua','BRC0011C','Unidade média',40,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=2TForHUFkQoNZIv4AIRJVA%3D%3D'),
  ('egg-unit','488','Ovo, de galinha, inteiro, cozido/10minutos','BRC0010J','Unidade média',50,'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=eLfu6UDeKVunpDwry%2FKA1A%3D%3D')
   ) AS r(code,food_key,food_name,tbca,label,grams,url)
   JOIN public.health_foods hf ON hf.id=f AND hf.source_food_key=r.food_key AND hf.canonical_name=r.food_name AND hf.source_version='TACO 4ª ed. 2011' AND hf.basis_unit='g' AND hf.is_active
   JOIN public.health_food_sources hs ON hs.id=hf.source_id AND hs.source_code='TACO_2011'
   WHERE r.code=part->'portion'->>'code';
   IF NOT FOUND OR portion_count<=0 OR scale(portion_count)>3 OR grams IS DISTINCT FROM round(household.grams*portion_count,3) THEN RAISE EXCEPTION 'invalid household portion'; END IF;
   household_text:=portion_count::text||' × '||household.label||' ('||household.grams::text||' g por medida; TBCA '||household.tbca||'; estimativa)';
  END IF;
  -- Catalog writer validates reference, unit, method and fat; calculations use frozen M5 snapshots.
  item:=public.health_d01_log_catalog_preparation(o.meal_log_id,gen_random_uuid(),f,grams,'g',origin,method,fat);
  UPDATE public.health_meal_items SET supersedes_item_id=o.id,household_measure_text=household_text,correction_reason='Composição revisada pelo usuário' WHERE id=item AND athlete_id=p_athlete;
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
