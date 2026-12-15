\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE TABLE public.purchase_orders(id uuid PRIMARY KEY,supplier_contact_id uuid,status text,ordered_at timestamptz,freight_amount numeric,updated_at timestamptz DEFAULT now());
CREATE TABLE public.purchase_receipts(id uuid PRIMARY KEY,purchase_order_id uuid,status text,storage_location_id uuid,received_at timestamptz,notes text);
CREATE TABLE public.purchase_order_items(id uuid PRIMARY KEY,purchase_order_id uuid,product_id uuid,variant_id uuid,purchase_presentation_id uuid,ordered_purchase_qty numeric,conversion_factor numeric,purchase_unit_label text,stock_unit_label text,unit_price numeric);
CREATE TABLE public.purchase_receipt_items(id uuid PRIMARY KEY,purchase_receipt_id uuid,purchase_order_item_id uuid,received_purchase_qty numeric,operational_received_qty numeric);
CREATE TABLE public.storage_locations(id uuid PRIMARY KEY,name text,is_active boolean);
CREATE TABLE public.inventory(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,variant_id uuid,location text,location_id uuid,quantity numeric,updated_at timestamptz DEFAULT now());
CREATE TABLE public.inventory_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,variant_id uuid,movement_type text,quantity numeric,previous_balance numeric,new_balance numeric,location text,reference_type text,reference_id uuid,event_key text UNIQUE,notes text,created_by text);
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY,purchase_order_id uuid,purchase_installment_number int DEFAULT 1,type text DEFAULT 'pagar',value numeric,value_paid numeric,lifecycle_status text DEFAULT 'active',due_date date,cancelled_at timestamptz,cancelled_reason text,updated_at timestamptz DEFAULT now());
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),entry_id uuid);
CREATE TABLE public.chocolate_sealed_events(reference_id uuid);
CREATE TABLE public.glucodry_sealed_events(reference_id uuid);
CREATE TABLE public.maltodextrina_sealed_events(reference_id uuid);
CREATE TABLE public.trufa_pack_sealed_events(reference_id uuid);
CREATE TABLE public.amendoim_sealed_events(reference_id uuid);
CREATE TABLE public.p2_four_sealed_events(reference_id uuid);
-- Production predecessor contracts, captured for the isolated fixture.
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
    WHERE fe.purchase_order_id = p_purchase_order_id
      AND (
        coalesce(fe.value_paid,0) > 0
        OR EXISTS (
          SELECT 1 FROM public.financial_movements fm
          WHERE fm.entry_id = fe.id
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
  WHERE purchase_order_id = p_purchase_order_id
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
CREATE OR REPLACE FUNCTION public.guard_purchase_financial_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cancel_authorized boolean;
  v_regularization_authorized boolean;
BEGIN
  IF OLD.purchase_order_id IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Obrigação financeira vinculada a compra não pode ser excluída; o histórico deve ser preservado.';
  END IF;

  v_regularization_authorized :=
    COALESCE(current_setting('app.purchase_regularization_authorized', true), '') = '1';

  -- Vínculos estruturais permanecem imutáveis mesmo durante regularização.
  IF NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
     OR NEW.purchase_installment_number IS DISTINCT FROM OLD.purchase_installment_number
     OR NEW.type IS DISTINCT FROM OLD.type THEN
    RAISE EXCEPTION 'Vínculo estrutural da obrigação da compra não pode ser alterado.';
  END IF;

  IF (
    NEW.value IS DISTINCT FROM OLD.value
    OR NEW.due_date IS DISTINCT FROM OLD.due_date
  ) AND NOT v_regularization_authorized THEN
    RAISE EXCEPTION 'Valor e vencimento da obrigação da compra exigem regularização explícita.';
  END IF;

  IF OLD.lifecycle_status = 'active' AND NEW.lifecycle_status = 'cancelled' THEN
    v_cancel_authorized := COALESCE(current_setting('app.purchase_cancel_authorized', true), '') = '1';
    IF NOT v_cancel_authorized THEN
      RAISE EXCEPTION 'Obrigação vinculada a compra só pode ser cancelada pela rotina canônica da compra.';
    END IF;
    IF COALESCE(OLD.value_paid,0) > 0 OR EXISTS (
      SELECT 1
      FROM public.financial_movements
      WHERE entry_id = OLD.id
    ) THEN
      RAISE EXCEPTION 'Obrigação com pagamento registrado não pode ser cancelada automaticamente.';
    END IF;
  END IF;

  IF OLD.lifecycle_status = 'cancelled'
     AND NEW.lifecycle_status <> OLD.lifecycle_status THEN
    RAISE EXCEPTION 'Obrigação cancelada não pode ser reativada sem regularização explícita.';
  END IF;

  RETURN NEW;
END;
$function$;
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
  ELSIF old.status IN ('recebido','cancelado') THEN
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
CREATE OR REPLACE FUNCTION public.prevent_purchase_order_cancel_after_receipt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status = 'cancelado' AND OLD.status <> 'cancelado' AND EXISTS (
    SELECT 1 FROM public.purchase_receipts
    WHERE purchase_order_id = OLD.id AND status = 'confirmed'
  ) THEN
    RAISE EXCEPTION 'Pedido com recebimento confirmado não pode ser cancelado nesta versão.';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.protect_confirmed_purchase_receipt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF OLD.status = 'confirmed' AND NEW.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Recebimento confirmado não pode ser cancelado nesta versão.';
  END IF;
  IF NEW.status = 'confirmed'
     AND current_setting('app.purchase_receipt_confirmation', true) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Use confirm_purchase_receipt para confirmar o recebimento.';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER receipt_guard BEFORE UPDATE ON public.purchase_receipts FOR EACH ROW EXECUTE FUNCTION public.protect_confirmed_purchase_receipt();
CREATE TRIGGER purchase_cancel_guard BEFORE UPDATE OF status ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.prevent_purchase_order_cancel_after_receipt();
CREATE TRIGGER purchase_status_guard BEFORE UPDATE OF status ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_status_transition();
CREATE TRIGGER obligation_guard BEFORE UPDATE OR DELETE ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_financial_entry();
\ir ../../drizzle/migrations/0037_ops_duplicate_received_purchase_reversal.sql
DO $test$
DECLARE
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); ar uuid:=gen_random_uuid(); br uuid:=gen_random_uuid();
  supp uuid:=gen_random_uuid(); loc uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid();
  va uuid:='00000000-0000-4000-8000-000000000001'; vb uuid:='00000000-0000-4000-8000-000000000002';
  pa uuid:=gen_random_uuid(); pb uuid:=gen_random_uuid(); af uuid:=gen_random_uuid(); bf uuid:=gen_random_uuid();
  ai uuid; bi uuid; ari uuid; bri uuid; v uuid; pres uuid; qty numeric;
  r jsonb; rejected boolean;
BEGIN
  INSERT INTO storage_locations VALUES(loc,'Factory',true);
  INSERT INTO purchase_orders(id,supplier_contact_id,status,ordered_at,freight_amount) VALUES(a,supp,'recebido','2026-01-01',0),(b,supp,'recebido','2026-01-01',0);
  INSERT INTO purchase_receipts VALUES(ar,a,'confirmed',loc,'2026-01-01',NULL),(br,b,'confirmed',loc,'2026-01-01',NULL);
  INSERT INTO financial_entries(id,purchase_order_id,value,value_paid) VALUES(af,a,100,100),(bf,b,100,0);
  INSERT INTO financial_movements(entry_id) VALUES(af);
  FOREACH v IN ARRAY ARRAY[va,vb] LOOP
    IF v=va THEN pres:=pa;qty:=7; ELSE pres:=pb;qty:=2; END IF;
    ai:=gen_random_uuid();bi:=gen_random_uuid();ari:=gen_random_uuid();bri:=gen_random_uuid();
    INSERT INTO purchase_order_items VALUES(ai,a,prod,v,pres,qty,1,'box','box',10),(bi,b,prod,v,pres,qty,1,'box','box',10);
    INSERT INTO purchase_receipt_items VALUES(ari,ar,ai,qty,qty),(bri,br,bi,qty,qty);
    INSERT INTO inventory(product_id,variant_id,location,location_id,quantity) VALUES(prod,v,'Factory',loc,qty*2);
    INSERT INTO inventory_movements(product_id,variant_id,movement_type,quantity,previous_balance,new_balance,location,reference_type,reference_id,event_key)
      VALUES(prod,v,'in',qty,0,qty,'Factory','purchase_receipt',ar,'purchase_receipt:'||ar||':'||ari||':'||loc),
            (prod,v,'in',qty,qty,qty*2,'Factory','purchase_receipt',br,'purchase_receipt:'||br||':'||bri||':'||loc);
  END LOOP;
  IF has_function_privilege('authenticated','public.cancel_duplicate_received_purchase(uuid,uuid,text)','EXECUTE') OR
     has_function_privilege('anon','public.cancel_duplicate_received_purchase(uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'unexpected public grant'; END IF;
  rejected:=false; BEGIN UPDATE purchase_receipts SET status='cancelled' WHERE id=br;
  EXCEPTION WHEN OTHERS THEN rejected:=true; END; IF NOT rejected THEN RAISE EXCEPTION 'direct receipt cancellation allowed'; END IF;
  rejected:=false; BEGIN PERFORM cancel_purchase_with_financial_entries(b,'test');
  EXCEPTION WHEN OTHERS THEN rejected:=true; END; IF NOT rejected THEN RAISE EXCEPTION 'direct purchase cancellation allowed'; END IF;
  UPDATE financial_entries SET value_paid=1 WHERE id=bf;
  rejected:=false; BEGIN PERFORM cancel_duplicate_received_purchase(b,a,'test paid');
  EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM='duplicate_purchase_has_payment'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'paid duplicate not rejected'; END IF;
  UPDATE financial_entries SET value_paid=0 WHERE id=bf;
  UPDATE purchase_order_items SET unit_price=11 WHERE purchase_order_id=b AND variant_id=vb;
  rejected:=false; BEGIN PERFORM cancel_duplicate_received_purchase(b,a,'test mismatch');
  EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM='duplicate_purchase_items_not_equivalent'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'mismatch not rejected'; END IF;
  UPDATE purchase_order_items SET unit_price=10 WHERE purchase_order_id=b AND variant_id=vb;
  UPDATE inventory SET quantity=1 WHERE variant_id=vb;
  rejected:=false; BEGIN PERFORM cancel_duplicate_received_purchase(b,a,'test short');
  EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM='duplicate_purchase_insufficient_stock_for_reversal'; END;
  IF NOT rejected OR (SELECT quantity FROM inventory WHERE variant_id=va)<>14
    OR EXISTS(SELECT 1 FROM inventory_movements WHERE reference_type='purchase_receipt_reversal')
    OR (SELECT status FROM purchase_receipts WHERE id=br)<>'confirmed'
    OR (SELECT lifecycle_status FROM financial_entries WHERE id=bf)<>'active' THEN RAISE EXCEPTION 'partial reversal leaked'; END IF;
  UPDATE inventory SET quantity=4 WHERE variant_id=vb;
  r:=cancel_duplicate_received_purchase(b,a,'confirmed duplicate');
  IF r->>'status'<>'cancelado' OR (r->>'movement_count')::int<>2 OR
    (SELECT quantity FROM inventory WHERE variant_id=va)<>7 OR (SELECT quantity FROM inventory WHERE variant_id=vb)<>2
    OR (SELECT status FROM purchase_orders WHERE id=a)<>'recebido'
    OR (SELECT status FROM purchase_receipts WHERE id=ar)<>'confirmed'
    OR (SELECT status FROM purchase_receipts WHERE id=br)<>'cancelled'
    OR (SELECT lifecycle_status FROM financial_entries WHERE id=bf)<>'cancelled'
    OR (SELECT value_paid FROM financial_entries WHERE id=af)<>100
    OR (SELECT count(*) FROM financial_movements)<>1
    OR (SELECT count(*) FROM inventory_movements WHERE reference_type='purchase_receipt' AND reference_id=br)<>2
    OR (SELECT count(*) FROM inventory_movements WHERE reference_type='purchase_receipt_reversal' AND reference_id=br)<>2 THEN
    RAISE EXCEPTION 'success invariants failed: %',r;
  END IF;
  r:=cancel_duplicate_received_purchase(b,a,'confirmed duplicate');
  IF (r->>'already_cancelled')::boolean IS DISTINCT FROM true
     OR (SELECT count(*) FROM inventory_movements WHERE reference_type='purchase_receipt_reversal')<>2 THEN RAISE EXCEPTION 'not idempotent'; END IF;
  RAISE NOTICE 'PASS: atomic reversal, payment guard, identity guard, insufficient-stock rollback, idempotency, grants.';
END $test$;
ROLLBACK;
