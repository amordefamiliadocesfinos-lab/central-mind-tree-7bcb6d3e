-- Candidate, not production. Live signatures and source hash guards.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='apply_salary_card_allocation' AND md5(pg_get_functiondef(p.oid))='5b892e2031be33fa9dedff6af934e1cf') THEN RAISE EXCEPTION 'Legacy definition drift: public.apply_salary_card_allocation'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.apply_salary_card_allocation(p_id uuid, p_target uuid, p_source uuid, p_amount numeric, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE t financial_entries%ROWTYPE; s financial_entries%ROWTYPE; l production_closing_financial_entries%ROWTYPE; c production_closings%ROWTYPE; old production_salary_card_allocations%ROWTYPE; used numeric; gross numeric; actual date; new_value numeric; evidence record;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_target IS NULL OR p_source IS NULL OR p_target=p_source OR p_amount IS NULL OR p_amount<=0 OR p_amount<>round(p_amount,2) OR p_amount>999999999999.99 OR nullif(btrim(p_reason),'') IS NULL THEN RAISE EXCEPTION 'salary_allocation_invalid'; END IF;
 SELECT * INTO l FROM production_closing_financial_entries WHERE financial_entry_id=p_target;
 IF NOT FOUND OR coalesce(l.salary_attribution_kind,'balance')<>'balance' THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 SELECT * INTO c FROM production_closings WHERE id=l.closing_id FOR UPDATE;
 PERFORM 1 FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id IN(p_target,p_source) ORDER BY id FOR UPDATE;
 SELECT * INTO old FROM production_salary_card_allocations WHERE id=p_id;
 IF FOUND THEN
  IF old.target_entry_id<>p_target OR old.source_entry_id<>p_source OR old.amount<>p_amount OR old.reason<>btrim(p_reason) THEN RAISE EXCEPTION 'salary_allocation_id_conflict'; END IF;
  RETURN jsonb_build_object('id',old.id,'already_applied',true,'reversed',old.reversed_at IS NOT NULL);
 END IF;
 SELECT * INTO t FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_target;
 SELECT * INTO s FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_source;
 IF t.id IS NULL OR s.id IS NULL OR t.type<>'pagar' OR s.type<>'pagar' OR t.lifecycle_status<>'active' OR s.lifecycle_status<>'active' OR t.contact_id IS NULL OR s.contact_id IS DISTINCT FROM t.contact_id OR t.value<>round(t.value,2) OR s.value<>round(s.value,2) OR t.value_paid<>round(t.value_paid,2) OR coalesce(t.value_supplier_credit,0)<>0 OR coalesce(s.value_supplier_credit,0)<>0 OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fc.id=t.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fc.id=s.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') OR EXISTS(SELECT 1 FROM production_closing_financial_entries WHERE financial_entry_id=s.id) THEN RAISE EXCEPTION 'salary_allocation_entries_invalid'; END IF;
 SELECT * INTO evidence FROM salary_allocation_source_evidence(s.id);
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_source_payment_unproven'; END IF;
 actual:=evidence.actual_date;
 -- Outside competence is allowed only by explicit selection and reason; keep actual date.
 SELECT coalesce(sum(amount),0) INTO used FROM production_salary_card_allocations WHERE source_entry_id=s.id AND reversed_at IS NULL;
 IF p_amount>evidence.budget-used OR p_amount>t.value-t.value_paid THEN RAISE EXCEPTION 'salary_allocation_exceeds_balance'; END IF;
 IF (SELECT coalesce(sum(value),0) FROM financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=t.id) IS DISTINCT FROM t.value_paid THEN RAISE EXCEPTION 'salary_target_payment_mismatch'; END IF;
 SELECT t.value+coalesce(sum(amount) FILTER(WHERE reversed_at IS NULL),0) INTO gross FROM production_salary_card_allocations WHERE target_entry_id=t.id;
 IF EXISTS(SELECT 1 FROM production_salary_card_allocations WHERE target_entry_id=t.id AND target_gross IS DISTINCT FROM gross) OR (l.salary_attribution_kind='balance' AND l.salary_attributed_value IS DISTINCT FROM gross) THEN RAISE EXCEPTION 'salary_target_principal_mismatch'; END IF;
 new_value:=t.value-p_amount;
 INSERT INTO production_salary_card_allocations(id,target_entry_id,source_entry_id,amount,target_gross,source_use_date,reason,created_by,source_kind)
 VALUES(p_id,t.id,s.id,p_amount,gross,actual,btrim(p_reason),auth.uid(),evidence.source_kind);
 UPDATE financial_entries SET value=new_value,payment_date=CASE WHEN new_value=value_paid AND value_paid>0 THEN (SELECT max(movement_date) FROM financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=t.id) ELSE NULL END WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=t.id;
 RETURN jsonb_build_object('id',p_id,'gross',gross,'attributed',p_amount,'remaining',new_value-t.value_paid,'status',refresh_production_closing_financial_status(c.id));
END; $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='assert_economic_financial_attribution' AND md5(pg_get_functiondef(p.oid))='9ad705428aba28a9738843f28b2179f1') THEN RAISE EXCEPTION 'Legacy definition drift: public.assert_economic_financial_attribution'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.assert_economic_financial_attribution()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_entry_value numeric;
  v_entry_status text;
  v_allocated numeric;
