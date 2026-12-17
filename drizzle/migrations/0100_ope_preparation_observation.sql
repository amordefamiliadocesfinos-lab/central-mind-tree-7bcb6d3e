-- OPE-CAN01 E06.2.2: physical observations, not a cost ledger or stock writer.
CREATE TABLE public.order_preparation_observations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
 separation_id uuid NOT NULL REFERENCES public.order_separation(id) ON DELETE RESTRICT,
 revision integer NOT NULL CHECK(revision>0),
 request_key uuid NOT NULL UNIQUE,
 previous_id uuid REFERENCES public.order_preparation_observations(id) ON DELETE RESTRICT,
 observed_at timestamptz NOT NULL,
 volume_count integer CHECK(volume_count>=0),
 preparation_seconds integer CHECK(preparation_seconds>=0),
 materials jsonb NOT NULL CHECK(jsonb_typeof(materials)='array'),
 notes text NOT NULL CHECK(length(btrim(notes)) BETWEEN 1 AND 1000),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(order_id,revision)
);
--> statement-breakpoint
ALTER TABLE public.order_preparation_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_preparation_observations FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.order_preparation_observations TO authenticated;
CREATE POLICY preparation_admin_read ON public.order_preparation_observations FOR SELECT TO authenticated
 USING (auth.uid() IS NOT NULL AND public.current_app_user_role()='Administrador');
