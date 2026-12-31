-- OPE E08-R10: on-demand composition of intermediate products, preserving physical movements.
-- Derived inputs use a versioned reference yield; they are never standalone measured batch facts.
ALTER TABLE public.production_facts ADD COLUMN IF NOT EXISTS integrated_consumption_snapshot jsonb;
--> statement-breakpoint
ALTER TABLE public.product_batch_recipes ADD COLUMN IF NOT EXISTS reference_yield_basis text;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.integrated_expand_line(
 p_root uuid,p_line jsonb,p_reserved jsonb,p_path text[]
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $expand$
DECLARE pid uuid:=(p_line->>'standard_product_id')::uuid; vid uuid:=(p_line->>'standard_variant_id')::uuid;
 qty numeric:=(p_line->>'qty_per_batch')::numeric; u text:=p_line->>'unit'; key text;
 item record; r public.product_batch_recipes%ROWTYPE; child record; childline jsonb; step jsonb;
 ready numeric:=0; available numeric; shortage numeric; used numeric;
 next_reserved jsonb:=p_reserved; ready_reserved jsonb; ready_lines jsonb; candidate record; k text; group_key uuid:=(p_line->>'group_id')::uuid; extra numeric; result_lines jsonb:='[]'; traces jsonb:='[]';
 raw_lines jsonb:='[]'; selected_yield numeric; theoretical_mass numeric:=0; all_g boolean:=true;
 yield_basis text; yield_fact_id uuid; measured record; reason text; normalization numeric; group_ids uuid[]; candidate_group uuid;
BEGIN
 key:=pid::text||':'||coalesce(vid::text,'base');
 IF qty IS NULL OR qty<0 OR qty::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'invalid_integrated_quantity'; END IF;
 SELECT p.*,v.variant_name,coalesce(v.unit,p.unit) physical_unit INTO item
 FROM public.products p LEFT JOIN public.product_variants v ON v.id=vid AND v.product_id=p.id AND v.is_active
 WHERE p.id=pid AND p.is_active AND p.deleted_at IS NULL AND ((p.variation_mode='sem_variacao' AND vid IS NULL) OR (p.variation_mode='variacoes_fisicas' AND vid IS NOT NULL AND v.id IS NOT NULL));
 IF NOT FOUND OR u IS DISTINCT FROM item.physical_unit THEN
   RETURN jsonb_build_object('blocked',true,'reason','integrated_identity_review');
 END IF;
 IF key=ANY(p_path) OR cardinality(p_path)>=20 THEN RETURN jsonb_build_object('blocked',true,'reason','integrated_cycle_review'); END IF;
 IF qty=0 OR NOT coalesce(item.is_manufactured AND item.is_intermediate,false) THEN
   RETURN jsonb_build_object('blocked',false,'lines',jsonb_build_array(p_line),'reserved',p_reserved,'traces','[]'::jsonb);
 END IF;
 -- Ready stock first, locked until the canonical writer consumes it. No synthetic batch movement.
 PERFORM i.id FROM public.inventory i WHERE i.product_id=pid AND i.variant_id IS NOT DISTINCT FROM vid AND i.quantity>0 ORDER BY i.id FOR UPDATE;
 SELECT coalesce(sum(i.quantity),0) INTO available FROM public.inventory i WHERE i.product_id=pid AND i.variant_id IS NOT DISTINCT FROM vid AND i.quantity>0;
 used:=coalesce((p_reserved->>key)::numeric,0);
 ready:=least(qty,greatest(available-used,0));shortage:=qty-ready;
 IF ready>0 THEN
   result_lines:=jsonb_build_array(p_line||jsonb_build_object('qty_per_batch',ready,'group_id',NULL,'integrated_basis','ready_stock'));
   next_reserved:=jsonb_set(next_reserved,ARRAY[key],to_jsonb(used+ready),true);
 END IF;
 -- If the nested recipe explicitly belongs to a compatible functional group,
 -- use ready equivalent intermediates before expanding the standard shortage.
 IF group_key IS NOT NULL AND shortage>0 THEN
   FOR candidate IN SELECT DISTINCT p.id,p.name,v.id variant_id,v.variant_name,coalesce((SELECT sum(i.quantity) FROM public.inventory i WHERE i.product_id=p.id AND i.variant_id IS NOT DISTINCT FROM v.id AND i.quantity>0),0) balance
     FROM public.supply_group_product_links l JOIN public.supply_groups g ON g.id=l.supply_group_id AND g.is_active AND g.comparison_unit=u
     JOIN public.products p ON p.id=l.product_id AND p.is_active AND p.deleted_at IS NULL AND p.is_manufactured AND p.is_intermediate
     LEFT JOIN public.product_variants v ON v.id=l.variant_id AND v.product_id=p.id AND v.is_active
     WHERE l.is_active AND l.supply_group_id=group_key AND NOT(p.id=pid AND l.variant_id IS NOT DISTINCT FROM vid)
       AND ((l.variant_id IS NULL AND p.variation_mode='sem_variacao' AND p.unit=u) OR (l.variant_id IS NOT NULL AND v.id IS NOT NULL AND p.variation_mode='variacoes_fisicas' AND coalesce(v.unit,p.unit)=u))
     ORDER BY balance DESC,p.id,v.id
   LOOP
     EXIT WHEN shortage<=0;
     k:=candidate.id::text||':'||coalesce(candidate.variant_id::text,'base');
     IF k=ANY(p_path) THEN CONTINUE; END IF;
     PERFORM i.id FROM public.inventory i WHERE i.product_id=candidate.id AND i.variant_id IS NOT DISTINCT FROM candidate.variant_id AND i.quantity>0 ORDER BY i.id FOR UPDATE;
     SELECT coalesce(sum(i.quantity),0) INTO available FROM public.inventory i WHERE i.product_id=candidate.id AND i.variant_id IS NOT DISTINCT FROM candidate.variant_id AND i.quantity>0;
     used:=coalesce((next_reserved->>k)::numeric,0); extra:=least(shortage,greatest(available-used,0));
     IF extra>0 THEN
       result_lines:=result_lines||jsonb_build_array(p_line||jsonb_build_object('standard_product_id',candidate.id,'standard_variant_id',candidate.variant_id,'standard_name',candidate.name,'standard_variant_name',candidate.variant_name,'qty_per_batch',extra,'group_id',NULL,'integrated_basis','ready_group_stock'));
       next_reserved:=jsonb_set(next_reserved,ARRAY[k],to_jsonb(used+extra),true);ready:=ready+extra;shortage:=shortage-extra;
     END IF;
   END LOOP;
 END IF;
 ready_reserved:=next_reserved;ready_lines:=result_lines;
 IF shortage=0 THEN
   RETURN jsonb_build_object('blocked',false,'lines',result_lines,'reserved',next_reserved,'traces',jsonb_build_array(jsonb_build_object('reason','integrated_ready_stock','componentId',pid,'variantId',vid,'componentName',item.name,'variantName',item.variant_name,'quantity',qty,'readyQuantity',ready,'outputQty',0,'unit',u)));
 END IF;
 -- Do not guess between recipes or map by label.
 IF (SELECT count(*) FROM public.product_batch_recipes x WHERE x.output_product_id=pid AND x.output_variant_id IS NOT DISTINCT FROM vid)<>1 THEN reason:='integrated_recipe_identity_pending';
 ELSE
   SELECT * INTO r FROM public.product_batch_recipes x WHERE x.output_product_id=pid AND x.output_variant_id IS NOT DISTINCT FROM vid FOR SHARE;
   IF r.batch_output_unit IS DISTINCT FROM u THEN reason:='integrated_output_unit_pending';
   ELSIF EXISTS(SELECT 1 FROM public.product_batch_recipe_items i WHERE i.recipe_id=r.id AND (i.qty IS NULL OR i.qty<0 OR i.qty::text IN ('NaN','Infinity','-Infinity'))) THEN reason:='integrated_recipe_quantity_pending';
   ELSE
     FOR child IN SELECT i.*,p.name child_name,p.is_active child_active,p.deleted_at child_deleted,p.variation_mode,p.attributes,p.unit product_unit,p.is_intermediate,p.is_manufactured,
             v.id child_variant,v.product_id variant_product,v.is_active variant_active,v.variant_name,coalesce(v.unit,p.unit) physical_unit
       FROM public.product_batch_recipe_items i LEFT JOIN public.products p ON p.id=i.component_product_id
       LEFT JOIN public.product_variants v ON v.id=i.component_variant_id
       WHERE i.recipe_id=r.id AND i.qty>0 ORDER BY i.id
     LOOP
       IF child.component_product_id IS NULL OR child.mapping_status IS DISTINCT FROM 'mapeado' OR coalesce(child.relation,'quantidade')<>'quantidade'
          OR child.child_active IS NOT TRUE OR child.child_deleted IS NOT NULL
          OR NOT coalesce((child.variation_mode='sem_variacao' AND child.component_variant_id IS NULL) OR (child.variation_mode='variacoes_fisicas' AND child.child_variant IS NOT NULL AND child.variant_product=child.component_product_id AND child.variant_active),false)
       THEN reason:='integrated_recipe_mapping_pending'; EXIT; END IF;
       normalization:=public.batch_recipe_stock_qty(child.qty,child.unit,child.physical_unit,child.component_variant_id,child.attributes);
       IF normalization IS NULL OR normalization<=0 OR normalization::text IN ('NaN','Infinity','-Infinity') THEN reason:='integrated_recipe_unit_pending'; EXIT; END IF;
       IF child.physical_unit='g' THEN theoretical_mass:=theoretical_mass+normalization; ELSE all_g:=false; END IF;
       SELECT array_agg(DISTINCT g.id ORDER BY g.id) INTO group_ids FROM public.supply_group_product_links l JOIN public.supply_groups g ON g.id=l.supply_group_id AND g.is_active AND g.comparison_unit=child.physical_unit
       WHERE l.is_active AND l.product_id=child.component_product_id AND l.variant_id IS NOT DISTINCT FROM child.component_variant_id;
       candidate_group:=CASE WHEN cardinality(group_ids)=1 THEN group_ids[1] END;
       raw_lines:=raw_lines||jsonb_build_array(jsonb_build_object('line_id',child.id,'source','integrated_recipe_item','recipe_id',r.id,'recipe_qty',child.qty,'recipe_unit',child.unit,
         'standard_product_id',child.component_product_id,'standard_variant_id',child.component_variant_id,'standard_name',child.child_name,'standard_variant_name',child.variant_name,
         'unit',child.physical_unit,'qty_per_batch',normalization,'group_id',candidate_group,'unit_conversion',public.batch_recipe_litre_conversion(child.unit,child.physical_unit,child.component_variant_id,child.attributes)));
     END LOOP;
     IF reason IS NULL AND jsonb_array_length(raw_lines)=0 THEN reason:='integrated_recipe_empty'; END IF;
     IF reason IS NULL AND EXISTS(SELECT 1 FROM jsonb_array_elements(raw_lines) x GROUP BY x->>'standard_product_id',x->>'standard_variant_id' HAVING count(*)>1) THEN reason:='integrated_recipe_duplicate_identity'; END IF;
     IF reason IS NULL THEN
       IF r.batch_output_qty>0 AND r.batch_output_qty::text NOT IN ('NaN','Infinity','-Infinity') THEN
         selected_yield:=r.batch_output_qty; yield_basis:=CASE WHEN r.reference_yield_basis='measured' THEN 'configured_measured_reference' ELSE 'configured_estimate' END;
       ELSIF r.batch_output_qty IS NOT NULL THEN reason:='integrated_yield_pending';
       ELSE
         -- A real measured batch since the last recipe edit is preferred over
         -- theoretical mass, but only when all consumptions and output reconcile.
         SELECT f.id,f.quantity INTO measured FROM public.production_facts f
         WHERE f.batch_recipe_id=r.id AND f.product_id=pid AND f.variant_id IS NOT DISTINCT FROM vid
           AND f.status='confirmed' AND f.source='intermediate_batch' AND f.output_unit_snapshot=u
           AND f.occurred_at<=clock_timestamp() AND f.created_at>=r.updated_at
           AND f.quantity>0 AND f.quantity::text NOT IN ('NaN','Infinity','-Infinity')
           AND f.reversal_of_id IS NULL AND f.correction_of_id IS NULL
         ORDER BY f.occurred_at DESC,f.id LIMIT 1;
         IF FOUND AND EXISTS(SELECT 1 FROM public.production_fact_consumptions c WHERE c.production_fact_id=measured.id)
           AND NOT EXISTS(SELECT 1 FROM public.production_fact_consumptions c WHERE c.production_fact_id=measured.id AND (c.adjustment_status IS DISTINCT FROM 'applied' OR c.quantity_applied IS DISTINCT FROM c.quantity_consumed))
           AND (SELECT count(*) FROM public.inventory_movements i WHERE i.reference_type='intermediate_batch_fact' AND i.reference_id=measured.id AND i.movement_type='in')=1
           AND EXISTS(SELECT 1 FROM public.inventory_movements i WHERE i.reference_type='intermediate_batch_fact' AND i.reference_id=measured.id AND i.movement_type='in' AND i.product_id=pid AND i.variant_id IS NOT DISTINCT FROM vid AND i.quantity=measured.quantity AND i.event_key LIKE 'intermediate_batch:'||measured.id::text||':finished:%')
         THEN selected_yield:=measured.quantity;yield_basis:='measured_batch_reference';yield_fact_id:=measured.id;
         ELSIF all_g AND u='g' AND theoretical_mass>0 THEN selected_yield:=theoretical_mass;yield_basis:='estimated_theoretical_input_mass';
         ELSE reason:='integrated_yield_pending'; END IF;
       END IF;
     END IF;
   END IF;
 END IF;
 IF reason IS NULL THEN
   -- Scale the entire current recipe to the shortfall, not full batches.
   FOR childline IN SELECT value FROM jsonb_array_elements(raw_lines) LOOP
     childline:=childline||jsonb_build_object('qty_per_batch',round((childline->>'qty_per_batch')::numeric*shortage/selected_yield,10),
       'integrated_basis','proportional_recipe_reference','integrated_yield_basis',yield_basis,'integrated_parent_product_id',pid,'integrated_parent_variant_id',vid);
     IF (childline->>'qty_per_batch')::numeric<=0 THEN reason:='integrated_precision_pending';EXIT;END IF;
     step:=ope_economic_private.integrated_expand_line(p_root,childline,next_reserved,p_path||key);
     IF (step->>'blocked')::boolean THEN reason:=coalesce(step->>'reason','integrated_dependency_pending');EXIT; END IF;
     result_lines:=result_lines||(step->'lines');
     next_reserved:=step->'reserved'; traces:=traces||(step->'traces');
   END LOOP;
 END IF;
 IF reason IS NOT NULL THEN
   -- No partial expansion of a blocked recipe; retain exact unresolved intermediate demand.
   result_lines:=ready_lines||jsonb_build_array(p_line||jsonb_build_object('qty_per_batch',shortage,'group_id',NULL,'integrated_basis','intermediate_pending'));
   -- Reserve only verified existing stock. The canonical writer opens its ordinary adjustment.
   RETURN jsonb_build_object('blocked',false,'lines',result_lines,'reserved',ready_reserved,'traces',jsonb_build_array(jsonb_build_object('reason',reason,'componentId',pid,'variantId',vid,'componentName',item.name,'variantName',item.variant_name,'quantity',qty,'readyQuantity',ready,'outputQty',shortage,'unit',u,'recipeId',r.id)));
 END IF;
 RETURN jsonb_build_object('blocked',false,'lines',result_lines,'reserved',next_reserved,'traces',
   jsonb_build_array(jsonb_build_object('reason','integrated_intermediate_estimate','componentId',pid,'variantId',vid,'componentName',item.name,'variantName',item.variant_name,'quantity',qty,'readyQuantity',ready,'outputQty',shortage,'unit',u,'recipeId',r.id,'referenceYield',selected_yield,'yieldBasis',yield_basis,'yieldFactId',yield_fact_id,'recipeInputs',raw_lines,'dependencies',traces)));
END $expand$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.integrated_expand_line(uuid,jsonb,jsonb,text[]) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.integrated_production_plan(p_root uuid,p_variant uuid,p_direct jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $plan$
DECLARE line jsonb; step jsonb; p jsonb:='[]'; traces jsonb:='[]'; reserved jsonb:='{}'; selected jsonb; root_key text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_direct) x JOIN public.products a ON a.id=(x->>'product_id')::uuid WHERE a.is_manufactured AND a.is_intermediate AND (x->>'quantity')::numeric>0) THEN RETURN NULL; END IF;
 -- Single integrated writer at a time; balances still locked by the canonical physical writer.
 PERFORM pg_advisory_xact_lock(hashtextextended('ope_integrated_production',0));
 root_key:=p_root::text||':'||coalesce(p_variant::text,'base');
 FOR line IN SELECT value FROM jsonb_array_elements(p_direct) LOOP
   line:=line||jsonb_build_object('standard_product_id',line->>'product_id','standard_variant_id',line->>'variant_id','standard_name',line->>'selected_name','standard_variant_name',line->>'selected_variant_name',
      'qty_per_batch',(line->>'quantity')::numeric,'qty_per_unit',NULL,'group_id',NULL,'integrated_basis','direct_selection');
   step:=ope_economic_private.integrated_expand_line(p_root,line,reserved,ARRAY[root_key]);
   IF (step->>'blocked')::boolean THEN
     -- Invalid direct identity follows existing physical validation; never manufacture self.
     RAISE EXCEPTION 'integrated_direct_line_invalid:%',step->>'reason';
   END IF;
   p:=p||(step->'lines'); reserved:=step->'reserved'; traces:=traces||(step->'traces');
 END LOOP;
 -- Fixed direct/ready lines are reserved first. One global allocation handles all
 -- proportional raw demands across the chain, including overlapping groups.
 SELECT jsonb_agg(x ORDER BY (x->>'group_id') IS NOT NULL,x->>'standard_product_id',x->>'standard_variant_id') INTO p FROM jsonb_array_elements(p) x;
 selected:=public.allocate_production_supply_materials(p_root,p,1);
 IF selected IS NULL THEN
   SELECT jsonb_agg(x||jsonb_build_object('product_id',x->>'standard_product_id','variant_id',x->>'standard_variant_id','selected_name',x->>'standard_name','selected_variant_name',x->>'standard_variant_name','quantity',(x->>'qty_per_batch')::numeric,'basis','fixed_recipe')) INTO selected FROM jsonb_array_elements(p) x;
 END IF;
 RETURN jsonb_build_object('version','1','direct',p_direct,'intermediates',traces,'selected',selected);
