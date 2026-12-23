-- E05: conversão de volume para massa por identidade física; nenhuma baixa ao aplicar.
DO $guard$
BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.register_intermediate_batch_fact(uuid,numeric,text,text,timestamptz)')) IS DISTINCT FROM 'cba02dbfdd3c453b3bc9f41a1cc37903'
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.resolve_batch_group_materials(uuid)')) IS DISTINCT FROM '525668822b055b635bb0450bdaba8bac' THEN
   RAISE EXCEPTION 'OPE: escritor/planner de lote alterado; reconciliar fonte';
 END IF;
END $guard$;
--> statement-breakpoint
CREATE FUNCTION public.batch_recipe_litre_conversion(p_recipe_unit text,p_physical_unit text,p_variant_id uuid,p_attrs jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN p_recipe_unit='L' AND p_physical_unit='g' AND p_variant_id IS NULL
   AND jsonb_typeof(p_attrs->'receita_litro_para_g'->'grams_per_litre')='number'
   AND p_attrs->'receita_litro_para_g'->>'status' IN ('estimated','measured')
   AND jsonb_typeof(p_attrs->'receita_litro_para_g'->'source')='string'
   AND jsonb_typeof(p_attrs->'receita_litro_para_g'->'date')='string'
   AND NULLIF(btrim(p_attrs->'receita_litro_para_g'->>'source'),'') IS NOT NULL
   AND NULLIF(btrim(p_attrs->'receita_litro_para_g'->>'date'),'') IS NOT NULL
 THEN CASE WHEN (p_attrs->'receita_litro_para_g'->>'grams_per_litre')::numeric>0
      THEN p_attrs->'receita_litro_para_g' END END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.batch_recipe_litre_conversion(text,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE FUNCTION public.batch_recipe_stock_qty(p_qty numeric,p_recipe_unit text,p_physical_unit text,p_variant_id uuid,p_attrs jsonb)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN p_qty IS NULL OR p_qty<0 OR p_qty::text IN ('NaN','Infinity','-Infinity') THEN NULL
 WHEN NULLIF(btrim(p_recipe_unit),'') IS NOT NULL AND p_recipe_unit=p_physical_unit THEN p_qty
 ELSE p_qty*(public.batch_recipe_litre_conversion(p_recipe_unit,p_physical_unit,p_variant_id,p_attrs)->>'grams_per_litre')::numeric END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.batch_recipe_stock_qty(numeric,text,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
-- Referência técnica aprovada pelo proprietário 23/12/2026. Não significa pesagem do insumo real.
DO $seed$
BEGIN
 UPDATE public.products SET attributes=coalesce(attributes,'{}'::jsonb)||jsonb_build_object(
  'conversao_litro_kg','estimada',
  'receita_litro_para_g',jsonb_build_object('grams_per_litre',1380,'status','estimated','date','2026-12-23',
  'source','Referência técnica autorizada pelo proprietário: Balan Ingredientes (mín. 1,38 g/mL); Gyn Foods (1,35–1,38 g/mL). Pesagem própria pendente.',
  'reference_urls',jsonb_build_array('https://www.balaningredientes.com.br/_files/ugd/b3aa78_38456dff614b432bb06c79fb504c68f7.pdf','https://gynfoods.com.br/linha-gyn-foods/')))
 WHERE id='82e799a2-90db-437f-bb75-a044ea462843' AND unit='g' AND variation_mode='sem_variacao'
 AND is_active AND deleted_at IS NULL AND attributes->>'conversao_litro_kg'='pendente'
 AND NOT (attributes ? 'receita_litro_para_g');
 IF NOT FOUND THEN RAISE EXCEPTION 'OPE: cadastro do açúcar invertido divergente'; END IF;
END $seed$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.resolve_batch_group_materials(p_recipe_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE lines jsonb; result jsonb; output_id uuid;
BEGIN
 SELECT output_product_id INTO output_id FROM public.product_batch_recipes WHERE id=p_recipe_id;
 SELECT jsonb_agg(jsonb_build_object('line_id',ri.id,'source','batch_recipe_item',
  'standard_product_id',ri.component_product_id,'standard_variant_id',ri.component_variant_id,
  'standard_name',p.name,'standard_variant_name',pv.variant_name,'unit',coalesce(pv.unit,p.unit),
  'qty_per_batch',public.batch_recipe_stock_qty(ri.qty,ri.unit,coalesce(pv.unit,p.unit),ri.component_variant_id,p.attributes),
  'recipe_qty',ri.qty,'recipe_unit',ri.unit,
  'unit_conversion',public.batch_recipe_litre_conversion(ri.unit,coalesce(pv.unit,p.unit),ri.component_variant_id,p.attributes),'group_id',sg.id,'group_name',sg.name)
  ORDER BY sg.id NULLS FIRST,ri.component_product_id,ri.component_variant_id,ri.id) INTO lines
 FROM public.product_batch_recipe_items ri JOIN public.products p ON p.id=ri.component_product_id
 LEFT JOIN public.product_variants pv ON pv.id=ri.component_variant_id
 LEFT JOIN LATERAL (
  SELECT array_agg(DISTINCT g.id ORDER BY g.id) AS ids
  FROM public.supply_group_product_links l JOIN public.supply_groups g ON g.id=l.supply_group_id AND g.is_active
  WHERE l.is_active AND l.product_id=ri.component_product_id AND l.variant_id IS NOT DISTINCT FROM ri.component_variant_id
    AND p.is_active AND p.deleted_at IS NULL AND g.comparison_unit=coalesce(pv.unit,p.unit) AND public.batch_recipe_stock_qty(ri.qty,ri.unit,coalesce(pv.unit,p.unit),ri.component_variant_id,p.attributes) IS NOT NULL
    AND ((ri.component_variant_id IS NULL AND p.variation_mode='sem_variacao') OR
         (ri.component_variant_id IS NOT NULL AND pv.product_id=p.id AND pv.is_active AND p.variation_mode='variacoes_fisicas'))
 ) eligible ON true
 LEFT JOIN public.supply_groups sg ON cardinality(eligible.ids)=1 AND sg.id=eligible.ids[1]
 WHERE ri.recipe_id=p_recipe_id AND ri.qty>0;
 -- Os ingredientes são o lote inteiro. Nunca multiplicar pelo peso do recheio pronto.
 result:=public.allocate_production_supply_materials(output_id,lines,1);
 -- Mesmo sem grupos, uma conversão deve guardar o fator e a receita originais.
 IF result IS NULL AND EXISTS(SELECT 1 FROM jsonb_array_elements(lines) x WHERE jsonb_typeof(x->'unit_conversion')='object') THEN
  SELECT jsonb_agg(x||jsonb_build_object('product_id',x->'standard_product_id','variant_id',x->'standard_variant_id',
    'selected_name',x->'standard_name','selected_variant_name',x->'standard_variant_name',
    'quantity',x->'qty_per_batch','basis','fixed_recipe') ORDER BY ord) INTO result
  FROM jsonb_array_elements(lines) WITH ORDINALITY AS l(x,ord);
 END IF;
 RETURN result;
END $$;
--> statement-breakpoint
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
      WHEN p_output_quantity > 0 THEN public.batch_recipe_stock_qty(ri.qty,ri.unit,COALESCE(pv.unit,p.unit),ri.component_variant_id,p.attributes) / p_output_quantity
      ELSE 0
    END,
    public.batch_recipe_stock_qty(ri.qty,ri.unit,COALESCE(pv.unit,p.unit),ri.component_variant_id,p.attributes),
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
    'material_selection_snapshot', v_auto_supply_plan,
    'material_adjustment_required', jsonb_array_length(v_shortages) > 0,
    'shortages', v_shortages,
    'consumption_count', v_consumption_count,
    'inventory_movement_count', v_movement_count
  );
END;
$function$;