BEGIN
  IF NEW.block = 'B6' AND NEW.order_id IS NULL THEN
    RAISE EXCEPTION 'B6 exige Pedido para atribuição econômica direta.';
  END IF;

  IF NEW.block = 'B7' AND NEW.incident_id IS NULL THEN
    RAISE EXCEPTION 'B7 exige Incidente Operacional explícito.';
  END IF;

  SELECT abs(value), lifecycle_status
    INTO v_entry_value, v_entry_status
  FROM public.financial_entries
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id = NEW.financial_entry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lançamento financeiro não encontrado.';
  END IF;

  IF v_entry_status <> 'active' THEN
    RAISE EXCEPTION 'Não é permitido atribuir lançamento financeiro inativo/cancelado.';
  END IF;

  SELECT COALESCE(sum(allocated_value),0)
    INTO v_allocated
  FROM public.economic_financial_attributions
  WHERE financial_entry_id = NEW.financial_entry_id
    AND id IS DISTINCT FROM NEW.id;

  IF v_allocated + NEW.allocated_value > v_entry_value + 0.000001 THEN
    RAISE EXCEPTION 'Soma das atribuições econômicas excede o valor do lançamento financeiro.';
  END IF;

  RETURN NEW;
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='cancel_duplicate_received_purchase' AND md5(pg_get_functiondef(p.oid))='9cdc569eca6f8c2de7177dea777a7882') THEN RAISE EXCEPTION 'Legacy definition drift: public.cancel_duplicate_received_purchase'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.cancel_duplicate_received_purchase(p_duplicate_id uuid, p_canonical_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  dup public.purchase_orders%ROWTYPE;
  canon public.purchase_orders%ROWTYPE;
  dr public.purchase_receipts%ROWTYPE;
  cr public.purchase_receipts%ROWTYPE;
  m record;
  inv public.inventory%ROWTYPE;
  v_location text;
  v_lines integer;
  v_count integer:=0;
  v_result jsonb;
  v_duplicate_signature jsonb;
  v_canonical_signature jsonb;
  v_reason text;
BEGIN
  IF current_user <> 'postgres' OR session_user <> 'postgres' THEN
    RAISE EXCEPTION 'duplicate_purchase_administrative_writer_required';
  END IF;
  IF p_duplicate_id IS NULL OR p_canonical_id IS NULL OR p_duplicate_id=p_canonical_id
     OR NULLIF(btrim(p_reason),'') IS NULL THEN
    RAISE EXCEPTION 'duplicate_purchase_exact_pair_and_reason_required';
  END IF;
  v_reason:='Reversão de duplicidade; compra canônica '||p_canonical_id::text||'; '||btrim(p_reason);
  PERFORM 1 FROM public.purchase_orders WHERE id IN (p_duplicate_id,p_canonical_id) ORDER BY id FOR UPDATE;
  SELECT * INTO dup FROM public.purchase_orders WHERE id=p_duplicate_id;
  SELECT * INTO canon FROM public.purchase_orders WHERE id=p_canonical_id;
  IF dup.id IS NULL OR canon.id IS NULL OR canon.status<>'recebido'
     OR dup.status NOT IN ('recebido','cancelado')
     OR dup.supplier_contact_id IS NULL OR dup.supplier_contact_id IS DISTINCT FROM canon.supplier_contact_id
     OR dup.ordered_at::date IS DISTINCT FROM canon.ordered_at::date
     OR dup.freight_amount IS DISTINCT FROM canon.freight_amount THEN
    RAISE EXCEPTION 'duplicate_purchase_pair_not_equivalent';
  END IF;
  PERFORM 1 FROM public.purchase_receipts WHERE purchase_order_id IN (dup.id,canon.id) ORDER BY id FOR UPDATE;
  IF (SELECT count(*) FROM public.purchase_receipts WHERE purchase_order_id=dup.id)<>1
     OR (SELECT count(*) FROM public.purchase_receipts WHERE purchase_order_id=canon.id)<>1 THEN
    RAISE EXCEPTION 'duplicate_purchase_single_full_receipt_required';
  END IF;
  SELECT * INTO dr FROM public.purchase_receipts WHERE purchase_order_id=dup.id;
  SELECT * INTO cr FROM public.purchase_receipts WHERE purchase_order_id=canon.id;
  IF cr.status<>'confirmed' OR dr.storage_location_id IS DISTINCT FROM cr.storage_location_id
     OR dr.received_at::date IS DISTINCT FROM cr.received_at::date THEN
    RAISE EXCEPTION 'duplicate_purchase_receipt_not_equivalent';
  END IF;
  SELECT jsonb_agg(jsonb_build_array(i.product_id,i.variant_id,i.purchase_presentation_id,
    i.ordered_purchase_qty,i.conversion_factor,i.purchase_unit_label,i.stock_unit_label,i.unit_price,
    ri.received_purchase_qty,ri.operational_received_qty)
    ORDER BY i.product_id,i.variant_id,i.purchase_presentation_id,i.ordered_purchase_qty,
      i.conversion_factor,i.purchase_unit_label,i.stock_unit_label,i.unit_price,ri.received_purchase_qty,ri.operational_received_qty)
    INTO v_duplicate_signature
    FROM public.purchase_order_items i LEFT JOIN public.purchase_receipt_items ri
      ON ri.purchase_order_item_id=i.id AND ri.purchase_receipt_id=dr.id WHERE i.purchase_order_id=dup.id;
  SELECT jsonb_agg(jsonb_build_array(i.product_id,i.variant_id,i.purchase_presentation_id,
    i.ordered_purchase_qty,i.conversion_factor,i.purchase_unit_label,i.stock_unit_label,i.unit_price,
    ri.received_purchase_qty,ri.operational_received_qty)
    ORDER BY i.product_id,i.variant_id,i.purchase_presentation_id,i.ordered_purchase_qty,
      i.conversion_factor,i.purchase_unit_label,i.stock_unit_label,i.unit_price,ri.received_purchase_qty,ri.operational_received_qty)
    INTO v_canonical_signature
    FROM public.purchase_order_items i LEFT JOIN public.purchase_receipt_items ri
      ON ri.purchase_order_item_id=i.id AND ri.purchase_receipt_id=cr.id WHERE i.purchase_order_id=canon.id;
  IF v_duplicate_signature IS NULL OR v_duplicate_signature IS DISTINCT FROM v_canonical_signature THEN
    RAISE EXCEPTION 'duplicate_purchase_items_not_equivalent';
  END IF;
  PERFORM 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id IN (dup.id,canon.id) ORDER BY id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id=canon.id AND lifecycle_status='active')
     OR EXISTS (SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id=canon.id
       AND lifecycle_status='active' AND COALESCE(value_paid,0)<>value) THEN
    RAISE EXCEPTION 'duplicate_purchase_canonical_not_paid';
  END IF;
  IF EXISTS (SELECT 1 FROM public.financial_entries fe WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.purchase_order_id=dup.id
       AND (COALESCE(fe.value_paid,0)>0 OR EXISTS (SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=fe.context_id AND fm.entry_id=fe.id))) THEN
    RAISE EXCEPTION 'duplicate_purchase_has_payment';
  END IF;
  IF dup.status='cancelado' THEN
    IF dr.status='cancelled'
       AND strpos(COALESCE(dr.notes,''),'compra canônica '||canon.id::text)>0
       AND EXISTS(SELECT 1 FROM public.inventory_movements WHERE reference_type='purchase_receipt_reversal' AND reference_id=dr.id)
       AND NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id=dup.id AND lifecycle_status='active') THEN
      RETURN jsonb_build_object('already_cancelled',true,'purchase_order_id',dup.id,'receipt_id',dr.id,'movement_count',0);
    END IF;
    RAISE EXCEPTION 'duplicate_purchase_cancelled_without_matching_reversal';
  END IF;
  IF dr.status<>'confirmed' OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id=dup.id AND lifecycle_status='active') THEN
    RAISE EXCEPTION 'duplicate_purchase_not_confirmed_or_unbilled';
  END IF;
  SELECT name INTO v_location FROM public.storage_locations WHERE id=dr.storage_location_id AND is_active;
  IF v_location IS NULL THEN RAISE EXCEPTION 'duplicate_purchase_location_invalid'; END IF;
  -- Only actual standard ledger receipts are supported by this path.
  IF EXISTS(SELECT 1 FROM public.chocolate_sealed_events WHERE reference_id=dr.id)
     OR EXISTS(SELECT 1 FROM public.glucodry_sealed_events WHERE reference_id=dr.id)
     OR EXISTS(SELECT 1 FROM public.maltodextrina_sealed_events WHERE reference_id=dr.id)
     OR EXISTS(SELECT 1 FROM public.trufa_pack_sealed_events WHERE reference_id=dr.id)
     OR EXISTS(SELECT 1 FROM public.amendoim_sealed_events WHERE reference_id=dr.id)
     OR EXISTS(SELECT 1 FROM public.p2_four_sealed_events WHERE reference_id=dr.id) THEN
    RAISE EXCEPTION 'duplicate_purchase_specialized_ledger_unsupported';
  END IF;
  SELECT count(*) INTO v_lines FROM public.purchase_order_items WHERE purchase_order_id=dup.id;
  IF v_lines=0
     OR (SELECT count(*) FROM public.purchase_receipt_items WHERE purchase_receipt_id=dr.id)<>v_lines
     OR (SELECT count(*) FROM public.inventory_movements WHERE reference_type='purchase_receipt' AND reference_id=dr.id)<>v_lines
     OR EXISTS (
       SELECT 1 FROM public.purchase_order_items i
       LEFT JOIN public.purchase_receipt_items ri ON ri.purchase_order_item_id=i.id AND ri.purchase_receipt_id=dr.id
       WHERE i.purchase_order_id=dup.id AND (
         ri.id IS NULL OR ri.received_purchase_qty IS DISTINCT FROM i.ordered_purchase_qty
         OR ri.operational_received_qty IS DISTINCT FROM i.ordered_purchase_qty*i.conversion_factor
         OR ri.operational_received_qty<=0
         OR NOT EXISTS (
           SELECT 1 FROM public.inventory_movements im
           WHERE im.reference_type='purchase_receipt' AND im.reference_id=dr.id
             AND im.event_key='purchase_receipt:'||dr.id::text||':'||ri.id::text||':'||dr.storage_location_id::text
             AND im.movement_type='in' AND im.product_id=i.product_id
             AND im.variant_id IS NOT DISTINCT FROM i.variant_id AND im.location=v_location
             AND im.quantity=ri.operational_received_qty AND im.new_balance-im.previous_balance=im.quantity
         )
       )
     )
     OR EXISTS(SELECT 1 FROM public.inventory_movements WHERE reference_type='purchase_receipt_reversal' AND reference_id=dr.id) THEN
    RAISE EXCEPTION 'duplicate_purchase_original_ledger_incomplete_or_reversed';
  END IF;
  -- Lock stock in deterministic order. No deletion or rewriting of original entries.
  FOR m IN SELECT * FROM public.inventory_movements
    WHERE reference_type='purchase_receipt' AND reference_id=dr.id ORDER BY product_id,variant_id,location,id
  LOOP
    SELECT * INTO inv FROM public.inventory WHERE product_id=m.product_id
      AND variant_id IS NOT DISTINCT FROM m.variant_id AND location=v_location AND location_id=dr.storage_location_id FOR UPDATE;
    IF NOT FOUND OR inv.quantity<m.quantity THEN
      RAISE EXCEPTION 'duplicate_purchase_insufficient_stock_for_reversal';
    END IF;
    UPDATE public.inventory SET quantity=inv.quantity-m.quantity,updated_at=now() WHERE id=inv.id;
    INSERT INTO public.inventory_movements(product_id,variant_id,movement_type,quantity,previous_balance,new_balance,
      location,reference_type,reference_id,event_key,notes,created_by)
    VALUES(m.product_id,m.variant_id,'out',m.quantity,inv.quantity,inv.quantity-m.quantity,
      v_location,'purchase_receipt_reversal',dr.id,'purchase_receipt_reversal:'||m.id::text,
      v_reason||'; movimento original '||m.id::text||'; execução administrativa',NULL);
    v_count:=v_count+1;
  END LOOP;
  PERFORM set_config('app.duplicate_receipt_reversal_id',dr.id::text,true);
  UPDATE public.purchase_receipts SET status='cancelled',notes=concat_ws(E'\n',NULLIF(notes,''),v_reason) WHERE id=dr.id;
  PERFORM set_config('app.duplicate_receipt_reversal_id','',true);
  PERFORM set_config('app.duplicate_purchase_cancel_id',dup.id::text,true);
  v_result:=public.cancel_purchase_with_financial_entries(dup.id,v_reason);
  PERFORM set_config('app.duplicate_purchase_cancel_id','',true);
  PERFORM set_config('app.purchase_cancel_authorized','',true);
  IF v_result->>'status'<>'cancelado' THEN RAISE EXCEPTION 'duplicate_purchase_cancel_failed'; END IF;
  RETURN v_result||jsonb_build_object('receipt_id',dr.id,'canonical_purchase_id',canon.id,'movement_count',v_count);
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='cancel_purchase_with_financial_entries' AND md5(pg_get_functiondef(p.oid))='1ecc2b66a79a66fa9dc0254306c24f33') THEN RAISE EXCEPTION 'Legacy definition drift: public.cancel_purchase_with_financial_entries'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.cancel_purchase_with_financial_entries(p_purchase_order_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_purchase public.purchase_orders%ROWTYPE;
  v_cancelled_count integer;
BEGIN
  IF auth.role() <> 'service_role'
     AND COALESCE(public.current_app_user_role(), '') NOT IN ('Administrador','VENDA','LIDER PRODUÇÃO') THEN
    RAISE EXCEPTION 'operations_order_write_required';
  END IF;

  SELECT * INTO v_purchase
  FROM public.purchase_orders
  WHERE id = p_purchase_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido de compra não encontrado.';
  END IF;

  IF v_purchase.status = 'cancelado' THEN
    RETURN jsonb_build_object(
      'purchase_order_id', p_purchase_order_id,
      'status', 'cancelado',
      'already_cancelled', true
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.purchase_receipts
    WHERE purchase_order_id = p_purchase_order_id
      AND status = 'confirmed'
  ) THEN
    RAISE EXCEPTION 'Compra com recebimento físico confirmado não pode ser cancelada sem reversão de estoque.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.financial_entries fe
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.purchase_order_id = p_purchase_order_id
      AND (
        coalesce(fe.value_paid,0) > 0
        OR EXISTS (
          SELECT 1 FROM public.financial_movements fm
          WHERE fm.context_id=fe.context_id AND fm.entry_id = fe.id
        )
      )
  ) THEN
    RAISE EXCEPTION 'Compra com pagamento parcial ou total exige regularização financeira antes do cancelamento.';
  END IF;

  PERFORM set_config('app.purchase_cancel_authorized', '1', true);

  UPDATE public.financial_entries
  SET lifecycle_status = 'cancelled',
      cancelled_at = now(),
      cancelled_reason = coalesce(nullif(trim(p_reason),''), 'Compra cancelada pela rotina canônica.'),
      updated_at = now()
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id
    AND lifecycle_status = 'active';
  GET DIAGNOSTICS v_cancelled_count = ROW_COUNT;

  UPDATE public.purchase_orders
  SET status = 'cancelado',
      updated_at = now()
  WHERE id = p_purchase_order_id;

  RETURN jsonb_build_object(
    'purchase_order_id', p_purchase_order_id,
    'status', 'cancelado',
    'already_cancelled', false,
    'cancelled_financial_entries', v_cancelled_count
  );
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='complement_salary_only_closing' AND md5(pg_get_functiondef(p.oid))='f3b9fb9cf89f3d84fa730124e899e4c6') THEN RAISE EXCEPTION 'Legacy definition drift: public.complement_salary_only_closing'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.complement_salary_only_closing(p_closing_id uuid, p_due_date date, p_request_id uuid, p_expected jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c production_closings%ROWTYPE; a production_salary_assessments%ROWTYPE; event jsonb;
 src jsonb; amounts jsonb:='[]'; plan jsonb; created jsonb:='[]'; r record; row_data jsonb;
 cat uuid; contact uuid; contact_name text; fixed boolean; previous numeric; delta numeric; eid uuid;
 total numeric; n integer; inserted integer; result_status text;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_due_date IS NULL OR NOT isfinite(p_due_date) THEN RAISE EXCEPTION 'salary_complement_inputs_invalid'; END IF;
 -- The same lock ordering as the canonical creation/confirmation path.
 IF p_expected IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('production-closing-create',0)); END IF;
 SELECT * INTO c FROM production_closings WHERE id=p_closing_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_closing_missing'; END IF;
 SELECT * INTO a FROM production_salary_assessments WHERE closing_id=c.id FOR UPDATE;
 IF NOT FOUND OR a.plan->>'salary_only' IS DISTINCT FROM 'true' OR c.status NOT IN ('a_pagar','parcialmente_pago','pago','fechado_sem_valor') THEN RAISE EXCEPTION 'salary_complement_requires_confirmed_salary_only'; END IF;
 SELECT x INTO event FROM jsonb_array_elements(a.complements) x WHERE x->>'request_id'=p_request_id::text;
 IF FOUND THEN
  IF p_expected IS DISTINCT FROM event->'plan' THEN RAISE EXCEPTION 'salary_complement_request_conflict'; END IF;
  RETURN jsonb_build_object('confirmed',true,'already_confirmed',true,'event',event);
 END IF;
 IF EXISTS(SELECT 1 FROM production_closings z WHERE z.id<>c.id AND z.start_date<=c.end_date AND z.end_date>=c.start_date) THEN RAISE EXCEPTION 'salary_overlapping_closing'; END IF;
 IF c.salary_only THEN
  IF c.total_value<>0 OR EXISTS(SELECT 1 FROM production_closing_sources WHERE closing_id=c.id) OR EXISTS(SELECT 1 FROM production_closing_items WHERE closing_id=c.id) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 ELSIF NOT c.salary_complemented OR NOT coalesce((validate_production_closing_integrity(c.id)->>'valid')::boolean,false) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.source_type,s.source_id),'[]'::jsonb),count(*),coalesce(sum(s.total_value),0)
 INTO src,n,total FROM public.unclosed_production_sources(c.start_date,c.end_date) s;
 IF n=0 THEN RETURN jsonb_build_object('confirmed',false,'no_sources',true,'history',a.complements); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(src) z(employee_user_id uuid,total_value numeric) WHERE z.total_value IS NULL OR z.total_value<0 OR (z.total_value>0 AND z.employee_user_id IS NULL)) THEN RAISE EXCEPTION 'salary_complement_source_invalid'; END IF;
 -- Positive production must have an unambiguous salary contact; zero logs need no fictitious employee.
 FOR r IN SELECT z.employee_user_id,min(z.employee_name) name,sum(z.total_value) exact_amount
  FROM jsonb_to_recordset(src) z(employee_user_id uuid,employee_name text,total_value numeric)
  GROUP BY z.employee_user_id HAVING sum(z.total_value)>0 ORDER BY z.employee_user_id
 LOOP
  SELECT l.contact_id,co.name INTO contact,contact_name FROM production_salary_contact_links l JOIN contacts co ON co.id=l.contact_id AND co.is_active WHERE l.employee_user_id=r.employee_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'salary_complement_contact_required: %',r.name; END IF;
  -- Preserve fixed remuneration as decided in the original assessment, even if terms later change.
  SELECT EXISTS(SELECT 1 FROM jsonb_array_elements(a.plan->'rows') z WHERE z->>'contact_id'=contact::text AND z->>'mode'='fixed') INTO fixed;
  IF NOT fixed AND (SELECT t.mode FROM financial_salary_terms t WHERE t.contact_id=contact AND t.effective_from<=a.competence_start ORDER BY t.effective_from DESC,t.revision DESC LIMIT 1)='fixed' THEN RAISE EXCEPTION 'salary_complement_term_conflict'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(a.complements) h CROSS JOIN LATERAL jsonb_array_elements(h->'plan'->'rows') z WHERE z->>'employee_user_id'=r.employee_user_id::text AND (z->>'contact_id' IS DISTINCT FROM contact::text OR z->>'mode' IS DISTINCT FROM CASE WHEN fixed THEN 'fixed' ELSE 'production' END)) THEN RAISE EXCEPTION 'salary_complement_identity_changed'; END IF;
  SELECT coalesce(sum(s.total_value),0) INTO previous FROM production_closing_sources s WHERE s.closing_id=c.id AND s.employee_user_id=r.employee_user_id;
  -- Cumulative rounding per employee prevents repeated sub-cent supplements from accumulating rounding drift.
  delta:=CASE WHEN fixed THEN 0 ELSE round(previous+r.exact_amount,2)-round(previous,2) END;
  amounts:=amounts||jsonb_build_array(jsonb_build_object('employee_user_id',r.employee_user_id,'name',r.name,'contact_id',contact,'contact_name',contact_name,'mode',CASE WHEN fixed THEN 'fixed' ELSE 'production' END,'previous_production',previous,'new_production',r.exact_amount,'amount',delta));
 END LOOP;
 plan:=jsonb_build_object('closing_id',c.id,'due_date',p_due_date,'competence_start',a.competence_start,'competence_end',c.end_date,'source_count',n,'production_delta',total,'sources',src,'rows',amounts,'salary_delta',(SELECT coalesce(sum((z->>'amount')::numeric),0) FROM jsonb_array_elements(amounts) z));
 IF p_expected IS NULL THEN RETURN jsonb_build_object('confirmed',false,'plan',plan,'history',a.complements); END IF;
 IF p_expected IS DISTINCT FROM plan THEN RAISE EXCEPTION 'salary_complement_preview_changed'; END IF;
 SELECT id INTO cat FROM financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active AND type='pagar' AND lower(btrim(name))='salários' ORDER BY created_at,id LIMIT 1;
 IF cat IS NULL AND (plan->>'salary_delta')::numeric>0 THEN RAISE EXCEPTION 'salary_category_missing'; END IF;
 INSERT INTO production_closing_sources(closing_id,source_type,source_id,source_date,employee_name,employee_user_id,process_id,process_name_snapshot,quantity,total_value)
 SELECT c.id,z.* FROM jsonb_to_recordset(src) z(source_type text,source_id uuid,source_date date,employee_name text,employee_user_id uuid,process_id uuid,process_name_snapshot text,quantity numeric,total_value numeric)
 ON CONFLICT(source_type,source_id) DO NOTHING;
 GET DIAGNOSTICS inserted=ROW_COUNT;
 IF inserted<>n THEN RAISE EXCEPTION 'salary_complement_preview_changed'; END IF;
 -- Items are the existing derived consolidation; exact old and new sources remain intact.
 DELETE FROM production_closing_items WHERE closing_id=c.id;
 INSERT INTO production_closing_items(closing_id,employee_name,employee_user_id,process_id,process_name_snapshot,total_quantity,total_value)
 SELECT c.id,min(employee_name),min(employee_user_id::text)::uuid,process_id,min(process_name_snapshot),sum(quantity),sum(total_value)
 FROM production_closing_sources WHERE closing_id=c.id GROUP BY lower(btrim(employee_name)),process_id,lower(btrim(process_name_snapshot));
 UPDATE production_closings SET salary_only=false,salary_complemented=true,total_value=(SELECT coalesce(sum(s.total_value),0) FROM production_closing_sources s WHERE s.closing_id=c.id) WHERE id=c.id;
 IF NOT coalesce((validate_production_closing_integrity(c.id)->>'valid')::boolean,false) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 FOR row_data IN SELECT z FROM jsonb_array_elements(amounts) z LOOP
  IF (row_data->>'amount')::numeric>0 THEN
   INSERT INTO financial_entries(context_id,type,description,value,value_paid,due_date,category_id,contact_id,notes,issue_date,competence_date,lifecycle_status)
   VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',format('Complemento de produção — %s — %s a %s',row_data->>'name',a.competence_start,c.end_date),(row_data->>'amount')::numeric,0,p_due_date,cat,(row_data->>'contact_id')::uuid,format('Complemento %s do fechamento %s. Não repete remuneração fixa nem baixas anteriores.',p_request_id,c.id),(now() AT TIME ZONE 'America/Sao_Paulo')::date,c.end_date,'active') RETURNING id INTO eid;
   INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id,salary_attribution_kind,salary_attributed_value)
   VALUES(c.id,row_data->>'name',eid,'balance',(row_data->>'amount')::numeric);
   created:=created||jsonb_build_array(jsonb_build_object('financial_entry_id',eid,'contact_id',row_data->>'contact_id','amount',row_data->'amount'));
  END IF;
 END LOOP;
 event:=jsonb_build_object('request_id',p_request_id,'confirmed_at',now(),'confirmed_by',auth.uid(),'plan',plan,'financial_entries',created);
 UPDATE production_salary_assessments SET complements=complements||jsonb_build_array(event) WHERE closing_id=c.id;
 result_status:=refresh_production_closing_financial_status(c.id);
 RETURN jsonb_build_object('confirmed',true,'already_confirmed',false,'event',event,'status',result_status);