END $plan$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.integrated_production_plan(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
-- Recipe history is audit only. Operational defaults remain product_components and product_batch_recipe_items.
CREATE TABLE IF NOT EXISTS ope_economic_private.recipe_revision_history(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),kind text NOT NULL,product_id uuid NOT NULL,variant_id uuid,recipe_id uuid,
 source_fact_id uuid,previous jsonb NOT NULL,next jsonb NOT NULL,changed_at timestamptz NOT NULL DEFAULT now(),changed_by uuid
);
--> statement-breakpoint
ALTER TABLE ope_economic_private.recipe_revision_history ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE ope_economic_private.recipe_revision_history FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.assert_recipe_editor()
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $role$
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' AND (auth.uid() IS NULL OR coalesce(upper(public.current_app_user_role()),'') NOT IN ('ADMINISTRADOR','LIDER PRODUÇÃO','PRODUÇÃO')) THEN
    RAISE EXCEPTION 'production_recipe_editor_required';
 END IF;
END $role$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.assert_recipe_editor() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.persist_production_bom(
 p_product uuid,p_variant uuid,p_quantity numeric,p_rows jsonb,p_fact uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $bom$
DECLARE row0 jsonb; original public.product_components%ROWTYPE; selected_product uuid; selected_variant uuid; keep_id uuid; q numeric; gid uuid;
 normalized jsonb:='[]'; before0 jsonb; after0 jsonb; row1 record;
BEGIN
 PERFORM ope_economic_private.assert_recipe_editor();
 PERFORM id FROM public.products WHERE id=p_product FOR UPDATE;
 PERFORM id FROM public.product_components WHERE product_id=p_product AND product_variant_id IS NOT DISTINCT FROM p_variant ORDER BY id FOR UPDATE;
 SELECT coalesce(jsonb_agg(to_jsonb(pc)||jsonb_build_object('explicit_group_id',bl.supply_group_id) ORDER BY pc.id),'[]') INTO before0
 FROM public.product_components pc LEFT JOIN public.bom_supply_group_links bl ON bl.bom_component_id=pc.id
 WHERE pc.product_id=p_product AND pc.product_variant_id IS NOT DISTINCT FROM p_variant;
 FOR row0 IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
   q:=(row0->>'quantity')::numeric;
   IF q IS NULL OR q<0 OR q::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'invalid_recipe_quantity'; END IF;
   IF q=0 THEN CONTINUE; END IF;
   selected_product:=(row0->>'product_id')::uuid;selected_variant:=(row0->>'variant_id')::uuid;keep_id:=NULL;
   IF selected_product=p_product THEN RAISE EXCEPTION 'recipe_self_reference'; END IF;
   PERFORM public.assert_physical_identity(selected_product,selected_variant,'recipe_default');
   IF row0->>'bom_component_id' IS NOT NULL THEN
     SELECT pc.* INTO original FROM public.product_components pc WHERE pc.id=(row0->>'bom_component_id')::uuid AND pc.product_id=p_product AND pc.product_variant_id IS NOT DISTINCT FROM p_variant;
     IF NOT FOUND THEN RAISE EXCEPTION 'recipe_default_changed_review'; END IF;
     SELECT effective_group_id INTO gid FROM public.effective_bom_supply_groups WHERE bom_component_id=original.id;
     IF (selected_product=original.component_id AND selected_variant IS NOT DISTINCT FROM original.variant_id) OR EXISTS(
       SELECT 1 FROM public.supply_group_product_links l JOIN public.supply_groups g ON g.id=l.supply_group_id AND g.is_active
       JOIN public.products p ON p.id=l.product_id AND p.is_active AND p.deleted_at IS NULL LEFT JOIN public.product_variants v ON v.id=l.variant_id AND v.product_id=p.id AND v.is_active
       WHERE l.supply_group_id=gid AND l.is_active AND l.product_id=selected_product AND l.variant_id IS NOT DISTINCT FROM selected_variant AND g.comparison_unit=coalesce(v.unit,p.unit)
         AND ((selected_variant IS NULL AND p.variation_mode='sem_variacao') OR (selected_variant IS NOT NULL AND v.id IS NOT NULL AND p.variation_mode='variacoes_fisicas'))
     ) THEN keep_id:=original.id;selected_product:=original.component_id;selected_variant:=original.variant_id; END IF;
   END IF;
   normalized:=normalized||jsonb_build_array(jsonb_build_object('keep',keep_id,'product',selected_product,'variant',selected_variant,'quantity',q));
 END LOOP;
 IF jsonb_array_length(normalized)=0 THEN RAISE EXCEPTION 'empty_recipe_default'; END IF;
 -- Preserve linked BOM line IDs for existing functional groups. New physical choices
 -- get new rows and inherit eligible groups, never a forced old group association.
 DELETE FROM public.product_components pc
 WHERE pc.product_id=p_product AND pc.product_variant_id IS NOT DISTINCT FROM p_variant
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(normalized) x WHERE x->>'keep'=pc.id::text);
 FOR row1 IN SELECT (x->>'keep')::uuid id,(x->>'product')::uuid product,(x->>'variant')::uuid variant,round(sum((x->>'quantity')::numeric)/p_quantity,10) qty
 FROM jsonb_array_elements(normalized) x GROUP BY x->>'keep',x->>'product',x->>'variant' LOOP
   IF row1.qty<=0 THEN RAISE EXCEPTION 'recipe_precision_invalid'; END IF;
   IF row1.id IS NOT NULL THEN UPDATE public.product_components SET qty_per_unit=row1.qty WHERE id=row1.id;
   ELSE INSERT INTO public.product_components(product_id,product_variant_id,component_id,variant_id,qty_per_unit) VALUES(p_product,p_variant,row1.product,row1.variant,row1.qty);END IF;
 END LOOP;
 SELECT coalesce(jsonb_agg(to_jsonb(pc)||jsonb_build_object('explicit_group_id',bl.supply_group_id) ORDER BY pc.id),'[]') INTO after0
 FROM public.product_components pc LEFT JOIN public.bom_supply_group_links bl ON bl.bom_component_id=pc.id
 WHERE pc.product_id=p_product AND pc.product_variant_id IS NOT DISTINCT FROM p_variant;
 IF before0 IS DISTINCT FROM after0 THEN
   INSERT INTO ope_economic_private.recipe_revision_history(kind,product_id,variant_id,source_fact_id,previous,next,changed_by) VALUES('bom',p_product,p_variant,p_fact,before0,after0,auth.uid());
   RETURN true;
 END IF;
 RETURN false;
