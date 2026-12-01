-- D01: independent, free-text meal intentions; never counted by M5/M6 as consumption.
CREATE TABLE public.health_d01_meal_intentions (
 id uuid PRIMARY KEY,
 athlete_id uuid NOT NULL REFERENCES public.health_athletes(id) ON DELETE CASCADE,
 planned_date date NOT NULL,
 meal_type text NOT NULL CHECK(meal_type IN ('breakfast','lunch','dinner','snack','other')),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 2000),
 status text NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','consumed','cancelled')),
 consumed_item_id uuid REFERENCES public.health_meal_items(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 resolved_at timestamptz,
 CHECK ((status='planned' AND resolved_at IS NULL AND consumed_item_id IS NULL) OR
 (status='cancelled' AND resolved_at IS NOT NULL AND consumed_item_id IS NULL) OR
 (status='consumed' AND resolved_at IS NOT NULL AND consumed_item_id IS NOT NULL))
);
CREATE INDEX health_d01_intentions_athlete_date_idx ON public.health_d01_meal_intentions(athlete_id,planned_date,created_at);
ALTER TABLE public.health_d01_meal_intentions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.health_d01_meal_intentions FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.health_d01_meal_intentions TO authenticated;
CREATE POLICY d01_intentions_read ON public.health_d01_meal_intentions FOR SELECT TO authenticated USING (public.health_can_read_athlete(athlete_id));
CREATE FUNCTION public.health_d01_plan_meal(p_athlete_id uuid,p_date date,p_meal_type text,p_description text,p_request uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.health_d01_meal_intentions%ROWTYPE;
BEGIN
 IF NOT public.health_can_write_athlete(p_athlete_id) THEN RAISE EXCEPTION 'not authorized for athlete'; END IF;
 IF p_request IS NULL OR p_date IS NULL OR p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 2000 OR p_meal_type IS NULL OR p_meal_type NOT IN ('breakfast','lunch','dinner','snack','other') THEN RAISE EXCEPTION 'invalid meal intention'; END IF;
 INSERT INTO public.health_d01_meal_intentions(id,athlete_id,planned_date,meal_type,description)
 VALUES(p_request,p_athlete_id,p_date,p_meal_type,btrim(p_description)) ON CONFLICT(id) DO NOTHING;
 SELECT * INTO STRICT v FROM public.health_d01_meal_intentions WHERE id=p_request;
 IF v.athlete_id IS DISTINCT FROM p_athlete_id OR v.planned_date IS DISTINCT FROM p_date OR v.meal_type IS DISTINCT FROM p_meal_type OR v.description IS DISTINCT FROM btrim(p_description) THEN RAISE EXCEPTION 'request conflict'; END IF;
 RETURN v.id;
END;
$$;
CREATE FUNCTION public.health_d01_resolve_meal(p_athlete_id uuid,p_intention uuid,p_date date,p_action text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.health_d01_meal_intentions%ROWTYPE; v_item uuid;
BEGIN
 IF NOT public.health_can_write_athlete(p_athlete_id) THEN RAISE EXCEPTION 'not authorized for athlete'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('consumed','cancelled') OR p_date IS NULL THEN RAISE EXCEPTION 'invalid action'; END IF;
 SELECT * INTO STRICT v FROM public.health_d01_meal_intentions WHERE id=p_intention AND athlete_id=p_athlete_id AND planned_date=p_date FOR UPDATE;
 IF v.status=p_action THEN RETURN v.id; END IF;
 IF v.status<>'planned' THEN RAISE EXCEPTION 'intention already resolved'; END IF;
 IF p_action='consumed' THEN
   v_item:=public.health_m5_log_quick_meal(p_athlete_id,p_date,v.meal_type,v.description,v.id);
 END IF;
 UPDATE public.health_d01_meal_intentions SET status=p_action,consumed_item_id=v_item,resolved_at=now() WHERE id=v.id;
 RETURN v.id;
END;
$$;
REVOKE ALL ON FUNCTION public.health_d01_plan_meal(uuid,date,text,text,uuid),public.health_d01_resolve_meal(uuid,uuid,date,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.health_d01_plan_meal(uuid,date,text,text,uuid),public.health_d01_resolve_meal(uuid,uuid,date,text) TO authenticated;
