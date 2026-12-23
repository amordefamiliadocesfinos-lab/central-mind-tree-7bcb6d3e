-- E05: a receita padrão expressa a necessidade; grupos funcionais ativos resolvem o saldo.
-- A identidade realmente lançada permanece nas linhas de consumo. Plano automático fica separado.
ALTER TABLE public.production_facts ADD COLUMN material_selection_snapshot jsonb;
ALTER TABLE public.production_facts ADD CONSTRAINT production_facts_material_selection_snapshot_array
 CHECK (material_selection_snapshot IS NULL OR jsonb_typeof(material_selection_snapshot)='array');
--> statement-breakpoint
CREATE FUNCTION public.resolve_production_group_materials(p_product_id uuid,p_variant_id uuid,p_quantity numeric)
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
 LEFT JOIN public.bom_supply_group_links bg ON bg.bom_component_id=pc.id
 LEFT JOIN public.supply_groups sg ON sg.id=bg.supply_group_id AND sg.is_active
    AND sg.comparison_unit=coalesce(pv.unit,p.unit) AND p.is_active AND p.deleted_at IS NULL
    AND ((pc.variant_id IS NULL AND p.variation_mode='sem_variacao') OR
         (pc.variant_id IS NOT NULL AND pv.product_id=p.id AND pv.is_active AND p.variation_mode='variacoes_fisicas'))
    AND EXISTS(SELECT 1 FROM public.supply_group_product_links x WHERE x.supply_group_id=sg.id
        AND x.is_active AND x.product_id=pc.component_id AND x.variant_id IS NOT DISTINCT FROM pc.variant_id)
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
--> statement-breakpoint
-- Preserve the canonical writers and all physical auto-open hooks. Patch only standard BOM declaration.
-- An explicit real composition in the flexible writer is never overridden.
DO $patch_supply$
DECLARE sig text; def text; old_block text; new_block text; declaration text:='  v_finished_key text;';
 retry_anchor text:='''material_adjustment_required'', EXISTS (';
 result_anchor text:='''material_adjustment_required'', jsonb_array_length(v_shortages) > 0,';
BEGIN
 old_block:=$old$
  INSERT INTO public.production_fact_consumptions(
    production_fact_id, component_id, variant_id,
    qty_per_unit_snapshot, quantity_consumed, quantity_applied,
    adjustment_status, unit_snapshot
  )
  SELECT
    v_fact_id,
    pc.component_id,
    pc.variant_id,
    sum(pc.qty_per_unit),
    sum(pc.qty_per_unit * p_quantity),
    0,
    CASE WHEN sum(pc.qty_per_unit * p_quantity) <= 0 THEN 'applied' ELSE 'pending' END,
    COALESCE(pv.unit, p.unit)
  FROM public.product_components pc
  JOIN public.products p ON p.id = pc.component_id
  LEFT JOIN public.product_variants pv ON pv.id = pc.variant_id
  WHERE pc.product_id = p_product_id
    AND pc.product_variant_id IS NOT DISTINCT FROM p_variant_id
  GROUP BY pc.component_id, pc.variant_id, p.unit, pv.unit;$old$;
 old_block:=ltrim(old_block,E'\n');
 new_block:=$new$
  v_auto_supply_plan:=public.resolve_production_group_materials(p_product_id,p_variant_id,p_quantity);
  IF v_auto_supply_plan IS NULL THEN
$new$||old_block||$new$

  ELSE
    UPDATE public.production_facts SET material_selection_snapshot=v_auto_supply_plan WHERE id=v_fact_id;
    INSERT INTO public.production_fact_consumptions(
      production_fact_id, component_id, variant_id, qty_per_unit_snapshot, quantity_consumed,
      quantity_applied, adjustment_status, unit_snapshot)
    SELECT v_fact_id,(x->>'product_id')::uuid,(x->>'variant_id')::uuid,
      sum((x->>'quantity')::numeric)/p_quantity,sum((x->>'quantity')::numeric),0,
      CASE WHEN sum((x->>'quantity')::numeric)<=0 THEN 'applied' ELSE 'pending' END,x->>'unit'
    FROM jsonb_array_elements(v_auto_supply_plan) x
    GROUP BY (x->>'product_id')::uuid,(x->>'variant_id')::uuid,x->>'unit';
  END IF;$new$;

 FOREACH sig IN ARRAY ARRAY[
 'public.register_production_fact(uuid,uuid,numeric,text,text,uuid,text,uuid,timestamptz)',
 'public.register_production_fact_flexible(uuid,uuid,numeric,text,jsonb,text,uuid,text,uuid,timestamptz)'
 ] LOOP
  IF to_regprocedure(sig) IS NULL THEN RAISE EXCEPTION 'supply_writer_missing: %',sig; END IF;
  def:=pg_get_functiondef(to_regprocedure(sig));
  IF position('resolve_production_group_materials' IN def)>0 OR position('ensure_biscuit_production_material' IN def)=0
    OR length(def)-length(replace(def,old_block,''))<>length(old_block)
    OR length(def)-length(replace(def,declaration,''))<>length(declaration)
    OR length(def)-length(replace(def,retry_anchor,''))<>2*length(retry_anchor)
    OR length(def)-length(replace(def,result_anchor,''))<>length(result_anchor)
  THEN RAISE EXCEPTION 'supply_writer_anchor_changed: %',sig; END IF;
  def:=replace(def,declaration,declaration||E'\n  v_auto_supply_plan jsonb;');
  def:=replace(def,old_block,new_block);
  def:=replace(def,retry_anchor,'''material_selection_snapshot'', v_existing.material_selection_snapshot, '||retry_anchor);
  def:=replace(def,result_anchor,'''material_selection_snapshot'', v_auto_supply_plan, '||result_anchor);
  EXECUTE def;
 END LOOP;
END $patch_supply$;