END; $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_economic_prediction_reconciliation' AND md5(pg_get_functiondef(p.oid))='85c0da9df43d771d9699cfd1b95e5d7f') THEN RAISE EXCEPTION 'Legacy definition drift: public.create_economic_prediction_reconciliation'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.create_economic_prediction_reconciliation(p_prediction_snapshot_id uuid, p_status text, p_order_id uuid, p_marketplace_settlement_id uuid, p_financial_entry_id uuid, p_observed_snapshot jsonb, p_financial_snapshot jsonb, p_comparison_snapshot jsonb, p_pending_snapshot jsonb, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
  v_version integer;
  v_snapshot public.economic_prediction_snapshots%ROWTYPE;
  v_order public.orders%ROWTYPE;
BEGIN
  IF auth.role() <> 'authenticated' THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;
  IF NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true) THEN RAISE EXCEPTION 'business reconciliation authority required' USING ERRCODE='42501'; END IF;

  IF p_status NOT IN ('pending', 'partial', 'reconciled', 'inconclusive') THEN
    RAISE EXCEPTION 'Status de reconciliação inválido.';
  END IF;

  SELECT * INTO v_snapshot
  FROM public.economic_prediction_snapshots
  WHERE id = p_prediction_snapshot_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Snapshot econômico não encontrado.';
  END IF;

  IF p_order_id IS NOT NULL THEN
    SELECT * INTO v_order
    FROM public.orders
    WHERE id = p_order_id
      AND deleted_at IS NULL
      AND lower(COALESCE(channel, '')) = 'shopee';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pedido Shopee não encontrado.';
    END IF;

    IF v_snapshot.channel_account_id IS NOT NULL
       AND v_order.channel_account_id IS DISTINCT FROM v_snapshot.channel_account_id THEN
      RAISE EXCEPTION 'Pedido pertence a outra Conta Shopee.';
    END IF;

    IF v_order.order_date < v_snapshot.created_at::date THEN
      RAISE EXCEPTION 'Pedido anterior ao congelamento não pode reconciliar previsão prospectiva.';
    END IF;

    IF v_snapshot.product_id IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.order_items oi
      WHERE oi.order_id = p_order_id
        AND oi.product_id = v_snapshot.product_id
        AND (
          v_snapshot.variant_id IS NULL
          OR oi.variant_id = v_snapshot.variant_id
        )
    ) THEN
      RAISE EXCEPTION 'Pedido não contém a identidade física do snapshot.';
    END IF;
  END IF;

  IF p_marketplace_settlement_id IS NOT NULL THEN
    IF p_order_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.marketplace_settlement_orders mso
      WHERE mso.settlement_id = p_marketplace_settlement_id
        AND mso.order_id = p_order_id
    ) THEN
      RAISE EXCEPTION 'Settlement não está vinculado ao Pedido selecionado.';
    END IF;
  END IF;

  IF p_financial_entry_id IS NOT NULL THEN
    IF p_order_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.financial_entries fe
      WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.id = p_financial_entry_id
        AND fe.type = 'receber'
        AND (
          fe.order_id = p_order_id
          OR EXISTS (
            SELECT 1
            FROM public.financial_order_links fol
            WHERE fol.financial_entry_id = fe.id
              AND fol.order_id = p_order_id
          )
        )
    ) THEN
      RAISE EXCEPTION 'Lançamento financeiro não está vinculado ao Pedido selecionado.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('economic-reconciliation:' || p_prediction_snapshot_id::text));

  SELECT COALESCE(max(reconciliation_version), 0) + 1
    INTO v_version
  FROM public.economic_prediction_reconciliations
  WHERE prediction_snapshot_id = p_prediction_snapshot_id;

  INSERT INTO public.economic_prediction_reconciliations (
    prediction_snapshot_id,
    reconciliation_version,
    status,
    order_id,
    marketplace_settlement_id,
    financial_entry_id,
    observed_snapshot,
    financial_snapshot,
    comparison_snapshot,
    pending_snapshot,
    notes,
    created_by
  )
  VALUES (
    p_prediction_snapshot_id,
    v_version,
    p_status,
    p_order_id,
    p_marketplace_settlement_id,
    p_financial_entry_id,
    COALESCE(p_observed_snapshot, '{}'::jsonb),
    COALESCE(p_financial_snapshot, '{}'::jsonb),
    COALESCE(p_comparison_snapshot, '{}'::jsonb),
    COALESCE(p_pending_snapshot, '[]'::jsonb),
    p_notes,
    auth.uid()
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='finalize_partial_purchase' AND md5(pg_get_functiondef(p.oid))='c1890a1d72db9136074aad654ffece58') THEN RAISE EXCEPTION 'Legacy definition drift: public.finalize_partial_purchase'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.finalize_partial_purchase(p_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_order public.purchase_orders%ROWTYPE; v_total numeric; v_missing numeric; v_received numeric;
BEGIN
 IF auth.role()<>'service_role' AND coalesce(public.current_app_user_role(),'') NOT IN ('Administrador','VENDA','LIDER PRODUÇÃO') THEN
   RAISE EXCEPTION 'operations_order_write_required';
 END IF;
 IF length(trim(coalesce(p_reason,'')))<5 THEN RAISE EXCEPTION 'Motivo obrigatorio.'; END IF;
 SELECT * INTO v_order FROM public.purchase_orders WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pedido inexistente.'; END IF;
 IF EXISTS (SELECT 1 FROM public.purchase_final_closures WHERE purchase_order_id=p_id) THEN
   RETURN jsonb_build_object('success',true,'already_finalized',true);
 END IF;
 IF v_order.status<>'parcialmente_recebido' OR v_order.billing_status<>'pending' OR coalesce(v_order.freight_amount,0)<>0 THEN
   RAISE EXCEPTION 'Requer compra parcialmente recebida, nao faturada e sem frete pendente.';
 END IF;
 IF EXISTS (SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id=p_id AND lifecycle_status='active') THEN
   RAISE EXCEPTION 'Regularize obrigacoes financeiras antes do encerramento.';
 END IF;
 IF EXISTS (SELECT 1 FROM public.purchase_receipts WHERE purchase_order_id=p_id AND status='draft') THEN
   RAISE EXCEPTION 'Resolva recebimentos em rascunho.';
 END IF;
 SELECT coalesce(sum(greatest(i.ordered_purchase_qty-coalesce(r.qty,0),0)),0),
        coalesce(sum(least(i.ordered_purchase_qty,coalesce(r.qty,0))*i.unit_price),0),
        coalesce(sum(coalesce(r.qty,0)),0)
 INTO v_missing,v_total,v_received
 FROM public.purchase_order_items i
 LEFT JOIN (SELECT ri.purchase_order_item_id,sum(ri.received_purchase_qty) qty
            FROM public.purchase_receipt_items ri JOIN public.purchase_receipts pr ON pr.id=ri.purchase_receipt_id
            WHERE pr.purchase_order_id=p_id AND pr.status='confirmed' GROUP BY ri.purchase_order_item_id) r
 ON r.purchase_order_item_id=i.id
 WHERE i.purchase_order_id=p_id;
 IF v_missing<=0 OR v_received<=0 OR v_total<=0 THEN RAISE EXCEPTION 'Saldo parcial invalido.'; END IF;
 INSERT INTO public.purchase_final_closures(purchase_order_id,reason,effective_amount)
 VALUES(p_id,trim(p_reason),round(v_total,2));
 INSERT INTO public.purchase_final_closure_items(purchase_order_item_id,purchase_order_id,ordered_qty,received_qty,not_delivered_qty,unit_price)
 SELECT i.id,p_id,i.ordered_purchase_qty,coalesce(r.qty,0),greatest(i.ordered_purchase_qty-coalesce(r.qty,0),0),i.unit_price
 FROM public.purchase_order_items i LEFT JOIN (
 SELECT ri.purchase_order_item_id,sum(ri.received_purchase_qty) qty
 FROM public.purchase_receipt_items ri JOIN public.purchase_receipts pr ON pr.id=ri.purchase_receipt_id
 WHERE pr.purchase_order_id=p_id AND pr.status='confirmed' GROUP BY ri.purchase_order_item_id
 ) r ON r.purchase_order_item_id=i.id WHERE i.purchase_order_id=p_id;
 RETURN jsonb_build_object('success',true,'already_finalized',false,'effective_amount',round(v_total,2));
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_purchase_status_transition' AND md5(pg_get_functiondef(p.oid))='c77c1646871644294d096011cf624693') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_purchase_status_transition'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.guard_purchase_status_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_received_lines integer;
  v_fully_received_lines integer;
  v_item_count integer;
  v_cancel_authorized boolean;
  v_confirm_authorized boolean;
BEGIN
  IF new.status = old.status THEN
    RETURN new;
  END IF;

  v_cancel_authorized := coalesce(current_setting('app.purchase_cancel_authorized', true), '') = '1';
  v_confirm_authorized := coalesce(current_setting('app.purchase_confirm_authorized', true), '') = '1';

  IF old.status = 'rascunho' AND new.status = 'confirmado' THEN
    IF NOT v_confirm_authorized THEN
      RAISE EXCEPTION 'Compra em rascunho só pode ser confirmada pela rotina canônica de pedido.';
    END IF;
  ELSIF old.status = 'rascunho' AND new.status <> 'cancelado' THEN
    RAISE EXCEPTION 'Compra em rascunho deve ser confirmada antes de avançar.';
  ELSIF old.status = 'confirmado' AND new.status NOT IN ('em_transito','parcialmente_recebido','recebido','cancelado') THEN
    RAISE EXCEPTION 'Transição inválida para compra confirmada.';
  ELSIF old.status = 'em_transito' AND new.status NOT IN ('parcialmente_recebido','recebido','cancelado') THEN
    RAISE EXCEPTION 'Transição inválida para compra em trânsito.';
  ELSIF old.status = 'parcialmente_recebido' AND new.status <> 'recebido' THEN
    RAISE EXCEPTION 'Compra parcialmente recebida só pode avançar para recebido.';
  ELSIF old.status IN ('recebido','cancelado') AND NOT (
      old.status='recebido' AND new.status='cancelado' AND v_cancel_authorized
      AND COALESCE(current_setting('app.duplicate_purchase_cancel_id',true),'')=old.id::text
      AND EXISTS (
        SELECT 1 FROM public.purchase_receipts pr
        WHERE pr.purchase_order_id=old.id AND pr.status='cancelled'
        AND EXISTS (SELECT 1 FROM public.inventory_movements m
          WHERE m.reference_type='purchase_receipt_reversal' AND m.reference_id=pr.id)
      )
    ) THEN
    RAISE EXCEPTION 'Compra recebida ou cancelada não pode mudar de status.';
  END IF;

  -- Estados físicos dependem apenas de recebimentos confirmados, nunca de faturamento/pagamento.
  IF new.status IN ('parcialmente_recebido','recebido') THEN
    SELECT count(*) INTO v_item_count
    FROM public.purchase_order_items
    WHERE purchase_order_id = new.id;

    SELECT
      count(*) FILTER (WHERE coalesce(r.received_qty,0) > 0),
      count(*) FILTER (WHERE coalesce(r.received_qty,0) >= i.ordered_purchase_qty)
    INTO v_received_lines, v_fully_received_lines
    FROM public.purchase_order_items i
    LEFT JOIN (
      SELECT pri.purchase_order_item_id, sum(pri.received_purchase_qty) AS received_qty
      FROM public.purchase_receipt_items pri
      JOIN public.purchase_receipts pr
        ON pr.id = pri.purchase_receipt_id
       AND pr.status = 'confirmed'
      GROUP BY pri.purchase_order_item_id
    ) r ON r.purchase_order_item_id = i.id
    WHERE i.purchase_order_id = new.id;

    IF new.status = 'parcialmente_recebido' AND v_received_lines = 0 THEN
      RAISE EXCEPTION 'Status parcialmente recebido exige recebimento físico confirmado.';
    END IF;

    IF new.status = 'recebido' AND (v_item_count = 0 OR v_fully_received_lines <> v_item_count) THEN
      RAISE EXCEPTION 'Status recebido exige recebimento comercial total confirmado.';
    END IF;
  END IF;

  IF new.status = 'cancelado' AND old.status <> 'rascunho' THEN
    IF NOT v_cancel_authorized THEN
      RAISE EXCEPTION 'Compra confirmada só pode ser cancelada pela rotina canônica de cancelamento.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.purchase_receipts
      WHERE purchase_order_id = new.id
        AND status = 'confirmed'
    ) THEN
      RAISE EXCEPTION 'Compra com recebimento físico confirmado exige reversão antes do cancelamento.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.financial_entries
      WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = new.id
        AND lifecycle_status = 'active'
    ) THEN
      RAISE EXCEPTION 'Cancele as obrigações financeiras pela rotina canônica antes de cancelar a compra.';
    END IF;
  END IF;

  RETURN new;
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='integrated_salary_closing' AND md5(pg_get_functiondef(p.oid))='67949429de404f50a06bb5475bbaf234') THEN RAISE EXCEPTION 'Legacy definition drift: public.integrated_salary_closing'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.integrated_salary_closing(p_closing_id uuid, p_due_date date, p_first jsonb, p_prior uuid[], p_expected jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c production_closings%ROWTYPE; m date; cs date; ss date; ce date; cat uuid; r record; e financial_entries%ROWTYPE;
 rows jsonb:='[]'; prior jsonb; plan jsonb; existing jsonb; first_amount numeric; gross numeric; used numeric; kind text; entry_id uuid; eligibility text; selected_count int:=0; fixed_count int:=0; v_status text;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_due_date IS NULL OR p_first IS NULL OR jsonb_typeof(p_first)<>'object' OR p_prior IS NULL OR array_position(p_prior,NULL::uuid) IS NOT NULL OR cardinality(p_prior)<>(SELECT count(DISTINCT x) FROM unnest(p_prior) x) THEN RAISE EXCEPTION 'salary_inputs_invalid'; END IF;
 -- Serialize only actual confirmation with the existing production creation lock.
 IF p_expected IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('production-closing-create',0)); END IF;
 SELECT * INTO c FROM production_closings WHERE id=p_closing_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_closing_missing'; END IF;
 SELECT a.plan INTO existing FROM production_salary_assessments a WHERE a.closing_id=c.id;
 IF FOUND THEN RETURN jsonb_build_object('confirmed',true,'already_confirmed',true,'plan',existing); END IF;
 IF c.status<>'aberto' OR EXISTS(SELECT 1 FROM production_closing_financial_entries l WHERE l.closing_id=c.id) THEN RAISE EXCEPTION 'salary_closing_not_open'; END IF;
 m:=date_trunc('month',c.end_date)::date;
 cs:=CASE WHEN extract(day FROM c.end_date)<=15 THEN m ELSE m+15 END;
 ce:=CASE WHEN cs=m THEN m+14 ELSE least(m+29,(m+interval '1 month')::date-1) END;
 ss:=CASE WHEN cs=m AND extract(day FROM m-1)=31 THEN m-1 ELSE cs END;
 IF c.start_date<>ss OR c.end_date<>ce OR ce>(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'salary_period_not_complete'; END IF;
 IF EXISTS(SELECT 1 FROM production_closings x WHERE x.id<>c.id AND x.start_date<=ce AND x.end_date>=ss) THEN RAISE EXCEPTION 'salary_overlapping_closing'; END IF;
 IF c.salary_only THEN
  IF c.total_value<>0 OR EXISTS(SELECT 1 FROM production_closing_sources WHERE closing_id=c.id) OR EXISTS(SELECT 1 FROM production_closing_items WHERE closing_id=c.id) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
  IF public.salary_only_period_has_production(ss,ce) THEN RAISE EXCEPTION 'salary_only_late_production'; END IF;
  IF NOT public.salary_only_has_fixed_terms(cs) THEN RAISE EXCEPTION 'salary_only_fixed_terms_required'; END IF;
 ELSE
  IF NOT coalesce((validate_production_closing_integrity(c.id)->>'valid')::boolean,false) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM production_closing_sources s WHERE s.closing_id=c.id GROUP BY lower(btrim(s.employee_name)) HAVING sum(s.total_value)>0 AND (count(s.employee_user_id)<>count(*) OR count(DISTINCT s.employee_user_id)<>1)) THEN RAISE EXCEPTION 'salary_source_identity_ambiguous'; END IF;
 IF EXISTS(SELECT 1 FROM production_closing_sources s WHERE s.closing_id=c.id AND s.total_value<0) THEN RAISE EXCEPTION 'salary_negative_production'; END IF;
 SELECT id INTO cat FROM financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active AND type='pagar' AND lower(btrim(name))='salários' ORDER BY created_at,id LIMIT 1;
 IF cat IS NULL THEN RAISE EXCEPTION 'salary_category_missing'; END IF;
 IF p_expected IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM unnest(p_prior) x(id) WHERE NOT EXISTS(SELECT 1 FROM public.financial_entries f WHERE f.context_id='10000000-0000-4000-8000-000000000001'::uuid AND f.id=x.id)) THEN RAISE EXCEPTION 'business salary entries required'; END IF;
  PERFORM 1 FROM contacts WHERE id IN (SELECT contact_id FROM financial_salary_terms UNION SELECT contact_id FROM production_salary_contact_links) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=ANY(p_prior) ORDER BY id FOR UPDATE;
 END IF;
 IF EXISTS(SELECT 1 FROM financial_salary_terms t JOIN contacts co ON co.id=t.contact_id AND co.is_active WHERE t.effective_from>cs AND t.effective_from<=ce) THEN RAISE EXCEPTION 'salary_term_changes_mid_period'; END IF;
 IF EXISTS(SELECT 1 FROM financial_salary_terms t JOIN contacts co ON co.id=t.contact_id AND co.is_active WHERE t.mode='fixed' AND t.effective_from IS NULL AND NOT EXISTS(SELECT 1 FROM financial_salary_terms v WHERE v.contact_id=t.contact_id AND v.effective_from IS NOT NULL)) THEN RAISE EXCEPTION 'salary_fixed_effective_date_required'; END IF;
 FOR r IN
 WITH terms AS (
  SELECT DISTINCT ON(t.contact_id) t.* FROM financial_salary_terms t JOIN contacts co ON co.id=t.contact_id AND co.is_active WHERE t.effective_from<=cs ORDER BY t.contact_id,t.effective_from DESC,t.revision DESC
 ), src AS (
  SELECT s.employee_user_id,min(s.employee_name) name,sum(s.total_value) value FROM production_closing_sources s WHERE s.closing_id=c.id AND s.employee_user_id IS NOT NULL GROUP BY s.employee_user_id HAVING sum(s.total_value)>0
 ), vars AS (
  SELECT s.name,l.contact_id,t.revision,s.value FROM src s LEFT JOIN production_salary_contact_links l ON l.employee_user_id=s.employee_user_id LEFT JOIN terms t ON t.contact_id=l.contact_id WHERE coalesce(t.mode,'production')<>'fixed'
 ), cents AS (
  SELECT *,floor(value*100) low,row_number() OVER(ORDER BY value*100-floor(value*100) DESC,name,contact_id NULLS LAST) rank,round(sum(value) OVER()*100)-sum(floor(value*100)) OVER() extra FROM vars
 )
 SELECT name,contact_id,revision,'production'::text mode,(low+CASE WHEN rank<=extra THEN 1 ELSE 0 END)/100 variable,NULL::numeric monthly FROM cents
 UNION ALL
 SELECT co.name,t.contact_id,t.revision,'fixed',NULL::numeric,t.monthly_amount FROM terms t JOIN contacts co ON co.id=t.contact_id WHERE t.mode='fixed'
 ORDER BY 1,2
 LOOP
  first_amount:=NULL;
  IF r.mode='fixed' THEN
   fixed_count:=fixed_count+1;
   IF NOT (p_first ? r.contact_id::text) THEN RAISE EXCEPTION 'salary_fixed_split_required'; END IF;
   first_amount:=(p_first->>r.contact_id::text)::numeric;
   IF first_amount IS NULL OR first_amount<0 OR first_amount>r.monthly OR first_amount<>round(first_amount,2) THEN RAISE EXCEPTION 'salary_fixed_split_invalid'; END IF;
   -- The two halves of the same month must use the same agreed distribution and monthly value.
   IF EXISTS(SELECT 1 FROM production_salary_assessments a CROSS JOIN LATERAL jsonb_array_elements(a.plan->'rows') z WHERE a.competence_start BETWEEN m AND m+15 AND z->>'contact_id'=r.contact_id::text AND z->>'mode'='fixed' AND ((z->>'first')::numeric IS DISTINCT FROM first_amount OR (z->>'monthly')::numeric IS DISTINCT FROM r.monthly)) THEN RAISE EXCEPTION 'salary_monthly_split_conflict'; END IF;
   gross:=CASE WHEN cs=m THEN first_amount ELSE r.monthly-first_amount END;
  ELSE gross:=r.variable; END IF;
  prior:='[]';used:=0;
  FOR e IN SELECT * FROM financial_entries f WHERE f.context_id='10000000-0000-4000-8000-000000000001'::uuid AND f.id=ANY(p_prior) AND f.contact_id=r.contact_id ORDER BY f.id LOOP
   eligibility:=public.salary_closing_prior_eligibility(e.id,ss,ce);
   IF eligibility<>'eligible' THEN RAISE EXCEPTION '%',eligibility; END IF;
   kind:=CASE WHEN EXISTS(SELECT 1 FROM financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=e.account_id AND a.type='cartao') THEN 'card' ELSE 'cash' END;
   used:=used+e.value;selected_count:=selected_count+1;
   prior:=prior||jsonb_build_array(jsonb_build_object('id',e.id,'value',e.value,'kind',kind,'description',e.description));
  END LOOP;
  IF used>gross THEN RAISE EXCEPTION 'salary_prior_exceeds_gross'; END IF;
  rows:=rows||jsonb_build_array(jsonb_build_object('name',r.name,'contact_id',r.contact_id,'mode',r.mode,'revision',r.revision,'monthly',r.monthly,'first',first_amount,'gross',gross,'attributed',used,'remaining',gross-used,'prior',prior));
 END LOOP;
 IF selected_count<>cardinality(p_prior) OR fixed_count<>(SELECT count(*) FROM jsonb_object_keys(p_first)) THEN RAISE EXCEPTION 'salary_unmatched_inputs'; END IF;
 plan:=jsonb_build_object('closing_id',c.id,'salary_only',c.salary_only,'competence_start',cs,'competence_end',ce,'due_date',p_due_date,'rows',rows,'gross',(SELECT coalesce(sum((z->>'gross')::numeric),0) FROM jsonb_array_elements(rows) z),'attributed',(SELECT coalesce(sum((z->>'attributed')::numeric),0) FROM jsonb_array_elements(rows) z),'remaining',(SELECT coalesce(sum((z->>'remaining')::numeric),0) FROM jsonb_array_elements(rows) z));
 IF p_expected IS NULL THEN RETURN jsonb_build_object('confirmed',false,'plan',plan); END IF;
 IF p_expected IS DISTINCT FROM plan THEN RAISE EXCEPTION 'salary_preview_changed'; END IF;
 INSERT INTO production_salary_assessments(closing_id,competence_start,plan,confirmed_by) VALUES(c.id,cs,plan,auth.uid());
 FOR r IN SELECT z FROM jsonb_array_elements(rows) z LOOP
  INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id,salary_attribution_kind,salary_attributed_value)
   SELECT c.id,r.z->>'name',(x->>'id')::uuid,x->>'kind',(x->>'value')::numeric FROM jsonb_array_elements(r.z->'prior') x;
  IF (r.z->>'remaining')::numeric>0 THEN
   INSERT INTO financial_entries(context_id,type,description,value,value_paid,due_date,category_id,contact_id,notes,issue_date,competence_date,lifecycle_status)
   VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',format('Salário — %s — %s a %s',r.z->>'name',cs,ce),(r.z->>'remaining')::numeric,0,p_due_date,cat,(r.z->>'contact_id')::uuid,format('Saldo da apuração salarial do fechamento %s. Valores já atribuídos preservados.',c.id),(now() AT TIME ZONE 'America/Sao_Paulo')::date,ce,'active') RETURNING id INTO entry_id;
   INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id,salary_attribution_kind,salary_attributed_value) VALUES(c.id,r.z->>'name',entry_id,'balance',(r.z->>'remaining')::numeric);
  END IF;
 END LOOP;
 v_status:=refresh_production_closing_financial_status(c.id);
 RETURN jsonb_build_object('confirmed',true,'already_confirmed',false,'plan',plan,'status',v_status);