END $bom$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.persist_production_bom(uuid,uuid,numeric,jsonb,uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_save_batch_recipe(
 p_recipe_id uuid,p_expected_updated_at timestamptz,p_reference_yield numeric,p_reference_basis text,p_items jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $editor$
DECLARE recipe public.product_batch_recipes%ROWTYPE; existing public.product_batch_recipe_items%ROWTYPE; row0 jsonb; pid uuid; vid uuid; iid uuid; raw_qty numeric; unit0 text; label0 text; rows0 jsonb:='[]'; before0 jsonb; after0 jsonb; is_same boolean;
BEGIN
 PERFORM ope_economic_private.assert_recipe_editor();
 SELECT * INTO recipe FROM public.product_batch_recipes WHERE id=p_recipe_id FOR UPDATE;
 IF NOT FOUND OR recipe.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'recipe_changed_review_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=recipe.output_product_id AND p.is_manufactured AND p.is_intermediate AND p.is_active AND p.deleted_at IS NULL) THEN RAISE EXCEPTION 'invalid_intermediate_recipe'; END IF;
 IF (p_reference_yield IS NOT NULL AND (p_reference_yield<=0 OR p_reference_yield::text IN ('NaN','Infinity','-Infinity') OR p_reference_basis NOT IN ('estimated','measured') OR p_reference_basis IS NULL)) OR (p_reference_yield IS NULL AND p_reference_basis IS NOT NULL) THEN RAISE EXCEPTION 'invalid_yield_reference'; END IF;
 IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items)=0 THEN RAISE EXCEPTION 'recipe_without_items'; END IF;
 PERFORM id FROM public.product_batch_recipe_items WHERE recipe_id=p_recipe_id ORDER BY id FOR UPDATE;
 SELECT jsonb_build_object('recipe',to_jsonb(recipe),'items',coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id),'[]')) INTO before0 FROM public.product_batch_recipe_items i WHERE recipe_id=p_recipe_id;
 FOR row0 IN SELECT value FROM jsonb_array_elements(p_items) LOOP
   iid:=(row0->>'id')::uuid;pid:=(row0->>'product_id')::uuid;vid:=(row0->>'variant_id')::uuid;raw_qty:=(row0->>'quantity')::numeric;unit0:=nullif(btrim(row0->>'unit'),'');
   IF raw_qty IS NULL OR raw_qty<0 OR raw_qty::text IN ('NaN','Infinity','-Infinity') OR unit0 IS NULL THEN RAISE EXCEPTION 'recipe_quantity_invalid';END IF;
   IF iid IS NOT NULL THEN SELECT * INTO existing FROM public.product_batch_recipe_items WHERE id=iid AND recipe_id=p_recipe_id;IF NOT FOUND THEN RAISE EXCEPTION 'recipe_item_changed_review';END IF; END IF;
   is_same:=iid IS NOT NULL AND pid IS NOT DISTINCT FROM existing.component_product_id AND vid IS NOT DISTINCT FROM existing.component_variant_id AND raw_qty IS NOT DISTINCT FROM existing.qty AND unit0 IS NOT DISTINCT FROM existing.unit;
   IF is_same THEN
     -- Untouched incomplete historical rows may remain pending until the operator resolves them.
     rows0:=rows0||jsonb_build_array(to_jsonb(existing));
   ELSE
     IF pid IS NULL OR pid=recipe.output_product_id THEN RAISE EXCEPTION 'recipe_identity_invalid';END IF;
     PERFORM public.assert_physical_identity(pid,vid,'batch_recipe_edit');
     SELECT p.name||CASE WHEN vid IS NOT NULL THEN ' · '||v.variant_name ELSE '' END INTO label0 FROM public.products p LEFT JOIN public.product_variants v ON v.id=vid AND v.product_id=p.id AND v.is_active
     WHERE p.id=pid AND p.is_active AND p.deleted_at IS NULL AND (vid IS NULL OR v.id IS NOT NULL)
     AND public.batch_recipe_stock_qty(raw_qty,unit0,coalesce(v.unit,p.unit),vid,p.attributes) IS NOT NULL;
     IF NOT FOUND THEN RAISE EXCEPTION 'recipe_unit_incompatible'; END IF;
     rows0:=rows0||jsonb_build_array(jsonb_build_object('id',coalesce(iid,gen_random_uuid()),'recipe_id',p_recipe_id,'component_product_id',pid,'component_variant_id',vid,'component_label',label0,'qty',raw_qty,'unit',unit0,'mapping_status','mapeado','relation','quantidade','notes',CASE WHEN iid IS NOT NULL THEN existing.notes END));
   END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(rows0) x WHERE (x->>'qty')::numeric>0)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(rows0) x GROUP BY x->>'id' HAVING count(*)>1)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(rows0) x WHERE (x->>'qty')::numeric>0 AND x->>'component_product_id' IS NOT NULL GROUP BY x->>'component_product_id',x->>'component_variant_id' HAVING count(*)>1) THEN RAISE EXCEPTION 'recipe_duplicate_or_empty'; END IF;
 DELETE FROM public.product_batch_recipe_items WHERE recipe_id=p_recipe_id AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(rows0) x WHERE x->>'id'=product_batch_recipe_items.id::text);
 INSERT INTO public.product_batch_recipe_items(id,recipe_id,component_product_id,component_variant_id,component_label,qty,unit,mapping_status,relation,notes)
 SELECT (x->>'id')::uuid,p_recipe_id,(x->>'component_product_id')::uuid,(x->>'component_variant_id')::uuid,x->>'component_label',(x->>'qty')::numeric,x->>'unit',x->>'mapping_status',x->>'relation',x->>'notes' FROM jsonb_array_elements(rows0) x
 ON CONFLICT(id) DO UPDATE SET component_product_id=excluded.component_product_id,component_variant_id=excluded.component_variant_id,component_label=excluded.component_label,qty=excluded.qty,unit=excluded.unit,mapping_status=excluded.mapping_status,relation=excluded.relation,notes=excluded.notes;
 UPDATE public.product_batch_recipes SET batch_output_qty=p_reference_yield,reference_yield_basis=p_reference_basis,updated_at=clock_timestamp() WHERE id=p_recipe_id RETURNING * INTO recipe;
 SELECT jsonb_build_object('recipe',to_jsonb(recipe),'items',coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id),'[]')) INTO after0 FROM public.product_batch_recipe_items i WHERE recipe_id=p_recipe_id;
 INSERT INTO ope_economic_private.recipe_revision_history(kind,product_id,variant_id,recipe_id,previous,next,changed_by)
 VALUES('batch',recipe.output_product_id,recipe.output_variant_id,p_recipe_id,before0,after0,auth.uid());
 RETURN jsonb_build_object('success',true,'updated_at',recipe.updated_at);
