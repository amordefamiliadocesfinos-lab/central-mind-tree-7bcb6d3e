-- PACOTE OPERACOES: MIGRATION 0106 - USO MANUAL EXCLUSIVO DO PROPRIETARIO
-- SOMENTE DEPOIS: 0104/0105 registradas e verificadas; PR do journal 0106 mergeada/sincronizada.
-- Fonte canonica: drizzle/migrations/0106_ope_flexible_bom_production.sql (main).
-- Metodo: issue GitHub #1037 comentario 7498568389. Nao usar construtor Lovable.
-- SQL Editor administrativo, papel postgres, um unico Run. Coordenar ausencia de outros migradores.
-- Sha256 ORIGINAL UTF-8: ea8426956684f161eb48ba0f3a15c9715b02ece9f5aad0382ff2cc77481863ea
-- NENHUMA alteracao de pedido real ou movimentacao de estoque ocorre neste script.
DO $administrativo_0106$
DECLARE
  v_sql_106 text := $arquivo_original_106$-- Revisão obrigatória antes da aplicação. Aplicar somente após homologação da função e interface.
CREATE TABLE IF NOT EXISTS public.bom_supply_group_links (
  bom_component_id uuid PRIMARY KEY REFERENCES public.product_components(id) ON DELETE CASCADE,
  supply_group_id uuid NOT NULL REFERENCES public.supply_groups(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.bom_supply_group_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users manage BOM group links" ON public.bom_supply_group_links FOR ALL TO authenticated USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bom_supply_group_links TO authenticated;
-- Nova função distinta: a assinatura legada de register_production_fact permanece intacta.
-- A interface chama esta função apenas quando há personalização explícita.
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
  v_flexible record;
  v_requested_count integer;
  v_expected_count integer;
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
      'material_adjustment_required', EXISTS (
        SELECT 1 FROM public.production_fact_consumptions pfc
        WHERE pfc.production_fact_id = v_existing.id
          AND pfc.adjustment_status = 'pending'
      ),
      'consumption_count', 0,
      'inventory_movement_count', 0
    );
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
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
      'material_adjustment_required', EXISTS (
        SELECT 1 FROM public.production_fact_consumptions pfc
        WHERE pfc.production_fact_id = v_existing.id
          AND pfc.adjustment_status = 'pending'
      ),
      'consumption_count', 0,
      'inventory_movement_count', 0
    );
  END IF;

  IF p_flexible_consumptions IS NULL THEN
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
  GROUP BY pc.component_id, pc.variant_id, p.unit, pv.unit;

  ELSE
    IF jsonb_typeof(p_flexible_consumptions) <> 'array' OR jsonb_array_length(p_flexible_consumptions) = 0 THEN
      RAISE EXCEPTION 'Composição flexível deve ser uma lista não vazia';
    END IF;
    -- Cada linha da BOM deve estar representada; não aceitar substituições sem grupo.
    SELECT count(*) INTO v_expected_count FROM public.product_components
      WHERE product_id = p_product_id AND product_variant_id IS NOT DISTINCT FROM p_variant_id;
    SELECT count(DISTINCT (entry->>'bom_component_id')) INTO v_requested_count
      FROM jsonb_array_elements(p_flexible_consumptions) entry;
    IF v_requested_count <> v_expected_count OR EXISTS (
      SELECT 1 FROM public.product_components pc
      WHERE pc.product_id = p_product_id
        AND pc.product_variant_id IS NOT DISTINCT FROM p_variant_id
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(p_flexible_consumptions) entry
          WHERE entry->>'bom_component_id' = pc.id::text
        )
    ) THEN
      RAISE EXCEPTION 'Composição não representa todas as linhas da BOM';
    END IF;
    FOR v_flexible IN
      SELECT entry.value AS item FROM jsonb_array_elements(p_flexible_consumptions) entry
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.product_components pc
        WHERE pc.id = (v_flexible.item->>'bom_component_id')::uuid
          AND pc.product_id = p_product_id
          AND pc.product_variant_id IS NOT DISTINCT FROM p_variant_id
      ) THEN RAISE EXCEPTION 'Linha não pertence à BOM deste produto'; END IF;
      IF (v_flexible.item->>'quantity') IS NULL OR
         (v_flexible.item->>'quantity')::numeric < 0 THEN
        RAISE EXCEPTION 'Quantidade de consumo inválida';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.product_components pc
        LEFT JOIN public.bom_supply_group_links bg ON bg.bom_component_id = pc.id
        LEFT JOIN public.supply_groups sg ON sg.id = bg.supply_group_id AND sg.is_active
        LEFT JOIN public.supply_group_product_links spl
          ON spl.supply_group_id = sg.id AND spl.is_active
         AND spl.product_id = (v_flexible.item->>'product_id')::uuid
         AND spl.variant_id IS NOT DISTINCT FROM (v_flexible.item->>'variant_id')::uuid
        WHERE pc.id = (v_flexible.item->>'bom_component_id')::uuid
          AND (
            (pc.component_id = (v_flexible.item->>'product_id')::uuid
             AND pc.variant_id IS NOT DISTINCT FROM (v_flexible.item->>'variant_id')::uuid)
            OR spl.id IS NOT NULL
          )
      ) THEN RAISE EXCEPTION 'Insumo não autorizado pela BOM/grupo'; END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.products p
        LEFT JOIN public.product_variants pv
          ON pv.id = (v_flexible.item->>'variant_id')::uuid AND pv.product_id = p.id AND pv.is_active
        JOIN public.product_components pc ON pc.id = (v_flexible.item->>'bom_component_id')::uuid
        LEFT JOIN public.bom_supply_group_links bg ON bg.bom_component_id = pc.id
        LEFT JOIN public.supply_groups sg ON sg.id = bg.supply_group_id
        WHERE p.id = (v_flexible.item->>'product_id')::uuid AND p.is_active
          AND ((v_flexible.item->>'variant_id') IS NULL OR pv.id IS NOT NULL)
          AND COALESCE(pv.unit, p.unit) = COALESCE(sg.comparison_unit,
              (SELECT COALESCE(original_variant.unit, original_product.unit)
               FROM public.products original_product
               LEFT JOIN public.product_variants original_variant ON original_variant.id = pc.variant_id
               WHERE original_product.id = pc.component_id))
      ) THEN RAISE EXCEPTION 'Unidade ou identidade física incompatível'; END IF;
    END LOOP;
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_flexible_consumptions) entry
      GROUP BY entry->>'bom_component_id', entry->>'product_id', entry->>'variant_id'
      HAVING count(*) > 1
    ) THEN RAISE EXCEPTION 'Parcela de consumo duplicada'; END IF;
    INSERT INTO public.production_fact_consumptions(
      production_fact_id, component_id, variant_id,
      qty_per_unit_snapshot, quantity_consumed, quantity_applied,
      adjustment_status, unit_snapshot
    )
    SELECT v_fact_id, (item->>'product_id')::uuid,
      (item->>'variant_id')::uuid,
      SUM((item->>'quantity')::numeric) / p_quantity,
      SUM((item->>'quantity')::numeric), 0,
      CASE WHEN SUM((item->>'quantity')::numeric) <= 0 THEN 'applied' ELSE 'pending' END,
      COALESCE(pv.unit, p.unit)
    FROM jsonb_array_elements(p_flexible_consumptions) item
    JOIN public.products p ON p.id = (item->>'product_id')::uuid
    LEFT JOIN public.product_variants pv ON pv.id = (item->>'variant_id')::uuid
    GROUP BY (item->>'product_id')::uuid, (item->>'variant_id')::uuid, pv.unit, p.unit;
  END IF;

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

  RETURN jsonb_build_object(
    'success', true,
    'already_processed', false,
    'production_fact_id', v_fact_id,
    'product_id', p_product_id,
    'variant_id', p_variant_id,
    'quantity', p_quantity,
    'location', v_location,
    'production_order_id', v_resolved_order_id,
    'material_adjustment_required', jsonb_array_length(v_shortages) > 0,
    'shortages', v_shortages,
    'consumption_count', v_consumption_count,
    'inventory_movement_count', v_movement_count
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.register_production_fact_flexible(uuid, uuid, numeric, text, jsonb, text, uuid, text, uuid, timestamptz) FROM PUBLIC;
-- Default function privileges on this backend also grant EXECUTE directly to anon.
REVOKE ALL ON FUNCTION public.register_production_fact_flexible(uuid, uuid, numeric, text, jsonb, text, uuid, text, uuid, timestamptz) FROM anon;
GRANT EXECUTE ON FUNCTION public.register_production_fact_flexible(uuid, uuid, numeric, text, jsonb, text, uuid, text, uuid, timestamptz) TO authenticated;
$arquivo_original_106$;
  v_ledger_when bigint;
  v_ledger_hash text;
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'BLOQUEADO: executar somente como postgres no SQL Editor administrativo';
  END IF;
  IF to_regclass('drizzle.__drizzle_migrations') IS NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: ledger Drizzle inexistente';
  END IF;
  LOCK TABLE drizzle.__drizzle_migrations IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  SELECT created_at,hash INTO v_ledger_when,v_ledger_hash
    FROM drizzle.__drizzle_migrations ORDER BY created_at DESC,id DESC LIMIT 1;
  IF v_ledger_when IS DISTINCT FROM 1797681600001::bigint
    OR v_ledger_hash IS DISTINCT FROM 'd625067960817cdca62b8a3e33b3bc73181e60f1521bd729972f4f6127bf6f42' THEN
    RAISE EXCEPTION 'BLOQUEADO: 0105 nao e predecessor registrado (when %,hash %)',v_ledger_when,v_ledger_hash;
  END IF;
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1797681600001::bigint) <> 1
     OR EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1797681600002::bigint) THEN
    RAISE EXCEPTION 'BLOQUEADO: predecessor duplicado ou 0106 ja registrada';
  END IF;
  IF to_regclass('public.bom_supply_group_links') IS NOT NULL
    OR to_regprocedure('public.register_production_fact_flexible(uuid,uuid,numeric,text,jsonb,text,uuid,text,uuid,timestamptz)') IS NOT NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: estrutura parcial ou 0106 ja aplicada, evitar overwrite';
  END IF;
  IF to_regclass('public.product_components') IS NULL OR to_regclass('public.supply_groups') IS NULL
     OR to_regclass('public.production_facts') IS NULL OR to_regclass('public.inventory') IS NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: dependencias de fabricacao ausentes';
  END IF;
  IF encode(sha256(convert_to(v_sql_106, 'UTF8')), 'hex') <> 'ea8426956684f161eb48ba0f3a15c9715b02ece9f5aad0382ff2cc77481863ea' THEN
    RAISE EXCEPTION 'BLOQUEADO: SHA-256 da migration 0106 diferente do arquivo GitHub main';
  END IF;
  -- SQL original 0106: cada instrucao executada individualmente no mesmo DO atomico.
  EXECUTE substring(v_sql_106 FROM 1 FOR 373); -- original 0106: instrucao 1
  EXECUTE substring(v_sql_106 FROM 374 FOR 69); -- original 0106: instrucao 2
  EXECUTE substring(v_sql_106 FROM 443 FOR 149); -- original 0106: instrucao 3
  EXECUTE substring(v_sql_106 FROM 592 FOR 88); -- original 0106: instrucao 4
  EXECUTE substring(v_sql_106 FROM 680 FOR 17371); -- original 0106: instrucao 5
  EXECUTE substring(v_sql_106 FROM 18051 FOR 149); -- original 0106: instrucao 6
  EXECUTE substring(v_sql_106 FROM 18200 FOR 230); -- original 0106: instrucao 7
  EXECUTE substring(v_sql_106 FROM 18430 FOR 156); -- original 0106: instrucao 8
  IF to_regclass('public.bom_supply_group_links') IS NULL
     OR to_regprocedure('public.register_production_fact_flexible(uuid,uuid,numeric,text,jsonb,text,uuid,text,uuid,timestamptz)') IS NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: objetos obrigatorios nao foram criados';
  END IF;
  -- Contraprova especifica para evitar mensagens genericas em falhas futuras.
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.bom_supply_group_links'::regclass) THEN
    RAISE EXCEPTION 'BLOQUEADO: RLS inativa na tabela de vinculos BOM';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='bom_supply_group_links' AND policyname='Authenticated users manage BOM group links') THEN
    RAISE EXCEPTION 'BLOQUEADO: policy da tabela BOM ausente';
  END IF;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid='public.register_production_fact_flexible(uuid,uuid,numeric,text,jsonb,text,uuid,text,uuid,timestamptz)'::regprocedure) THEN
    RAISE EXCEPTION 'BLOQUEADO: SECURITY DEFINER divergente na funcao de fabricacao';
  END IF;
  IF NOT has_function_privilege('authenticated','public.register_production_fact_flexible(uuid,uuid,numeric,text,jsonb,text,uuid,text,uuid,timestamptz)','EXECUTE') THEN
    RAISE EXCEPTION 'BLOQUEADO: authenticated sem EXECUTE na funcao de fabricacao';
  END IF;
  IF has_function_privilege('anon','public.register_production_fact_flexible(uuid,uuid,numeric,text,jsonb,text,uuid,text,uuid,timestamptz)','EXECUTE') THEN
    RAISE EXCEPTION 'BLOQUEADO: anon permanece com EXECUTE na funcao de fabricacao';
  END IF;
  INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES ('ea8426956684f161eb48ba0f3a15c9715b02ece9f5aad0382ff2cc77481863ea',1797681600002::bigint);
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1797681600002::bigint AND hash='ea8426956684f161eb48ba0f3a15c9715b02ece9f5aad0382ff2cc77481863ea') <> 1 THEN
    RAISE EXCEPTION 'BLOQUEADO: registro da 0106 inconsistente';
  END IF;
  RAISE NOTICE '0106 BOM Flexivel implantada e registrada atomicamente. Fazer contraprova independente.';
END;
$administrativo_0106$;