--> statement-breakpoint
CREATE FUNCTION public.record_order_preparation_observation(
 p_order_id uuid,p_request_key uuid,p_previous_id uuid,p_observed_at timestamptz,
 p_volume_count integer,p_preparation_seconds integer,p_materials jsonb,p_notes text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE s record; o record; prior public.order_preparation_observations%ROWTYPE;
 existing public.order_preparation_observations%ROWTYPE; r jsonb; p record; v record;
 normalized jsonb:='[]'::jsonb; k text; seen text[]:='{}'; qty numeric; result uuid; block text; pid uuid; vid uuid; u text;
BEGIN
 IF auth.uid() IS NULL OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'preparation_admin_required'; END IF;
 IF p_request_key IS NULL OR p_observed_at IS NULL OR NOT isfinite(p_observed_at) OR p_observed_at>clock_timestamp()
 OR p_volume_count<0 OR p_preparation_seconds<0 OR p_notes IS NULL OR length(btrim(p_notes)) NOT BETWEEN 1 AND 1000
 OR jsonb_typeof(p_materials) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'preparation_invalid_observation'; END IF;
 IF jsonb_array_length(p_materials)>100 OR (jsonb_array_length(p_materials)=0 AND p_volume_count IS NULL AND p_preparation_seconds IS NULL) THEN RAISE EXCEPTION 'preparation_no_evidence'; END IF;
 SELECT id,created_at,operational_status,deleted_at INTO o FROM public.orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR o.deleted_at IS NOT NULL OR o.operational_status='cancelled' OR p_observed_at<o.created_at THEN RAISE EXCEPTION 'preparation_order_invalid'; END IF;
 SELECT id,separation_status INTO s FROM public.order_separation WHERE order_id=p_order_id FOR UPDATE;
 IF NOT FOUND OR s.separation_status NOT IN ('preparing','finalized') THEN RAISE EXCEPTION 'preparation_requires_existing_separation'; END IF;
 SELECT * INTO existing FROM public.order_preparation_observations WHERE request_key=p_request_key;
 IF FOUND THEN
  IF existing.order_id IS DISTINCT FROM p_order_id OR existing.previous_id IS DISTINCT FROM p_previous_id OR existing.observed_at IS DISTINCT FROM p_observed_at
   OR existing.volume_count IS DISTINCT FROM p_volume_count OR existing.preparation_seconds IS DISTINCT FROM p_preparation_seconds OR existing.notes IS DISTINCT FROM btrim(p_notes)
   OR (SELECT coalesce(jsonb_agg(jsonb_build_object('block',x->>'block','product_id',x->>'product_id','variant_id',x->>'variant_id','quantity',(x->>'quantity')::numeric,'unit',x->>'unit')),'[]'::jsonb) FROM jsonb_array_elements(existing.materials) x)
     IS DISTINCT FROM p_materials THEN RAISE EXCEPTION 'preparation_request_conflict'; END IF;
  RETURN existing.id;
 END IF;
 SELECT * INTO prior FROM public.order_preparation_observations WHERE order_id=p_order_id ORDER BY revision DESC LIMIT 1;
 IF prior.id IS DISTINCT FROM p_previous_id THEN RAISE EXCEPTION 'preparation_revision_conflict'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(p_materials) LOOP
  block:=r->>'block'; pid:=(r->>'product_id')::uuid; vid:=(r->>'variant_id')::uuid; qty:=(r->>'quantity')::numeric; u:=r->>'unit';
  IF block IS NULL OR block NOT IN ('B2','B3') OR pid IS NULL OR qty IS NULL OR qty<=0 OR qty::text IN ('NaN','Infinity','-Infinity') OR u IS NULL OR btrim(u)='' THEN RAISE EXCEPTION 'preparation_material_invalid'; END IF;
  SELECT id,name,unit,variation_mode,is_active,category,deleted_at INTO p FROM public.products WHERE id=pid FOR SHARE;
  IF NOT FOUND OR p.is_active IS NOT TRUE OR p.deleted_at IS NOT NULL OR p.category IS DISTINCT FROM 'Embalagens' THEN RAISE EXCEPTION 'preparation_identity_invalid'; END IF;
  SELECT id,product_id,unit,is_active,variant_name INTO v FROM public.product_variants WHERE id=vid FOR SHARE;
  IF vid IS NOT NULL THEN
   IF NOT FOUND OR v.product_id<>pid OR v.is_active IS NOT TRUE OR p.variation_mode IS DISTINCT FROM 'variacoes_fisicas' OR u IS DISTINCT FROM coalesce(v.unit,p.unit) THEN RAISE EXCEPTION 'preparation_identity_invalid'; END IF;
  ELSIF p.variation_mode IS DISTINCT FROM 'sem_variacao' OR u IS DISTINCT FROM p.unit THEN RAISE EXCEPTION 'preparation_identity_invalid'; END IF;
  IF EXISTS(SELECT 1 FROM public.order_items i WHERE i.order_id=p_order_id AND i.product_id=pid AND i.variant_id IS NOT DISTINCT FROM vid)
   OR EXISTS(SELECT 1 FROM public.order_items i JOIN public.product_components c ON c.product_id=i.product_id AND c.product_variant_id IS NOT DISTINCT FROM i.variant_id WHERE i.order_id=p_order_id AND c.component_id=pid AND c.variant_id IS NOT DISTINCT FROM vid)
   OR pid IN ('c5cd604c-f7aa-45b8-8886-504e2012270e','af7fe3c4-863c-4d1f-9fcd-b4ecb92e5322') THEN RAISE EXCEPTION 'preparation_material_already_in_product_or_sale'; END IF;
  k:=pid::text||':'||coalesce(vid::text,'base'); IF k=ANY(seen) THEN RAISE EXCEPTION 'preparation_duplicate_material'; END IF; seen:=array_append(seen,k);
  normalized:=normalized||jsonb_build_array(jsonb_build_object('block',block,'product_id',pid,'variant_id',vid,'quantity',qty,'unit',u,'name',p.name,'variant_name',CASE WHEN vid IS NOT NULL THEN v.variant_name ELSE NULL END));
 END LOOP;
 INSERT INTO public.order_preparation_observations(order_id,separation_id,revision,request_key,previous_id,observed_at,volume_count,preparation_seconds,materials,notes,created_by)
 VALUES(p_order_id,s.id,coalesce(prior.revision,0)+1,p_request_key,p_previous_id,p_observed_at,p_volume_count,p_preparation_seconds,normalized,btrim(p_notes),auth.uid()) RETURNING id INTO result;
 RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_order_preparation_observation(uuid,uuid,uuid,timestamptz,integer,integer,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_order_preparation_observation(uuid,uuid,uuid,timestamptz,integer,integer,jsonb,text) TO authenticated;
