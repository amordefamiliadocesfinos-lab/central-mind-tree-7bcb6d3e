-- FIN-02.8 | Aplicacao oficial da 0040, PR #1576, merge ec83b612003d8330fcd51104d28c18f5c33047a3
-- Uma unica transacao; nao executar em paralelo com outro migrador.
DO $deploy_fin028$
DECLARE
  payload constant text := $migration_fin028$-- FIN-02.8: complement an already partially linked purchase; no new financial writer or cash operation.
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
    WHERE purchase_order_id = p_purchase_order_id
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
  WHERE purchase_order_id = p_purchase_order_id;

  -- Existing obligations are adopted explicitly by ID and installment number,
  -- never replaced, renumbered or silently omitted. Validate the complete set below.

  SELECT round(
    coalesce(sum(ordered_purchase_qty * unit_price),0)
      + coalesce(v_purchase.freight_amount,0),
    2
  )
  INTO v_total
  FROM public.purchase_order_items
  WHERE purchase_order_id = p_purchase_order_id;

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
      SELECT 1 FROM public.financial_accounts a WHERE a.id=(i->>'account_id')::uuid AND a.type='cartao' AND a.is_active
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
    WHERE e.purchase_order_id=p_purchase_order_id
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
      SELECT * INTO v_entry FROM public.financial_entries WHERE id=v_entry_id FOR UPDATE;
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
          OR EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.entry_id=v_entry.id)))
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
      WHERE id=v_entry_id;
    ELSE
      IF v_card IS NOT NULL AND NOT coalesce((v_installment->>'distinct_card_purchase')::boolean,false)
        AND EXISTS(SELECT 1 FROM public.financial_entries e
          WHERE e.type='pagar' AND e.lifecycle_status='active' AND e.account_id=v_card
          AND e.purchase_order_id IS NULL AND e.order_id IS NULL
          AND e.import_source='extrato_cartao' AND e.import_hash IS NOT NULL AND e.value=v_amount
          AND abs(e.due_date-v_due)<=45 AND coalesce(e.import_transaction_date,e.due_date)<=v_due)
      THEN RAISE EXCEPTION 'Já existe possível parcela no cartão. Vincule o lançamento ou confirme uma compra distinta.'; END IF;

      INSERT INTO public.financial_entries(type,description,value,due_date,contact_id,document_number,notes,purchase_order_id,purchase_installment_number,payment_method,account_id)
      VALUES('pagar',format('Compra %s — %s · Parcela %s/%s',coalesce(v_purchase.internal_purchase_number,left(v_purchase.id::text,8)),coalesce(v_supplier_name,'Fornecedor'),v_number,v_installment_count),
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
$migration_fin028$;
  expected_hash constant text := 'c3dbc19a55d21d882de7c735cdb7ef34facce3572f36c7c2651e6371b923bc81';
  previous_hash constant text := '6a75170e04e9f7f8482a8919e75f12e6036e54a40c28fef420011ecbeaf3ab6f';
  previous_function_hash constant text := '81130fdaa36467c6ec58c8634032ec6a6947d2c8bdce75c0fc4f10d6e5f9f599';
  prior_entries bigint;
  prior_movements bigint;
  prior_balances jsonb;
  prior_acl text;
BEGIN
  IF encode(sha256(convert_to(payload,'UTF8')),'hex')<>expected_hash THEN RAISE EXCEPTION 'Arquivo 0040 alterado. Nenhuma aplicacao.'; END IF;
  LOCK TABLE drizzle.__drizzle_migrations IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  IF EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1796776561950 AND hash=expected_hash) THEN
    RAISE NOTICE '0040 ja registrada. Nao repetir; realizar contraprova.'; RETURN;
  END IF;
  IF (SELECT max(created_at) FROM drizzle.__drizzle_migrations) IS DISTINCT FROM 1796776561949::bigint
    OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1796776561949)<>1
    OR NOT EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1796776561949 AND hash=previous_hash)
    OR EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1796776561950 OR hash=expected_hash)
  THEN RAISE EXCEPTION 'Historico diferente de 0039. Confira antes de repetir.'; END IF;
  IF encode(sha256(convert_to(pg_get_functiondef('public.register_purchase_billing(uuid,jsonb)'::regprocedure),'UTF8')),'hex')<>previous_function_hash
  THEN RAISE EXCEPTION 'Funcao anterior divergente. Confira antes de repetir.'; END IF;
  SELECT proacl::text INTO prior_acl FROM pg_proc WHERE oid='public.register_purchase_billing(uuid,jsonb)'::regprocedure;
  LOCK TABLE public.purchase_orders,public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  SELECT count(*) INTO prior_entries FROM public.financial_entries;
  SELECT count(*) INTO prior_movements FROM public.financial_movements;
  SELECT jsonb_object_agg(id,current_balance) INTO prior_balances FROM public.financial_accounts;
  EXECUTE payload;
  IF position('Preserve todas as parcelas' IN pg_get_functiondef('public.register_purchase_billing(uuid,jsonb)'::regprocedure))=0
    OR position('v_entry.purchase_order_id=p_purchase_order_id' IN pg_get_functiondef('public.register_purchase_billing(uuid,jsonb)'::regprocedure))=0
    OR has_function_privilege('anon','public.register_purchase_billing(uuid,jsonb)','EXECUTE')
    OR (SELECT proacl::text FROM pg_proc WHERE oid='public.register_purchase_billing(uuid,jsonb)'::regprocedure) IS DISTINCT FROM prior_acl
    OR (SELECT count(*) FROM public.financial_entries)<>prior_entries
    OR (SELECT count(*) FROM public.financial_movements)<>prior_movements
    OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM prior_balances
  THEN RAISE EXCEPTION 'Contraprova falhou. Nenhuma aplicacao.'; END IF;
  INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES(expected_hash,1796776561950);
  RAISE NOTICE 'FIN-02.8: 0040 aplicada e registrada na mesma transacao. Saldos e permissoes preservados.';
END;
$deploy_fin028$;
