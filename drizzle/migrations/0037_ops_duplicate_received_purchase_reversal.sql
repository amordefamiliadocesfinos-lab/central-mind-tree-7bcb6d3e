-- FIN-OP03 OP-01: correct a proven duplicate purchase in one atomic transaction.
-- Narrow administrative path: one full ordinary-inventory receipt, an equivalent
-- paid canonical purchase, unpaid duplicate. Specialized sealed ledgers excluded.
-- Keep original receipt, lines, movement history and payment history.
CREATE OR REPLACE FUNCTION public.protect_confirmed_purchase_receipt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF OLD.status = 'confirmed' AND NEW.status <> 'confirmed' THEN
    IF NEW.status <> 'cancelled'
       OR COALESCE(current_setting('app.duplicate_receipt_reversal_id',true),'') <> OLD.id::text
       OR NOT EXISTS (SELECT 1 FROM public.inventory_movements m WHERE m.reference_type='purchase_receipt' AND m.reference_id=OLD.id AND m.movement_type='in')
       OR EXISTS (
         SELECT 1 FROM public.inventory_movements m
         WHERE m.reference_type='purchase_receipt' AND m.reference_id=OLD.id
           AND NOT EXISTS (
             SELECT 1 FROM public.inventory_movements r
             WHERE r.reference_type='purchase_receipt_reversal' AND r.reference_id=OLD.id
               AND r.event_key='purchase_receipt_reversal:'||m.id::text
               AND r.movement_type='out' AND r.product_id=m.product_id
               AND r.variant_id IS NOT DISTINCT FROM m.variant_id
               AND r.location IS NOT DISTINCT FROM m.location AND r.quantity=m.quantity
               AND r.previous_balance-r.new_balance=r.quantity
           )
       ) THEN
      RAISE EXCEPTION 'Recebimento confirmado exige reversão compensatória canônica integral.';
    END IF;
  END IF;
  IF NEW.status = 'confirmed'
     AND current_setting('app.purchase_receipt_confirmation', true) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Use confirm_purchase_receipt para confirmar o recebimento.';
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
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
      WHERE purchase_order_id = new.id
        AND lifecycle_status = 'active'
    ) THEN
      RAISE EXCEPTION 'Cancele as obrigações financeiras pela rotina canônica antes de cancelar a compra.';
    END IF;
  END IF;

  RETURN new;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.cancel_duplicate_received_purchase(
  p_duplicate_id uuid, p_canonical_id uuid, p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog,public AS $function$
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
  PERFORM 1 FROM public.financial_entries WHERE purchase_order_id IN (dup.id,canon.id) ORDER BY id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.financial_entries WHERE purchase_order_id=canon.id AND lifecycle_status='active')
     OR EXISTS (SELECT 1 FROM public.financial_entries WHERE purchase_order_id=canon.id
       AND lifecycle_status='active' AND COALESCE(value_paid,0)<>value) THEN
    RAISE EXCEPTION 'duplicate_purchase_canonical_not_paid';
  END IF;
  IF EXISTS (SELECT 1 FROM public.financial_entries fe WHERE fe.purchase_order_id=dup.id
       AND (COALESCE(fe.value_paid,0)>0 OR EXISTS (SELECT 1 FROM public.financial_movements fm WHERE fm.entry_id=fe.id))) THEN
    RAISE EXCEPTION 'duplicate_purchase_has_payment';
  END IF;
  IF dup.status='cancelado' THEN
    IF dr.status='cancelled'
       AND strpos(COALESCE(dr.notes,''),'compra canônica '||canon.id::text)>0
       AND EXISTS(SELECT 1 FROM public.inventory_movements WHERE reference_type='purchase_receipt_reversal' AND reference_id=dr.id)
       AND NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE purchase_order_id=dup.id AND lifecycle_status='active') THEN
      RETURN jsonb_build_object('already_cancelled',true,'purchase_order_id',dup.id,'receipt_id',dr.id,'movement_count',0);
    END IF;
    RAISE EXCEPTION 'duplicate_purchase_cancelled_without_matching_reversal';
  END IF;
  IF dr.status<>'confirmed' OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE purchase_order_id=dup.id AND lifecycle_status='active') THEN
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.cancel_duplicate_received_purchase(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.cancel_duplicate_received_purchase(uuid,uuid,text) TO postgres;
--> statement-breakpoint
COMMENT ON FUNCTION public.cancel_duplicate_received_purchase(uuid,uuid,text) IS
 'Administrative correction of a proven duplicate ordinary-inventory receipt: atomic inverse ledger, receipt cancellation and existing canonical purchase/obligation cancellation. No payment or human identity simulation.';