END $editor$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ope_save_batch_recipe(uuid,timestamptz,numeric,text,jsonb) FROM PUBLIC,anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ope_save_batch_recipe(uuid,timestamptz,numeric,text,jsonb) TO authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.register_production_fact_flexible(p_product_id uuid, p_variant_id uuid, p_quantity numeric, p_event_key text, p_flexible_consumptions jsonb, p_location text DEFAULT 'Fábrica'::text, p_operator_user_id uuid DEFAULT NULL::uuid, p_operator_name text DEFAULT NULL::text, p_production_order_id uuid DEFAULT NULL::uuid, p_occurred_at timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_existing public.production_facts;
  v_fact_id uuid;
  v_location text := COALESCE(NULLIF(btrim(p_location), ''), 'Fábrica');
  v_location_id uuid;
  v_operator_name text;
  v_resolved_order_id uuid := p_production_order_id;
  v_candidate_count integer := 0;
  v_order_mode text;
  v_order_status text;
  v_component record;
  v_inventory record;
  v_remaining numeric;
  v_take numeric;
  v_applied numeric;
  v_previous numeric;
  v_new numeric;
  v_shortages jsonb := '[]'::jsonb;
  v_consumption_count integer := 0;
  v_movement_count integer := 0;
  v_finished_key text;
  v_auto_supply_plan jsonb;
  v_flexible record;
  v_direct jsonb;
  v_integrated jsonb;
  v_selected jsonb;
  v_persist_recipe boolean:=false;
  v_recipe_updated boolean:=false;
BEGIN
  IF p_event_key IS NULL OR btrim(p_event_key) = '' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'missing_event_key');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_event_key, 0));

  SELECT * INTO v_existing
  FROM public.production_facts
  WHERE event_key = p_event_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_processed', true,
      'production_fact_id', v_existing.id,
      'product_id', v_existing.product_id,
      'variant_id', v_existing.variant_id,
      'quantity', v_existing.quantity,
      'location', v_existing.location,
      'production_order_id', v_existing.production_order_id,
      'material_selection_snapshot', v_existing.material_selection_snapshot, 'integrated_consumption_snapshot',v_existing.integrated_consumption_snapshot, 'material_adjustment_required', EXISTS (
        SELECT 1 FROM public.production_fact_consumptions pfc
        WHERE pfc.production_fact_id = v_existing.id
          AND pfc.adjustment_status = 'pending'
      ),
      'consumption_count', 0,
      'inventory_movement_count', 0
    );
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 OR p_quantity::text IN ('NaN','Infinity','-Infinity') THEN
    RETURN jsonb_build_object('success', false, 'reason', 'invalid_quantity');
  END IF;

  PERFORM public.assert_physical_identity(p_product_id, p_variant_id, 'production_fact');

  SELECT id INTO v_location_id
  FROM public.storage_locations
  WHERE name = v_location AND is_active = true
  LIMIT 1;

  IF v_location_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'invalid_location', 'location', v_location);
  END IF;

  IF p_operator_user_id IS NOT NULL THEN
    SELECT name INTO v_operator_name
    FROM public.app_users
    WHERE id = p_operator_user_id AND is_active = true;
    IF v_operator_name IS NULL THEN
      RETURN jsonb_build_object('success', false, 'reason', 'invalid_operator');
    END IF;
  ELSE
    v_operator_name := NULLIF(btrim(p_operator_name), '');
  END IF;

  IF v_resolved_order_id IS NOT NULL THEN
    SELECT physical_flow_mode, status INTO v_order_mode, v_order_status
    FROM public.production_orders
    WHERE id = v_resolved_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'reason', 'production_order_not_found');
    END IF;
    IF v_order_status = 'cancelado' THEN
      RETURN jsonb_build_object('success', false, 'reason', 'production_order_cancelled');
    END IF;
    IF v_order_mode <> 'production_facts' THEN
      RETURN jsonb_build_object('success', false, 'reason', 'production_order_legacy_mode');
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.production_order_items poi
      WHERE poi.production_order_id = v_resolved_order_id
        AND poi.product_id = p_product_id
        AND poi.variant_id IS NOT DISTINCT FROM p_variant_id
    ) THEN
      RETURN jsonb_build_object('success', false, 'reason', 'production_order_item_mismatch');
    END IF;
  ELSE
    SELECT count(*), max(candidate.id::text)::uuid
    INTO v_candidate_count, v_resolved_order_id
    FROM (
      SELECT DISTINCT po.id
      FROM public.production_orders po
      JOIN public.production_order_items poi ON poi.production_order_id = po.id
      WHERE po.physical_flow_mode = 'production_facts'
        AND po.status IN ('aberto', 'producao')
        AND poi.product_id = p_product_id
        AND poi.variant_id IS NOT DISTINCT FROM p_variant_id
    ) candidate;
    IF v_candidate_count <> 1 THEN v_resolved_order_id := NULL; END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.product_components pc
    WHERE pc.product_id = p_product_id
      AND pc.product_variant_id IS NOT DISTINCT FROM p_variant_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'reason', 'missing_bom');
  END IF;

  INSERT INTO public.production_facts(
    product_id, variant_id, quantity, location, location_id,
    operator_name, operator_user_id, occurred_at,
    production_order_id, source, status, event_key, created_by
  ) VALUES (
    p_product_id, p_variant_id, p_quantity, v_location, v_location_id,
    v_operator_name, p_operator_user_id, COALESCE(p_occurred_at, now()),
    v_resolved_order_id, 'mobile', 'confirmed', p_event_key, auth.uid()
  )
  ON CONFLICT (event_key) DO NOTHING
  RETURNING id INTO v_fact_id;

  IF v_fact_id IS NULL THEN
    SELECT * INTO v_existing FROM public.production_facts WHERE event_key = p_event_key;
    RETURN jsonb_build_object(
      'success', true,
      'already_processed', true,
      'production_fact_id', v_existing.id,
      'product_id', v_existing.product_id,
      'variant_id', v_existing.variant_id,
      'quantity', v_existing.quantity,
      'location', v_existing.location,
      'production_order_id', v_existing.production_order_id,
      'material_selection_snapshot', v_existing.material_selection_snapshot, 'integrated_consumption_snapshot',v_existing.integrated_consumption_snapshot, 'material_adjustment_required', EXISTS (
        SELECT 1 FROM public.production_fact_consumptions pfc
        WHERE pfc.production_fact_id = v_existing.id
          AND pfc.adjustment_status = 'pending'
      ),
      'consumption_count', 0,
      'inventory_movement_count', 0
    );
  END IF;

  -- Acquire integrated planner lock before any automatic group locks for this path.
  IF (p_flexible_consumptions IS NULL AND EXISTS(SELECT 1 FROM public.product_components pc JOIN public.products p ON p.id=pc.component_id WHERE pc.product_id=p_product_id AND pc.product_variant_id IS NOT DISTINCT FROM p_variant_id AND p.is_manufactured AND p.is_intermediate))
    OR (jsonb_typeof(p_flexible_consumptions)='array' AND EXISTS(SELECT 1 FROM jsonb_array_elements(p_flexible_consumptions) x JOIN public.products p ON p.id=(x->>'product_id')::uuid WHERE p.is_manufactured AND p.is_intermediate))
  THEN PERFORM pg_advisory_xact_lock(hashtextextended('ope_integrated_production',0)); END IF;
  IF p_flexible_consumptions IS NULL THEN
    v_auto_supply_plan:=public.resolve_production_group_materials(p_product_id,p_variant_id,p_quantity);
    IF v_auto_supply_plan IS NOT NULL THEN v_direct:=v_auto_supply_plan;
    ELSE
      SELECT jsonb_agg(jsonb_build_object('product_id',pc.component_id,'variant_id',pc.variant_id,'selected_name',p.name,'selected_variant_name',pv.variant_name,'quantity',pc.qty_per_unit*p_quantity,'unit',coalesce(pv.unit,p.unit),'basis','fixed_recipe','bom_component_id',pc.id) ORDER BY pc.id)
      INTO v_direct FROM public.product_components pc JOIN public.products p ON p.id=pc.component_id LEFT JOIN public.product_variants pv ON pv.id=pc.variant_id
      WHERE pc.product_id=p_product_id AND pc.product_variant_id IS NOT DISTINCT FROM p_variant_id;
    END IF;
  ELSE
    IF jsonb_typeof(p_flexible_consumptions) IS DISTINCT FROM 'array' OR jsonb_array_length(p_flexible_consumptions)=0 THEN
      RAISE EXCEPTION 'Composição flexível deve ser uma lista não vazia';
    END IF;
    FOR v_flexible IN SELECT entry.value AS item FROM jsonb_array_elements(p_flexible_consumptions) entry LOOP
      IF (v_flexible.item->>'quantity') IS NULL OR (v_flexible.item->>'quantity')::numeric < 0 OR (v_flexible.item->>'quantity')::numeric::text IN ('NaN','Infinity','-Infinity') THEN
        RAISE EXCEPTION 'Quantidade de consumo inválida';
      END IF;
      IF (v_flexible.item->>'product_id')::uuid=p_product_id THEN RAISE EXCEPTION 'recipe_self_reference'; END IF;
      IF NOT EXISTS(SELECT 1 FROM public.products p LEFT JOIN public.product_variants pv ON pv.id=(v_flexible.item->>'variant_id')::uuid AND pv.product_id=p.id AND pv.is_active
        WHERE p.id=(v_flexible.item->>'product_id')::uuid AND p.is_active AND p.deleted_at IS NULL AND ((v_flexible.item->>'variant_id') IS NULL OR pv.id IS NOT NULL))
      THEN RAISE EXCEPTION 'Insumo ou variante fisica indisponivel'; END IF;
      PERFORM public.assert_physical_identity((v_flexible.item->>'product_id')::uuid,(v_flexible.item->>'variant_id')::uuid,'production_flexible_input');
    END LOOP;
    SELECT jsonb_agg(x||jsonb_build_object('selected_name',p.name,'selected_variant_name',pv.variant_name,'unit',coalesce(pv.unit,p.unit),'basis','operator_explicit') ORDER BY ord)
    INTO v_direct FROM jsonb_array_elements(p_flexible_consumptions) WITH ORDINALITY l(x,ord)
    JOIN public.products p ON p.id=(x->>'product_id')::uuid LEFT JOIN public.product_variants pv ON pv.id=(x->>'variant_id')::uuid;
    v_persist_recipe:=EXISTS(SELECT 1 FROM jsonb_array_elements(p_flexible_consumptions) x WHERE x->>'persist_as_recipe'='true');
  END IF;
  v_integrated:=ope_economic_private.integrated_production_plan(p_product_id,p_variant_id,v_direct);
  v_selected:=coalesce(v_integrated->'selected',v_direct);
  IF v_integrated IS NOT NULL THEN v_auto_supply_plan:=v_selected; END IF;
  UPDATE public.production_facts SET material_selection_snapshot=v_auto_supply_plan,integrated_consumption_snapshot=v_integrated,
    output_unit_snapshot=(SELECT coalesce(v.unit,p.unit) FROM public.products p LEFT JOIN public.product_variants v ON v.id=p_variant_id AND v.product_id=p.id WHERE p.id=p_product_id)
  WHERE id=v_fact_id;
  -- Insert only final physical demands. No temporary shortages from the old
  -- intermediate line, and no extra intermediate entry/exit or fake batch.
  INSERT INTO public.production_fact_consumptions(production_fact_id,component_id,variant_id,qty_per_unit_snapshot,quantity_consumed,quantity_applied,adjustment_status,unit_snapshot)
  SELECT v_fact_id,(x->>'product_id')::uuid,(x->>'variant_id')::uuid,sum((x->>'quantity')::numeric)/p_quantity,sum((x->>'quantity')::numeric),0,
    CASE WHEN sum((x->>'quantity')::numeric)<=0 THEN 'applied' ELSE 'pending' END,x->>'unit'
  FROM jsonb_array_elements(v_selected) x GROUP BY (x->>'product_id')::uuid,(x->>'variant_id')::uuid,x->>'unit';

  GET DIAGNOSTICS v_consumption_count = ROW_COUNT;

  FOR v_component IN
    SELECT pfc.id, pfc.component_id, pfc.variant_id,
           pfc.quantity_consumed, pfc.unit_snapshot,
           p.name AS component_name,
           pv.variant_name AS component_variant_name
    FROM public.production_fact_consumptions pfc
    JOIN public.products p ON p.id = pfc.component_id
    LEFT JOIN public.product_variants pv ON pv.id = pfc.variant_id
    WHERE pfc.production_fact_id = v_fact_id
    ORDER BY pfc.component_id, pfc.variant_id
  LOOP
    v_remaining := v_component.quantity_consumed;
    v_applied := 0;

    IF v_component.component_id = '6e757550-a9b6-4644-8164-8c802760e373'::uuid
       AND v_component.variant_id = 'fcf97062-683f-4921-b941-5236613c32fb'::uuid THEN
      PERFORM public.ensure_portogel_production_material(v_fact_id, v_remaining);
    END IF;

    IF v_component.component_id='c70dd4b4-bc59-4d88-81ef-1a8c47315560'::uuid
      AND v_component.variant_id IN ('f6588f52-6e28-4ce9-b492-a95c847d5c0c'::uuid,'1a3d59a6-4712-4afd-811a-5a72aad76fa9'::uuid) THEN
      PERFORM public.ensure_chocolate_production_material(v_fact_id,v_component.variant_id,v_remaining,'production_fact');
    END IF;

    IF v_component.component_id='af7fe3c4-863c-4d1f-9fcd-b4ecb92e5322'::uuid AND v_component.variant_id IS NOT NULL THEN
      PERFORM public.ensure_trufa_pack_production_material(v_component.variant_id,v_remaining,v_fact_id,'production_fact');
    END IF;
    IF v_component.component_id='c177f332-a1c7-4276-9cef-7b81af920174'::uuid AND v_component.variant_id IS NULL THEN
      PERFORM public.ensure_amendoim_production_material(v_fact_id,v_remaining,'production_fact');
    END IF;

    IF v_component.component_id='c4580ad6-e53a-4a36-9696-a65f2a95da00'::uuid AND v_component.variant_id IS NOT NULL AND v_component.unit_snapshot='un' THEN
      PERFORM public.ensure_biscuit_production_material(v_fact_id,v_component.variant_id,v_remaining);
    END IF;

    FOR v_inventory IN
      SELECT id, location, quantity
      FROM public.inventory
      WHERE product_id = v_component.component_id
        AND variant_id IS NOT DISTINCT FROM v_component.variant_id
        AND quantity > 0
      ORDER BY id
      FOR UPDATE
    LOOP
      EXIT WHEN v_remaining <= 0;
      v_take := LEAST(v_remaining, v_inventory.quantity);

      UPDATE public.inventory
      SET quantity = quantity - v_take, updated_at = now()
      WHERE id = v_inventory.id;

      INSERT INTO public.inventory_movements(
        product_id, variant_id, movement_type, quantity,
        previous_balance, new_balance, location,
        reference_type, reference_id, event_key, notes
      ) VALUES (
        v_component.component_id,
        v_component.variant_id,
        'consume',
        v_take,
        v_inventory.quantity,
        v_inventory.quantity - v_take,
        v_inventory.location,
        'production_fact',
        v_fact_id,
        'production_fact:' || v_fact_id::text || ':consume:' || v_inventory.id::text,
        'Consumo disponível no registro do fato real de produção'
      );

      v_remaining := v_remaining - v_take;
      v_applied := v_applied + v_take;
      v_movement_count := v_movement_count + 1;
    END LOOP;

    UPDATE public.production_fact_consumptions
    SET quantity_applied = v_applied,
        adjustment_status = CASE WHEN v_remaining <= 0 THEN 'applied' ELSE 'pending' END
    WHERE id = v_component.id;

    IF v_remaining > 0 THEN
      v_shortages := v_shortages || jsonb_build_array(jsonb_build_object(
        'product_id', v_component.component_id,
        'variant_id', v_component.variant_id,
        'component_name', v_component.component_name,
        'component_variant_name', v_component.component_variant_name,
        'unit', v_component.unit_snapshot,
        'required_quantity', v_component.quantity_consumed,
        'applied_quantity', v_applied,
        'missing_quantity', v_remaining
      ));
    END IF;
  END LOOP;

  INSERT INTO public.inventory(
    product_id, variant_id, location, location_id, quantity, updated_at
  ) VALUES (
    p_product_id, p_variant_id, v_location, v_location_id, p_quantity, now()
  )
  ON CONFLICT(product_id, variant_id, location)
  DO UPDATE SET
    quantity = public.inventory.quantity + EXCLUDED.quantity,
    location_id = COALESCE(public.inventory.location_id, EXCLUDED.location_id),
    updated_at = now()
  RETURNING quantity - p_quantity, quantity INTO v_previous, v_new;

  v_finished_key := 'production_fact:' || v_fact_id::text || ':finished:' ||
                    p_product_id::text || ':' || COALESCE(p_variant_id::text, 'simple') || ':' ||
                    v_location_id::text;

  INSERT INTO public.inventory_movements(
    product_id, variant_id, movement_type, quantity,
    previous_balance, new_balance, location,
    reference_type, reference_id, event_key, notes
  ) VALUES (
    p_product_id, p_variant_id, 'in', p_quantity,
    v_previous, v_new, v_location,
    'production_fact', v_fact_id, v_finished_key,
    CASE WHEN jsonb_array_length(v_shortages) > 0
      THEN 'Entrada por fato real de produção com consumo de materiais pendente'
      ELSE 'Entrada por fato real de produção'
    END
  );

  v_movement_count := v_movement_count + 1;
  IF v_persist_recipe THEN v_recipe_updated:=ope_economic_private.persist_production_bom(p_product_id,p_variant_id,p_quantity,p_flexible_consumptions,v_fact_id);END IF;

  RETURN jsonb_build_object(
    'success', true,
    'already_processed', false,
    'production_fact_id', v_fact_id,
    'product_id', p_product_id,
    'variant_id', p_variant_id,
    'quantity', p_quantity,
    'location', v_location,
    'production_order_id', v_resolved_order_id,
    'material_selection_snapshot', v_auto_supply_plan,'integrated_consumption_snapshot',v_integrated,'recipe_updated',v_recipe_updated, 'material_adjustment_required', jsonb_array_length(v_shortages) > 0,
    'shortages', v_shortages,
    'consumption_count', v_consumption_count,
    'inventory_movement_count', v_movement_count
  );
