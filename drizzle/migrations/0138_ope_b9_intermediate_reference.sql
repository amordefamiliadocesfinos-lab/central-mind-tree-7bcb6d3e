-- E08-R9 / B1: trace actually recorded intermediate batches, not recipe projections.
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
     f.id fact_id,f.quantity produced,f.occurred_at,f.output_unit_snapshot,f.reversal_of_id,f.correction_of_id,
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
     coalesce(e.intermediate_labor_unmeasured,(ist.ref->>'laborUnmeasuredBatches')::int,0) production_labor_unmeasured,
     coalesce(e.intermediate_refs,CASE WHEN ist.ref IS NOT NULL THEN jsonb_build_array(ist.ref) END,'[]') production_intermediate_refs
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
