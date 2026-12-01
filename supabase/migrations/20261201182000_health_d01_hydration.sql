-- D01-H: user-declared beverage volumes, independent of nutrition consumption.
CREATE TABLE public.health_d01_hydration_logs (
 id uuid PRIMARY KEY,
 athlete_id uuid NOT NULL REFERENCES public.health_athletes(id) ON DELETE CASCADE,
 log_date date NOT NULL,
 beverage text NOT NULL CHECK(beverage IN ('water','sparkling_water','coffee','tea','juice','sports_drink','milk','other')),
 volume_ml integer NOT NULL CHECK(volume_ml BETWEEN 1 AND 10000),
 container_label text CHECK(container_label IS NULL OR length(btrim(container_label)) BETWEEN 1 AND 80),
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
 voided_at timestamptz,
 voided_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
 void_reason text,
 CHECK((voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL) OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND length(btrim(void_reason)) BETWEEN 1 AND 200))
);
CREATE INDEX health_d01_hydration_date_idx ON public.health_d01_hydration_logs(athlete_id,log_date,created_at DESC);
CREATE TABLE public.health_d01_hydration_preferences (
 athlete_id uuid PRIMARY KEY REFERENCES public.health_athletes(id) ON DELETE CASCADE,
 water_goal_ml integer CHECK(water_goal_ml BETWEEN 1 AND 10000),
 favorites jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(favorites)='array'),
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT
);
ALTER TABLE public.health_d01_hydration_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.health_d01_hydration_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.health_d01_hydration_logs,public.health_d01_hydration_preferences FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.health_d01_hydration_logs,public.health_d01_hydration_preferences TO authenticated;
CREATE POLICY hydration_log_read ON public.health_d01_hydration_logs FOR SELECT TO authenticated USING(public.health_can_read_athlete(athlete_id));
CREATE POLICY hydration_prefs_read ON public.health_d01_hydration_preferences FOR SELECT TO authenticated USING(public.health_can_read_athlete(athlete_id));
CREATE FUNCTION public.health_d01_log_hydration(p_athlete uuid,p_date date,p_beverage text,p_volume integer,p_container text,p_request uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.health_d01_hydration_logs%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR NOT public.health_can_write_athlete(p_athlete) THEN RAISE EXCEPTION 'not authorized for athlete'; END IF;
 IF p_request IS NULL OR p_date IS NULL OR p_beverage IS NULL OR p_beverage NOT IN ('water','sparkling_water','coffee','tea','juice','sports_drink','milk','other') OR p_volume IS NULL OR p_volume NOT BETWEEN 1 AND 10000 OR (p_container IS NOT NULL AND length(btrim(p_container)) NOT BETWEEN 1 AND 80) THEN RAISE EXCEPTION 'invalid hydration entry'; END IF;
 INSERT INTO public.health_d01_hydration_logs(id,athlete_id,log_date,beverage,volume_ml,container_label)
 VALUES(p_request,p_athlete,p_date,p_beverage,p_volume,btrim(p_container)) ON CONFLICT(id) DO NOTHING;
 SELECT * INTO STRICT v FROM public.health_d01_hydration_logs WHERE id=p_request;
 IF v.athlete_id IS DISTINCT FROM p_athlete OR v.log_date IS DISTINCT FROM p_date OR v.beverage IS DISTINCT FROM p_beverage OR v.volume_ml IS DISTINCT FROM p_volume OR v.container_label IS DISTINCT FROM btrim(p_container) THEN RAISE EXCEPTION 'request conflict'; END IF;
 RETURN v.id;
END $$;
CREATE FUNCTION public.health_d01_void_hydration(p_athlete uuid,p_entry uuid,p_date date,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.health_d01_hydration_logs%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR NOT public.health_can_write_athlete(p_athlete) THEN RAISE EXCEPTION 'not authorized for athlete'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'invalid reason'; END IF;
 SELECT * INTO STRICT v FROM public.health_d01_hydration_logs WHERE id=p_entry AND athlete_id=p_athlete AND log_date=p_date FOR UPDATE;
 IF v.voided_at IS NULL THEN UPDATE public.health_d01_hydration_logs SET voided_at=now(),voided_by=auth.uid(),void_reason=btrim(p_reason) WHERE id=v.id; END IF;
 RETURN v.id;
END $$;
CREATE FUNCTION public.health_d01_save_hydration_preferences(p_athlete uuid,p_goal integer,p_favorites jsonb,p_expected_at timestamptz)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.health_d01_hydration_preferences%ROWTYPE; f jsonb; ts timestamptz;
BEGIN
 IF auth.uid() IS NULL OR NOT public.health_can_write_athlete(p_athlete) THEN RAISE EXCEPTION 'not authorized for athlete'; END IF;
 IF (p_goal IS NOT NULL AND p_goal NOT BETWEEN 1 AND 10000) OR p_favorites IS NULL OR jsonb_typeof(p_favorites)<>'array' THEN RAISE EXCEPTION 'invalid preferences'; END IF;
 IF jsonb_array_length(p_favorites)>8 THEN RAISE EXCEPTION 'too many favorites'; END IF;
 FOR f IN SELECT value FROM jsonb_array_elements(p_favorites) LOOP
  IF jsonb_typeof(f)<>'object' OR jsonb_typeof(f->'label') IS DISTINCT FROM 'string' OR length(btrim(f->>'label')) NOT BETWEEN 1 AND 40 OR jsonb_typeof(f->'ml') IS DISTINCT FROM 'number' OR (f->>'ml') !~ '^[0-9]{1,5}$' OR (f->>'ml')::integer NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'invalid favorite'; END IF;
 END LOOP;
 PERFORM pg_advisory_xact_lock(hashtextextended('hydration-prefs:'||p_athlete::text,0));
 SELECT * INTO v FROM public.health_d01_hydration_preferences WHERE athlete_id=p_athlete FOR UPDATE;
 IF FOUND THEN
  IF v.water_goal_ml IS NOT DISTINCT FROM p_goal AND v.favorites=p_favorites THEN RETURN v.updated_at; END IF;
  IF v.updated_at IS DISTINCT FROM p_expected_at THEN RAISE EXCEPTION 'preferences changed; reload'; END IF;
  UPDATE public.health_d01_hydration_preferences SET water_goal_ml=p_goal,favorites=p_favorites,updated_at=clock_timestamp(),updated_by=auth.uid() WHERE athlete_id=p_athlete RETURNING updated_at INTO ts;
 ELSE
  IF p_expected_at IS NOT NULL THEN RAISE EXCEPTION 'preferences changed; reload'; END IF;
  INSERT INTO public.health_d01_hydration_preferences(athlete_id,water_goal_ml,favorites) VALUES(p_athlete,p_goal,p_favorites) RETURNING updated_at INTO ts;
 END IF;
 RETURN ts;
END $$;
REVOKE ALL ON FUNCTION public.health_d01_log_hydration(uuid,date,text,integer,text,uuid),public.health_d01_void_hydration(uuid,uuid,date,text),public.health_d01_save_hydration_preferences(uuid,integer,jsonb,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.health_d01_log_hydration(uuid,date,text,integer,text,uuid),public.health_d01_void_hydration(uuid,uuid,date,text),public.health_d01_save_hydration_preferences(uuid,integer,jsonb,timestamptz) TO authenticated;
