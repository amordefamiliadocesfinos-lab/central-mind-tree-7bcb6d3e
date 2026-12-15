-- Candidate only. Exact live definitions + source hash guards.
-- Stage A required; B not authorized until all privileged consumers validated.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='confirm_production_closing' AND md5(pg_get_functiondef(p.oid))='83c597fa8a7a19e2f5eb9adadeb608ea') THEN RAISE EXCEPTION 'Legacy definition drift: public.confirm_production_closing'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.confirm_production_closing(p_closing_id uuid, p_due_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_closing public.production_closings%ROWTYPE;
  v_category_id uuid;
  v_entry_id uuid;
  v_contact_id uuid;
  v_unlinked_count integer := 0;
  v_count integer := 0;
  v_total numeric := 0;
  v_target_cents numeric := 0;
  v_floor_cents numeric := 0;
  v_delta_cents numeric := 0;
  v_entry_cents numeric := 0;
  v_entry_value numeric(18,2) := 0;
  v_integrity jsonb;
  v_integrity_reason text;
  r record;
BEGIN
  PERFORM public.assert_production_closing_manager();

  IF p_due_date IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'due_date_required');
  END IF;

  SELECT * INTO v_closing
  FROM public.production_closings
  WHERE id = p_closing_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'reason', 'closing_not_found');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.production_closing_financial_entries
    WHERE closing_id = p_closing_id
  ) THEN
    PERFORM public.refresh_production_closing_financial_status(p_closing_id);
    SELECT count(*), COALESCE(sum(fe.value), 0)
      INTO v_count, v_total
    FROM public.production_closing_financial_entries l
    JOIN public.financial_entries fe ON fe.id = l.financial_entry_id AND fe.context_id='10000000-0000-4000-8000-000000000001'::uuid
    WHERE l.closing_id = p_closing_id;

    RETURN jsonb_build_object(
      'success', true,
      'already_confirmed', true,
      'financial_entries', v_count,
      'total_value', v_total
    );
  END IF;

  IF v_closing.status <> 'aberto' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'closing_not_open');
  END IF;

  v_integrity := public.validate_production_closing_integrity(p_closing_id);
  IF COALESCE((v_integrity->>'valid')::boolean, false) = false THEN
    v_integrity_reason := COALESCE(v_integrity->>'reason', 'closing_integrity_mismatch');
    RETURN jsonb_build_object(
      'success', false,
      'reason', v_integrity_reason,
      'integrity', v_integrity
    );
  END IF;

  SELECT id INTO v_category_id
  FROM public.financial_categories
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active
    AND type = 'pagar'
    AND lower(btrim(name)) = 'salários'
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_category_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'salary_category_missing');
  END IF;

  -- Financial obligations have exactly two decimal places. Preserve precise
  -- source values for production and reconcile the rounding residue across
  -- operators using the largest fractional cent, then a stable name tie-break.
  -- Existing linked obligations above are returned unchanged (idempotency).
  v_target_cents := round(v_closing.total_value * 100, 0);
  SELECT COALESCE(sum(floor(employee_total * 100)), 0), count(*)
    INTO v_floor_cents, v_count
  FROM (
    SELECT sum(total_value) AS employee_total
    FROM public.production_closing_items
    WHERE closing_id = p_closing_id
    GROUP BY lower(btrim(employee_name))
    HAVING sum(total_value) > 0
  ) positive_employees;
  v_delta_cents := v_target_cents - v_floor_cents;
  IF v_delta_cents < 0 OR v_delta_cents > v_count THEN
    RAISE EXCEPTION 'production_closing_cent_allocation_invalid';
  END IF;
  v_count := 0;

  FOR r IN
    SELECT min(employee_name) AS employee_name,
           floor(sum(total_value) * 100) AS floor_cents,
           row_number() OVER (
             ORDER BY (sum(total_value) * 100 - floor(sum(total_value) * 100)) DESC,
                      lower(btrim(min(employee_name))) ASC
           ) AS residue_rank
    FROM public.production_closing_items
    WHERE closing_id = p_closing_id
    GROUP BY lower(btrim(employee_name))
    HAVING sum(total_value) > 0
  LOOP
    v_entry_cents := r.floor_cents + CASE WHEN r.residue_rank <= v_delta_cents THEN 1 ELSE 0 END;
    v_entry_value := v_entry_cents / 100;
    -- Resolve by the canonical source identity, never by name similarity or item MIN(uuid).
    -- Missing, mixed or unresolved identities leave the contact empty without stopping production.
    SELECT l.contact_id INTO v_contact_id
    FROM public.production_salary_contact_links l
    JOIN public.contacts c ON c.id=l.contact_id AND c.is_active
    WHERE l.employee_user_id = (
      SELECT CASE WHEN count(*) = count(s.employee_user_id)
                       AND count(DISTINCT s.employee_user_id)=1
                  THEN min(s.employee_user_id::text)::uuid END
      FROM public.production_closing_sources s
      WHERE s.closing_id=p_closing_id
        AND lower(btrim(s.employee_name))=lower(btrim(r.employee_name))
    );
    IF v_contact_id IS NULL THEN v_unlinked_count := v_unlinked_count + 1; END IF;
    INSERT INTO public.financial_entries(context_id,
      type, description, value, value_paid, due_date, category_id, contact_id, notes,
      issue_date, competence_date, lifecycle_status
    )
    VALUES (
      '10000000-0000-4000-8000-000000000001'::uuid,'pagar',
      format(
        'Mão de obra Produção — %s — Fechamento %s a %s',
        r.employee_name,
        to_char(v_closing.start_date, 'DD/MM/YYYY'),
        to_char(v_closing.end_date, 'DD/MM/YYYY')
      ),
      v_entry_value,
      0,
      p_due_date,
      v_category_id,
      v_contact_id,
      format('Gerado pelo Fechamento de Produção %s. Pagamento deve ser realizado no Financeiro.', p_closing_id),
      (now() AT TIME ZONE 'America/Sao_Paulo')::date,
      v_closing.end_date,
      'active'
    )
    RETURNING id INTO v_entry_id;

    INSERT INTO public.production_closing_financial_entries(
      closing_id, employee_name, financial_entry_id
    ) VALUES (p_closing_id, r.employee_name, v_entry_id);

    v_count := v_count + 1;
    v_total := v_total + v_entry_value;
  END LOOP;

  IF v_count = 0 THEN
    UPDATE public.production_closings
    SET status = 'fechado_sem_valor', closed_at = now()
    WHERE id = p_closing_id;

    RETURN jsonb_build_object(
      'success', true,
      'financial_entries', 0,
      'total_value', 0,
      'status', 'fechado_sem_valor'
    );
  END IF;

  IF v_total <> v_target_cents / 100 THEN
    RAISE EXCEPTION 'production_closing_cent_total_mismatch';
  END IF;

  PERFORM public.refresh_production_closing_financial_status(p_closing_id);
  RETURN jsonb_build_object(
    'success', true,
    'financial_entries', v_count,
    'total_value', v_total,
    'unlinked_salary_contacts', v_unlinked_count,
    'status', 'a_pagar'
  );
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='confirm_purchase_with_financial_entries' AND md5(pg_get_functiondef(p.oid))='4b47c2bac78ce5d40be809fd7640c9e0') THEN RAISE EXCEPTION 'Legacy definition drift: public.confirm_purchase_with_financial_entries'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.confirm_purchase_with_financial_entries(p_purchase_order_id uuid, p_installments jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_purchase public.purchase_orders%rowtype;
  v_supplier_name text;
  v_total numeric(20,2);
  v_installments_total numeric(20,2);
  v_installment_count integer;
  v_distinct_installment_count integer;
  v_min_installment integer;
  v_max_installment integer;
  v_existing_count integer;
  v_entry_ids jsonb;
begin
  if auth.uid() is null then
    raise exception 'Usuário autenticado é obrigatório para confirmar a compra.';
  end if;

  if p_installments is null or jsonb_typeof(p_installments) <> 'array' or jsonb_array_length(p_installments) = 0 then
    raise exception 'Informe ao menos uma parcela financeira.';
  end if;

  select *
    into v_purchase
    from public.purchase_orders
   where id = p_purchase_order_id
   for update;

  if not found then
    raise exception 'Pedido de compra não encontrado.';
  end if;

  if v_purchase.status = 'confirmado' then
    select count(*)
      into v_existing_count
      from public.financial_entries
     where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id
       and type = 'pagar';

    if v_existing_count > 0 then
      select coalesce(jsonb_agg(id order by purchase_installment_number), '[]'::jsonb)
        into v_entry_ids
        from public.financial_entries
       where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id
         and type = 'pagar';

      return jsonb_build_object(
        'purchase_order_id', p_purchase_order_id,
        'status', 'confirmado',
        'already_confirmed', true,
        'financial_entry_ids', v_entry_ids
      );
    end if;

    raise exception 'Compra já confirmada sem obrigações financeiras vinculadas. Regularização manual necessária.';
  end if;

  if v_purchase.status <> 'rascunho' then
    raise exception 'Somente compras em rascunho podem gerar obrigações financeiras.';
  end if;

  if not exists (
    select 1 from public.purchase_order_items where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id
  ) then
    raise exception 'A compra precisa ter ao menos um item antes da confirmação.';
  end if;

  if exists (
    select 1
      from public.purchase_order_items
     where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id
       and unit_price is null
  ) then
    raise exception 'Todos os itens da compra precisam ter preço comercial antes da confirmação.';
  end if;

  select round(
           coalesce(sum(ordered_purchase_qty * unit_price), 0)
           + coalesce(v_purchase.freight_amount, 0),
           2
         )
    into v_total
    from public.purchase_order_items
   where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id;

  if v_total <= 0 then
    raise exception 'O total comercial da compra deve ser maior que zero.';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_installments) as installment
     where (installment->>'installment_number') is null
        or (installment->>'value') is null
        or (installment->>'due_date') is null
        or (installment->>'installment_number') !~ '^[0-9]+$'
        or (installment->>'value') !~ '^[0-9]+([.][0-9]{1,2})?$'
        or (installment->>'due_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        or (installment->>'installment_number')::integer <= 0
        or (installment->>'value')::numeric <= 0
  ) then
    raise exception 'Parcelas inválidas. Informe número, valor positivo e vencimento válido.';
  end if;

  perform (installment->>'due_date')::date
    from jsonb_array_elements(p_installments) as installment;

  select
    count(*)::integer,
    count(distinct (installment->>'installment_number')::integer)::integer,
    min((installment->>'installment_number')::integer),
    max((installment->>'installment_number')::integer),
    round(sum((installment->>'value')::numeric), 2)
  into
    v_installment_count,
    v_distinct_installment_count,
    v_min_installment,
    v_max_installment,
    v_installments_total
  from jsonb_array_elements(p_installments) as installment;

  if v_distinct_installment_count <> v_installment_count
     or v_min_installment <> 1
     or v_max_installment <> v_installment_count then
    raise exception 'As parcelas devem ser numeradas sequencialmente a partir de 1, sem duplicidade.';
  end if;

  if v_installments_total <> v_total then
    raise exception 'A soma das parcelas (%) deve ser igual ao total comercial da compra (%).', v_installments_total, v_total;
  end if;

  select count(*)
    into v_existing_count
    from public.financial_entries
   where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id;

  if v_existing_count > 0 then
    raise exception 'Esta compra já possui obrigações financeiras vinculadas.';
  end if;

  select name
    into v_supplier_name
    from public.contacts
   where id = v_purchase.supplier_contact_id;

  with inserted as (
    insert into public.financial_entries (
      context_id,type,
      description,
      value,
      due_date,
      contact_id,
      document_number,
      notes,
      purchase_order_id,
      purchase_installment_number
    )
    select
      '10000000-0000-4000-8000-000000000001'::uuid,'pagar',
      format(
        'Compra %s — %s · Parcela %s/%s',
        coalesce(v_purchase.internal_purchase_number, left(v_purchase.id::text, 8)),
        coalesce(v_supplier_name, 'Fornecedor'),
        (installment->>'installment_number')::integer,
        v_installment_count
      ),
      round((installment->>'value')::numeric, 2),
      (installment->>'due_date')::date,
      v_purchase.supplier_contact_id,
      v_purchase.internal_purchase_number,
      'Gerado automaticamente na confirmação comercial da compra.',
      p_purchase_order_id,
      (installment->>'installment_number')::integer
    from jsonb_array_elements(p_installments) as installment
    order by (installment->>'installment_number')::integer
    returning id, purchase_installment_number
  )
  select coalesce(jsonb_agg(id order by purchase_installment_number), '[]'::jsonb)
    into v_entry_ids
    from inserted;

  update public.purchase_orders
     set status = 'confirmado',
         ordered_at = coalesce(ordered_at, now()),
         updated_at = now()
   where id = p_purchase_order_id;

  return jsonb_build_object(
    'purchase_order_id', p_purchase_order_id,
    'status', 'confirmado',
    'already_confirmed', false,
    'commercial_total', v_total,
    'financial_entry_ids', v_entry_ids
  );