END;
$function$
;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.register_production_fact(p_product_id uuid, p_variant_id uuid, p_quantity numeric, p_event_key text, p_location text DEFAULT 'Fábrica'::text, p_operator_user_id uuid DEFAULT NULL::uuid, p_operator_name text DEFAULT NULL::text, p_production_order_id uuid DEFAULT NULL::uuid, p_occurred_at timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 RETURN public.register_production_fact_flexible(p_product_id,p_variant_id,p_quantity,p_event_key,NULL,p_location,p_operator_user_id,p_operator_name,p_production_order_id,p_occurred_at);
END;
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.register_production_fact(uuid,uuid,numeric,text,text,uuid,text,uuid,timestamptz) FROM PUBLIC,anon;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.register_production_fact_flexible(uuid,uuid,numeric,text,jsonb,text,uuid,text,uuid,timestamptz) FROM PUBLIC,anon;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.register_intermediate_batch_fact(p_recipe_id uuid, p_output_quantity numeric, p_event_key text, p_location text DEFAULT 'Fábrica'::text, p_occurred_at timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_recipe public.product_batch_recipes;
  v_output_product public.products;
  v_existing public.production_facts;
  v_fact_id uuid;
  v_location text := COALESCE(NULLIF(btrim(p_location), ''), 'Fábrica');
  v_location_id uuid;
  v_component record;
  v_inventory record;
  v_remaining numeric;
  v_take numeric;
  v_applied numeric;
  v_previous numeric;
  v_new numeric;
  v_shortages jsonb := '[]'::jsonb;
  v_consumption_count integer := 0;
  v_movement_count integer := 0;
  v_finished_key text;
  v_auto_supply_plan jsonb;
  v_direct jsonb;
  v_selected jsonb;
  v_integrated jsonb;
BEGIN
  IF p_event_key IS NULL OR btrim(p_event_key) = '' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'missing_event_key');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_event_key, 0));

  SELECT * INTO v_existing
  FROM public.production_facts
  WHERE event_key = p_event_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_processed', true,
      'production_fact_id', v_existing.id,
      'product_id', v_existing.product_id,
      'variant_id', v_existing.variant_id,
      'quantity', v_existing.quantity,
      'location', v_existing.location,
      'material_selection_snapshot', v_existing.material_selection_snapshot,'integrated_consumption_snapshot',v_existing.integrated_consumption_snapshot,
      'material_adjustment_required', EXISTS (
        SELECT 1
        FROM public.production_fact_consumptions pfc
        WHERE pfc.production_fact_id = v_existing.id
          AND pfc.adjustment_status = 'pending'
      )
    );
  END IF;

  IF p_output_quantity IS NULL OR p_output_quantity <= 0 OR p_output_quantity::text IN ('NaN','Infinity','-Infinity') THEN
    RETURN jsonb_build_object('success', false, 'reason', 'invalid_output_quantity');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('ope_integrated_production',0));
  SELECT * INTO v_recipe
  FROM public.product_batch_recipes
  WHERE id = p_recipe_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'reason', 'recipe_not_found');
  END IF;

  SELECT * INTO v_output_product
  FROM public.products
  WHERE id = v_recipe.output_product_id
  FOR SHARE;

  IF NOT FOUND
     OR NOT COALESCE(v_output_product.is_active, false)
     OR NOT COALESCE(v_output_product.is_manufactured, false)
     OR NOT COALESCE(v_output_product.is_intermediate, false) THEN
    RETURN jsonb_build_object('success', false, 'reason', 'invalid_intermediate_product');
  END IF;

  PERFORM public.assert_physical_identity(
    v_recipe.output_product_id,
    v_recipe.output_variant_id,
    'intermediate_batch_fact'
  );

  -- Lock existing recipe inputs and their identity rows until the writer commits.
  -- Parent FOR UPDATE also conflicts with FK checks for new recipe lines.
  PERFORM 1 FROM public.product_batch_recipe_items
    WHERE recipe_id = v_recipe.id ORDER BY id FOR SHARE;
  PERFORM 1 FROM public.products p
    WHERE p.id IN (SELECT ri.component_product_id FROM public.product_batch_recipe_items ri WHERE ri.recipe_id = v_recipe.id)
    ORDER BY p.id FOR SHARE;
  PERFORM 1 FROM public.product_variants pv
    WHERE pv.id = v_recipe.output_variant_id OR pv.id IN (SELECT ri.component_variant_id FROM public.product_batch_recipe_items ri WHERE ri.recipe_id = v_recipe.id)
    ORDER BY pv.id FOR SHARE;

  IF NOT EXISTS (
    SELECT 1 FROM public.products p
    LEFT JOIN public.product_variants pv ON pv.id = v_recipe.output_variant_id
    WHERE p.id = v_recipe.output_product_id
      AND (v_recipe.output_variant_id IS NULL OR (pv.product_id = p.id AND pv.is_active))
      AND NULLIF(btrim(v_recipe.batch_output_unit),'') IS NOT NULL
      AND v_recipe.batch_output_unit = COALESCE(pv.unit,p.unit)
  ) THEN
    RETURN jsonb_build_object('success', false, 'reason', 'recipe_output_unit_incompatible');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.product_batch_recipe_items ri
    WHERE ri.recipe_id = v_recipe.id
      AND (ri.qty IS NULL OR ri.qty < 0 OR ri.qty::text IN ('NaN','Infinity','-Infinity'))
  ) THEN
    RETURN jsonb_build_object('success', false, 'reason', 'recipe_quantity_invalid');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.product_batch_recipe_items ri
    WHERE ri.recipe_id = v_recipe.id
      AND COALESCE(ri.qty, 0) > 0
  ) THEN
    RETURN jsonb_build_object('success', false, 'reason', 'recipe_without_items');
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.product_batch_recipe_items ri
    WHERE ri.recipe_id = v_recipe.id
      AND COALESCE(ri.qty, 0) > 0
      AND (
        ri.component_product_id IS NULL
        OR ri.mapping_status IS DISTINCT FROM 'mapeado'
        OR COALESCE(ri.relation, 'quantidade') <> 'quantidade'
      )
  ) THEN
    RETURN jsonb_build_object('success', false, 'reason', 'recipe_mapping_incomplete');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.product_batch_recipe_items ri
    LEFT JOIN public.products p ON p.id = ri.component_product_id
    LEFT JOIN public.product_variants pv ON pv.id = ri.component_variant_id
    WHERE ri.recipe_id = v_recipe.id AND ri.qty > 0
      AND (p.id IS NULL OR p.is_active IS NOT TRUE
        OR p.variation_mode IS NULL
        OR (p.variation_mode = 'variacoes_fisicas' AND ri.component_variant_id IS NULL)
        OR (p.variation_mode = 'sem_variacao' AND ri.component_variant_id IS NOT NULL)
        OR (ri.component_variant_id IS NOT NULL AND (pv.product_id IS DISTINCT FROM p.id OR pv.is_active IS NOT TRUE)))
  ) THEN
    RETURN jsonb_build_object('success', false, 'reason', 'recipe_identity_incompatible');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.product_batch_recipe_items ri
    JOIN public.products p ON p.id = ri.component_product_id
    LEFT JOIN public.product_variants pv ON pv.id = ri.component_variant_id
    WHERE ri.recipe_id = v_recipe.id AND ri.qty > 0
      AND public.batch_recipe_stock_qty(ri.qty,ri.unit,COALESCE(pv.unit,p.unit),ri.component_variant_id,p.attributes) IS NULL
  ) THEN
    RETURN jsonb_build_object('success', false, 'reason', 'recipe_unit_incompatible');
  END IF;

  -- The existing writer's movement identity is per source inventory row.
  -- Do not let duplicate positive recipe identities consume the same row twice.
  IF EXISTS (
    SELECT 1 FROM public.product_batch_recipe_items ri
    WHERE ri.recipe_id = v_recipe.id AND ri.qty > 0
    GROUP BY ri.component_product_id,ri.component_variant_id HAVING count(*) > 1
  ) THEN
    RETURN jsonb_build_object('success', false, 'reason', 'recipe_duplicate_identity');
  END IF;

  SELECT id INTO v_location_id
  FROM public.storage_locations
  WHERE name = v_location
    AND is_active = true
  LIMIT 1;

  IF v_location_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'invalid_location', 'location', v_location);
  END IF;

  INSERT INTO public.production_facts(
    product_id,
    variant_id,
    quantity,
    location,
    location_id,
    occurred_at,
    source,
    status,
    event_key,
    created_by,
    batch_recipe_id,
    output_unit_snapshot
  ) VALUES (
    v_recipe.output_product_id,
    v_recipe.output_variant_id,
    p_output_quantity,
    v_location,
    v_location_id,
    COALESCE(p_occurred_at, now()),
    'intermediate_batch',
    'confirmed',
    p_event_key,
    auth.uid(),
    v_recipe.id,
    v_recipe.batch_output_unit
  )
  ON CONFLICT (event_key) DO NOTHING
  RETURNING id INTO v_fact_id;

  IF v_fact_id IS NULL THEN
    SELECT * INTO v_existing
    FROM public.production_facts
    WHERE event_key = p_event_key;

    RETURN jsonb_build_object(
      'success', true,
      'already_processed', true,
      'production_fact_id', v_existing.id,
      'product_id', v_existing.product_id,
      'variant_id', v_existing.variant_id,
      'quantity', v_existing.quantity,
      'location', v_existing.location
    );
  END IF;

  v_auto_supply_plan:=public.resolve_batch_group_materials(v_recipe.id);
  IF v_auto_supply_plan IS NOT NULL THEN v_direct:=v_auto_supply_plan;
  ELSE
    SELECT jsonb_agg(jsonb_build_object('product_id',ri.component_product_id,'variant_id',ri.component_variant_id,'selected_name',p.name,'selected_variant_name',pv.variant_name,'unit',coalesce(pv.unit,p.unit),'quantity',public.batch_recipe_stock_qty(ri.qty,ri.unit,coalesce(pv.unit,p.unit),ri.component_variant_id,p.attributes),'basis','fixed_recipe','line_id',ri.id) ORDER BY ri.id)
    INTO v_direct FROM public.product_batch_recipe_items ri JOIN public.products p ON p.id=ri.component_product_id LEFT JOIN public.product_variants pv ON pv.id=ri.component_variant_id
    WHERE ri.recipe_id=v_recipe.id AND ri.qty>0;
  END IF;
  v_integrated:=ope_economic_private.integrated_production_plan(v_recipe.output_product_id,v_recipe.output_variant_id,v_direct);
  v_selected:=coalesce(v_integrated->'selected',v_direct);
  IF v_integrated IS NOT NULL THEN v_auto_supply_plan:=v_selected; END IF;
  UPDATE public.production_facts SET material_selection_snapshot=v_auto_supply_plan,integrated_consumption_snapshot=v_integrated WHERE id=v_fact_id;
  INSERT INTO public.production_fact_consumptions(production_fact_id,component_id,variant_id,qty_per_unit_snapshot,quantity_consumed,quantity_applied,adjustment_status,unit_snapshot)
  SELECT v_fact_id,(x->>'product_id')::uuid,(x->>'variant_id')::uuid,sum((x->>'quantity')::numeric)/p_output_quantity,sum((x->>'quantity')::numeric),0,'pending',x->>'unit'
  FROM jsonb_array_elements(v_selected) x WHERE (x->>'quantity')::numeric>0 GROUP BY (x->>'product_id')::uuid,(x->>'variant_id')::uuid,x->>'unit';

  GET DIAGNOSTICS v_consumption_count = ROW_COUNT;

  FOR v_component IN
    SELECT
      pfc.id,
      pfc.component_id,
      pfc.variant_id,
      pfc.quantity_consumed,
      pfc.unit_snapshot,
      p.name AS component_name,
      pv.variant_name AS component_variant_name
    FROM public.production_fact_consumptions pfc
    JOIN public.products p
      ON p.id = pfc.component_id
    LEFT JOIN public.product_variants pv
      ON pv.id = pfc.variant_id
    WHERE pfc.production_fact_id = v_fact_id
    ORDER BY pfc.component_id, pfc.variant_id
  LOOP
    v_remaining := v_component.quantity_consumed;
    v_applied := 0;

    -- Reutilizar as conversões físicas oficiais da fabricação por unidade.
    -- Somente identidades comprovadas; nenhum pacote é aberto quando o saldo
    -- da identidade consumida já atende a necessidade.
    IF v_component.component_id = '6e757550-a9b6-4644-8164-8c802760e373'::uuid
       AND v_component.variant_id = 'fcf97062-683f-4921-b941-5236613c32fb'::uuid
       AND v_component.unit_snapshot='g' THEN
      PERFORM public.ensure_portogel_production_material(v_fact_id, v_remaining);
    END IF;

    IF v_component.component_id='c70dd4b4-bc59-4d88-81ef-1a8c47315560'::uuid
      AND v_component.variant_id IN ('f6588f52-6e28-4ce9-b492-a95c847d5c0c'::uuid,'1a3d59a6-4712-4afd-811a-5a72aad76fa9'::uuid)
      AND v_component.unit_snapshot='g' THEN
      PERFORM public.ensure_chocolate_production_material(v_fact_id,v_component.variant_id,v_remaining,'production_fact');
    END IF;

    IF v_component.component_id='af7fe3c4-863c-4d1f-9fcd-b4ecb92e5322'::uuid AND v_component.variant_id IS NOT NULL
      AND v_component.unit_snapshot='un' THEN
      PERFORM public.ensure_trufa_pack_production_material(v_component.variant_id,v_remaining,v_fact_id,'production_fact');
    END IF;
    IF v_component.component_id='c177f332-a1c7-4276-9cef-7b81af920174'::uuid AND v_component.variant_id IS NULL
      AND v_component.unit_snapshot='g' THEN
      PERFORM public.ensure_amendoim_production_material(v_fact_id,v_remaining,'production_fact');
    END IF;

    IF v_component.component_id='c4580ad6-e53a-4a36-9696-a65f2a95da00'::uuid AND v_component.variant_id IS NOT NULL AND v_component.unit_snapshot='un' THEN
      PERFORM public.ensure_biscuit_production_material(v_fact_id,v_component.variant_id,v_remaining);
    END IF;

    FOR v_inventory IN
      SELECT id, location, quantity
      FROM public.inventory
      WHERE product_id = v_component.component_id
        AND variant_id IS NOT DISTINCT FROM v_component.variant_id
        AND quantity > 0
      ORDER BY id
      FOR UPDATE
    LOOP
      EXIT WHEN v_remaining <= 0;
      v_take := LEAST(v_remaining, v_inventory.quantity);

      UPDATE public.inventory
      SET quantity = quantity - v_take,
          updated_at = now()
      WHERE id = v_inventory.id;

      INSERT INTO public.inventory_movements(
        product_id,
        variant_id,
        movement_type,
        quantity,
        previous_balance,
        new_balance,
        location,
        reference_type,
        reference_id,
        event_key,
        notes
      ) VALUES (
        v_component.component_id,
        v_component.variant_id,
        'consume',
        v_take,
        v_inventory.quantity,
        v_inventory.quantity - v_take,
        v_inventory.location,
        'intermediate_batch_fact',
        v_fact_id,
        'intermediate_batch:' || v_fact_id::text || ':consume:' || v_inventory.id::text,
        'Consumo do lote intermediário ' || v_recipe.code
      );

      v_remaining := v_remaining - v_take;
      v_applied := v_applied + v_take;
      v_movement_count := v_movement_count + 1;
    END LOOP;

    UPDATE public.production_fact_consumptions
    SET quantity_applied = v_applied,
        adjustment_status = CASE WHEN v_remaining <= 0 THEN 'applied' ELSE 'pending' END
    WHERE id = v_component.id;

    IF v_remaining > 0 THEN
      v_shortages := v_shortages || jsonb_build_array(jsonb_build_object(
        'product_id', v_component.component_id,
        'variant_id', v_component.variant_id,
        'component_name', v_component.component_name,
        'component_variant_name', v_component.component_variant_name,
        'unit', v_component.unit_snapshot,
        'required_quantity', v_component.quantity_consumed,
        'applied_quantity', v_applied,
        'missing_quantity', v_remaining
      ));
    END IF;
  END LOOP;

  INSERT INTO public.inventory(
    product_id,
    variant_id,
    location,
    location_id,
    quantity,
    updated_at
  ) VALUES (
    v_recipe.output_product_id,
    v_recipe.output_variant_id,
    v_location,
    v_location_id,
    p_output_quantity,
    now()
  )
  ON CONFLICT(product_id, variant_id, location)
  DO UPDATE SET
    quantity = public.inventory.quantity + EXCLUDED.quantity,
    location_id = COALESCE(public.inventory.location_id, EXCLUDED.location_id),
    updated_at = now()
  RETURNING quantity - p_output_quantity, quantity
  INTO v_previous, v_new;

  v_finished_key :=
    'intermediate_batch:' || v_fact_id::text || ':finished:' ||
    v_recipe.output_product_id::text || ':' ||
    COALESCE(v_recipe.output_variant_id::text, 'simple') || ':' ||
    v_location_id::text;

  INSERT INTO public.inventory_movements(
    product_id,
    variant_id,
    movement_type,
    quantity,
    previous_balance,
    new_balance,
    location,
    reference_type,
    reference_id,
    event_key,
    notes
  ) VALUES (
    v_recipe.output_product_id,
    v_recipe.output_variant_id,
    'in',
    p_output_quantity,
    v_previous,
    v_new,
    v_location,
    'intermediate_batch_fact',
    v_fact_id,
    v_finished_key,
    CASE
      WHEN jsonb_array_length(v_shortages) > 0
        THEN 'Entrada de lote intermediário com consumo de insumos pendente'
      ELSE 'Entrada de lote intermediário'
    END
  );

  v_movement_count := v_movement_count + 1;

  RETURN jsonb_build_object(
    'success', true,
    'already_processed', false,
    'production_fact_id', v_fact_id,
    'recipe_id', v_recipe.id,
    'recipe_code', v_recipe.code,
    'product_id', v_recipe.output_product_id,
    'variant_id', v_recipe.output_variant_id,
    'quantity', p_output_quantity,
    'unit', v_recipe.batch_output_unit,
    'location', v_location,
    'material_selection_snapshot', v_auto_supply_plan,'integrated_consumption_snapshot',v_integrated,
    'material_adjustment_required', jsonb_array_length(v_shortages) > 0,
    'shortages', v_shortages,
    'consumption_count', v_consumption_count,
    'inventory_movement_count', v_movement_count
  );
