-- Disposable PostgreSQL fixture, reproducing the current receipt writer and its contracts.
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
CREATE SCHEMA ope_economic_private;
CREATE TABLE public.products(id uuid PRIMARY KEY,variation_mode text);
CREATE TABLE public.product_variants(id uuid PRIMARY KEY,product_id uuid NOT NULL);
CREATE TABLE public.purchase_presentations(id uuid PRIMARY KEY,product_id uuid,variant_id uuid,is_active boolean,conversion_factor numeric,purchase_unit_label text);
CREATE TABLE public.purchase_orders(id uuid PRIMARY KEY,status text);
CREATE TABLE public.purchase_order_items(id uuid PRIMARY KEY,purchase_order_id uuid,product_id uuid,variant_id uuid,purchase_presentation_id uuid,purchase_unit_label text,presentation_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,planning_source text,ordered_purchase_qty numeric DEFAULT 1);
CREATE TABLE public.storage_locations(id uuid PRIMARY KEY,name text,is_active boolean);
CREATE TABLE public.purchase_receipts(id uuid PRIMARY KEY,purchase_order_id uuid,status text,storage_location_id uuid,received_at timestamptz,confirmed_at timestamptz,confirmed_by uuid,updated_at timestamptz);
CREATE TABLE public.purchase_receipt_items(id uuid PRIMARY KEY,purchase_receipt_id uuid,purchase_order_item_id uuid,operational_received_qty numeric NOT NULL CONSTRAINT purchase_receipt_items_operational_received_qty_check CHECK(operational_received_qty>0),received_purchase_qty numeric NOT NULL CHECK(received_purchase_qty>0));
CREATE TABLE public.inventory(product_id uuid,variant_id uuid,location text,location_id uuid,quantity numeric,updated_at timestamptz,UNIQUE NULLS NOT DISTINCT(product_id,variant_id,location));
CREATE TABLE public.inventory_movements(product_id uuid,variant_id uuid,movement_type text,quantity numeric,previous_balance numeric,new_balance numeric,location text,reference_type text,reference_id uuid,event_key text UNIQUE,notes text);
CREATE TABLE public.glucodry_sealed_events(event_key text UNIQUE);
CREATE TABLE public.maltodextrina_sealed_events(event_key text UNIQUE);
CREATE TABLE public.chocolate_sealed_events(event_key text UNIQUE);
CREATE TABLE public.trufa_pack_sealed_events(event_key text UNIQUE);
CREATE TABLE public.amendoim_sealed_events(event_key text UNIQUE);
CREATE TABLE public.p2_four_sealed_events(event_key text UNIQUE);
CREATE FUNCTION public.glucodry_move_sealed_internal(uuid,integer,text,uuid,text,text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.glucodry_sealed_events VALUES($5) $$;
CREATE FUNCTION public.recalculate_purchase_order_receiving_status(po uuid) RETURNS text LANGUAGE plpgsql AS $$
BEGIN UPDATE purchase_orders SET status = 'recebido' WHERE id=po; RETURN 'recebido'; END $$;
CREATE FUNCTION ope_economic_private.capture_b9_capital() RETURNS bigint LANGUAGE sql AS $$
 SELECT count(*) FROM public.purchase_order_items i WHERE coalesce(i.presentation_snapshot->>'is_approximate','false')<>'true'
$$;
CREATE OR REPLACE FUNCTION public.assert_purchase_receipt_item_contract()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_receipt_order_id uuid;
  v_receipt_status text;
  v_item_order_id uuid;
  v_receipt_id uuid;
BEGIN
  v_receipt_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.purchase_receipt_id ELSE NEW.purchase_receipt_id END;

  SELECT purchase_order_id, status
  INTO v_receipt_order_id, v_receipt_status
  FROM public.purchase_receipts
  WHERE id = v_receipt_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recebimento não encontrado.';
  END IF;
  IF v_receipt_status <> 'draft' THEN
    RAISE EXCEPTION 'Itens só podem ser alterados em recebimento rascunho.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  SELECT purchase_order_id INTO v_item_order_id
  FROM public.purchase_order_items
  WHERE id = NEW.purchase_order_item_id;

  IF NOT FOUND OR v_item_order_id IS DISTINCT FROM v_receipt_order_id THEN
    RAISE EXCEPTION 'Item de recebimento não pertence ao pedido de compra.';
  END IF;

  RETURN NEW;
END;
$function$;
CREATE TRIGGER purchase_receipt_items_contract BEFORE INSERT OR UPDATE OR DELETE ON public.purchase_receipt_items FOR EACH ROW EXECUTE FUNCTION public.assert_purchase_receipt_item_contract();
CREATE OR REPLACE FUNCTION public.confirm_purchase_receipt_unguarded_01b(p_receipt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_receipt public.purchase_receipts%ROWTYPE;
  v_order public.purchase_orders%ROWTYPE;
  v_location_name text;
  v_item record;
  v_previous_balance numeric;
  v_new_balance numeric;
  v_event_key text;
  v_status text;
  v_movement_count integer := 0;
BEGIN
  SELECT * INTO v_receipt FROM public.purchase_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recebimento não encontrado.'; END IF;
  IF v_receipt.status = 'confirmed' THEN
    RETURN jsonb_build_object('receipt_id', v_receipt.id, 'already_confirmed', true, 'movement_count', 0);
  END IF;
  IF v_receipt.status = 'cancelled' THEN RAISE EXCEPTION 'Recebimento cancelado não pode ser confirmado.'; END IF;

  SELECT * INTO v_order FROM public.purchase_orders WHERE id = v_receipt.purchase_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido de compra não encontrado.'; END IF;
  IF v_order.status = 'cancelado' THEN RAISE EXCEPTION 'Pedido de compra cancelado não pode receber material.'; END IF;
  IF v_order.status NOT IN ('confirmado', 'em_transito', 'parcialmente_recebido') THEN
    RAISE EXCEPTION 'Pedido de compra precisa estar confirmado ou em trânsito para receber material.';
  END IF;

  SELECT name INTO v_location_name FROM public.storage_locations WHERE id = v_receipt.storage_location_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Local de estoque inválido ou inativo para o recebimento.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.purchase_receipt_items WHERE purchase_receipt_id = v_receipt.id) THEN
    RAISE EXCEPTION 'Recebimento precisa ter ao menos um item.';
  END IF;

  FOR v_item IN
    SELECT purchase_item.id AS purchase_order_item_id, purchase_item.product_id,
      purchase_item.variant_id, receipt_item.id AS purchase_receipt_item_id,
      receipt_item.operational_received_qty
    FROM public.purchase_receipt_items receipt_item
    JOIN public.purchase_order_items purchase_item ON purchase_item.id = receipt_item.purchase_order_item_id
    WHERE receipt_item.purchase_receipt_id = v_receipt.id
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.products product
      WHERE product.id = v_item.product_id
        AND ((COALESCE(product.variation_mode, 'sem_variacao') = 'sem_variacao' AND v_item.variant_id IS NULL)
          OR (product.variation_mode = 'variacoes_fisicas' AND EXISTS (
            SELECT 1 FROM public.product_variants variant WHERE variant.id = v_item.variant_id AND variant.product_id = product.id
          )))
    ) THEN
      RAISE EXCEPTION 'Identidade física inválida no item de recebimento %.', v_item.purchase_order_item_id;
    END IF;
    v_event_key := 'purchase_receipt:' || v_receipt.id::text || ':' || v_item.purchase_receipt_item_id::text || ':' || v_receipt.storage_location_id::text;
    IF EXISTS (SELECT 1 FROM public.inventory_movements WHERE event_key = v_event_key)
      OR EXISTS (SELECT 1 FROM public.glucodry_sealed_events WHERE event_key=v_event_key)
      OR EXISTS (SELECT 1 FROM public.maltodextrina_sealed_events WHERE event_key=v_event_key)
      OR EXISTS (SELECT 1 FROM public.chocolate_sealed_events WHERE event_key=v_event_key)
      OR EXISTS (SELECT 1 FROM public.trufa_pack_sealed_events WHERE event_key=v_event_key)
      OR EXISTS (SELECT 1 FROM public.amendoim_sealed_events WHERE event_key=v_event_key)
      OR EXISTS (SELECT 1 FROM public.p2_four_sealed_events WHERE event_key=v_event_key||':target') THEN
      RAISE EXCEPTION 'Recebimento possui evento físico já registrado e precisa de reconciliação.';
    END IF;
  END LOOP;

  FOR v_item IN
    SELECT receipt_item.id AS purchase_receipt_item_id, purchase_item.product_id, purchase_item.variant_id,
      purchase_item.purchase_presentation_id,
      receipt_item.operational_received_qty, purchase_item.purchase_unit_label, receipt_item.received_purchase_qty
    FROM public.purchase_receipt_items receipt_item
    JOIN public.purchase_order_items purchase_item ON purchase_item.id = receipt_item.purchase_order_item_id
    WHERE receipt_item.purchase_receipt_id = v_receipt.id
    ORDER BY receipt_item.id
  LOOP
    IF v_item.product_id='af7fe3c4-863c-4d1f-9fcd-b4ecb92e5322'::uuid AND EXISTS (
      SELECT 1 FROM public.purchase_presentations pp WHERE pp.id=v_item.purchase_presentation_id
      AND pp.product_id='af7fe3c4-863c-4d1f-9fcd-b4ecb92e5322'::uuid AND pp.variant_id=v_item.variant_id
      AND pp.is_active AND pp.conversion_factor=100 AND pp.purchase_unit_label='pacote') THEN
      IF v_item.received_purchase_qty IS NULL OR v_item.received_purchase_qty<1
        OR v_item.received_purchase_qty<>trunc(v_item.received_purchase_qty)
        OR v_item.operational_received_qty<>v_item.received_purchase_qty*100
      THEN RAISE EXCEPTION 'et1_receipt_requires_whole_p100'; END IF;
      v_event_key:='purchase_receipt:'||v_receipt.id::text||':'||v_item.purchase_receipt_item_id::text||':'||v_receipt.storage_location_id::text;
      PERFORM public.trufa_pack_move_internal(v_item.variant_id,v_receipt.storage_location_id,
      v_item.received_purchase_qty::integer,'receipt',v_event_key,v_receipt.id);
      v_movement_count:=v_movement_count+1;
    ELSIF v_item.product_id='92088a70-8cc0-40ef-a39d-564603df6866'::uuid AND v_item.purchase_presentation_id='820dead8-61a6-4b54-8b5a-8c6d15b5303e'::uuid THEN
      IF v_item.received_purchase_qty<>trunc(v_item.received_purchase_qty) OR
        v_item.operational_received_qty<>v_item.received_purchase_qty*25000 THEN
        RAISE EXCEPTION 'glucodry_gd2_receipt_requires_whole_sealed_sacks';
      END IF;
      v_event_key := 'purchase_receipt:'||v_receipt.id::text||':'||v_item.purchase_receipt_item_id::text||':'||v_receipt.storage_location_id::text;
      PERFORM public.glucodry_move_sealed_internal(v_receipt.storage_location_id,v_item.received_purchase_qty::integer,
        'purchase_receipt',v_receipt.id,v_event_key,'Recebimento físico de saco original lacrado de Glucodry 25kg');
      v_movement_count:=v_movement_count+1;
    ELSIF v_item.product_id='78fd74e2-1dc8-4c10-94a3-e661de6f8ba8'::uuid AND v_item.purchase_presentation_id='070f55a1-dbb5-431c-8bf4-90c76191b24c'::uuid THEN
      IF v_item.variant_id IS NOT NULL OR v_item.received_purchase_qty<>trunc(v_item.received_purchase_qty)
        OR v_item.operational_received_qty<>v_item.received_purchase_qty*25000
      THEN RAISE EXCEPTION 'malto_receipt_requires_whole_original_25kg_sacks'; END IF;
      v_event_key:='purchase_receipt:'||v_receipt.id::text||':'||v_item.purchase_receipt_item_id::text||':'||v_receipt.storage_location_id::text;
      PERFORM public.maltodextrina_move_sealed_internal(v_receipt.storage_location_id,v_item.received_purchase_qty::integer,
        'purchase_receipt',v_receipt.id,v_event_key,'Recebimento original Maltodextrina 25kg');
      v_movement_count:=v_movement_count+1;
    ELSIF v_item.product_id='c70dd4b4-bc59-4d88-81ef-1a8c47315560'::uuid AND (
      (v_item.variant_id='f6588f52-6e28-4ce9-b492-a95c847d5c0c'::uuid AND v_item.purchase_presentation_id='91a58818-2010-4c6a-93bd-28b1f8f9e5af'::uuid)
      OR (v_item.variant_id='1a3d59a6-4712-4afd-811a-5a72aad76fa9'::uuid AND v_item.purchase_presentation_id='45ead74d-592e-4019-8d10-adc2d93242cc'::uuid)
    ) THEN
      IF v_item.received_purchase_qty<>trunc(v_item.received_purchase_qty)
        OR v_item.received_purchase_qty<1
        OR v_item.operational_received_qty<>v_item.received_purchase_qty*20000 THEN
        RAISE EXCEPTION 'cb3_receipt_requires_whole_original_20kg_sacks';
      END IF;
      v_event_key:='purchase_receipt:'||v_receipt.id::text||':'||v_item.purchase_receipt_item_id::text||':'||v_receipt.storage_location_id::text;
      PERFORM public.chocolate_move_sealed_internal(v_item.variant_id,v_receipt.storage_location_id,
        v_item.received_purchase_qty::integer,'purchase_receipt',v_receipt.id,v_event_key,
        'Recebimento físico de embalagens originais fechadas de Chocolate Base 20kg');
      v_movement_count:=v_movement_count+1;
    ELSIF v_item.product_id='c177f332-a1c7-4276-9cef-7b81af920174'::uuid AND v_item.purchase_presentation_id='bf9ee4e9-d4c4-4f99-81a2-cf25c8df3fef'::uuid THEN
      IF v_item.variant_id IS NOT NULL OR v_item.received_purchase_qty IS NULL
        OR v_item.received_purchase_qty<>trunc(v_item.received_purchase_qty)
        OR v_item.received_purchase_qty<1
        OR v_item.operational_received_qty<>v_item.received_purchase_qty*24000 THEN
        RAISE EXCEPTION 'am3_receipt_requires_whole_original_24kg_sacks';
      END IF;
      v_event_key:='purchase_receipt:'||v_receipt.id::text||':'||
        v_item.purchase_receipt_item_id::text||':'||v_receipt.storage_location_id::text;
      PERFORM public.amendoim_move_sealed_internal(v_receipt.storage_location_id,
        v_item.received_purchase_qty::integer,'purchase_receipt',v_receipt.id,
        v_event_key,'Recebimento físico de saco original lacrado de Amendoim 24kg');
      v_movement_count:=v_movement_count+1;
    ELSIF v_item.product_id IN (
      '0d1fb8c8-4938-4bbf-b8f0-b0a525c78d9b'::uuid,
      '6f43ad65-74d5-4db9-b931-1ecd6d124987'::uuid,
      'ef118d1c-e7c7-45e3-b796-3a9908840f3c'::uuid,
      'd913f0f2-4893-4985-9976-fcd9119a57b1'::uuid) THEN
      PERFORM public.p2_four_receipt_adapter_candidate(
        v_item.product_id,v_item.variant_id,v_item.purchase_presentation_id,
        v_item.received_purchase_qty,v_item.operational_received_qty,
        v_receipt.storage_location_id,v_receipt.id,v_item.purchase_receipt_item_id);
      v_movement_count:=v_movement_count+1;
    ELSE
    INSERT INTO public.inventory (product_id, variant_id, location, location_id, quantity, updated_at)
    VALUES (v_item.product_id, v_item.variant_id, v_location_name, v_receipt.storage_location_id, v_item.operational_received_qty, now())
    ON CONFLICT (product_id, variant_id, location) DO UPDATE SET
      quantity = public.inventory.quantity + EXCLUDED.quantity,
      location_id = EXCLUDED.location_id,
      updated_at = now()
    RETURNING quantity - v_item.operational_received_qty, quantity INTO v_previous_balance, v_new_balance;

    v_event_key := 'purchase_receipt:' || v_receipt.id::text || ':' || v_item.purchase_receipt_item_id::text || ':' || v_receipt.storage_location_id::text;
    INSERT INTO public.inventory_movements (
      product_id, variant_id, movement_type, quantity, previous_balance, new_balance,
      location, reference_type, reference_id, event_key, notes
    ) VALUES (
      v_item.product_id, v_item.variant_id, 'in', v_item.operational_received_qty,
      v_previous_balance, v_new_balance, v_location_name, 'purchase_receipt', v_receipt.id, v_event_key,
      'Entrada por recebimento de compra: ' || v_item.received_purchase_qty || ' ' || v_item.purchase_unit_label
    );
    v_movement_count := v_movement_count + 1;
    END IF;
  END LOOP;

  PERFORM set_config('app.purchase_receipt_confirmation', 'true', true);
  UPDATE public.purchase_receipts SET status = 'confirmed', received_at = COALESCE(received_at, now()),
    confirmed_at = now(), confirmed_by = COALESCE(confirmed_by, auth.uid()), updated_at = now()
  WHERE id = v_receipt.id;
  v_status := public.recalculate_purchase_order_receiving_status(v_order.id);
  RETURN jsonb_build_object('receipt_id', v_receipt.id, 'purchase_order_id', v_order.id,
    'already_confirmed', false, 'movement_count', v_movement_count, 'purchase_order_status', v_status);
END;
$function$;
REVOKE ALL ON FUNCTION public.confirm_purchase_receipt_unguarded_01b(uuid) FROM PUBLIC,anon,authenticated;
-- Historical expense marker and prior one-unit movement intentionally preserved.
INSERT INTO public.products VALUES ('11111111-1111-4111-8111-111111111111','sem_variacao'),('22222222-2222-4222-8222-222222222222','sem_variacao'),('92088a70-8cc0-40ef-a39d-564603df6866','sem_variacao');
INSERT INTO public.storage_locations VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Fábrica',true);
INSERT INTO public.purchase_presentations VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111',NULL,true,1,'lote');
INSERT INTO public.purchase_orders VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','recebido');
INSERT INTO public.purchase_order_items(id,purchase_order_id,product_id,purchase_presentation_id,purchase_unit_label,presentation_snapshot) VALUES ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','cccccccc-cccc-4ccc-8ccc-cccccccccccc','11111111-1111-4111-8111-111111111111','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','lote','{"expense_only":true,"is_approximate":false}');
INSERT INTO public.inventory VALUES ('11111111-1111-4111-8111-111111111111',NULL,'Fábrica','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1,now());
