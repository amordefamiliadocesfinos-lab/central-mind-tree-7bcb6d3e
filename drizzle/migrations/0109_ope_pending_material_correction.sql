-- E05-R: corrige exclusivamente a declaração de consumo ainda não baixada.
-- A conciliação de material e movimentos continua no escritor já existente.
CREATE TABLE public.production_pending_material_corrections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_key uuid NOT NULL UNIQUE,
 incident_id uuid NOT NULL REFERENCES public.operational_incidents(id) ON DELETE RESTRICT,
 production_fact_id uuid NOT NULL REFERENCES public.production_facts(id) ON DELETE RESTRICT,
 consumption_id uuid NOT NULL REFERENCES public.production_fact_consumptions(id) ON DELETE RESTRICT,
 previous_material jsonb NOT NULL,
 corrected_material jsonb NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE public.production_pending_material_corrections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.production_pending_material_corrections FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.production_pending_material_corrections TO authenticated;
CREATE POLICY production_pending_material_corrections_manager_read ON public.production_pending_material_corrections
 FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND public.current_app_user_role() IN ('Administrador','LIDER PRODUÇÃO'));
--> statement-breakpoint
CREATE FUNCTION public.correct_pending_production_material(
 p_incident_id uuid,p_request_key uuid,p_previous_product_id uuid,p_previous_variant_id uuid,p_previous_quantity numeric,
 p_product_id uuid,p_variant_id uuid,p_quantity numeric,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE inc public.operational_incidents%ROWTYPE; fact public.production_facts%ROWTYPE;
 c public.production_fact_consumptions%ROWTYPE; prev public.production_pending_material_corrections%ROWTYPE;
 old_p record; new_p record; new_v record; new_unit text; prior jsonb; corrected jsonb; result uuid;
BEGIN
 PERFORM public.assert_operational_incident_manager();
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'pending_material_manager_required'; END IF;
 IF p_incident_id IS NULL OR p_request_key IS NULL OR p_previous_product_id IS NULL OR p_product_id IS NULL
 OR p_previous_quantity IS NULL OR p_previous_quantity<=0 OR p_previous_quantity::text IN ('NaN','Infinity','-Infinity')
 OR p_quantity IS NULL OR p_quantity<=0 OR p_quantity::text IN ('NaN','Infinity','-Infinity')
 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'pending_material_invalid'; END IF;
 -- Same lock order as the existing incident conciliator; fail rather than race another reconciliation.
 SELECT * INTO inc FROM public.operational_incidents WHERE id=p_incident_id FOR UPDATE NOWAIT;
 IF NOT FOUND OR inc.source_type IS DISTINCT FROM 'production_fact_consumption' OR inc.incident_type IS DISTINCT FROM 'material_shortage'
 OR inc.source_item_id IS NULL OR inc.source_id IS NULL THEN RAISE EXCEPTION 'pending_material_incident_invalid'; END IF;
 SELECT * INTO prev FROM public.production_pending_material_corrections WHERE request_key=p_request_key;
 IF FOUND THEN
   IF prev.incident_id IS DISTINCT FROM p_incident_id
    OR (prev.previous_material->>'product_id')::uuid IS DISTINCT FROM p_previous_product_id
    OR (prev.previous_material->>'variant_id')::uuid IS DISTINCT FROM p_previous_variant_id
    OR (prev.previous_material->>'quantity')::numeric IS DISTINCT FROM p_previous_quantity
    OR (prev.corrected_material->>'product_id')::uuid IS DISTINCT FROM p_product_id
    OR (prev.corrected_material->>'variant_id')::uuid IS DISTINCT FROM p_variant_id
    OR (prev.corrected_material->>'quantity')::numeric IS DISTINCT FROM p_quantity
    OR prev.reason IS DISTINCT FROM btrim(p_reason) THEN RAISE EXCEPTION 'pending_material_request_conflict'; END IF;
   RETURN prev.id;
 END IF;
 SELECT * INTO fact FROM public.production_facts WHERE id=inc.source_id FOR UPDATE NOWAIT;
 IF NOT FOUND OR fact.status IS DISTINCT FROM 'confirmed' OR fact.quantity<=0 OR fact.batch_recipe_id IS NOT NULL THEN RAISE EXCEPTION 'pending_material_fact_invalid'; END IF;
 SELECT * INTO c FROM public.production_fact_consumptions WHERE id=inc.source_item_id AND production_fact_id=fact.id FOR UPDATE NOWAIT;
 IF NOT FOUND OR inc.status NOT IN ('open','in_review') OR c.adjustment_status IS DISTINCT FROM 'pending'
 OR c.quantity_applied IS DISTINCT FROM 0 OR c.quantity_consumed<=0
 OR inc.product_id IS DISTINCT FROM c.component_id OR inc.variant_id IS DISTINCT FROM c.variant_id
 OR inc.expected_quantity IS DISTINCT FROM c.quantity_consumed OR inc.applied_quantity IS DISTINCT FROM 0
 OR inc.pending_quantity IS DISTINCT FROM c.quantity_consumed OR inc.unit IS DISTINCT FROM c.unit_snapshot
 OR c.component_id IS DISTINCT FROM p_previous_product_id OR c.variant_id IS DISTINCT FROM p_previous_variant_id
 OR c.quantity_consumed IS DISTINCT FROM p_previous_quantity THEN RAISE EXCEPTION 'pending_material_changed_or_applied'; END IF;
 SELECT id,name,category INTO old_p FROM public.products WHERE id=c.component_id FOR SHARE;
 SELECT id,name,category,unit,variation_mode,is_active,deleted_at INTO new_p FROM public.products WHERE id=p_product_id FOR SHARE;
 IF NOT FOUND OR new_p.is_active IS NOT TRUE OR new_p.deleted_at IS NOT NULL OR new_p.category IS DISTINCT FROM old_p.category
 OR p_product_id=fact.product_id THEN RAISE EXCEPTION 'pending_material_identity_invalid'; END IF;
 IF p_variant_id IS NOT NULL THEN
   SELECT id,product_id,variant_name,unit,is_active INTO new_v FROM public.product_variants WHERE id=p_variant_id FOR SHARE;
   IF NOT FOUND OR new_v.product_id IS DISTINCT FROM new_p.id OR new_v.is_active IS NOT TRUE OR new_p.variation_mode IS DISTINCT FROM 'variacoes_fisicas' THEN RAISE EXCEPTION 'pending_material_identity_invalid'; END IF;
   new_unit:=coalesce(new_v.unit,new_p.unit);
 ELSE
   IF new_p.variation_mode IS DISTINCT FROM 'sem_variacao' THEN RAISE EXCEPTION 'pending_material_identity_invalid'; END IF;
   new_unit:=new_p.unit;
 END IF;
 IF new_unit IS NULL OR new_unit IS DISTINCT FROM c.unit_snapshot THEN RAISE EXCEPTION 'pending_material_unit_mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.production_fact_consumptions x WHERE x.production_fact_id=fact.id AND x.id<>c.id
   AND x.component_id=p_product_id AND x.variant_id IS NOT DISTINCT FROM p_variant_id) THEN RAISE EXCEPTION 'pending_material_duplicate_identity'; END IF;
 IF c.component_id=p_product_id AND c.variant_id IS NOT DISTINCT FROM p_variant_id AND c.quantity_consumed=p_quantity THEN RAISE EXCEPTION 'pending_material_no_change'; END IF;
 prior:=jsonb_build_object('product_id',c.component_id,'variant_id',c.variant_id,'name',old_p.name,
    'quantity',c.quantity_consumed,'quantity_applied',c.quantity_applied,'qty_per_unit',c.qty_per_unit_snapshot,'unit',c.unit_snapshot);
 corrected:=jsonb_build_object('product_id',p_product_id,'variant_id',p_variant_id,'name',new_p.name,
    'quantity',p_quantity,'qty_per_unit',p_quantity/fact.quantity,'unit',new_unit);
 INSERT INTO public.production_pending_material_corrections(request_key,incident_id,production_fact_id,consumption_id,
    previous_material,corrected_material,reason,created_by)
 VALUES(p_request_key,inc.id,fact.id,c.id,prior,corrected,btrim(p_reason),auth.uid()) RETURNING id INTO result;
 -- Changing adjustment_status to pending reuses the existing incident synchronization trigger.
 UPDATE public.production_fact_consumptions SET component_id=p_product_id,variant_id=p_variant_id,
 quantity_consumed=p_quantity,qty_per_unit_snapshot=p_quantity/fact.quantity,adjustment_status='pending'
 WHERE id=c.id;
 -- The existing trigger refreshes quantities and metadata but not the product/variant identity.
 UPDATE public.operational_incidents SET product_id=p_product_id,variant_id=p_variant_id,unit=new_unit,
   resolution_note='Identidade/quantidade corrigida pelo gestor. Histórico preservado.',updated_at=now()
 WHERE id=inc.id AND source_item_id=c.id AND source_id=fact.id;
 RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.correct_pending_production_material(uuid,uuid,uuid,uuid,numeric,uuid,uuid,numeric,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.correct_pending_production_material(uuid,uuid,uuid,uuid,numeric,uuid,uuid,numeric,text) TO authenticated;