END;
$function$
;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.register_intermediate_batch_fact(uuid,numeric,text,text,timestamptz) FROM PUBLIC,anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.register_production_fact(uuid,uuid,numeric,text,text,uuid,text,uuid,timestamptz),public.register_production_fact_flexible(uuid,uuid,numeric,text,jsonb,text,uuid,text,uuid,timestamptz),public.register_intermediate_batch_fact(uuid,numeric,text,text,timestamptz) TO authenticated,service_role;
--> statement-breakpoint
-- E08-R10 / B1-B9: retain reference evidence for derived intermediate consumption.
-- Quantity is the measured output on the confirmed fact. The latest batch preceding
-- a consuming fact supplies a managerial reference, not a physical lot assignment.
CREATE OR REPLACE FUNCTION ope_economic_private.b9_intermediate_reference(
 p_product uuid, p_variant uuid, p_unit text, p_before timestamptz, p_at timestamptz,
 p_purchase_refs jsonb, p_seen uuid[] DEFAULT ARRAY[]::uuid[]
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $intermediate$
DECLARE f public.production_facts%ROWTYPE; c record; child jsonb; traces jsonb:='[]'; cost numeric;
 materials numeric:=0; labor numeric:=0; n int:=0; docs int:=0; unmeasured int:=0; ref_type text; key_prefix text;
BEGIN
 IF cardinality(p_seen)>=12 OR p_product IS NULL OR p_unit IS NULL THEN RETURN jsonb_build_object('reason','intermediate_chain_review'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.products p LEFT JOIN public.product_variants v ON v.id=p_variant
 WHERE p.id=p_product AND p.is_active AND p.deleted_at IS NULL AND p.is_manufactured AND p.is_intermediate
 AND (p_variant IS NULL OR (v.product_id=p.id AND v.is_active)) AND coalesce(v.unit,p.unit)=p_unit)
 THEN RETURN jsonb_build_object('reason','intermediate_identity_review'); END IF;
 SELECT * INTO f FROM public.production_facts
 WHERE product_id=p_product AND variant_id IS NOT DISTINCT FROM p_variant AND occurred_at<p_before AND created_at<=p_at
 ORDER BY occurred_at DESC,id LIMIT 1;
 IF NOT FOUND THEN RETURN jsonb_build_object('reason','intermediate_fact_unavailable'); END IF;
 IF f.id=ANY(p_seen) OR (SELECT count(*) FROM public.production_facts x WHERE x.product_id=p_product AND x.variant_id IS NOT DISTINCT FROM p_variant AND x.occurred_at=f.occurred_at AND x.created_at<=p_at)<>1
 OR f.status IS DISTINCT FROM 'confirmed' OR f.batch_recipe_id IS NULL OR f.source IS DISTINCT FROM 'intermediate_batch'
 OR f.quantity IS NULL OR f.quantity<=0 OR f.quantity::text IN ('NaN','Infinity','-Infinity')
 OR f.reversal_of_id IS NOT NULL OR f.correction_of_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.production_facts x WHERE (x.reversal_of_id=f.id OR x.correction_of_id=f.id) AND x.created_at<=p_at)
 THEN RETURN jsonb_build_object('reason','intermediate_fact_review','factId',f.id); END IF;
 IF f.output_unit_snapshot IS DISTINCT FROM p_unit OR NOT EXISTS(SELECT 1 FROM public.product_batch_recipes r WHERE r.id=f.batch_recipe_id AND r.output_product_id=p_product AND r.output_variant_id IS NOT DISTINCT FROM p_variant AND r.batch_output_unit=p_unit)
 THEN RETURN jsonb_build_object('reason','intermediate_unit_review','factId',f.id); END IF;
 ref_type:='intermediate_batch_fact'; key_prefix:='intermediate_batch:'||f.id::text;
 IF (SELECT count(*) FROM public.inventory_movements i WHERE i.reference_type=ref_type AND i.reference_id=f.id AND i.movement_type='in')<>1
 OR NOT EXISTS(SELECT 1 FROM public.inventory_movements i WHERE i.reference_type=ref_type AND i.reference_id=f.id AND i.movement_type='in' AND i.product_id=p_product AND i.variant_id IS NOT DISTINCT FROM p_variant AND i.quantity=f.quantity AND i.event_key LIKE key_prefix||':finished:%' AND i.created_at<=p_at)
 THEN RETURN jsonb_build_object('reason','intermediate_output_review','factId',f.id); END IF;
 IF EXISTS(SELECT 1 FROM public.production_fact_consumptions c0 WHERE c0.production_fact_id=f.id AND (c0.adjustment_status IS DISTINCT FROM 'applied' OR c0.quantity_consumed IS NULL OR c0.quantity_consumed<=0 OR c0.quantity_consumed::text IN ('NaN','Infinity','-Infinity') OR c0.quantity_applied IS DISTINCT FROM c0.quantity_consumed OR c0.created_at IS NULL OR c0.created_at>p_at))
 THEN RETURN jsonb_build_object('reason','intermediate_consumption_pending','factId',f.id); END IF;
 IF EXISTS(SELECT 1 FROM public.inventory_movements i WHERE i.reference_type=ref_type AND i.reference_id=f.id AND i.movement_type='consume' AND (i.quantity IS NULL OR i.quantity<=0 OR i.quantity::text IN ('NaN','Infinity','-Infinity') OR i.event_key IS NULL OR i.event_key NOT LIKE key_prefix||':consume:%' OR i.created_at IS NULL OR i.created_at>p_at))
 OR EXISTS(SELECT 1 FROM public.inventory_movements i WHERE i.reference_type=ref_type AND i.reference_id=f.id AND i.movement_type='consume' GROUP BY i.event_key HAVING count(*)<>1)
 OR EXISTS(WITH a AS (SELECT component_id product_id,variant_id,sum(quantity_applied) qty FROM public.production_fact_consumptions WHERE production_fact_id=f.id GROUP BY component_id,variant_id),
 b AS (SELECT product_id,variant_id,sum(quantity) qty FROM public.inventory_movements WHERE reference_type=ref_type AND reference_id=f.id AND movement_type='consume' GROUP BY product_id,variant_id)
 SELECT 1 FROM a FULL JOIN b ON a.product_id=b.product_id AND a.variant_id IS NOT DISTINCT FROM b.variant_id WHERE a.qty IS DISTINCT FROM b.qty)
 THEN RETURN jsonb_build_object('reason','intermediate_consumption_review','factId',f.id); END IF;
 FOR c IN SELECT x.*,p.name component_name,v.variant_name,p.is_active,p.deleted_at,p.is_manufactured,p.is_intermediate,p.unit product_unit,p.cost product_cost,v.product_id variant_owner,v.is_active variant_active,v.unit variant_unit,v.cost_override
 FROM public.production_fact_consumptions x LEFT JOIN public.products p ON p.id=x.component_id LEFT JOIN public.product_variants v ON v.id=x.variant_id
 WHERE x.production_fact_id=f.id ORDER BY x.component_id,x.variant_id,x.id LOOP
   n:=n+1; cost:=NULL;
   IF c.is_active IS NOT TRUE OR c.deleted_at IS NOT NULL OR c.unit_snapshot IS NULL OR c.unit_snapshot IS DISTINCT FROM coalesce(c.variant_unit,c.product_unit)
     OR (c.variant_id IS NOT NULL AND (c.variant_owner IS DISTINCT FROM c.component_id OR c.variant_active IS NOT TRUE))
   THEN RETURN jsonb_build_object('reason','intermediate_material_review','factId',f.id); END IF;
   IF c.is_intermediate IS TRUE AND c.is_manufactured IS TRUE THEN
     child:=ope_economic_private.b9_intermediate_reference(c.component_id,c.variant_id,c.unit_snapshot,f.occurred_at,p_at,p_purchase_refs,p_seen||f.id);
     cost:=(child->>'unitCost')::numeric;
     traces:=traces||jsonb_build_array(child||jsonb_build_object('componentId',c.component_id,'componentName',c.component_name,'variantId',c.variant_id,'variantName',c.variant_name,'quantity',c.quantity_applied,'unit',c.unit_snapshot));
     IF cost IS NULL OR cost<=0 THEN RETURN jsonb_build_object('reason','intermediate_dependency_pending','factId',f.id,'dependencies',traces); END IF;
     unmeasured:=unmeasured+coalesce((child->>'laborUnmeasuredBatches')::int,0);
   ELSIF c.is_manufactured IS FALSE AND c.is_intermediate IS FALSE THEN
     SELECT (r->>'cost')::numeric INTO cost FROM jsonb_array_elements(p_purchase_refs) r 
     WHERE r->>'product_id'=c.component_id::text AND (r->>'variant_id') IS NOT DISTINCT FROM c.variant_id::text AND r->>'unit'=c.unit_snapshot;
     IF cost>0 THEN docs:=docs+1;
     ELSE cost:=CASE WHEN c.cost_override>0 THEN c.cost_override WHEN coalesce(c.variant_unit,c.product_unit)=c.product_unit AND c.product_cost>0 THEN c.product_cost END; END IF;
     IF cost IS NULL OR cost<=0 OR cost::text IN ('NaN','Infinity','-Infinity') THEN RETURN jsonb_build_object('reason','intermediate_material_review','factId',f.id); END IF;
   ELSE RETURN jsonb_build_object('reason','intermediate_material_review','factId',f.id); END IF;
   materials:=materials+c.quantity_applied*cost;
 END LOOP;
 IF n=0 OR materials<=0 THEN RETURN jsonb_build_object('reason','intermediate_material_review','factId',f.id); END IF;
 -- The batch writer does not record remuneration today: keep that absence visible,
 -- do not invent a labor value. If processes exist they must reconcile exactly.
 IF NOT EXISTS(SELECT 1 FROM public.product_processes pp WHERE pp.product_id=p_product AND pp.is_active)
 AND NOT EXISTS(SELECT 1 FROM public.production_fact_process_entries e WHERE e.production_fact_id=f.id)
 THEN unmeasured:=unmeasured+1;
 ELSE
   IF NOT EXISTS(SELECT 1 FROM public.production_fact_process_entries e WHERE e.production_fact_id=f.id)
   OR EXISTS(SELECT 1 FROM public.production_fact_process_entries e WHERE e.production_fact_id=f.id AND
      (e.quantity IS DISTINCT FROM f.quantity OR e.value_per_unit_snapshot IS NULL OR e.value_per_unit_snapshot<0 OR e.value_per_unit_snapshot::text IN ('NaN','Infinity','-Infinity') OR e.total_value IS DISTINCT FROM e.quantity*e.value_per_unit_snapshot OR e.created_at IS NULL OR e.created_at>p_at
       OR NOT EXISTS(SELECT 1 FROM public.product_processes pp WHERE pp.product_id=p_product AND pp.is_active AND pp.process_id=e.process_id)))
   OR EXISTS(SELECT 1 FROM public.production_fact_process_entries e WHERE e.production_fact_id=f.id GROUP BY e.process_id HAVING count(*)<>1)
   OR EXISTS(SELECT 1 FROM public.product_processes pp WHERE pp.product_id=p_product AND pp.is_active AND NOT EXISTS(SELECT 1 FROM public.production_fact_process_entries e WHERE e.production_fact_id=f.id AND e.process_id=pp.process_id))
   THEN RETURN jsonb_build_object('reason','intermediate_process_review','factId',f.id); END IF;
   SELECT sum(total_value) INTO labor FROM public.production_fact_process_entries WHERE production_fact_id=f.id;
 END IF;
 IF f.integrated_consumption_snapshot IS NOT NULL THEN
   traces:=traces||coalesce(f.integrated_consumption_snapshot->'intermediates','[]');
   unmeasured:=unmeasured+(SELECT count(*) FROM jsonb_array_elements(coalesce(f.integrated_consumption_snapshot->'intermediates','[]')) x WHERE x->>'reason'='integrated_intermediate_estimate');
 END IF;
 RETURN jsonb_build_object('reason','intermediate_reference','factId',f.id,'occurredAt',f.occurred_at,'outputQty',f.quantity,'unit',p_unit,'unitCost',(materials+labor)/f.quantity,'materialLines',n,'documentaryLines',docs,'laborUnmeasuredBatches',unmeasured,'dependencies',traces);