end;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_unified_sale_unguarded_01b' AND md5(pg_get_functiondef(p.oid))='062c28d51539641e2b86b943603556af') THEN RAISE EXCEPTION 'Legacy definition drift: public.create_unified_sale_unguarded_01b'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.create_unified_sale_unguarded_01b(p_order jsonb, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order orders%ROWTYPE;
  v_item jsonb;
  v_total numeric := 0;
  v_subtotal numeric := 0;
  v_discount numeric := GREATEST(COALESCE((p_order->>'discount_amount')::numeric, 0), 0);
  v_shipping numeric := GREATEST(COALESCE((p_order->>'shipping_amount')::numeric, 0), 0);
  v_financial_id uuid;
  v_category_id uuid;
  v_payment_status text := COALESCE(NULLIF(p_order->>'payment_status', ''), 'pendente');
  v_financial_due date := COALESCE(NULLIF(p_order->>'financial_due_date', '')::date, current_date);
  v_sale_origin text := COALESCE(NULLIF(btrim(p_order->>'sale_origin'), ''), 'operacoes');
  v_sale_request_key uuid := NULLIF(btrim(p_order->>'sale_request_key'), '')::uuid;
  v_operational_destination text := NULLIF(btrim(p_order->>'operational_destination'), '');
  v_logistics_mode text := NULLIF(btrim(p_order->>'logistics_mode'), '');
  v_operational_destination_details jsonb := COALESCE(NULLIF(p_order->'operational_destination_details', 'null'::jsonb), '{}'::jsonb);