END; $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='list_salary_card_allocations' AND md5(pg_get_functiondef(p.oid))='c8dbb038ea46435f2ca5147d64a024bd') THEN RAISE EXCEPTION 'Legacy definition drift: public.list_salary_card_allocations'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.list_salary_card_allocations(p_target uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE t financial_entries%ROWTYPE; l production_closing_financial_entries%ROWTYPE; result jsonb; hist jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 SELECT * INTO l FROM production_closing_financial_entries WHERE financial_entry_id=p_target;
 IF NOT FOUND OR coalesce(l.salary_attribution_kind,'balance')<>'balance' THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 SELECT * INTO t FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_target;
 IF NOT FOUND OR t.contact_id IS NULL OR t.type<>'pagar' OR t.lifecycle_status<>'active' OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fc.id=t.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.use_date DESC,z.id),'[]'::jsonb) INTO result FROM (
 SELECT e.id,e.description,e.value,e.value_paid,e.due_date,ev.actual_date use_date,ev.source_kind,ev.legacy_cash,ev.budget-coalesce((SELECT sum(x.amount) FROM production_salary_card_allocations x WHERE x.source_entry_id=e.id AND x.reversed_at IS NULL),0) available
 FROM financial_entries e CROSS JOIN LATERAL salary_allocation_source_evidence(e.id) ev JOIN financial_categories fc ON fc.id=e.category_id AND fc.context_id=e.context_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários'
 WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.contact_id=t.contact_id AND e.id<>t.id AND e.type='pagar' AND e.lifecycle_status='active' AND coalesce(e.value_supplier_credit,0)=0
 AND NOT EXISTS(SELECT 1 FROM production_closing_financial_entries fl WHERE fl.financial_entry_id=e.id)
 ) z WHERE z.available>0;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'source_entry_id',x.source_entry_id,'description',e.description,'amount',x.amount,'use_date',x.source_use_date,'reason',x.reason,'reversed_at',x.reversed_at,'reversal_reason',x.reversal_reason,'source_status',e.lifecycle_status,'source_kind',x.source_kind) ORDER BY x.created_at,x.id),'[]'::jsonb)
 INTO hist FROM production_salary_card_allocations x JOIN financial_entries e ON e.id=x.source_entry_id AND e.context_id='10000000-0000-4000-8000-000000000001'::uuid WHERE x.target_entry_id=t.id;
 RETURN jsonb_build_object('target_id',t.id,'gross',t.value+coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL),0),'principal',t.value,'paid',t.value_paid,'remaining',greatest(0,t.value-t.value_paid-coalesce(t.value_supplier_credit,0)),'card_attributed',coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL AND source_kind='card'),0),'advance_attributed',coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL AND source_kind<>'card'),0),'candidates',result,'history',hist);
