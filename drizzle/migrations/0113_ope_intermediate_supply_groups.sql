-- E05: lotes de recheio usam quantidades fixas da receita, rendimento separado.
-- Preservar o algoritmo de 0112 num alocador único; ambas origens usam as mesmas regras e locks.
DO $guard$ BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.register_intermediate_batch_fact(uuid,numeric,text,text,timestamptz)')) IS DISTINCT FROM '46389bf7042fbee0c3527b7e71cbd96a'
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.resolve_production_group_materials(uuid,uuid,numeric)')) IS DISTINCT FROM '7a18bf07271936e8536ce89b0ce2a62b'
 THEN RAISE EXCEPTION 'OPE: writer/planner anterior divergente'; END IF;
END $guard$;
--> statement-breakpoint
CREATE FUNCTION public.allocate_production_supply_materials(p_product_id uuid,lines jsonb,p_quantity numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE plan jsonb:='[]'::jsonb; reserved jsonb:='{}'::jsonb;
 line jsonb; candidate record; group_key uuid; remaining numeric; required numeric;
 used numeric; available numeric; take numeric; k text; standard_id uuid; standard_variant uuid; physical_unit text;
BEGIN
 IF p_quantity IS NULL OR p_quantity<=0 OR p_quantity::text IN ('NaN','Infinity','-Infinity') THEN RETURN NULL; END IF;
 -- Ungrouped products keep the exact existing registration path.
 IF lines IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(lines) x WHERE x->>'group_id' IS NOT NULL) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(lines) x WHERE x->>'unit' IS NULL OR COALESCE(x->>'qty_per_unit',x->>'qty_per_batch')::numeric<0) THEN RETURN NULL; END IF;
 -- Serialize automatic planning for overlapping functional groups in deterministic order.
 -- The existing material writer still locks balances and handles concurrent manual/stock operations.
 FOR group_key IN SELECT DISTINCT (x->>'group_id')::uuid FROM jsonb_array_elements(lines) x
   WHERE x->>'group_id' IS NOT NULL ORDER BY 1
 LOOP PERFORM pg_advisory_xact_lock(hashtextextended('production_supply_group:'||group_key::text,0)); END LOOP;

 FOR line IN SELECT value FROM jsonb_array_elements(lines) LOOP
   standard_id:=(line->>'standard_product_id')::uuid;
   standard_variant:=(line->>'standard_variant_id')::uuid;
   physical_unit:=line->>'unit';
   required:=COALESCE(line->>'qty_per_unit',line->>'qty_per_batch')::numeric*p_quantity;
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
REVOKE ALL ON FUNCTION public.allocate_production_supply_materials(uuid,jsonb,numeric) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.resolve_production_group_materials(p_product_id uuid,p_variant_id uuid,p_quantity numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE lines jsonb;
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
 RETURN public.allocate_production_supply_materials(p_product_id,lines,p_quantity);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_production_group_materials(uuid,uuid,numeric) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
-- Receita de lote também herda somente grupo único por identidade e unidade física.
-- Não infere equivalência por família classificatória. Grupos ambíguos preservam padrão.
CREATE FUNCTION public.resolve_batch_group_materials(p_recipe_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE lines jsonb; output_id uuid;
BEGIN
 SELECT output_product_id INTO output_id FROM public.product_batch_recipes WHERE id=p_recipe_id;
 SELECT jsonb_agg(jsonb_build_object('line_id',ri.id,'source','batch_recipe_item',
  'standard_product_id',ri.component_product_id,'standard_variant_id',ri.component_variant_id,
  'standard_name',p.name,'standard_variant_name',pv.variant_name,'unit',ri.unit,
  'qty_per_batch',ri.qty,'group_id',sg.id,'group_name',sg.name)
  ORDER BY sg.id NULLS FIRST,ri.component_product_id,ri.component_variant_id,ri.id) INTO lines
 FROM public.product_batch_recipe_items ri JOIN public.products p ON p.id=ri.component_product_id
 LEFT JOIN public.product_variants pv ON pv.id=ri.component_variant_id
 LEFT JOIN LATERAL (
  SELECT array_agg(DISTINCT g.id ORDER BY g.id) AS ids
  FROM public.supply_group_product_links l JOIN public.supply_groups g ON g.id=l.supply_group_id AND g.is_active
  WHERE l.is_active AND l.product_id=ri.component_product_id AND l.variant_id IS NOT DISTINCT FROM ri.component_variant_id
    AND p.is_active AND p.deleted_at IS NULL AND g.comparison_unit=ri.unit AND ri.unit=coalesce(pv.unit,p.unit)
    AND ((ri.component_variant_id IS NULL AND p.variation_mode='sem_variacao') OR
         (ri.component_variant_id IS NOT NULL AND pv.product_id=p.id AND pv.is_active AND p.variation_mode='variacoes_fisicas'))
 ) eligible ON true
 LEFT JOIN public.supply_groups sg ON cardinality(eligible.ids)=1 AND sg.id=eligible.ids[1]
 WHERE ri.recipe_id=p_recipe_id AND ri.qty>0;
 -- Os ingredientes são o lote inteiro. Nunca multiplicar pelo peso do recheio pronto.
 RETURN public.allocate_production_supply_materials(output_id,lines,1);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_batch_group_materials(uuid) FROM PUBLIC,anon,authenticated;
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
      'material_selection_snapshot', v_existing.material_selection_snapshot,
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
      AND (NULLIF(btrim(ri.unit),'') IS NULL OR ri.unit IS DISTINCT FROM COALESCE(pv.unit,p.unit))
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
  IF v_auto_supply_plan IS NULL THEN
  INSERT INTO public.production_fact_consumptions(
    production_fact_id,
    component_id,
    variant_id,
    qty_per_unit_snapshot,
    quantity_consumed,
    quantity_applied,
    adjustment_status,
    unit_snapshot
  )
  SELECT
    v_fact_id,
    ri.component_product_id,
    ri.component_variant_id,
    CASE
      WHEN p_output_quantity > 0 THEN ri.qty / p_output_quantity
      ELSE 0
    END,
    ri.qty,
    0,
    CASE WHEN ri.qty <= 0 THEN 'applied' ELSE 'pending' END,
    COALESCE(pv.unit, p.unit, ri.unit)
  FROM public.product_batch_recipe_items ri
  JOIN public.products p
    ON p.id = ri.component_product_id
  LEFT JOIN public.product_variants pv
    ON pv.id = ri.component_variant_id
  WHERE ri.recipe_id = v_recipe.id
    AND COALESCE(ri.qty, 0) > 0;
  ELSE
    UPDATE public.production_facts SET material_selection_snapshot=v_auto_supply_plan WHERE id=v_fact_id;
    INSERT INTO public.production_fact_consumptions(production_fact_id,component_id,variant_id,qty_per_unit_snapshot,
      quantity_consumed,quantity_applied,adjustment_status,unit_snapshot)
    SELECT v_fact_id,(x->>'product_id')::uuid,(x->>'variant_id')::uuid,
      sum((x->>'quantity')::numeric)/p_output_quantity,sum((x->>'quantity')::numeric),0,
      'pending',x->>'unit'
    FROM jsonb_array_elements(v_auto_supply_plan) x
    WHERE (x->>'quantity')::numeric>0
    GROUP BY (x->>'product_id')::uuid,(x->>'variant_id')::uuid,x->>'unit';
  END IF;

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
    'material_selection_snapshot', v_auto_supply_plan,
    'material_adjustment_required', jsonb_array_length(v_shortages) > 0,
    'shortages', v_shortages,
    'consumption_count', v_consumption_count,
    'inventory_movement_count', v_movement_count
  );
END;
$function$;