BEGIN
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Adicione ao menos um produto à venda.';
  END IF;
  IF v_payment_status NOT IN ('pendente', 'pago', 'parcial') THEN
    RAISE EXCEPTION 'Situação financeira inválida.';
  END IF;
  IF v_operational_destination IS NOT NULL AND v_operational_destination NOT IN (
    'retirada_fabrica', 'transportadora', 'entrega_propria', 'uber_entrega',
    'correios', 'marketplace_logistica', 'academia_ponto_logistico', 'outro'
  ) THEN
    RAISE EXCEPTION 'Destino operacional inválido.';
  END IF;
  IF jsonb_typeof(v_operational_destination_details) <> 'object' THEN
    RAISE EXCEPTION 'Detalhes do destino operacional inválidos.';
  END IF;

  IF v_sale_request_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('unified-sale:' || v_sale_request_key::text));
    SELECT * INTO v_order FROM public.orders WHERE sale_request_key = v_sale_request_key LIMIT 1;
    IF FOUND THEN
      SELECT id INTO v_financial_id
      FROM public.financial_entries
      WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND order_id = v_order.id AND type = 'receber'
      ORDER BY created_at
      LIMIT 1;
      RETURN jsonb_build_object(
        'order_id', v_order.id,
        'order_number', v_order.order_number,
        'financial_entry_id', v_financial_id,
        'total_value', v_order.total_value,
        'already_registered', true
      );
    END IF;
  END IF;

  SELECT COALESCE(sum(
    GREATEST(COALESCE((x->>'commercial_quantity')::numeric, (x->>'quantity')::numeric, 0), 0)
    * GREATEST(COALESCE((x->>'unit_price')::numeric, 0), 0)
  ), 0)
  INTO v_subtotal
  FROM jsonb_array_elements(p_items) x;

  v_total := round(GREATEST(v_subtotal - v_discount + v_shipping, 0), 2);
  IF v_total <= 0 THEN RAISE EXCEPTION 'O total da venda deve ser maior que zero.'; END IF;
  IF v_payment_status = 'pago' AND NULLIF(p_order->>'financial_account_id', '') IS NULL THEN
    RAISE EXCEPTION 'Selecione a conta que recebeu o pagamento.';
  END IF;

  INSERT INTO public.orders (
    order_number, customer_name, customer_contact, contact_id, channel, status,
    total_value, order_date, due_date, delivery_date, financial_due_date, notes,
    order_type, payment_status, payment_method, financial_account_id,
    discount_amount, shipping_amount, marketplace_account, channel_account_id,
    sale_origin, sale_request_key, operational_destination, logistics_mode,
    operational_destination_details
  ) VALUES (
    COALESCE(NULLIF(p_order->>'order_number', ''), 'PED-' || floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint),
    NULLIF(p_order->>'customer_name', ''),
    NULLIF(p_order->>'customer_contact', ''),
    NULLIF(p_order->>'contact_id', '')::uuid,
    COALESCE(NULLIF(p_order->>'channel', ''), 'direto'),
    'pendente',
    v_total,
    COALESCE(NULLIF(p_order->>'order_date', '')::date, current_date),
    NULLIF(p_order->>'delivery_date', '')::date,
    NULLIF(p_order->>'delivery_date', '')::date,
    v_financial_due,
    NULLIF(p_order->>'notes', ''),
    COALESCE(NULLIF(p_order->>'order_type', ''), 'production'),
    v_payment_status,
    NULLIF(p_order->>'payment_method', ''),
    NULLIF(p_order->>'financial_account_id', '')::uuid,
    v_discount,
    v_shipping,
    NULLIF(p_order->>'marketplace_account', ''),
    NULLIF(p_order->>'channel_account_id', '')::uuid,
    v_sale_origin,
    v_sale_request_key,
    v_operational_destination,
    v_logistics_mode,
    v_operational_destination_details
  )
  RETURNING * INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF NULLIF(v_item->>'product_id', '') IS NULL OR COALESCE((v_item->>'quantity')::numeric, 0) <= 0 THEN
      RAISE EXCEPTION 'Produto ou quantidade física inválida.';
    END IF;
    IF (v_item ? 'commercial_quantity') AND (
      COALESCE((v_item->>'commercial_quantity')::numeric, 0) <= 0
      OR COALESCE((v_item->>'commercial_conversion_factor')::numeric, 0) <= 0
      OR (v_item->>'commercial_presentation_name') IS NULL
      OR (v_item->>'commercial_unit_label') IS NULL
      OR (v_item->>'physical_unit_label') IS NULL
      OR (v_item->>'quantity')::numeric <> (v_item->>'commercial_quantity')::numeric * (v_item->>'commercial_conversion_factor')::numeric
    ) THEN
      RAISE EXCEPTION 'Snapshot comercial do item inválido.';
    END IF;

    INSERT INTO public.order_items(
      order_id, product_id, variant_id, quantity, unit_price, notes,
      commercial_presentation_id, commercial_group_id, commercial_presentation_name,
      commercial_unit_label, commercial_conversion_factor, commercial_quantity,
      physical_unit_label
    ) VALUES (
      v_order.id,
      (v_item->>'product_id')::uuid,
      NULLIF(v_item->>'variant_id', '')::uuid,
      (v_item->>'quantity')::numeric,
      COALESCE((v_item->>'unit_price')::numeric, 0),
      NULLIF(v_item->>'notes', ''),
      NULLIF(v_item->>'commercial_presentation_id', '')::uuid,
      NULLIF(v_item->>'commercial_group_id', '')::uuid,
      NULLIF(v_item->>'commercial_presentation_name', ''),
      NULLIF(v_item->>'commercial_unit_label', ''),
      NULLIF(v_item->>'commercial_conversion_factor', '')::numeric,
      NULLIF(v_item->>'commercial_quantity', '')::numeric,
      NULLIF(v_item->>'physical_unit_label', '')
    );
  END LOOP;

  SELECT id INTO v_category_id
  FROM public.financial_categories
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active = true
    AND type IN ('receber', 'ambos')
    AND lower(name) IN ('venda de produtos', 'vendas')
  ORDER BY CASE WHEN lower(name) = 'venda de produtos' THEN 0 ELSE 1 END
  LIMIT 1;

  INSERT INTO public.financial_entries (context_id,
    type, description, value, due_date, original_due_date, competence_date,
    order_id, contact_id, category_id, account_id, payment_method,
    sales_channel, marketplace_account, notes
  ) VALUES (
    '10000000-0000-4000-8000-000000000001'::uuid,'receber',
    'Pedido ' || v_order.order_number || ' - ' || COALESCE(v_order.customer_name, 'Cliente'),
    v_total,
    v_financial_due,
    v_financial_due,
    v_order.order_date,
    v_order.id,
    v_order.contact_id,
    v_category_id,
    v_order.financial_account_id,
    v_order.payment_method,
    v_order.channel,
    v_order.marketplace_account,
    'Gerado automaticamente pelo fluxo unificado de venda'
  )
  RETURNING id INTO v_financial_id;

  IF v_payment_status = 'pago' THEN
    INSERT INTO public.financial_movements(context_id,entry_id, account_id, value, movement_date, notes)
    VALUES (
      '10000000-0000-4000-8000-000000000001'::uuid,v_financial_id,
      v_order.financial_account_id,
      v_total,
      COALESCE(NULLIF(p_order->>'payment_date', '')::date, current_date),
      'Recebimento registrado na venda'
    );
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'financial_entry_id', v_financial_id,
    'total_value', v_total,
    'already_registered', false
  );
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='link_order_to_existing_financial_entry_unguarded_01b' AND md5(pg_get_functiondef(p.oid))='8e5f74625f150d9c69590c97ed7593ac') THEN RAISE EXCEPTION 'Legacy definition drift: public.link_order_to_existing_financial_entry_unguarded_01b'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.link_order_to_existing_financial_entry_unguarded_01b(p_order_id uuid, p_entry_id uuid, p_allocated_value numeric, p_sales_channel text, p_marketplace_account text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_link_id uuid;
  v_entry public.financial_entries%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_allocated numeric;
BEGIN
  IF auth.role() <> 'authenticated' THEN RAISE EXCEPTION 'UsuÃ¡rio nÃ£o autenticado.'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido nÃ£o encontrado.'; END IF;
  SELECT * INTO v_entry FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id = p_entry_id AND type = 'receber' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entrada financeira nÃ£o encontrada.'; END IF;
  IF EXISTS (SELECT 1 FROM public.financial_order_links WHERE order_id = p_order_id)
     OR EXISTS (SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND order_id = p_order_id AND type = 'receber') THEN
    RAISE EXCEPTION 'Este pedido jÃ¡ possui vÃ­nculo financeiro.';
  END IF;
  SELECT COALESCE(sum(allocated_value), 0) INTO v_allocated
    FROM public.financial_order_links WHERE financial_entry_id = p_entry_id;
  IF p_allocated_value <= 0 OR v_allocated + p_allocated_value > v_entry.value + 0.01 THEN
    RAISE EXCEPTION 'O valor vinculado ultrapassa o valor da entrada.';
  END IF;

  INSERT INTO public.financial_order_links(order_id, financial_entry_id, allocated_value)
  VALUES (p_order_id, p_entry_id, p_allocated_value) RETURNING id INTO v_link_id;

  UPDATE public.financial_entries SET
    sales_channel = NULLIF(p_sales_channel, ''),
    marketplace_account = NULLIF(p_marketplace_account, ''),
    contact_id = COALESCE(contact_id, v_order.contact_id),
    notes = concat_ws(E'\n', notes, 'Pedido vinculado: ' || COALESCE(v_order.order_number, v_order.id::text))
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id = p_entry_id;
  UPDATE public.orders SET
    channel = COALESCE(NULLIF(p_sales_channel, ''), channel),
    marketplace_account = COALESCE(NULLIF(p_marketplace_account, ''), marketplace_account)
  WHERE id = p_order_id;
  RETURN v_link_id;
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='reconcile_marketplace_settlement' AND md5(pg_get_functiondef(p.oid))='8a2bc7dcddd39bddb806bfc90eb4c42e') THEN RAISE EXCEPTION 'Legacy definition drift: public.reconcile_marketplace_settlement'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.reconcile_marketplace_settlement(p_payload jsonb, p_entry_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_settlement_id uuid;
  v_account_id uuid := NULLIF(p_payload->>'financial_account_id', '')::uuid;
  v_date date := COALESCE(NULLIF(p_payload->>'settlement_date', '')::date, current_date);
  v_fee numeric := GREATEST(COALESCE((p_payload->>'fee_value')::numeric, 0), 0);
  v_gross numeric;
  v_entry record;
  v_fee_entry uuid;
  v_fee_category uuid;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role' AND NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true) THEN RAISE EXCEPTION 'business settlement authority required' USING ERRCODE='42501'; END IF;
  IF v_account_id IS NULL THEN RAISE EXCEPTION 'Selecione a conta que recebeu o repasse.'; END IF;
  IF COALESCE(array_length(p_entry_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'Selecione ao menos um pedido.'; END IF;

  IF EXISTS(SELECT 1 FROM unnest(p_entry_ids) x(id) WHERE NOT EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.id=x.id AND e.context_id='10000000-0000-4000-8000-000000000001'::uuid)) THEN RAISE EXCEPTION 'business entries required' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=v_account_id AND context_id='10000000-0000-4000-8000-000000000001'::uuid) THEN RAISE EXCEPTION 'business account required' USING ERRCODE='42501'; END IF;
  SELECT sum(GREATEST(value - value_paid, 0)) INTO v_gross FROM financial_entries
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id = ANY(p_entry_ids) AND type = 'receber' AND order_id IS NOT NULL;
  IF COALESCE(v_gross, 0) <= 0 THEN RAISE EXCEPTION 'Os recebÃ­veis selecionados nÃ£o possuem saldo.'; END IF;
  IF v_fee > v_gross THEN RAISE EXCEPTION 'A taxa nÃ£o pode superar o valor bruto.'; END IF;

  INSERT INTO marketplace_settlements(marketplace, marketplace_account, financial_account_id,
    settlement_date, gross_value, fee_value, net_value, status, notes)
  VALUES (COALESCE(NULLIF(p_payload->>'marketplace', ''), 'Shopee'), NULLIF(p_payload->>'marketplace_account', ''),
    v_account_id, v_date, v_gross, v_fee, v_gross - v_fee, 'conciliado', NULLIF(p_payload->>'notes', ''))
  RETURNING id INTO v_settlement_id;

  FOR v_entry IN SELECT * FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id = ANY(p_entry_ids) FOR UPDATE LOOP
    INSERT INTO marketplace_settlement_orders(settlement_id, order_id, gross_value, fee_value, net_value)
    VALUES (v_settlement_id, v_entry.order_id, v_entry.value - v_entry.value_paid, 0, v_entry.value - v_entry.value_paid);
    INSERT INTO financial_movements(context_id,entry_id, account_id, value, movement_date, notes)
    VALUES ('10000000-0000-4000-8000-000000000001'::uuid,v_entry.id, v_account_id, v_entry.value - v_entry.value_paid, v_date,
      'Recebido no repasse ' || COALESCE(p_payload->>'marketplace', 'Shopee'));
  END LOOP;

  IF v_fee > 0 THEN
    SELECT id INTO v_fee_category FROM financial_categories
    WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active = true AND type IN ('pagar', 'ambos')
      AND lower(name) IN ('taxas de marketplace', 'outros pagamentos')
    ORDER BY CASE WHEN lower(name) = 'taxas de marketplace' THEN 0 ELSE 1 END LIMIT 1;
    INSERT INTO financial_entries(context_id,type, description, value, due_date, original_due_date, payment_date,
      category_id, account_id, notes)
    VALUES ('10000000-0000-4000-8000-000000000001'::uuid,'pagar', 'Taxas do repasse ' || COALESCE(p_payload->>'marketplace', 'Shopee'), v_fee,
      v_date, v_date, NULL, v_fee_category, v_account_id, 'Gerado pela conciliaÃ§Ã£o de marketplace')
    RETURNING id INTO v_fee_entry;
    INSERT INTO financial_movements(context_id,entry_id, account_id, value, movement_date, notes)
    VALUES ('10000000-0000-4000-8000-000000000001'::uuid,v_fee_entry, v_account_id, v_fee, v_date, 'Taxa descontada do repasse');
  END IF;
  RETURN v_settlement_id;
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='register_purchase_billing' AND md5(pg_get_functiondef(p.oid))='b38e3b042c07335a1fc85c01b598bea5') THEN RAISE EXCEPTION 'Legacy definition drift: public.register_purchase_billing'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.register_purchase_billing(p_purchase_order_id uuid, p_installments jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_purchase public.purchase_orders%ROWTYPE;
  v_supplier_name text;
  v_total numeric(20,2);
  v_installments_total numeric(20,2);
  v_installment_count integer;
  v_distinct_installment_count integer;
  v_min_installment integer;
  v_max_installment integer;
  v_existing_count integer;
  v_entry_ids jsonb;
  v_installment jsonb;
  v_entry public.financial_entries%ROWTYPE;
  v_entry_id uuid;
  v_card uuid;
  v_due date;
  v_amount numeric;
  v_number integer;
BEGIN
  IF auth.role() <> 'service_role'
     AND COALESCE(public.current_app_user_role(), '') NOT IN ('Administrador','VENDA','LIDER PRODUÇÃO') THEN
    RAISE EXCEPTION 'operations_order_write_required';
  END IF;

  IF p_installments IS NULL
     OR jsonb_typeof(p_installments) <> 'array'
     OR jsonb_array_length(p_installments) = 0 THEN
    RAISE EXCEPTION 'Informe ao menos uma parcela financeira.';
  END IF;

  SELECT * INTO v_purchase
  FROM public.purchase_orders
  WHERE id = p_purchase_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido de compra não encontrado.';
  END IF;

  IF v_purchase.status IN ('rascunho','cancelado') THEN
    RAISE EXCEPTION 'O pedido precisa estar confirmado e não cancelado antes do faturamento.';
  END IF;

  IF v_purchase.billing_status = 'invoiced' THEN
    SELECT coalesce(jsonb_agg(id ORDER BY purchase_installment_number), '[]'::jsonb)
    INTO v_entry_ids
    FROM public.financial_entries
    WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id
      AND type = 'pagar';

    RETURN jsonb_build_object(
      'purchase_order_id', p_purchase_order_id,
      'billing_status', 'invoiced',
      'already_invoiced', true,
      'billed_at', v_purchase.billed_at,
      'financial_entry_ids', v_entry_ids
    );
  END IF;

  -- Serialize with the existing card importer before examining obligations.
  LOCK TABLE public.financial_entries IN SHARE ROW EXCLUSIVE MODE;

  SELECT count(*) INTO v_existing_count
  FROM public.financial_entries
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id;

  -- Existing obligations are adopted explicitly by ID and installment number,
  -- never replaced, renumbered or silently omitted. Validate the complete set below.

  SELECT round(
    coalesce(sum(ordered_purchase_qty * unit_price),0)
      + coalesce(v_purchase.freight_amount,0),
    2
  )
  INTO v_total
  FROM public.purchase_order_items
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id;

  IF EXISTS (SELECT 1 FROM public.purchase_final_closures WHERE purchase_order_id=p_purchase_order_id) THEN
    SELECT effective_amount INTO v_total FROM public.purchase_final_closures WHERE purchase_order_id=p_purchase_order_id;
  END IF;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'O total comercial da compra deve ser maior que zero.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_installments) AS installment
    WHERE (installment->>'installment_number') IS NULL
       OR (installment->>'value') IS NULL
       OR (installment->>'due_date') IS NULL
       OR (installment->>'installment_number') !~ '^[0-9]+$'
       OR (installment->>'value') !~ '^[0-9]+([.][0-9]{1,2})?$'
       OR (installment->>'due_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       OR (installment->>'installment_number')::integer <= 0
       OR (installment->>'value')::numeric <= 0
  ) THEN
    RAISE EXCEPTION 'Parcelas inválidas. Informe número, valor positivo e vencimento válido.';
  END IF;

  PERFORM (installment->>'due_date')::date
  FROM jsonb_array_elements(p_installments) AS installment;

  SELECT
    count(*)::integer,
    count(DISTINCT (installment->>'installment_number')::integer)::integer,
    min((installment->>'installment_number')::integer),
    max((installment->>'installment_number')::integer),
    round(sum((installment->>'value')::numeric),2)
  INTO
    v_installment_count,
    v_distinct_installment_count,
    v_min_installment,
    v_max_installment,
    v_installments_total
  FROM jsonb_array_elements(p_installments) AS installment;

  IF v_distinct_installment_count <> v_installment_count
     OR v_min_installment <> 1
     OR v_max_installment <> v_installment_count THEN
    RAISE EXCEPTION 'As parcelas devem ser numeradas sequencialmente a partir de 1, sem duplicidade.';
  END IF;

  IF v_installments_total <> v_total THEN
    RAISE EXCEPTION 'A soma das parcelas (%) deve ser igual ao total comercial da compra (%).',
      v_installments_total, v_total;
  END IF;

  -- Explicit card selection is a contract, not an optional UI hint.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_installments) i
    WHERE (i ? 'payment_method' OR i ? 'account_id' OR i ? 'existing_entry_id' OR i ? 'distinct_card_purchase')
      AND (
        coalesce(i->>'payment_method','') <> 'cartao'
        OR coalesce(i->>'account_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      )
  ) THEN RAISE EXCEPTION 'Informe um cartão financeiro válido.'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_installments) i
    WHERE i->>'payment_method'='cartao' AND NOT EXISTS (
      SELECT 1 FROM public.financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=(i->>'account_id')::uuid AND a.type='cartao' AND a.is_active
    )
  ) THEN RAISE EXCEPTION 'Cartão financeiro inválido ou inativo.'; END IF;
  IF EXISTS (
    SELECT i->>'existing_entry_id' FROM jsonb_array_elements(p_installments) i
    WHERE nullif(i->>'existing_entry_id','') IS NOT NULL
    GROUP BY 1 HAVING count(*)>1
  ) THEN RAISE EXCEPTION 'A mesma obrigação não pode representar duas parcelas.'; END IF;

  IF v_existing_count > 0 AND (
    EXISTS (SELECT 1 FROM jsonb_array_elements(p_installments) i WHERE i->>'payment_method' IS DISTINCT FROM 'cartao')
    OR (SELECT count(DISTINCT i->>'account_id') FROM jsonb_array_elements(p_installments) i)<>1
  ) THEN RAISE EXCEPTION 'A complementação deve preservar o cartão já vinculado à compra.'; END IF;

  IF v_existing_count > 0 AND EXISTS (
    SELECT 1 FROM public.financial_entries e
    WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.purchase_order_id=p_purchase_order_id
    AND (e.type<>'pagar' OR e.lifecycle_status<>'active'
      OR e.purchase_installment_number IS NULL OR e.order_id IS NOT NULL
      OR NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_installments) i
        WHERE i->>'existing_entry_id'=e.id::text
          AND (i->>'installment_number')::integer=e.purchase_installment_number
          AND (i->>'value')::numeric=e.value
          AND (i->>'due_date')::date=e.due_date
          AND i->>'payment_method'='cartao'
          AND (i->>'account_id')::uuid=e.account_id
      ))
  ) THEN RAISE EXCEPTION 'Preserve todas as parcelas já vinculadas, com seus identificadores, valores, vencimentos e cartão.'; END IF;

  SELECT name INTO v_supplier_name
  FROM public.contacts
  WHERE id = v_purchase.supplier_contact_id;

  v_entry_ids := '[]'::jsonb;
  FOR v_installment IN SELECT i FROM jsonb_array_elements(p_installments) i ORDER BY (i->>'installment_number')::integer LOOP
    v_number := (v_installment->>'installment_number')::integer;
    v_amount := (v_installment->>'value')::numeric;
    v_due := (v_installment->>'due_date')::date;
    v_card := nullif(v_installment->>'account_id','')::uuid;
    v_entry_id := nullif(v_installment->>'existing_entry_id','')::uuid;

    IF v_entry_id IS NOT NULL THEN
      SELECT * INTO v_entry FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=v_entry_id FOR UPDATE;
      IF v_entry.purchase_order_id=p_purchase_order_id THEN
        IF v_entry.type<>'pagar' OR v_entry.lifecycle_status<>'active'
          OR v_entry.order_id IS NOT NULL OR v_card IS NULL
          OR v_entry.account_id IS DISTINCT FROM v_card
          OR v_entry.purchase_installment_number IS DISTINCT FROM v_number
          OR v_entry.value IS DISTINCT FROM v_amount OR v_entry.due_date IS DISTINCT FROM v_due
          OR (v_entry.payment_method IS NOT NULL AND v_entry.payment_method<>'cartao')
        THEN RAISE EXCEPTION 'Parcela já vinculada não corresponde às condições preservadas.'; END IF;
        -- Keep the original entry, import identity, payments and all movements.
        v_entry_ids:=v_entry_ids||jsonb_build_array(v_entry_id);
        CONTINUE;
      END IF;
      IF v_entry.id IS NULL OR v_entry.type<>'pagar' OR v_entry.lifecycle_status<>'active'
        OR v_entry.account_id IS DISTINCT FROM v_card OR v_entry.value<>v_amount
        OR v_entry.purchase_order_id IS NOT NULL OR v_entry.order_id IS NOT NULL
        OR v_entry.import_source IS DISTINCT FROM 'extrato_cartao' OR v_entry.import_hash IS NULL
        OR abs(v_entry.due_date-v_due)>45
        OR coalesce(v_entry.import_transaction_date,v_entry.due_date)>v_due
        OR (v_entry.due_date<>v_due AND (coalesce(v_entry.value_paid,0)<>0 OR v_entry.payment_date IS NOT NULL OR v_entry.is_conciliated
          OR EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.entry_id=v_entry.id)))
      THEN RAISE EXCEPTION 'Parcela de cartão selecionada mudou ou não corresponde à compra.'; END IF;

      UPDATE public.financial_entries SET
        purchase_order_id=p_purchase_order_id,
        purchase_installment_number=v_number,
        payment_method='cartao',
        contact_id=coalesce(contact_id,v_purchase.supplier_contact_id),
        original_due_date=coalesce(original_due_date,due_date),
        due_date=v_due,
        notes=concat_ws(E'\n',notes,format('FIN-02: parcela OFX existente vinculada à compra %s (%s/%s). Preservado identificador, valor e pagamentos.',v_purchase.internal_purchase_number,v_number,v_installment_count)),
        updated_at=now()
      WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=v_entry_id;
    ELSE
      IF v_card IS NOT NULL AND NOT coalesce((v_installment->>'distinct_card_purchase')::boolean,false)
        AND EXISTS(SELECT 1 FROM public.financial_entries e
          WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.type='pagar' AND e.lifecycle_status='active' AND e.account_id=v_card
          AND e.purchase_order_id IS NULL AND e.order_id IS NULL
          AND e.import_source='extrato_cartao' AND e.import_hash IS NOT NULL AND e.value=v_amount
          AND abs(e.due_date-v_due)<=45 AND coalesce(e.import_transaction_date,e.due_date)<=v_due)
      THEN RAISE EXCEPTION 'Já existe possível parcela no cartão. Vincule o lançamento ou confirme uma compra distinta.'; END IF;

      INSERT INTO public.financial_entries(context_id,type,description,value,due_date,contact_id,document_number,notes,purchase_order_id,purchase_installment_number,payment_method,account_id)
      VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',format('Compra %s — %s · Parcela %s/%s',coalesce(v_purchase.internal_purchase_number,left(v_purchase.id::text,8)),coalesce(v_supplier_name,'Fornecedor'),v_number,v_installment_count),
        v_amount,v_due,v_purchase.supplier_contact_id,v_purchase.internal_purchase_number,
        'Gerado automaticamente no faturamento da compra. Não representa pagamento.' ||
          CASE WHEN coalesce((v_installment->>'distinct_card_purchase')::boolean,false) THEN ' FIN-02: operador confirmou parcela distinta dos registros OFX apresentados.' ELSE '' END,
        p_purchase_order_id,v_number,CASE WHEN v_card IS NOT NULL THEN 'cartao' END,v_card)
      RETURNING id INTO v_entry_id;
    END IF;
    v_entry_ids:=v_entry_ids||jsonb_build_array(v_entry_id);
  END LOOP;

  PERFORM set_config('app.purchase_billing_authorized', '1', true);

  UPDATE public.purchase_orders
  SET billing_status = 'invoiced',
      billed_at = coalesce(billed_at, now()),
      updated_at = now()
  WHERE id = p_purchase_order_id
  RETURNING * INTO v_purchase;

  RETURN jsonb_build_object(
    'purchase_order_id', p_purchase_order_id,
    'billing_status', v_purchase.billing_status,
    'already_invoiced', false,
    'billed_at', v_purchase.billed_at,
    'commercial_total', v_total,
    'financial_entry_ids', v_entry_ids
  );
END;
$function$;