END; $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='list_salary_closing_candidates' AND md5(pg_get_functiondef(p.oid))='7f9bb97b3fa0977125582307124d9bc7') THEN RAISE EXCEPTION 'Legacy definition drift: public.list_salary_closing_candidates'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.list_salary_closing_candidates(p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_start IS NULL OR p_end IS NULL OR p_end<p_start OR p_end-p_start>31 THEN RAISE EXCEPTION 'salary_period_invalid'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.due_date NULLS LAST,z.id),'[]'::jsonb) INTO result
 FROM (
 SELECT e.id,e.contact_id,e.description,e.value,e.value_paid,e.competence_date,e.import_transaction_date,e.due_date,e.payment_date,e.account_id,
 public.salary_closing_prior_eligibility(e.id,p_start,p_end) eligibility,
 CASE WHEN a.type='cartao' THEN 'card' ELSE 'cash' END AS source_kind,
 EXISTS(SELECT 1 FROM financial_movements m JOIN financial_accounts ma ON ma.id=m.account_id AND ma.context_id=m.context_id WHERE m.context_id=e.context_id AND m.entry_id=e.id AND ma.type='caixa' AND ma.name ILIKE '%legado%') AS legacy_cash
 FROM financial_entries e JOIN contacts c ON c.id=e.contact_id AND c.is_active
 JOIN financial_categories fc ON fc.id=e.category_id AND fc.context_id=e.context_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários'
 LEFT JOIN financial_accounts a ON a.id=e.account_id AND a.context_id=e.context_id
 WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.type='pagar' AND e.lifecycle_status='active'
 AND EXISTS(SELECT 1 FROM financial_salary_terms t WHERE t.contact_id=e.contact_id)
 AND (e.competence_date BETWEEN p_start AND p_end OR e.import_transaction_date BETWEEN p_start AND p_end OR e.due_date BETWEEN p_start AND p_end OR e.payment_date BETWEEN p_start AND p_end
 OR EXISTS(SELECT 1 FROM financial_movements m WHERE m.context_id=e.context_id AND m.entry_id=e.id AND m.movement_date BETWEEN p_start AND p_end))
 ) z;
 RETURN result;
