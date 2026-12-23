-- E05: a família funcional é herdada de uma identidade física explicitamente cadastrada.
-- A família comercial não comprova equivalência. Sem vínculo de BOM = automático;
-- vínculo com grupo NULL = escolha explícita de insumo fixo. Ambiguidade nunca substitui.
ALTER TABLE public.bom_supply_group_links ALTER COLUMN supply_group_id DROP NOT NULL;
--> statement-breakpoint
CREATE VIEW public.effective_bom_supply_groups WITH (security_invoker=true) AS
SELECT pc.id AS bom_component_id,
 CASE WHEN bg.bom_component_id IS NOT NULL AND bg.supply_group_id IS NULL THEN 'fixed'
      WHEN bg.bom_component_id IS NOT NULL THEN 'explicit'
      ELSE 'automatic' END AS selection_mode,
 bg.supply_group_id AS configured_group_id,
 COALESCE(eligible.ids,ARRAY[]::uuid[]) AS eligible_group_ids,
 CASE WHEN bg.bom_component_id IS NOT NULL THEN
       CASE WHEN bg.supply_group_id=ANY(eligible.ids) THEN bg.supply_group_id END
      WHEN cardinality(eligible.ids)=1 THEN eligible.ids[1] END AS effective_group_id
FROM public.product_components pc
JOIN public.products p ON p.id=pc.component_id
LEFT JOIN public.product_variants pv ON pv.id=pc.variant_id
LEFT JOIN public.bom_supply_group_links bg ON bg.bom_component_id=pc.id
LEFT JOIN LATERAL (
 SELECT array_agg(DISTINCT sg.id ORDER BY sg.id) AS ids
 FROM public.supply_group_product_links l
 JOIN public.supply_groups sg ON sg.id=l.supply_group_id AND sg.is_active
 WHERE l.is_active AND l.product_id=pc.component_id AND l.variant_id IS NOT DISTINCT FROM pc.variant_id
   AND p.is_active AND p.deleted_at IS NULL AND sg.comparison_unit=COALESCE(pv.unit,p.unit)
   AND ((pc.variant_id IS NULL AND p.variation_mode='sem_variacao') OR
        (pc.variant_id IS NOT NULL AND pv.product_id=p.id AND pv.is_active AND p.variation_mode='variacoes_fisicas'))
) eligible ON true;
--> statement-breakpoint
REVOKE ALL ON public.effective_bom_supply_groups FROM PUBLIC,anon;
GRANT SELECT ON public.effective_bom_supply_groups TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.resolve_production_group_materials(p_product_id uuid,p_variant_id uuid,p_quantity numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE lines jsonb; plan jsonb:='[]'::jsonb; reserved jsonb:='{}'::jsonb;
 line jsonb; candidate record; group_key uuid; remaining numeric; required numeric;
 used numeric; available numeric; take numeric; k text; standard_id uuid; standard_variant uuid; physical_unit text;
BEGIN
 IF p_quantity IS NULL OR p_quantity<=0 OR p_quantity::text IN ('NaN','Infinity','-Infinity') THEN RETURN NULL; END IF;
 SELECT jsonb_agg(jsonb_build_object('line_id',pc.id,'standard_product_id',pc.component_id,
   'standard_variant_id',pc.variant_id,'standard_name',p.name,'standard_variant_name',pv.variant_name,
   'unit',coalesce(pv.unit,p.unit),'qty_per_unit',pc.qty_per_unit,'group_id',sg.id,'group_name',sg.name)
   ORDER BY sg.id NULLS FIRST,pc.component_id,pc.variant_id,pc.id)
 INTO lines
 FROM public.product_components pc JOIN public.products p ON p.id=pc.component_id
 LEFT JOIN public.product_variants pv ON pv.id=pc.variant_id
 LEFT JOIN public.effective_bom_supply_groups effective ON effective.bom_component_id=pc.id
 LEFT JOIN public.supply_groups sg ON sg.id=effective.effective_group_id
 WHERE pc.product_id=p_product_id AND pc.product_variant_id IS NOT DISTINCT FROM p_variant_id;
 -- Ungrouped products keep the exact existing registration path.
 IF lines IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(lines) x WHERE x->>'group_id' IS NOT NULL) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(lines) x WHERE x->>'unit' IS NULL OR (x->>'qty_per_unit')::numeric<0) THEN RETURN NULL; END IF;
 -- Serialize automatic planning for overlapping functional groups in deterministic order.
 -- The existing material writer still locks balances and handles concurrent manual/stock operations.
 FOR group_key IN SELECT DISTINCT (x->>'group_id')::uuid FROM jsonb_array_elements(lines) x
   WHERE x->>'group_id' IS NOT NULL ORDER BY 1
 LOOP PERFORM pg_advisory_xact_lock(hashtextextended('production_supply_group:'||group_key::text,0)); END LOOP;

 FOR line IN SELECT value FROM jsonb_array_elements(lines) LOOP
   standard_id:=(line->>'standard_product_id')::uuid;
   standard_variant:=(line->>'standard_variant_id')::uuid;
   physical_unit:=line->>'unit';
   required:=(line->>'qty_per_unit')::numeric*p_quantity;
   remaining:=required; group_key:=(line->>'group_id')::uuid;
   -- Fixed lines are accounted first to avoid allocating the same available stock twice.
   IF group_key IS NOT NULL AND remaining>0 THEN
     FOR candidate IN
       SELECT * FROM (
         SELECT DISTINCT p.id AS product_id,pv.id AS variant_id,p.name,pv.variant_name,
           coalesce((SELECT sum(i.quantity) FROM public.inventory i WHERE i.product_id=p.id
                 AND i.variant_id IS NOT DISTINCT FROM pv.id AND i.quantity>0),0) AS balance,
           (p.id=standard_id AND pv.id IS NOT DISTINCT FROM standard_variant) AS is_standard
         FROM public.supply_group_product_links l
         JOIN public.supply_groups active_group ON active_group.id=l.supply_group_id AND active_group.is_active AND active_group.comparison_unit=physical_unit
         JOIN public.products p ON p.id=l.product_id AND p.is_active AND p.deleted_at IS NULL
         LEFT JOIN public.product_variants pv ON pv.id=l.variant_id AND pv.product_id=p.id AND pv.is_active
         WHERE l.supply_group_id=group_key AND l.is_active AND p.id<>p_product_id
         AND ((l.variant_id IS NULL AND p.variation_mode='sem_variacao' AND p.unit=physical_unit)
           OR (l.variant_id IS NOT NULL AND pv.id IS NOT NULL AND p.variation_mode='variacoes_fisicas'
                AND coalesce(pv.unit,p.unit)=physical_unit))
       ) q ORDER BY is_standard DESC,balance DESC,product_id,variant_id
     LOOP
       EXIT WHEN remaining<=0;
       k:=candidate.product_id::text||':'||coalesce(candidate.variant_id::text,'base');
       used:=coalesce((reserved->>k)::numeric,0);
       available:=greatest(candidate.balance-used,0);
       take:=least(available,remaining);
       IF take<=0 THEN CONTINUE; END IF;
       plan:=plan||jsonb_build_array(line||jsonb_build_object('product_id',candidate.product_id,
          'variant_id',candidate.variant_id,'selected_name',candidate.name,'selected_variant_name',candidate.variant_name,
          'quantity',take,'basis','automatic_group_available','registered_available_before',available));
       reserved:=jsonb_set(reserved,ARRAY[k],to_jsonb(used+take),true);
       remaining:=remaining-take;
     END LOOP;
   END IF;
   -- Missing amounts are not assigned to a hypothetical alternative. Existing pending flow uses the standard identity.
   -- Preserve fixed and zero rows as in the preexisting writer.
   IF remaining>0 OR required=0 THEN
      k:=standard_id::text||':'||coalesce(standard_variant::text,'base');
      used:=coalesce((reserved->>k)::numeric,0);
      plan:=plan||jsonb_build_array(line||jsonb_build_object('product_id',standard_id,
         'variant_id',standard_variant,'selected_name',line->>'standard_name','selected_variant_name',line->>'standard_variant_name',
         'quantity',remaining,'basis',CASE WHEN group_key IS NULL THEN 'fixed_recipe' WHEN required=0 THEN 'zero_recipe' ELSE 'group_shortfall_standard' END));
      reserved:=jsonb_set(reserved,ARRAY[k],to_jsonb(used+remaining),true);
   END IF;
 END LOOP;
 RETURN plan;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_production_group_materials(uuid,uuid,numeric) FROM PUBLIC,anon,authenticated;