END $intermediate$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.b9_intermediate_reference(uuid,uuid,text,timestamptz,timestamptz,jsonb,uuid[]) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
-- E08-R9 / B1-B9: include confirmed intermediate material references; no invented yield or remuneration.
-- Reuse B9 purchase / catalog CTEs; do not edit any facts or historical positions.
-- The existing scheduler and authenticated wrapper continue to call this private function.
CREATE OR REPLACE FUNCTION ope_economic_private.capture_b9_capital()
RETURNS date LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $b9_capture$
DECLARE at_time timestamptz:=clock_timestamp(); day date:=(at_time AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 -- No caller-supplied date or amount: never manufacture a historical balance.
 WITH raw_stock AS (
  SELECT 'inventory:'||i.id::text key,i.product_id,i.variant_id,i.quantity,i.location_id,i.location,'inventory' kind,NULL::text expected_unit
  FROM public.inventory i WHERE i.quantity<>0 OR i.quantity IS NULL
  UNION ALL
  SELECT 'amendoim:'||s.storage_location_id,'c177f332-a1c7-4276-9cef-7b81af920174'::uuid,NULL,s.sacks*24000::numeric,s.storage_location_id,NULL,'sealed','g' FROM public.amendoim_sealed_stock s WHERE s.sacks>0
  UNION ALL
  SELECT 'glucodry:'||s.storage_location_id,'92088a70-8cc0-40ef-a39d-564603df6866'::uuid,NULL,s.sacks*25000::numeric,s.storage_location_id,NULL,'sealed','g' FROM public.glucodry_sealed_stock s WHERE s.sacks>0
  UNION ALL
  SELECT 'malto:'||s.storage_location_id,'78fd74e2-1dc8-4c10-94a3-e661de6f8ba8'::uuid,NULL,s.sacks*25000::numeric,s.storage_location_id,NULL,'sealed','g' FROM public.maltodextrina_sealed_stock s WHERE s.sacks>0
  UNION ALL
  SELECT 'chocolate:'||s.variant_id||':'||s.storage_location_id,v.product_id,s.variant_id,s.sacks*20000::numeric,s.storage_location_id,NULL,'sealed','g' FROM public.chocolate_sealed_stock s LEFT JOIN public.product_variants v ON v.id=s.variant_id WHERE s.sacks>0
  UNION ALL
  SELECT 'trufa_pack:'||s.variant_id||':'||s.storage_location_id,v.product_id,s.variant_id,s.packs*100::numeric,s.storage_location_id,NULL,'sealed','un' FROM public.trufa_pack_sealed_stock s LEFT JOIN public.product_variants v ON v.id=s.variant_id WHERE s.packs>0
  UNION ALL
  SELECT 'p2:'||s.product_id||':'||s.storage_location_id||':'||s.physical_state,s.product_id,NULL,s.units::numeric*
   CASE s.physical_state WHEN 'originalBoxes27' THEN 10665 WHEN 'intactUnits395' THEN 395 WHEN 'originalPackages1kg' THEN 1000 WHEN 'originalBuckets98' THEN 9800 ELSE NULL END,s.storage_location_id,NULL,'sealed','g'
  FROM public.p2_four_sealed_stock s WHERE s.units>0
 ), stock AS (
  SELECT s.*,p.name product_name,v.variant_name,coalesce(v.unit,p.unit) unit,
   coalesce(l.name,s.location) location_name,
   coalesce(p.is_active AND p.deleted_at IS NULL AND (s.variant_id IS NULL OR (v.product_id=s.product_id AND v.is_active)),false)
    AND coalesce(v.unit,p.unit) IS NOT NULL AND (s.expected_unit IS NULL OR s.expected_unit=coalesce(v.unit,p.unit))
    AND s.quantity>0 AND CASE WHEN s.kind='inventory' THEN count(*) OVER(PARTITION BY s.kind,s.product_id,s.variant_id,coalesce(s.location_id::text,s.location))=1 ELSE true END valid,
   CASE WHEN s.variant_id IS NOT NULL AND v.cost_override>0 THEN v.cost_override WHEN coalesce(v.unit,p.unit)=p.unit AND p.cost>0 THEN p.cost END catalog_cost
  FROM raw_stock s LEFT JOIN public.products p ON p.id=s.product_id LEFT JOIN public.product_variants v ON v.id=s.variant_id LEFT JOIN public.storage_locations l ON l.id=s.location_id
 ), receipts AS (
  SELECT ri.purchase_order_item_id,sum(ri.received_purchase_qty) qty
  FROM public.purchase_receipt_items ri JOIN public.purchase_receipts r ON r.id=ri.purchase_receipt_id AND r.status='confirmed' AND r.confirmed_at<=at_time
  GROUP BY ri.purchase_order_item_id HAVING bool_and(ri.received_purchase_qty>=0 AND ri.received_purchase_qty IS NOT NULL)
 ), purchase_candidates AS (
  SELECT i.id,i.product_id,i.variant_id,i.stock_unit_label unit,i.unit_price/i.conversion_factor unit_cost,p.billed_at,
   dense_rank() OVER(PARTITION BY i.product_id,i.variant_id,i.stock_unit_label ORDER BY p.billed_at DESC) rank
  FROM public.purchase_order_items i JOIN public.purchase_orders p ON p.id=i.purchase_order_id JOIN receipts r ON r.purchase_order_item_id=i.id
  WHERE p.status='recebido' AND p.billing_status='invoiced' AND p.billed_at<=at_time AND i.unit_price>0 AND i.conversion_factor>0
    AND i.ordered_purchase_qty>0 AND r.qty=i.ordered_purchase_qty AND coalesce(i.presentation_snapshot->>'is_approximate','false')<>'true'
 ), purchase_reference AS (
  SELECT product_id,variant_id,unit,min(unit_cost) cost,min(id::text) source_id
  FROM purchase_candidates WHERE rank=1 GROUP BY product_id,variant_id,unit HAVING min(unit_cost)=max(unit_cost)

 ), purchase_payload AS (
   SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') refs FROM purchase_reference r
 ), intermediate_stock AS MATERIALIZED (
   SELECT s.key,ope_economic_private.b9_intermediate_reference(s.product_id,s.variant_id,s.unit,at_time,at_time,payload.refs) ref
   FROM stock s JOIN public.products p ON p.id=s.product_id AND p.is_manufactured AND p.is_intermediate CROSS JOIN purchase_payload payload
   WHERE s.kind='inventory' AND s.valid AND s.catalog_cost IS NULL
     AND NOT EXISTS (SELECT 1 FROM purchase_reference r WHERE r.product_id=s.product_id AND r.variant_id IS NOT DISTINCT FROM s.variant_id AND r.unit=s.unit)
 ), production_candidates AS (
   -- Only the most recent confirmed fact, never fall back past an unresolved newer one.
   SELECT s.key,s.product_id,s.variant_id,s.unit,
     f.id fact_id,f.quantity produced,f.occurred_at,f.output_unit_snapshot,f.reversal_of_id,f.correction_of_id,f.integrated_consumption_snapshot,
     dense_rank() OVER(PARTITION BY s.key ORDER BY f.occurred_at DESC) rank
   FROM stock s JOIN public.products p ON p.id=s.product_id AND p.is_manufactured AND NOT p.is_intermediate
   JOIN public.production_facts f ON f.product_id=s.product_id AND f.variant_id IS NOT DISTINCT FROM s.variant_id
     AND f.status='confirmed' AND f.occurred_at<=at_time AND f.created_at<=at_time
   WHERE s.kind='inventory' AND s.valid AND s.catalog_cost IS NULL
     AND NOT EXISTS (SELECT 1 FROM purchase_reference r WHERE r.product_id=s.product_id AND r.variant_id IS NOT DISTINCT FROM s.variant_id AND r.unit=s.unit)
 ), latest_production AS (
   SELECT c.* FROM production_candidates c WHERE rank=1
     AND (SELECT count(*) FROM production_candidates t WHERE t.key=c.key AND t.rank=1)=1
 ), intermediate_line_refs AS MATERIALIZED (
   SELECT c.id,ope_economic_private.b9_intermediate_reference(c.component_id,c.variant_id,c.unit_snapshot,f.occurred_at,at_time,payload.refs) ref
   FROM (SELECT DISTINCT fact_id,occurred_at FROM latest_production) f JOIN public.production_fact_consumptions c ON c.production_fact_id=f.fact_id
   JOIN public.products p ON p.id=c.component_id AND p.is_manufactured AND p.is_intermediate CROSS JOIN purchase_payload payload
   WHERE c.adjustment_status='applied' AND c.quantity_applied=c.quantity_consumed AND c.quantity_consumed>0
 ), production_materials AS (
   SELECT f.fact_id, count(*) lines,
     count(*) FILTER (WHERE c.quantity_consumed>0 AND c.quantity_applied=c.quantity_consumed AND c.adjustment_status='applied'
       AND c.created_at<=at_time AND c.unit_snapshot=coalesce(v.unit,p.unit)
       	AND p.is_active AND p.deleted_at IS NULL AND ((NOT p.is_manufactured AND NOT p.is_intermediate) OR (p.is_manufactured AND p.is_intermediate AND (ir.ref->>'unitCost')::numeric>0))
       AND (c.variant_id IS NULL OR (v.product_id=p.id AND v.is_active))
       AND (CASE WHEN p.is_manufactured AND p.is_intermediate THEN (ir.ref->>'unitCost')::numeric ELSE coalesce(r.cost,CASE WHEN v.cost_override>0 THEN v.cost_override WHEN coalesce(v.unit,p.unit)=p.unit AND p.cost>0 THEN p.cost END) END)>0) covered,
     sum(c.quantity_applied*(CASE WHEN p.is_manufactured AND p.is_intermediate THEN (ir.ref->>'unitCost')::numeric ELSE coalesce(r.cost,CASE WHEN v.cost_override>0 THEN v.cost_override WHEN coalesce(v.unit,p.unit)=p.unit AND p.cost>0 THEN p.cost END) END)) total,
     count(*) FILTER (WHERE r.cost>0 AND NOT p.is_manufactured AND NOT p.is_intermediate) documentary_lines,
     count(*) FILTER (WHERE c.adjustment_status IS DISTINCT FROM 'applied' OR c.quantity_applied IS DISTINCT FROM c.quantity_consumed OR c.quantity_consumed IS NULL OR c.quantity_consumed<=0) pending_lines,
     count(*) FILTER (WHERE (p.is_manufactured OR p.is_intermediate) AND (ir.ref->>'unitCost') IS NULL) intermediate_lines,
     coalesce(sum((ir.ref->>'laborUnmeasuredBatches')::int),0) intermediate_labor_unmeasured,
     coalesce(jsonb_agg(ir.ref||jsonb_build_object('componentId',c.component_id,'componentName',p.name,'variantId',c.variant_id,'variantName',v.variant_name,'quantity',c.quantity_applied,'unit',c.unit_snapshot) ORDER BY c.id) FILTER(WHERE ir.ref IS NOT NULL),'[]') intermediate_refs
   FROM (SELECT DISTINCT fact_id FROM latest_production) f
   JOIN public.production_fact_consumptions c ON c.production_fact_id=f.fact_id
   LEFT JOIN public.products p ON p.id=c.component_id
   LEFT JOIN public.product_variants v ON v.id=c.variant_id
   LEFT JOIN purchase_reference r ON r.product_id=c.component_id AND r.variant_id IS NOT DISTINCT FROM c.variant_id AND r.unit=c.unit_snapshot
   LEFT JOIN intermediate_line_refs ir ON ir.id=c.id
   GROUP BY f.fact_id
 ), production_process_totals AS (
   SELECT f.fact_id,count(*) lines,count(DISTINCT e.process_id) distinct_processes,
     count(*) FILTER(WHERE e.quantity=f.produced AND e.value_per_unit_snapshot>=0 AND e.total_value>=0
       AND e.total_value=e.quantity*e.value_per_unit_snapshot AND e.created_at<=at_time) covered,
     sum(e.total_value) total
   FROM (SELECT DISTINCT fact_id,produced FROM latest_production) f JOIN public.production_fact_process_entries e ON e.production_fact_id=f.fact_id
   GROUP BY f.fact_id
 ), production_evidence AS (
   SELECT f.*, m.lines,m.covered,m.documentary_lines,m.total materials_total,l.total labor_total,m.intermediate_labor_unmeasured,m.intermediate_refs,
     CASE
       WHEN f.produced<=0 OR f.reversal_of_id IS NOT NULL OR f.correction_of_id IS NOT NULL
         OR EXISTS(SELECT 1 FROM public.production_facts x WHERE (x.reversal_of_id=f.fact_id OR x.correction_of_id=f.fact_id) AND x.created_at<=at_time)
         THEN 'production_fact_review'
       WHEN f.output_unit_snapshot IS NOT NULL AND f.output_unit_snapshot<>f.unit THEN 'production_unit_review'
       -- Legacy unit is accepted only as a present-day reference for an explicitly
       -- unit-counted identity, with a unique matching canonical finished movement.
       WHEN f.output_unit_snapshot IS NULL AND f.unit<>'un' THEN 'production_unit_review'
       WHEN (SELECT count(*) FROM public.inventory_movements i WHERE i.reference_type='production_fact' AND i.reference_id=f.fact_id AND i.movement_type='in')<>1
         OR NOT EXISTS(SELECT 1 FROM public.inventory_movements i WHERE i.reference_type='production_fact' AND i.reference_id=f.fact_id
           AND i.movement_type='in' AND i.product_id=f.product_id AND i.variant_id IS NOT DISTINCT FROM f.variant_id AND i.quantity=f.produced
           AND i.event_key LIKE 'production_fact:'||f.fact_id::text||':finished:%' AND i.created_at<=at_time) THEN 'production_output_review'
       WHEN m.pending_lines>0 THEN 'production_consumption_pending'
       WHEN m.intermediate_lines>0 THEN 'production_intermediate_pending'
       WHEN m.lines IS NULL OR m.lines=0 OR m.covered<>m.lines THEN 'production_material_review'
       WHEN EXISTS(SELECT 1 FROM public.inventory_movements i WHERE i.reference_type='production_fact' AND i.reference_id=f.fact_id AND i.movement_type='consume' AND (i.quantity IS NULL OR i.quantity<=0 OR i.event_key IS NULL OR i.event_key NOT LIKE 'production_fact:'||f.fact_id::text||':consume:%' OR i.created_at IS NULL OR i.created_at>at_time))
       OR EXISTS(SELECT 1 FROM public.inventory_movements i WHERE i.reference_type='production_fact' AND i.reference_id=f.fact_id AND i.movement_type='consume' GROUP BY i.event_key HAVING count(*)<>1)
       OR EXISTS(
         WITH c AS (SELECT component_id product_id,variant_id,sum(quantity_applied) qty FROM public.production_fact_consumptions WHERE production_fact_id=f.fact_id GROUP BY component_id,variant_id),
         mv AS (SELECT product_id,variant_id,sum(quantity) qty FROM public.inventory_movements WHERE reference_type='production_fact' AND reference_id=f.fact_id AND movement_type='consume' AND event_key LIKE 'production_fact:'||f.fact_id::text||':consume:%' AND created_at<=at_time GROUP BY product_id,variant_id)
         SELECT 1 FROM c FULL JOIN mv ON c.product_id=mv.product_id AND c.variant_id IS NOT DISTINCT FROM mv.variant_id WHERE c.qty IS DISTINCT FROM mv.qty
       ) THEN 'production_consumption_review'
       WHEN l.lines IS NULL OR l.lines=0 OR l.covered<>l.lines OR l.lines<>l.distinct_processes
         OR NOT EXISTS(SELECT 1 FROM public.product_processes pp WHERE pp.product_id=f.product_id AND pp.is_active)
         OR EXISTS(SELECT 1 FROM public.product_processes pp WHERE pp.product_id=f.product_id AND pp.is_active AND NOT EXISTS(SELECT 1 FROM public.production_fact_process_entries e WHERE e.production_fact_id=f.fact_id AND e.process_id=pp.process_id))
         OR EXISTS(SELECT 1 FROM public.production_fact_process_entries e WHERE e.production_fact_id=f.fact_id AND NOT EXISTS(SELECT 1 FROM public.product_processes pp WHERE pp.product_id=f.product_id AND pp.is_active AND pp.process_id=e.process_id))
         THEN 'production_process_review'
       ELSE 'production_estimate' END reason
   FROM latest_production f LEFT JOIN production_materials m ON m.fact_id=f.fact_id
   LEFT JOIN production_process_totals l ON l.fact_id=f.fact_id
 ), valued AS (
   SELECT s.*,CASE WHEN NOT coalesce(s.valid,false) THEN NULL WHEN r.cost>0 THEN r.cost WHEN s.catalog_cost>0 THEN s.catalog_cost
     WHEN e.reason='production_estimate' AND e.materials_total+e.labor_total>0 THEN (e.materials_total+e.labor_total)/e.produced
     WHEN (ist.ref->>'unitCost')::numeric>0 THEN (ist.ref->>'unitCost')::numeric END cost,
     CASE WHEN NOT coalesce(s.valid,false) THEN 'identity_review' WHEN r.cost>0 THEN 'purchase' WHEN s.catalog_cost>0 THEN 'catalog_estimate'
       WHEN e.reason='production_estimate' AND e.materials_total+e.labor_total>0 THEN 'production_estimate' WHEN (ist.ref->>'unitCost')::numeric>0 THEN 'production_estimate' ELSE 'missing' END source,
     r.source_id,coalesce(e.fact_id,(ist.ref->>'factId')::uuid) production_fact_id,coalesce(e.occurred_at,(ist.ref->>'occurredAt')::timestamptz) production_occurred_at,
     coalesce(e.reason,CASE WHEN (ist.ref->>'unitCost')::numeric>0 THEN 'production_estimate' WHEN ist.ref IS NOT NULL THEN 'production_intermediate_pending' END,CASE WHEN s.valid AND s.kind='inventory' AND s.catalog_cost IS NULL AND r.cost IS NULL AND EXISTS(SELECT 1 FROM public.products p WHERE p.id=s.product_id AND p.is_manufactured) THEN 'production_fact_unavailable' END) production_reason,coalesce(e.documentary_lines,(ist.ref->>'documentaryLines')::int) production_documentary_lines,coalesce(e.lines,(ist.ref->>'materialLines')::int) production_material_lines,e.output_unit_snapshot IS NULL AND e.fact_id IS NOT NULL production_legacy_unit,
     coalesce(e.intermediate_labor_unmeasured,(ist.ref->>'laborUnmeasuredBatches')::int,0)+(SELECT count(*) FROM jsonb_array_elements(coalesce(e.integrated_consumption_snapshot->'intermediates','[]')) x WHERE x->>'reason'='integrated_intermediate_estimate') production_labor_unmeasured,
     coalesce(e.intermediate_refs,CASE WHEN ist.ref IS NOT NULL THEN jsonb_build_array(ist.ref) END,'[]')||coalesce(e.integrated_consumption_snapshot->'intermediates','[]') production_intermediate_refs
   FROM stock s LEFT JOIN purchase_reference r ON r.product_id=s.product_id AND r.variant_id IS NOT DISTINCT FROM s.variant_id AND r.unit=s.unit
   LEFT JOIN production_evidence e ON e.key=s.key LEFT JOIN intermediate_stock ist ON ist.key=s.key
 ), stock_total AS (
  SELECT count(*) positions,count(*) FILTER(WHERE kind='sealed') sealed_positions,count(*) FILTER(WHERE source='purchase') purchase_positions,
  count(*) FILTER(WHERE source IN ('catalog_estimate','production_estimate')) estimate_positions,count(*) FILTER(WHERE source='production_estimate') production_positions,count(*) FILTER(WHERE source='production_estimate' AND production_labor_unmeasured>0) production_partial_labor_positions,count(*) FILTER(WHERE source IN ('missing','identity_review')) missing_positions,
  coalesce(round(sum(quantity*cost) FILTER(WHERE source='purchase'),2),0) purchase_value,
  coalesce(round(sum(quantity*cost) FILTER(WHERE source IN ('catalog_estimate','production_estimate')),2),0) estimate_value,
  coalesce(round(sum(quantity*cost) FILTER(WHERE source='production_estimate'),2),0) production_estimate_value,
  coalesce(jsonb_agg(jsonb_build_object('key',key,'name',coalesce(product_name,'Identidade não localizada'),'variant',variant_name,'location',location_name,'kind',kind,'quantity',quantity,'unit',unit,'source',source,'purchaseId',CASE WHEN source='purchase' THEN source_id END,'productionFactId',production_fact_id,'productionOccurredAt',production_occurred_at,'productionReason',production_reason,'productionDocumentaryLines',production_documentary_lines,'productionMaterialLines',production_material_lines,'productionLegacyUnit',production_legacy_unit,'productionLaborUnmeasuredBatches',production_labor_unmeasured,'productionIntermediateReferences',production_intermediate_refs,'unitCost',cost,'value',CASE WHEN cost IS NOT NULL THEN round(quantity*cost,2) END) ORDER BY key),'[]') detail
  FROM valued
 ), obligations AS (
  SELECT e.id,e.type,e.order_id,e.purchase_order_id,
   e.value-e.value_paid-e.value_supplier_credit-e.value_historical_settlement balance,
   (e.value IS NULL OR e.value_paid IS NULL OR e.value_supplier_credit IS NULL OR e.value_historical_settlement IS NULL OR e.value<0 OR e.value_paid<0 OR e.value_supplier_credit<0 OR e.value_historical_settlement<0 OR e.value<e.value_paid+e.value_supplier_credit+e.value_historical_settlement) invalid,
   coalesce(o.id IS NOT NULL AND o.deleted_at IS NULL AND o.status<>'cancelado',false) valid_order,
   coalesce(po.id IS NOT NULL AND po.status='recebido' AND po.billing_status='invoiced' AND po.billed_at<=at_time
     AND EXISTS(SELECT 1 FROM public.purchase_order_items i WHERE i.purchase_order_id=po.id)
     AND NOT EXISTS(SELECT 1 FROM public.purchase_order_items i LEFT JOIN receipts r ON r.purchase_order_item_id=i.id WHERE i.purchase_order_id=po.id AND (i.ordered_purchase_qty IS NULL OR i.ordered_purchase_qty<=0 OR r.qty IS DISTINCT FROM i.ordered_purchase_qty)),false) valid_purchase,
   coalesce(lower(btrim(c.name))='fornecedores',false) supplier_category
  FROM public.financial_entries e LEFT JOIN public.orders o ON o.id=e.order_id LEFT JOIN public.purchase_orders po ON po.id=e.purchase_order_id
  LEFT JOIN public.financial_categories c ON c.id=e.category_id
  WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.lifecycle_status='active' AND e.type IN ('pagar','receber')
 ), finance AS (
  SELECT coalesce(round(sum(balance) FILTER(WHERE type='receber' AND valid_order AND NOT invalid AND balance>0),2),0) receivables,
   count(*) FILTER(WHERE type='receber' AND valid_order AND NOT invalid AND balance>0) receivable_count,
   coalesce(round(sum(balance) FILTER(WHERE type='pagar' AND valid_purchase AND NOT invalid AND balance>0),2),0) suppliers,
   count(*) FILTER(WHERE type='pagar' AND valid_purchase AND NOT invalid AND balance>0) supplier_count,
   count(*) FILTER(WHERE type='receber' AND (invalid OR (balance>0 AND NOT valid_order))) receivable_review,
   count(*) FILTER(WHERE type='pagar' AND (purchase_order_id IS NOT NULL OR supplier_category) AND (invalid OR (balance>0 AND NOT valid_purchase))) supplier_review,
   coalesce(round(sum(balance) FILTER(WHERE type='receber' AND balance>0 AND NOT valid_order),2),0) receivable_review_value,
   coalesce(round(sum(balance) FILTER(WHERE type='pagar' AND (purchase_order_id IS NOT NULL OR supplier_category) AND balance>0 AND NOT valid_purchase),2),0) supplier_review_value
   FROM obligations
 )
 INSERT INTO ope_economic_private.b9_capital_snapshots(position_date,observed_at,summary,detail)
 SELECT day,at_time,jsonb_build_object('stockPurchase',s.purchase_value::text,'stockEstimate',s.estimate_value::text,'stockPositions',s.positions,'stockRegistered',(SELECT count(*) FROM public.inventory),'sealedPositions',s.sealed_positions,'purchasePositions',s.purchase_positions,'estimatePositions',s.estimate_positions,'productionPositions',s.production_positions,'productionPartialLaborPositions',s.production_partial_labor_positions,'stockProductionEstimate',s.production_estimate_value::text,'missingPositions',s.missing_positions,
  'receivables',f.receivables::text,'receivableCount',f.receivable_count,'suppliers',f.suppliers::text,'supplierCount',f.supplier_count,'receivableReview',f.receivable_review,'supplierReview',f.supplier_review,'receivableReviewValue',f.receivable_review_value::text,'supplierReviewValue',f.supplier_review_value::text),s.detail
 FROM stock_total s CROSS JOIN finance f
 ON CONFLICT(position_date) DO UPDATE SET observed_at=excluded.observed_at,summary=excluded.summary,detail=excluded.detail
 WHERE ope_economic_private.b9_capital_snapshots.observed_at<=excluded.observed_at;
 RETURN day;
END $b9_capture$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.capture_b9_capital() FROM PUBLIC,anon,authenticated;

--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