END; $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='merge_contacts' AND md5(pg_get_functiondef(p.oid))='e7781cd933ef2d3462296a15b40b1152') THEN RAISE EXCEPTION 'Legacy definition drift: public.merge_contacts'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.merge_contacts(_primary_id uuid, _duplicate_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_p record;
  v_d record;
  v_moved jsonb := '{}'::jsonb;
  v_count int;
BEGIN
  IF _primary_id = _duplicate_id THEN
    RAISE EXCEPTION 'IDs iguais';
  END IF;

  SELECT * INTO v_p FROM public.contacts WHERE id = _primary_id;
  SELECT * INTO v_d FROM public.contacts WHERE id = _duplicate_id;
  IF v_p.id IS NULL OR v_d.id IS NULL THEN
    RAISE EXCEPTION 'Contato não encontrado';
  END IF;

  -- Reaponta FKs (todas tabelas que referenciam contact_id)
  UPDATE public.orders SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('orders', v_count);

  UPDATE public.financial_entries SET contact_id = _primary_id WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('financial_entries', v_count);

  UPDATE public.contact_history SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('contact_history', v_count);

  UPDATE public.contact_activities SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('contact_activities', v_count);

  UPDATE public.service_conversations SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('service_conversations', v_count);

  UPDATE public.delivery_stops SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('delivery_stops', v_count);

  UPDATE public.invoices SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('invoices', v_count);

  -- Tags: ignora duplicatas (par único contact_id+tag_id)
  INSERT INTO public.contact_tag_assignments (contact_id, tag_id)
  SELECT _primary_id, tag_id FROM public.contact_tag_assignments
   WHERE contact_id = _duplicate_id
     AND tag_id NOT IN (SELECT tag_id FROM public.contact_tag_assignments WHERE contact_id = _primary_id);
  DELETE FROM public.contact_tag_assignments WHERE contact_id = _duplicate_id;

  -- Mescla campos quantitativos e datas
  UPDATE public.contacts SET
    lifetime_value     = COALESCE(v_p.lifetime_value,0) + COALESCE(v_d.lifetime_value,0),
    paid_orders_count  = COALESCE(v_p.paid_orders_count,0) + COALESCE(v_d.paid_orders_count,0),
    last_purchase_date = GREATEST(v_p.last_purchase_date, v_d.last_purchase_date),
    last_payment_date  = GREATEST(v_p.last_payment_date, v_d.last_payment_date),
    ultimo_contato     = GREATEST(v_p.ultimo_contato, v_d.ultimo_contato),
    -- preenche campos vazios do principal com dados do duplicado
    email     = COALESCE(NULLIF(v_p.email,''), v_d.email),
    phone     = COALESCE(NULLIF(v_p.phone,''), v_d.phone),
    whatsapp  = COALESCE(NULLIF(v_p.whatsapp,''), v_d.whatsapp),
    mobile    = COALESCE(NULLIF(v_p.mobile,''), v_d.mobile),
    document  = COALESCE(NULLIF(v_p.document,''), v_d.document),
    address   = COALESCE(NULLIF(v_p.address,''), v_d.address),
    city      = COALESCE(NULLIF(v_p.city,''), v_d.city),
    state     = COALESCE(NULLIF(v_p.state,''), v_d.state),
    zip_code  = COALESCE(NULLIF(v_p.zip_code,''), v_d.zip_code),
    photo_url = COALESCE(NULLIF(v_p.photo_url,''), v_d.photo_url),
    notes     = trim(both E'\n' from concat_ws(E'\n---\n', NULLIF(v_p.notes,''), NULLIF(v_d.notes,''))),
    updated_at = now()
  WHERE id = _primary_id;

  -- Log da mesclagem
  INSERT INTO public.contact_history (contact_id, event_type, interaction_type, description)
  VALUES (_primary_id, 'merge', 'observacao',
          'Contato mesclado: "' || v_d.name || '" (id ' || _duplicate_id::text || ') foi unido a este. Movidos: ' || v_moved::text);

  -- Remove duplicado
  DELETE FROM public.contacts WHERE id = _duplicate_id;

  RETURN jsonb_build_object('ok', true, 'primary_id', _primary_id, 'moved', v_moved);
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='refresh_production_closing_financial_status' AND md5(pg_get_functiondef(p.oid))='6a5edd6528af167e7432d989e633b6b0') THEN RAISE EXCEPTION 'Legacy definition drift: public.refresh_production_closing_financial_status'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.refresh_production_closing_financial_status(p_closing_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE n integer; a integer; c integer; total numeric; paid numeric; st text; integrated boolean; alloc numeric; bad boolean;
BEGIN
 SELECT EXISTS(SELECT 1 FROM production_salary_assessments WHERE closing_id=p_closing_id) INTO integrated;
 SELECT coalesce(sum(x.amount),0),coalesce(bool_or(src.lifecycle_status<>'active' OR dst.lifecycle_status<>'active'),false)
 INTO alloc,bad FROM production_salary_card_allocations x JOIN production_closing_financial_entries l ON l.financial_entry_id=x.target_entry_id
 JOIN financial_entries src ON src.id=x.source_entry_id AND src.context_id='10000000-0000-4000-8000-000000000001'::uuid JOIN financial_entries dst ON dst.id=x.target_entry_id AND dst.context_id='10000000-0000-4000-8000-000000000001'::uuid
 WHERE l.closing_id=p_closing_id AND x.reversed_at IS NULL;
 SELECT count(*),count(*) FILTER(WHERE e.lifecycle_status='active'),count(*) FILTER(WHERE e.lifecycle_status='cancelled'),
 coalesce(sum(e.value) FILTER(WHERE e.lifecycle_status='active'),0),
 coalesce(sum(CASE WHEN l.salary_attribution_kind='card' THEN l.salary_attributed_value ELSE e.value_paid END) FILTER(WHERE e.lifecycle_status='active'),0)
 INTO n,a,c,total,paid FROM production_closing_financial_entries l JOIN financial_entries e ON e.id=l.financial_entry_id AND e.context_id='10000000-0000-4000-8000-000000000001'::uuid WHERE l.closing_id=p_closing_id;
 total:=total+alloc;paid:=paid+alloc;
 IF n=0 THEN IF NOT integrated THEN RETURN NULL; END IF; st:='fechado_sem_valor';
 ELSIF bad OR (integrated AND (c>0 OR EXISTS(
 SELECT 1 FROM production_closing_financial_entries l JOIN financial_entries e ON e.id=l.financial_entry_id AND e.context_id='10000000-0000-4000-8000-000000000001'::uuid WHERE l.closing_id=p_closing_id AND
 (e.value+coalesce((SELECT sum(x.amount) FROM production_salary_card_allocations x WHERE x.target_entry_id=e.id AND x.reversed_at IS NULL),0) IS DISTINCT FROM l.salary_attributed_value OR (l.salary_attribution_kind='cash' AND e.value_paid IS DISTINCT FROM e.value))
 ))) OR (a=0 AND c>0) THEN st:='revisao_financeira';
 ELSIF paid>=total AND (total>0 OR alloc>0) THEN st:='pago'; ELSIF paid<=0 THEN st:='a_pagar'; ELSE st:='parcialmente_pago'; END IF;
 UPDATE production_closings SET status=st,closed_at=CASE WHEN st IN ('pago','fechado_sem_valor') THEN coalesce(closed_at,now()) ELSE NULL END WHERE id=p_closing_id;
 RETURN st;
END; $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='register_historical_purchase_settlement' AND md5(pg_get_functiondef(p.oid))='2da70d984893131031fb881c72bced3f') THEN RAISE EXCEPTION 'Legacy definition drift: public.register_historical_purchase_settlement'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.register_historical_purchase_settlement(p_entry_id uuid, p_source_entry_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE actor uuid:=auth.uid(); t public.financial_entries%ROWTYPE; s public.financial_entries%ROWTYPE; old fin_settlement_private.historical_purchase_settlements%ROWTYPE; result_id uuid; actual numeric;
BEGIN
 IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required' USING ERRCODE='42501'; END IF;
 IF p_entry_id IS NULL OR p_entry_id=p_source_entry_id OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Informe a obrigação e a evidência da quitação.'; END IF;
 PERFORM 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id IN(p_entry_id,p_source_entry_id) ORDER BY id FOR UPDATE;
 SELECT * INTO t FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_entry_id;
 SELECT * INTO old FROM fin_settlement_private.historical_purchase_settlements WHERE entry_id=p_entry_id AND reversed_at IS NULL;
 IF FOUND THEN
  IF old.source_entry_id IS DISTINCT FROM p_source_entry_id OR old.reason IS DISTINCT FROM btrim(p_reason) OR t.value_historical_settlement IS DISTINCT FROM old.principal THEN RAISE EXCEPTION 'Regularização já existente; confira antes de repetir.'; END IF;
  RETURN jsonb_build_object('id',old.id,'entry_id',t.id,'historical',old.principal,'remaining',0,'already_applied',true);
 END IF;
 IF t.id IS NULL OR t.type<>'pagar' OR t.lifecycle_status<>'active' OR t.purchase_order_id IS NULL OR t.account_id IS NOT NULL OR t.order_id IS NOT NULL
 OR t.value<=0 OR t.value<>round(t.value,2) OR t.value_paid<>0 OR t.value_supplier_credit<>0 OR t.value_historical_settlement<>0 OR t.is_conciliated OR t.payment_date IS NOT NULL
 OR t.due_date IS NULL OR t.due_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=t.id)
 THEN RAISE EXCEPTION 'Somente parcelas de compras vencidas ou com vencimento hoje, sem conta vinculada, baixa ou crédito, podem ser regularizadas.'; END IF;
 IF p_source_entry_id IS NOT NULL THEN
  SELECT * INTO s FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_source_entry_id;
  SELECT coalesce(sum(value),0) INTO actual FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=p_source_entry_id;
  IF s.id IS NULL OR s.type<>'pagar' OR s.lifecycle_status<>'active' OR s.purchase_order_id IS NOT NULL OR s.order_id IS NOT NULL OR s.external_freight_purchase_order_id IS NOT NULL
   OR t.contact_id IS NULL OR s.contact_id IS DISTINCT FROM t.contact_id OR s.value_paid<>s.value OR s.value_supplier_credit<>0 OR s.value_historical_settlement<>0 OR actual<>s.value_paid
   OR s.value_paid<t.value OR s.value_paid-t.value>0.02 OR s.value_paid<>round(s.value_paid,2)
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=s.id AND (movement_date IS NULL OR movement_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date))
   OR EXISTS(SELECT 1 FROM public.financial_order_links WHERE financial_entry_id=s.id)
   OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries WHERE financial_entry_id=s.id)
   OR EXISTS(SELECT 1 FROM public.production_salary_card_allocations WHERE (source_entry_id=s.id OR target_entry_id=s.id) AND reversed_at IS NULL)
   OR EXISTS(SELECT 1 FROM public.financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=s.category_id AND lower(btrim(name))='salários')
   OR EXISTS(SELECT 1 FROM fin_settlement_private.historical_purchase_settlements WHERE source_entry_id=s.id AND reversed_at IS NULL)
  THEN RAISE EXCEPTION 'Pagamento existente incompatível ou já utilizado. Confirme fornecedor, valor e vínculo.'; END IF;
 END IF;
 INSERT INTO fin_settlement_private.historical_purchase_settlements(entry_id,source_entry_id,principal,source_paid,reason,recorded_by)
 VALUES(t.id,p_source_entry_id,t.value,CASE WHEN p_source_entry_id IS NOT NULL THEN s.value_paid ELSE NULL END,btrim(p_reason),actor) RETURNING id INTO result_id;
 UPDATE public.financial_entries SET value_historical_settlement=t.value,notes=concat_ws(E'\n',nullif(notes,''),format('FIN — Quitação histórica %s: %s. %s. Sem nova movimentação nem conciliação bancária.',result_id,btrim(p_reason),CASE WHEN p_source_entry_id IS NULL THEN 'Declaração do proprietário; pagamento individual não identificado' ELSE format('Pagamento existente %s; valor %s; diferença documental %s',s.id,s.value_paid,s.value_paid-t.value) END)),updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=t.id;
 RETURN jsonb_build_object('id',result_id,'entry_id',t.id,'historical',t.value,'remaining',0,'already_applied',false);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='register_supplier_credit' AND md5(pg_get_functiondef(p.oid))='0fd5342fd3c7d3a8af306c20fffa2e75') THEN RAISE EXCEPTION 'Legacy definition drift: public.register_supplier_credit'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.register_supplier_credit(p_entry_id uuid, p_source_event_id uuid, p_value numeric, p_effective_date date, p_evidence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE actor uuid:=auth.uid(); e public.financial_entries%ROWTYPE; ev public.p2_four_sealed_events%ROWTYPE;
 c fin_settlement_private.supplier_credits%ROWTYPE; actual_cash numeric;
BEGIN
 IF actor IS NULL OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required'; END IF;
 IF p_entry_id IS NULL OR p_source_event_id IS NULL OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity')
 OR p_value<=0 OR p_value<>round(p_value,2) OR p_value>=1000000000000000000
 OR p_effective_date IS NULL OR p_effective_date>current_date OR nullif(btrim(p_evidence),'') IS NULL THEN
  RAISE EXCEPTION 'Informe crédito, data e evidência válidos.';
 END IF;
 SELECT * INTO STRICT ev FROM public.p2_four_sealed_events WHERE id=p_source_event_id FOR UPDATE;
 SELECT * INTO STRICT e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_entry_id FOR UPDATE;
 SELECT * INTO c FROM fin_settlement_private.supplier_credits WHERE source_event_id=p_source_event_id;
 IF FOUND THEN
  IF ROW(c.entry_id,c.principal,c.effective_date,c.evidence) IS DISTINCT FROM ROW(p_entry_id,p_value,p_effective_date,btrim(p_evidence)) THEN
   RAISE EXCEPTION 'Crédito da devolução já utilizado.';
  END IF;
  IF e.value_supplier_credit IS DISTINCT FROM c.principal THEN RAISE EXCEPTION 'Projeção de crédito divergente.'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'source_event_id',c.source_event_id,'cash_paid',e.value_paid,'credit',c.principal,'remaining',0,'already_applied',true);
 END IF;
 IF e.type IS DISTINCT FROM 'pagar' OR e.lifecycle_status IS DISTINCT FROM 'active' OR e.purchase_order_id IS NULL
 OR e.value_supplier_credit<>0 OR ev.operation IS DISTINCT FROM 'dispatch' OR ev.reference_type IS DISTINCT FROM 'supplier_return'
 OR ev.reference_id IS DISTINCT FROM e.purchase_order_id OR ev.units IS NULL OR ev.units<=0
 OR ev.previous_balance-ev.new_balance IS DISTINCT FROM ev.units
 OR nullif(btrim(ev.physical_evidence_reference),'') IS NULL THEN RAISE EXCEPTION 'Devolução incompatível com a obrigação.'; END IF;
 SELECT coalesce(sum(value),0) INTO actual_cash FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id;
 IF e.value_paid IS DISTINCT FROM actual_cash OR actual_cash<0 OR e.value IS NULL OR e.value<>round(e.value,2)
 OR actual_cash<>round(actual_cash,2) OR p_value IS DISTINCT FROM e.value-actual_cash THEN
  RAISE EXCEPTION 'O crédito confirmado deve liquidar exatamente o saldo restante, sem arredondamento.';
 END IF;
 INSERT INTO fin_settlement_private.supplier_credits(source_event_id,entry_id,principal,effective_date,evidence,recorded_by)
 VALUES(p_source_event_id,p_entry_id,p_value,p_effective_date,btrim(p_evidence),actor);
 UPDATE public.financial_entries SET value_supplier_credit=p_value,updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
 RETURN jsonb_build_object('entry_id',e.id,'source_event_id',p_source_event_id,'cash_paid',actual_cash,'credit',p_value,'remaining',0,'already_applied',false);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='regularize_purchase_invoice_values' AND md5(pg_get_functiondef(p.oid))='281f6e558bb00f41ddfabef344465855') THEN RAISE EXCEPTION 'Legacy definition drift: public.regularize_purchase_invoice_values'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.regularize_purchase_invoice_values(p_purchase_order_id uuid, p_item_prices jsonb, p_installments jsonb, p_invoice_date date, p_invoice_number text, p_invoice_series text, p_access_key text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_purchase public.purchase_orders%ROWTYPE;
  v_item jsonb;
  v_installment jsonb;
  v_existing_financial_count integer;
  v_installment_count integer;
  v_total numeric(20,2);
  v_installments_total numeric(20,2);
  v_note text;
BEGIN
  IF auth.role() <> 'service_role'
     AND COALESCE(public.current_app_user_role(), '') NOT IN ('Administrador','LIDER PRODUÇÃO') THEN
    RAISE EXCEPTION 'purchase_regularization_manager_required';
  END IF;

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'Informe o motivo da regularização.';
  END IF;

  IF p_invoice_date IS NULL THEN
    RAISE EXCEPTION 'Informe a data da NF-e.';
  END IF;

  IF p_item_prices IS NULL
     OR jsonb_typeof(p_item_prices) <> 'array'
     OR jsonb_array_length(p_item_prices) = 0 THEN
    RAISE EXCEPTION 'Informe os preços confirmados pela NF-e.';
  END IF;

  IF p_installments IS NULL
     OR jsonb_typeof(p_installments) <> 'array'
     OR jsonb_array_length(p_installments) = 0 THEN
    RAISE EXCEPTION 'Informe as parcelas confirmadas pela NF-e.';
  END IF;

  SELECT * INTO v_purchase
  FROM public.purchase_orders
  WHERE id = p_purchase_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido de compra não encontrado.';
  END IF;

  IF v_purchase.status IN ('rascunho','cancelado') THEN
    RAISE EXCEPTION 'A regularização exige compra confirmada e não cancelada.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.purchase_receipts
    WHERE purchase_order_id = p_purchase_order_id
      AND status = 'confirmed'
  ) THEN
    RAISE EXCEPTION 'Compra com recebimento físico confirmado não pode ter valores comerciais regularizados automaticamente.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.financial_entries fe
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.purchase_order_id = p_purchase_order_id
      AND (
        COALESCE(fe.value_paid,0) > 0
        OR fe.payment_date IS NOT NULL
        OR COALESCE(fe.is_conciliated,false) = true
        OR EXISTS (
          SELECT 1
          FROM public.financial_movements fm
          WHERE fm.context_id=fe.context_id AND fm.entry_id = fe.id
        )
      )
  ) THEN
    RAISE EXCEPTION 'Compra com pagamento ou conciliação registrada exige regularização financeira manual.';
  END IF;

  v_installment_count := jsonb_array_length(p_installments);

  SELECT count(*)
  INTO v_existing_financial_count
  FROM public.financial_entries
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id
    AND type = 'pagar'
    AND lifecycle_status = 'active';

  IF v_existing_financial_count <> v_installment_count THEN
    RAISE EXCEPTION 'A quantidade de parcelas da NF-e (%) difere das obrigações ativas atuais (%). Revisão manual necessária.',
      v_installment_count, v_existing_financial_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_item_prices) x
    LEFT JOIN public.purchase_order_items poi
      ON poi.id = (x->>'purchase_order_item_id')::uuid
     AND poi.purchase_order_id = p_purchase_order_id
    WHERE poi.id IS NULL
       OR (x->>'unit_price') IS NULL
       OR (x->>'unit_price') !~ '^[0-9]+([.][0-9]{1,10})?$'
       OR (x->>'unit_price')::numeric <= 0
  ) THEN
    RAISE EXCEPTION 'Itens/preços inválidos para esta compra.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_installments) x
    LEFT JOIN public.financial_entries fe
      ON fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.purchase_order_id = p_purchase_order_id
     AND fe.purchase_installment_number = (x->>'installment_number')::integer
     AND fe.type = 'pagar'
     AND fe.lifecycle_status = 'active'
    WHERE fe.id IS NULL
       OR (x->>'installment_number') IS NULL
       OR (x->>'value') IS NULL
       OR (x->>'due_date') IS NULL
       OR (x->>'installment_number') !~ '^[0-9]+$'
       OR (x->>'value') !~ '^[0-9]+([.][0-9]{1,2})?$'
       OR (x->>'due_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       OR (x->>'value')::numeric <= 0
  ) THEN
    RAISE EXCEPTION 'Parcelas inválidas ou incompatíveis com as obrigações atuais.';
  END IF;

  PERFORM set_config('app.purchase_regularization_authorized', '1', true);
  PERFORM set_config('app.purchase_billing_authorized', '1', true);

  FOR v_item IN
    SELECT * FROM jsonb_array_elements(p_item_prices)
  LOOP
    UPDATE public.purchase_order_items
    SET unit_price = (v_item->>'unit_price')::numeric
    WHERE id = (v_item->>'purchase_order_item_id')::uuid
      AND purchase_order_id = p_purchase_order_id;
  END LOOP;

  SELECT round(
    COALESCE(sum(ordered_purchase_qty * unit_price),0)
      + COALESCE(v_purchase.freight_amount,0),
    2
  )
  INTO v_total
  FROM public.purchase_order_items
  WHERE purchase_order_id = p_purchase_order_id;

  SELECT round(sum((x->>'value')::numeric),2)
  INTO v_installments_total
  FROM jsonb_array_elements(p_installments) x;

  IF v_installments_total <> v_total THEN
    RAISE EXCEPTION 'A soma das parcelas da NF-e (%) deve ser igual ao total comercial corrigido (%).',
      v_installments_total, v_total;
  END IF;

  v_note := format(
    'Regularização pela NF-e %s%s em %s. Motivo: %s. Chave: %s.',
    COALESCE(NULLIF(btrim(p_invoice_number),''),'sem número'),
    CASE
      WHEN NULLIF(btrim(p_invoice_series),'') IS NULL THEN ''
      ELSE ' Série ' || btrim(p_invoice_series)
    END,
    to_char(p_invoice_date,'DD/MM/YYYY'),
    btrim(p_reason),
    COALESCE(NULLIF(btrim(p_access_key),''),'não informada')
  );

  FOR v_installment IN
    SELECT * FROM jsonb_array_elements(p_installments)
  LOOP
    UPDATE public.financial_entries
    SET value = round((v_installment->>'value')::numeric,2),
        due_date = (v_installment->>'due_date')::date,
        issue_date = p_invoice_date,
        notes = concat_ws(E'\n', nullif(notes,''), v_note),
        updated_at = now()
    WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id
      AND type = 'pagar'
      AND lifecycle_status = 'active'
      AND purchase_installment_number = (v_installment->>'installment_number')::integer;
  END LOOP;

  UPDATE public.purchase_orders
  SET billed_at = (p_invoice_date::timestamp AT TIME ZONE 'America/Sao_Paulo'),
      notes = concat_ws(E'\n', nullif(notes,''), '[REGULARIZAÇÃO NF-e] ' || v_note),
      updated_at = now()
  WHERE id = p_purchase_order_id;

  RETURN jsonb_build_object(
    'success', true,
    'purchase_order_id', p_purchase_order_id,
    'commercial_total', v_total,
    'installments_total', v_installments_total,
    'invoice_date', p_invoice_date,
    'invoice_number', p_invoice_number,
    'invoice_series', p_invoice_series
  );
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='reverse_historical_purchase_settlement' AND md5(pg_get_functiondef(p.oid))='543f6b16b3cf18696c2e4e2656396c7c') THEN RAISE EXCEPTION 'Legacy definition drift: public.reverse_historical_purchase_settlement'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.reverse_historical_purchase_settlement(p_entry_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE actor uuid:=auth.uid(); h fin_settlement_private.historical_purchase_settlements%ROWTYPE; t public.financial_entries%ROWTYPE;
BEGIN
 IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required' USING ERRCODE='42501'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Informe o motivo da reversão.'; END IF;
 SELECT * INTO h FROM fin_settlement_private.historical_purchase_settlements WHERE entry_id=p_entry_id AND reversed_at IS NULL;
 IF h.id IS NULL THEN RAISE EXCEPTION 'Nenhuma regularização histórica ativa.'; END IF;
 PERFORM 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id IN(h.entry_id,h.source_entry_id) ORDER BY id FOR UPDATE;
 SELECT * INTO h FROM fin_settlement_private.historical_purchase_settlements WHERE id=h.id AND reversed_at IS NULL FOR UPDATE;
 IF h.id IS NULL THEN RAISE EXCEPTION 'Regularização alterada; atualize a consulta.'; END IF;
 SELECT * INTO t FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=h.entry_id;
 IF t.value_historical_settlement IS DISTINCT FROM h.principal OR t.value_paid<>0 OR t.value_supplier_credit<>0 OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=t.id) THEN RAISE EXCEPTION 'Regularização divergente.'; END IF;
 UPDATE fin_settlement_private.historical_purchase_settlements SET reversed_at=now(),reversed_by=actor,reversal_reason=btrim(p_reason) WHERE id=h.id;
 UPDATE public.financial_entries SET value_historical_settlement=0,notes=concat_ws(E'\n',nullif(notes,''),format('FIN — Regularização histórica %s revertida: %s. Sem movimentação de caixa.',h.id,btrim(p_reason))),updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=t.id;
 RETURN jsonb_build_object('id',h.id,'entry_id',t.id,'historical',0,'remaining',t.value);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='reverse_salary_card_allocation' AND md5(pg_get_functiondef(p.oid))='5a5defd4da52f171abc830b0311a7a11') THEN RAISE EXCEPTION 'Legacy definition drift: public.reverse_salary_card_allocation'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.reverse_salary_card_allocation(p_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE x production_salary_card_allocations%ROWTYPE; t financial_entries%ROWTYPE; l production_closing_financial_entries%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF nullif(btrim(p_reason),'') IS NULL THEN RAISE EXCEPTION 'salary_reversal_reason_required'; END IF;
 SELECT * INTO x FROM production_salary_card_allocations WHERE id=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_allocation_missing'; END IF;
 SELECT * INTO l FROM production_closing_financial_entries WHERE financial_entry_id=x.target_entry_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 PERFORM 1 FROM production_closings WHERE id=l.closing_id FOR UPDATE;
 PERFORM 1 FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id IN(x.target_entry_id,x.source_entry_id) ORDER BY id FOR UPDATE;
 SELECT * INTO x FROM production_salary_card_allocations WHERE id=p_id FOR UPDATE;
 IF x.reversed_at IS NOT NULL THEN RETURN jsonb_build_object('id',x.id,'already_reversed',true); END IF;
 SELECT * INTO t FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=x.target_entry_id;
 IF t.lifecycle_status<>'active' OR coalesce(t.value_supplier_credit,0)<>0 OR t.value+coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL),0) IS DISTINCT FROM x.target_gross THEN RAISE EXCEPTION 'salary_target_principal_mismatch'; END IF;
 UPDATE production_salary_card_allocations SET reversed_at=now(),reversed_by=auth.uid(),reversal_reason=btrim(p_reason) WHERE id=x.id;
 UPDATE financial_entries SET value=value+x.amount,payment_date=NULL WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=t.id;
 RETURN jsonb_build_object('id',x.id,'remaining',t.value+x.amount-t.value_paid,'status',refresh_production_closing_financial_status(l.closing_id));
END; $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='salary_allocation_source_evidence' AND md5(pg_get_functiondef(p.oid))='fdb02ee0b67e04ba85fd74b79def2165') THEN RAISE EXCEPTION 'Legacy definition drift: public.salary_allocation_source_evidence'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.salary_allocation_source_evidence(p_id uuid)
 RETURNS TABLE(source_kind text, actual_date date, budget numeric, legacy_cash boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT CASE WHEN a.type='cartao' THEN 'card' WHEN m.bank_count=m.n THEN 'bank' WHEN m.cash_count=m.n THEN 'cash' ELSE 'mixed' END,
 CASE WHEN a.type='cartao' THEN coalesce(e.import_transaction_date,e.competence_date) ELSE m.first_day END,
 e.value,coalesce(m.legacy,false)
 FROM financial_entries e LEFT JOIN financial_accounts a ON a.id=e.account_id AND a.context_id=e.context_id
 CROSS JOIN LATERAL (
 SELECT count(*) n,count(*) FILTER(WHERE ma.type='banco') bank_count,count(*) FILTER(WHERE ma.type='caixa') cash_count,
 sum(fm.value) total,min(fm.movement_date) AS first_day,max(fm.movement_date) last_day,
 count(*) FILTER(WHERE fm.value>0 AND fm.movement_date IS NOT NULL) positives,
 bool_or(ma.type='caixa' AND ma.name ILIKE '%legado%') legacy
 FROM financial_movements fm LEFT JOIN financial_accounts ma ON ma.id=fm.account_id AND ma.context_id=fm.context_id WHERE fm.context_id=e.context_id AND fm.entry_id=e.id
 ) m
 WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.id=p_id AND e.type='pagar' AND e.lifecycle_status='active' AND e.value>0 AND e.value=round(e.value,2)
 AND coalesce(e.value_supplier_credit,0)=0
 AND ((a.type='cartao' AND coalesce(e.import_transaction_date,e.competence_date)<=(now() AT TIME ZONE 'America/Sao_Paulo')::date)
 OR (a.type IS DISTINCT FROM 'cartao' AND e.value_paid=e.value AND m.n>0 AND m.total=e.value AND m.positives=m.n
 AND m.bank_count+m.cash_count=m.n AND m.first_day=m.last_day AND m.first_day<=(now() AT TIME ZONE 'America/Sao_Paulo')::date));
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='salary_closing_prior_eligibility' AND md5(pg_get_functiondef(p.oid))='53b2459c5c1d9fe5c23a28c5451b0dc6') THEN RAISE EXCEPTION 'Legacy definition drift: public.salary_closing_prior_eligibility'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.salary_closing_prior_eligibility(p_entry uuid, p_start date, p_end date)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE e financial_entries%ROWTYPE;
BEGIN
 SELECT * INTO e FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_entry;
 IF NOT FOUND OR e.type<>'pagar' OR e.lifecycle_status<>'active' OR e.value<=0 OR e.value<>round(e.value,2) OR coalesce(e.value_supplier_credit,0)<>0 OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.context_id=e.context_id AND fc.id=e.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') THEN RETURN 'salary_prior_entry_invalid'; END IF;
 IF EXISTS(SELECT 1 FROM production_closing_financial_entries l WHERE l.financial_entry_id=e.id) THEN RETURN 'salary_prior_already_linked'; END IF;
 IF EXISTS(SELECT 1 FROM production_salary_card_allocations x WHERE x.source_entry_id=e.id AND x.reversed_at IS NULL) THEN RETURN 'salary_prior_already_allocated'; END IF;
 IF EXISTS(SELECT 1 FROM financial_accounts a WHERE a.context_id=e.context_id AND a.id=e.account_id AND a.type='cartao') THEN
  IF coalesce(e.import_transaction_date,e.competence_date) IS NULL OR coalesce(e.import_transaction_date,e.competence_date) NOT BETWEEN p_start AND p_end THEN RETURN 'salary_card_use_date_invalid'; END IF;
 ELSE
  IF e.value_paid IS DISTINCT FROM e.value OR NOT EXISTS(SELECT 1 FROM financial_movements fm WHERE fm.context_id=e.context_id AND fm.entry_id=e.id) OR (SELECT coalesce(sum(fm.value),0) FROM financial_movements fm WHERE fm.context_id=e.context_id AND fm.entry_id=e.id)<>e.value OR EXISTS(SELECT 1 FROM financial_movements fm LEFT JOIN financial_accounts a ON a.id=fm.account_id AND a.context_id=fm.context_id WHERE fm.context_id=e.context_id AND fm.entry_id=e.id AND (coalesce(a.type,'') NOT IN ('banco','caixa') OR fm.movement_date IS NULL OR fm.movement_date NOT BETWEEN p_start AND p_end OR fm.value<=0)) THEN RETURN 'salary_cash_payment_unproven'; END IF;
 END IF;
 RETURN 'eligible';
END; $function$;
