
-- Extend the existing E08 disposable schema. Replace its stock stub with checked, exact production function definitions.
CREATE ROLE service_role;
ALTER TABLE public.orders ADD COLUMN updated_at timestamptz DEFAULT now();
ALTER TABLE public.order_separation ADD COLUMN updated_at timestamptz DEFAULT now();
ALTER TABLE public.products ADD COLUMN name text DEFAULT 'Fixture';
ALTER TABLE public.product_variants ADD COLUMN variant_name text;
ALTER TABLE public.order_items ADD COLUMN commercial_quantity numeric;
ALTER TABLE public.commercial_presentations ADD COLUMN product_id uuid, ADD COLUMN variant_id uuid, ADD COLUMN is_active boolean DEFAULT true;
ALTER TABLE public.inventory ADD COLUMN location text DEFAULT 'Fábrica', ADD COLUMN location_id uuid, ADD COLUMN updated_at timestamptz DEFAULT now();
CREATE UNIQUE INDEX fixture_inv_unique ON public.inventory(product_id,variant_id,location) NULLS NOT DISTINCT;
ALTER TABLE public.inventory_movements ADD COLUMN previous_balance numeric, ADD COLUMN new_balance numeric, ADD COLUMN location text, ADD COLUMN notes text, ADD COLUMN created_by text;
CREATE UNIQUE INDEX fixture_move_unique ON public.inventory_movements(event_key);
CREATE TABLE public.storage_locations(id uuid PRIMARY KEY,name text,is_active boolean);
CREATE TABLE public.glucodry_sealed_stock(storage_location_id uuid PRIMARY KEY,sacks int,updated_at timestamptz DEFAULT now());
ALTER TABLE public.glucodry_sealed_events ADD COLUMN event_key text UNIQUE, ADD COLUMN storage_location_id uuid, ADD COLUMN movement_type text, ADD COLUMN sacks int, ADD COLUMN previous_balance int, ADD COLUMN new_balance int, ADD COLUMN notes text, ADD COLUMN created_at timestamptz DEFAULT now(), ADD COLUMN created_by uuid;
CREATE TABLE public.maltodextrina_sealed_stock(storage_location_id uuid,sacks int);
CREATE TABLE public.chocolate_sealed_stock(storage_location_id uuid,variant_id uuid,sacks int);
CREATE TABLE public.amendoim_sealed_stock(storage_location_id uuid,sacks int);
CREATE TABLE public.trufa_pack_sealed_stock(storage_location_id uuid,variant_id uuid,packs int);
ALTER TABLE public.operational_incidents ADD COLUMN area text, ADD COLUMN incident_type text, ADD COLUMN status text, ADD COLUMN severity text, ADD COLUMN title text, ADD COLUMN description text, ADD COLUMN product_id uuid, ADD COLUMN variant_id uuid, ADD COLUMN expected_quantity numeric, ADD COLUMN applied_quantity numeric, ADD COLUMN pending_quantity numeric, ADD COLUMN unit text, ADD COLUMN event_key text UNIQUE, ADD COLUMN metadata jsonb, ADD COLUMN updated_at timestamptz;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT role FROM public.app_users WHERE auth_user_id=auth.uid() $$;
INSERT INTO public.storage_locations VALUES('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','Fábrica',true);
INSERT INTO public.glucodry_sealed_stock(storage_location_id,sacks) VALUES('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',2);
INSERT INTO public.products(id,is_active,deleted_at,variation_mode,unit,name) VALUES('92088a70-8cc0-40ef-a39d-564603df6866',true,null,'sem_variacao','g','Glucodry');
INSERT INTO public.commercial_presentations(id,composition_mode,conversion_factor,commercial_unit_label,product_id,is_active) VALUES('8dd3b126-36bd-4bb2-a695-bdbfefdc8507','single',25000,'saco','92088a70-8cc0-40ef-a39d-564603df6866',true);
INSERT INTO public.inventory(product_id,variant_id,quantity,location,location_id) VALUES('92088a70-8cc0-40ef-a39d-564603df6866',NULL,0,'Fábrica','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
INSERT INTO public.marketplace_product_mappings VALUES('ffffffff-ffff-4fff-8fff-ffffffffffff','shopee','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','555','666','92088a70-8cc0-40ef-a39d-564603df6866',NULL,1000);
INSERT INTO public.marketplace_product_mapping_items(mapping_id,position,product_id,variant_id,physical_multiplier) VALUES('ffffffff-ffff-4fff-8fff-ffffffffffff',0,'92088a70-8cc0-40ef-a39d-564603df6866',NULL,1000);
CREATE FUNCTION public.fixture_gd_order(n int,kg int,mode text DEFAULT 'shopee',is_original boolean DEFAULT false,recent boolean DEFAULT false) RETURNS uuid LANGUAGE plpgsql AS $f$
DECLARE oid uuid:=('90000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid; ct timestamptz:=CASE WHEN recent THEN now()-interval '10 minutes' ELSE now()-interval '2 days' END; sn text:='GD'||n;
BEGIN
 INSERT INTO public.orders(id,channel,channel_account_id,order_number,internal_order_number,status,operational_status,created_at) VALUES(oid,mode,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sn,'PED-'||lpad(n::text,5,'0'),'pendente','preparing',ct);
 INSERT INTO public.order_separation(order_id,separation_status,first_printed_at,print_count) VALUES(oid,'preparing',ct+interval '1 minute',1);
 INSERT INTO public.order_items(order_id,product_id,quantity,notes,physical_unit_label,commercial_presentation_id,commercial_quantity) VALUES(oid,'92088a70-8cc0-40ef-a39d-564603df6866',CASE WHEN is_original THEN 1 ELSE kg*1000 END,'Shopee Open Platform | item_id=555 | model_id=666 | mapping_id=ffffffff-ffff-4fff-8fff-ffffffffffff | composition_position=0 | commercial_quantity='||kg||' | physical_multiplier=1000',CASE WHEN is_original THEN NULL ELSE 'g' END,CASE WHEN is_original THEN '8dd3b126-36bd-4bb2-a695-bdbfefdc8507'::uuid ELSE NULL END,CASE WHEN is_original THEN 1 ELSE kg END);
 IF mode='shopee' THEN
 INSERT INTO public.marketplace_raw_snapshots(source,environment,external_entity_type,external_entity_id,endpoint,channel_account_id,observed_at,payload) VALUES('shopee_open_platform','live','order',sn,'/api/v2/order/get_order_detail','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now()-interval '1 minute',jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object('order_sn',sn,'order_status','SHIPPED','create_time',extract(epoch from ct)::bigint,'item_list',jsonb_build_array(jsonb_build_object('item_id',555,'model_id',666,'model_quantity_purchased',kg)))))));
 END IF; RETURN oid;
END $f$;

CREATE OR REPLACE FUNCTION public.glucodry_move_sealed_internal(p_location_id uuid, p_delta integer, p_reference_type text, p_reference_id uuid, p_event_key text, p_notes text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_old integer; v_new integer;
BEGIN
  IF p_delta IS NULL OR p_delta=0 OR abs(p_delta)>10000 THEN RAISE EXCEPTION 'invalid_glucodry_sack_delta'; END IF;
  IF nullif(btrim(p_event_key),'') IS NULL THEN RAISE EXCEPTION 'event_key_required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.storage_locations WHERE id=p_location_id AND is_active) THEN RAISE EXCEPTION 'invalid_location'; END IF;
  IF EXISTS(SELECT 1 FROM public.glucodry_sealed_events WHERE event_key=p_event_key) THEN RAISE EXCEPTION 'duplicate_glucodry_sealed_event'; END IF;
  INSERT INTO public.glucodry_sealed_stock(storage_location_id,sacks) VALUES (p_location_id,0)
    ON CONFLICT(storage_location_id) DO NOTHING;
  SELECT sacks INTO v_old FROM public.glucodry_sealed_stock WHERE storage_location_id=p_location_id FOR UPDATE;
  v_new:=v_old+p_delta;
  IF v_new<0 THEN RAISE EXCEPTION 'glucodry_insufficient_sealed_sacks: required %, available %',-p_delta,v_old; END IF;
  UPDATE public.glucodry_sealed_stock SET sacks=v_new,updated_at=now() WHERE storage_location_id=p_location_id;
  INSERT INTO public.glucodry_sealed_events(
    event_key,storage_location_id,movement_type,sacks,previous_balance,new_balance,
    reference_type,reference_id,notes,created_by
  ) VALUES(p_event_key,p_location_id,CASE WHEN p_delta>0 THEN 'in' ELSE 'out' END,
    abs(p_delta),v_old,v_new,p_reference_type,p_reference_id,p_notes,auth.uid());
END;$function$;

CREATE OR REPLACE FUNCTION public.glucodry_convert_physical_stock(p_direction text, p_sacks integer, p_location_id uuid, p_event_key text, p_confirmed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_grams numeric; v_old numeric; v_new numeric; v_location text; v_event uuid:=gen_random_uuid();
BEGIN
 IF (SELECT auth.uid()) IS NULL OR COALESCE(public.current_app_user_role(),'') NOT IN ('Administrador','LIDER PRODUÇÃO')
 THEN RAISE EXCEPTION 'inventory_manager_required'; END IF;
 IF p_direction NOT IN ('open','reclassify') OR p_sacks IS NULL OR p_sacks<1 OR p_sacks>1000 OR p_confirmed IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'invalid_glucodry_physical_conversion'; END IF;
 IF p_event_key IS NULL OR p_event_key !~ '^glucodry:[0-9a-f-]{36}$'
 THEN RAISE EXCEPTION 'invalid_glucodry_event_key'; END IF;
 SELECT name INTO v_location FROM public.storage_locations WHERE id=p_location_id AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'invalid_location'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('glucodry:conversion:'||p_location_id::text,0));
 IF EXISTS (SELECT 1 FROM public.glucodry_sealed_events WHERE event_key=p_event_key||':sacks')
 THEN RETURN jsonb_build_object('success',true,'already_processed',true); END IF;
 v_grams:=25000*p_sacks;
 INSERT INTO public.inventory(product_id,variant_id,location,location_id,quantity,updated_at)
 VALUES ('92088a70-8cc0-40ef-a39d-564603df6866'::uuid,NULL,v_location,p_location_id,0,now())
 ON CONFLICT(product_id,variant_id,location) DO NOTHING;
 SELECT quantity INTO v_old FROM public.inventory WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866'::uuid
 AND variant_id IS NULL AND location=v_location FOR UPDATE;
 IF v_old IS NULL THEN RAISE EXCEPTION 'glucodry_gram_inventory_missing'; END IF;
 IF p_direction='reclassify' THEN
   IF v_old<v_grams THEN RAISE EXCEPTION 'glucodry_legacy_grams_insufficient: required %, available %',v_grams,v_old; END IF;
   PERFORM public.glucodry_move_sealed_internal(p_location_id,p_sacks,'glucodry_conversion',v_event,p_event_key||':sacks','Conferência física de saco(s) lacrados no saldo histórico');
   v_new:=v_old-v_grams;
 ELSE
   PERFORM public.glucodry_move_sealed_internal(p_location_id,-p_sacks,'glucodry_conversion',v_event,p_event_key||':sacks','Abertura física de saco(s) lacrados');
   v_new:=v_old+v_grams;
 END IF;
 UPDATE public.inventory SET quantity=v_new,updated_at=now() WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866'::uuid AND variant_id IS NULL AND location=v_location;
 INSERT INTO public.inventory_movements(product_id,variant_id,movement_type,quantity,previous_balance,new_balance,location,reference_type,reference_id,event_key,notes,created_by)
 VALUES('92088a70-8cc0-40ef-a39d-564603df6866'::uuid,NULL,CASE WHEN p_direction='open' THEN 'in' ELSE 'out' END,
 v_grams,v_old,v_new,v_location,'glucodry_physical_conversion',v_event,p_event_key||':grams',
 CASE WHEN p_direction='open' THEN 'Saco(s) abertos fisicamente: entrada de 25.000g por saco' ELSE 'Reclassificação de saco(s) realmente lacrados: saída do saldo histórico em gramas' END,auth.uid()::text);
 RETURN jsonb_build_object('success',true,'already_processed',false,'direction',p_direction,'sacks',p_sacks,
 'grams',v_grams,'open_grams_balance',v_new,'event_key',p_event_key);
END;$function$;

CREATE OR REPLACE FUNCTION public.apply_order_stock_event(p_order_id uuid, p_event text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_item record; v_inventory record; v_remaining numeric; v_take numeric; v_applied numeric;
  v_key text; v_movement_count integer:=0; v_shortages jsonb:='[]'::jsonb; v_incident_key text;
BEGIN
  IF p_event NOT IN ('confirmed','cancelled','shipped','external_shipped') THEN
    RAISE EXCEPTION 'Evento de estoque de pedido inválido: %',p_event;
  END IF;
  PERFORM 1 FROM public.orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado'; END IF;
  IF p_event IN ('confirmed','cancelled') THEN
    RETURN jsonb_build_object('event',p_event,'applied',false,'already_applied',false,'movement_count',0,'adjustment_required',false);
  END IF;
  -- P2 original packages: ONLY the canonical physical-separation finalizer
  -- may authorize shipped. External_shipped needs its own audited, physical
  -- evidence path and is intentionally fail-closed until that path is verified.
  IF EXISTS (
    SELECT 1 FROM public.order_items
    WHERE order_id=p_order_id AND product_id IN (
      '0d1fb8c8-4938-4bbf-b8f0-b0a525c78d9b'::uuid,
      '6f43ad65-74d5-4db9-b931-1ecd6d124987'::uuid,
      'ef118d1c-e7c7-45e3-b796-3a9908840f3c'::uuid,
      'd913f0f2-4893-4985-9976-fcd9119a57b1'::uuid)
  ) THEN
    IF p_event='external_shipped' THEN
      RAISE EXCEPTION 'p2_external_shipped_requires_verified_physical_event';
    END IF;
    IF p_event='shipped' AND (
      current_setting('app.p2_four_separation_order_id',true) IS DISTINCT FROM p_order_id::text
      OR NOT EXISTS (
        SELECT 1 FROM public.order_separation
        WHERE order_id=p_order_id AND separation_status IS DISTINCT FROM 'finalized'
      )
    ) THEN
      RAISE EXCEPTION 'p2_shipped_requires_canonical_separation';
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.order_items WHERE order_id=p_order_id) THEN
    RAISE EXCEPTION 'Pedido sem itens não pode ser finalizado fisicamente';
  END IF;

  IF EXISTS (SELECT 1 FROM public.chocolate_sealed_events WHERE reference_type='order_stock_event' AND reference_id=p_order_id)
  OR EXISTS (SELECT 1 FROM public.glucodry_sealed_events WHERE reference_type='order_stock_event' AND reference_id=p_order_id)
  OR EXISTS (SELECT 1 FROM public.maltodextrina_sealed_events WHERE reference_type='order_stock_event' AND reference_id=p_order_id)
  OR EXISTS (SELECT 1 FROM public.trufa_pack_sealed_events WHERE reference_id=p_order_id AND direction='ship')
  OR EXISTS (SELECT 1 FROM public.amendoim_sealed_events WHERE reference_type='order_stock_event' AND reference_id=p_order_id)
  OR EXISTS (SELECT 1 FROM public.p2_four_sealed_events WHERE reference_type='order_stock_event' AND reference_id=p_order_id)
    THEN RETURN jsonb_build_object('event',p_event,'applied',false,'already_applied',true,'movement_count',0,'adjustment_required',false);
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.inventory_movements WHERE reference_id=p_order_id AND movement_type='out'
      AND (reference_type='order' OR (reference_type='order_stock_event' AND event_key LIKE 'order:'||p_order_id::text||':physical_out:%'))
  ) OR EXISTS (
    SELECT 1 FROM public.operational_incidents WHERE source_type='order_separation' AND source_id=p_order_id
  ) THEN
    RETURN jsonb_build_object(
      'event',p_event,'applied',false,'already_applied',true,'movement_count',0,
      'adjustment_required',EXISTS(SELECT 1 FROM public.operational_incidents WHERE source_type='order_separation' AND source_id=p_order_id AND status IN ('open','in_review'))
    );
  END IF;

  -- GD2 uses sealed-sack stock, never the legacy grams inventory.
  FOR v_item IN
    SELECT oi.id,oi.quantity,oi.commercial_quantity,oi.commercial_presentation_id
    FROM public.order_items oi WHERE oi.order_id=p_order_id AND oi.commercial_presentation_id='8dd3b126-36bd-4bb2-a695-bdbfefdc8507'::uuid
    ORDER BY oi.id
  LOOP
    IF v_item.quantity<>1 OR v_item.commercial_quantity<>1 THEN
      RAISE EXCEPTION 'glucodry_gd2_one_sealed_sack_per_order_line';
    END IF;
    SELECT ss.storage_location_id INTO v_inventory
      FROM public.glucodry_sealed_stock ss
      WHERE ss.sacks>0 ORDER BY ss.storage_location_id LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'glucodry_gd2_no_sealed_sacks_available';
    END IF;
    PERFORM public.glucodry_move_sealed_internal(v_inventory.storage_location_id,-1,
      'order_stock_event',p_order_id,'order:'||p_order_id::text||':sealed_out:'||v_item.id::text,
      'Separação: saída física de 1 saco Glucodry lacrado');
    v_movement_count:=v_movement_count+1;
  END LOOP;

  -- M13: original 25kg sacks never consume loose grams.
  FOR v_item IN
    SELECT oi.id,oi.product_id,oi.variant_id,oi.quantity,oi.commercial_quantity
    FROM public.order_items oi WHERE oi.order_id=p_order_id AND oi.commercial_presentation_id='2bad0e25-0000-4000-8000-000000002500'::uuid
    ORDER BY oi.id
  LOOP
    IF v_item.product_id<>'78fd74e2-1dc8-4c10-94a3-e661de6f8ba8'::uuid OR v_item.variant_id IS NOT NULL
       OR v_item.quantity<>v_item.commercial_quantity
       OR v_item.quantity<>trunc(v_item.quantity) OR v_item.quantity<1
    THEN RAISE EXCEPTION 'malto_original_sack_order_invalid';END IF;
    FOR v_remaining IN 1..v_item.quantity::integer LOOP
      SELECT ss.storage_location_id INTO v_inventory
      FROM public.maltodextrina_sealed_stock ss WHERE ss.sacks>0
      ORDER BY ss.storage_location_id LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'malto_no_sealed_sacks_available'; END IF;
      PERFORM public.maltodextrina_move_sealed_internal(v_inventory.storage_location_id,-1,
        'order_stock_event',p_order_id,
        'order:'||p_order_id::text||':malto_sealed:'||v_item.id::text||':'||v_remaining::text,
        'Saída física de saco original Maltodextrina 25kg');
      v_movement_count:=v_movement_count+1;
    END LOOP;
  END LOOP;

  -- CB3 physically ships ORIGINAL sealed 20kg bags, never draws opened grams.
  FOR v_item IN
    SELECT oi.id,oi.product_id,oi.variant_id,oi.quantity,oi.commercial_quantity,
           oi.commercial_presentation_id
    FROM public.order_items oi
    WHERE oi.order_id=p_order_id AND oi.commercial_presentation_id IN
      ('c8b30000-0000-4000-8000-000000000001'::uuid,'c8b30000-0000-4000-8000-000000000002'::uuid)
    ORDER BY oi.id
  LOOP
    IF v_item.product_id<>'c70dd4b4-bc59-4d88-81ef-1a8c47315560'::uuid
      OR NOT ((v_item.commercial_presentation_id='c8b30000-0000-4000-8000-000000000001'::uuid AND v_item.variant_id='f6588f52-6e28-4ce9-b492-a95c847d5c0c'::uuid)
        OR (v_item.commercial_presentation_id='c8b30000-0000-4000-8000-000000000002'::uuid AND v_item.variant_id='1a3d59a6-4712-4afd-811a-5a72aad76fa9'::uuid))
      OR v_item.quantity<>v_item.commercial_quantity
      OR v_item.quantity<>trunc(v_item.quantity) OR v_item.quantity<1 THEN
      RAISE EXCEPTION 'cb3_order_requires_correct_sealed_cover_and_whole_sacks';
    END IF;
    FOR v_inventory IN
      SELECT ss.storage_location_id,ss.sacks
      FROM public.chocolate_sealed_stock ss
      WHERE ss.variant_id=v_item.variant_id AND ss.sacks>0 ORDER BY ss.storage_location_id FOR UPDATE
    LOOP
      EXIT WHEN v_item.quantity<=0;
      v_take:=least(v_item.quantity,v_inventory.sacks);
      PERFORM public.chocolate_move_sealed_internal(v_item.variant_id,v_inventory.storage_location_id,
        -(v_take::integer),'order_stock_event',p_order_id,
        'order:'||p_order_id::text||':cb3_out:'||v_item.id::text||':'||v_inventory.storage_location_id::text,
        'Expedição física de Chocolate Base CB3 em sacos lacrados');
      v_item.quantity:=v_item.quantity-v_take;
      v_movement_count:=v_movement_count+1;
    END LOOP;
    IF v_item.quantity>0 THEN RAISE EXCEPTION 'cb3_sealed_sacks_insufficient_for_shipment';END IF;
  END LOOP;

  -- AM3: saco ORIGINAL de 24kg sai do E24, nunca do EG em gramas.
  FOR v_item IN
    SELECT oi.id,oi.product_id,oi.variant_id,oi.quantity,oi.commercial_quantity,
           oi.commercial_presentation_id
    FROM public.order_items oi
    WHERE oi.order_id=p_order_id AND oi.commercial_presentation_id='a3400000-0000-4000-8000-000000002400'::uuid
    ORDER BY oi.id
  LOOP
    IF v_item.product_id<>'c177f332-a1c7-4276-9cef-7b81af920174'::uuid
      OR v_item.variant_id IS NOT NULL
      OR v_item.quantity<>v_item.commercial_quantity
      OR v_item.quantity IS NULL
      OR v_item.quantity<>trunc(v_item.quantity)
      OR v_item.quantity<1 THEN
      RAISE EXCEPTION 'am3_order_requires_whole_original_sealed_sacks';
    END IF;
    FOR v_inventory IN
      SELECT ss.storage_location_id,ss.sacks FROM public.amendoim_sealed_stock ss
      WHERE ss.sacks>0 ORDER BY ss.storage_location_id FOR UPDATE
    LOOP
      EXIT WHEN v_item.quantity<=0;
      v_take:=least(v_item.quantity,v_inventory.sacks);
      PERFORM public.amendoim_move_sealed_internal(v_inventory.storage_location_id,
        -(v_take::integer),'order_stock_event',p_order_id,
        'order:'||p_order_id::text||':am3_out:'||v_item.id::text||':'||v_inventory.storage_location_id::text,
        'Expedição de Amendoim Torrado AM3 em sacos originais lacrados');
      v_item.quantity:=v_item.quantity-v_take;
      v_movement_count:=v_movement_count+1;
    END LOOP;
    IF v_item.quantity>0 THEN
      RAISE EXCEPTION 'am3_insufficient_original_closed_sacks_for_shipment';
    END IF;
  END LOOP;

  FOR v_item IN
    SELECT oi.id,oi.variant_id,oi.quantity,oi.commercial_quantity
    FROM public.order_items oi JOIN public.commercial_presentations cp ON cp.id=oi.commercial_presentation_id
    WHERE oi.order_id=p_order_id AND oi.product_id='af7fe3c4-863c-4d1f-9fcd-b4ecb92e5322'::uuid
      AND cp.product_id='af7fe3c4-863c-4d1f-9fcd-b4ecb92e5322'::uuid AND cp.variant_id=oi.variant_id
      AND cp.composition_mode='single' AND cp.conversion_factor=100 AND cp.commercial_unit_label='pacote'
    ORDER BY oi.id
  LOOP
    IF v_item.commercial_quantity IS NULL OR v_item.commercial_quantity<1
      OR v_item.commercial_quantity<>trunc(v_item.commercial_quantity)
      OR v_item.quantity<>v_item.commercial_quantity*100 THEN
      RAISE EXCEPTION 'et1_order_requires_whole_p100'; END IF;
    v_remaining:=v_item.commercial_quantity;
    FOR v_inventory IN SELECT storage_location_id,packs FROM public.trufa_pack_sealed_stock
      WHERE variant_id=v_item.variant_id AND packs>0 ORDER BY storage_location_id FOR UPDATE LOOP
      EXIT WHEN v_remaining<=0;
      v_take:=least(v_remaining,v_inventory.packs);
      PERFORM public.trufa_pack_move_internal(v_item.variant_id,v_inventory.storage_location_id,
      -(v_take::integer),'ship','order:'||p_order_id::text||':p100:'||v_item.id::text||':'||v_inventory.storage_location_id::text,p_order_id);
      v_remaining:=v_remaining-v_take;v_movement_count:=v_movement_count+1;
    END LOOP;
    IF v_remaining>0 THEN RAISE EXCEPTION 'et1_insufficient_original_p100';END IF;
  END LOOP;

  -- P2: route original physical presentations before generic grams.
  -- Mixed order remains one transaction; adapter errors abort all debits.
  FOR v_item IN
    SELECT oi.id,oi.product_id,oi.variant_id,oi.commercial_presentation_id,
           oi.commercial_quantity,oi.quantity
    FROM public.order_items oi
    WHERE oi.order_id=p_order_id AND oi.product_id IN (
      '0d1fb8c8-4938-4bbf-b8f0-b0a525c78d9b'::uuid,
      '6f43ad65-74d5-4db9-b931-1ecd6d124987'::uuid,
      'ef118d1c-e7c7-45e3-b796-3a9908840f3c'::uuid,
      'd913f0f2-4893-4985-9976-fcd9119a57b1'::uuid)
    ORDER BY oi.id
  LOOP
    PERFORM public.p2_four_dispatch_adapter_candidate(
      v_item.product_id,v_item.variant_id,v_item.commercial_presentation_id,
      v_item.commercial_quantity,v_item.quantity,p_order_id,v_item.id
    );
    v_movement_count:=v_movement_count+1;
  END LOOP;

  FOR v_item IN
    SELECT oi.product_id,oi.variant_id,sum(oi.quantity) required_quantity,
           p.name product_name,pv.variant_name,COALESCE(pv.unit,p.unit) unit
    FROM public.order_items oi JOIN public.products p ON p.id=oi.product_id
    LEFT JOIN public.product_variants pv ON pv.id=oi.variant_id
    WHERE oi.order_id=p_order_id AND oi.product_id NOT IN (
      '0d1fb8c8-4938-4bbf-b8f0-b0a525c78d9b'::uuid,
      '6f43ad65-74d5-4db9-b931-1ecd6d124987'::uuid,
      'ef118d1c-e7c7-45e3-b796-3a9908840f3c'::uuid,
      'd913f0f2-4893-4985-9976-fcd9119a57b1'::uuid)
      AND oi.commercial_presentation_id IS DISTINCT FROM '8dd3b126-36bd-4bb2-a695-bdbfefdc8507'::uuid
      AND oi.commercial_presentation_id IS DISTINCT FROM '2bad0e25-0000-4000-8000-000000002500'::uuid
      AND (oi.commercial_presentation_id IS NULL OR oi.commercial_presentation_id NOT IN ('c8b30000-0000-4000-8000-000000000001'::uuid,'c8b30000-0000-4000-8000-000000000002'::uuid))
      AND oi.commercial_presentation_id IS DISTINCT FROM 'a3400000-0000-4000-8000-000000002400'::uuid
      AND NOT (oi.product_id='af7fe3c4-863c-4d1f-9fcd-b4ecb92e5322'::uuid AND EXISTS(
        SELECT 1 FROM public.commercial_presentations cp WHERE cp.id=oi.commercial_presentation_id
        AND cp.product_id='af7fe3c4-863c-4d1f-9fcd-b4ecb92e5322'::uuid AND cp.variant_id=oi.variant_id
        AND cp.composition_mode='single' AND cp.conversion_factor=100 AND cp.commercial_unit_label='pacote'))
    GROUP BY oi.product_id,oi.variant_id,p.name,pv.variant_name,p.unit,pv.unit
    ORDER BY oi.product_id,oi.variant_id
  LOOP
    v_remaining:=v_item.required_quantity; v_applied:=0;
    FOR v_inventory IN
      SELECT id,location,quantity FROM public.inventory
      WHERE product_id=v_item.product_id AND variant_id IS NOT DISTINCT FROM v_item.variant_id AND quantity>0
      ORDER BY id FOR UPDATE
    LOOP
      EXIT WHEN v_remaining<=0;
      v_take:=LEAST(v_remaining,v_inventory.quantity);
      v_key:='order:'||p_order_id::text||':physical_out:'||v_item.product_id::text||':'||COALESCE(v_item.variant_id::text,'simple')||':'||COALESCE(v_inventory.location,'sem-localizacao');
      UPDATE public.inventory SET quantity=quantity-v_take,updated_at=now() WHERE id=v_inventory.id;
      INSERT INTO public.inventory_movements(
        product_id,variant_id,movement_type,quantity,previous_balance,new_balance,location,
        reference_type,reference_id,event_key,notes
      ) VALUES (
        v_item.product_id,v_item.variant_id,'out',v_take,v_inventory.quantity,v_inventory.quantity-v_take,
        v_inventory.location,'order_stock_event',p_order_id,v_key,'Saída física por expedição de pedido'
      );
      v_remaining:=v_remaining-v_take; v_applied:=v_applied+v_take; v_movement_count:=v_movement_count+1;
    END LOOP;

    IF v_remaining>0 THEN
      v_incident_key:='order_separation_shortage:'||p_order_id::text||':'||v_item.product_id::text||':'||COALESCE(v_item.variant_id::text,'simple');
      INSERT INTO public.operational_incidents(
        area,incident_type,status,severity,title,description,source_type,source_id,
        product_id,variant_id,expected_quantity,applied_quantity,pending_quantity,unit,event_key,metadata
      ) VALUES (
        'separation','stock_shortage','open','critical','Saída física com saldo sistêmico insuficiente',
        'A separação foi finalizada fisicamente; a diferença precisa ser regularizada no estoque.',
        'order_separation',p_order_id,v_item.product_id,v_item.variant_id,v_item.required_quantity,v_applied,v_remaining,
        v_item.unit,v_incident_key,
        jsonb_build_object('product_name',v_item.product_name,'variant_name',v_item.variant_name,'event',p_event)
      ) ON CONFLICT(event_key) DO UPDATE SET
        status='open',expected_quantity=EXCLUDED.expected_quantity,applied_quantity=EXCLUDED.applied_quantity,
        pending_quantity=EXCLUDED.pending_quantity,metadata=EXCLUDED.metadata,updated_at=now();
      v_shortages:=v_shortages||jsonb_build_array(jsonb_build_object(
        'product_id',v_item.product_id,'variant_id',v_item.variant_id,'product_name',v_item.product_name,
        'variant_name',v_item.variant_name,'unit',v_item.unit,'required_quantity',v_item.required_quantity,
        'applied_quantity',v_applied,'missing_quantity',v_remaining
      ));
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'event',p_event,'applied',true,'already_applied',false,'movement_count',v_movement_count,
    'adjustment_required',jsonb_array_length(v_shortages)>0,'shortages',v_shortages
  );
END; $function$;

CREATE OR REPLACE FUNCTION public.finalize_order_separation_unguarded_01b(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_separation public.order_separation;
  v_stock_result jsonb;
  v_operational_status text;
BEGIN
  SELECT operational_status INTO v_operational_status
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido não encontrado';
  END IF;

  IF v_operational_status = 'cancelled' THEN
    RAISE EXCEPTION 'Pedido cancelado não pode ser finalizado.';
  END IF;

  INSERT INTO public.order_separation (order_id)
  VALUES (p_order_id)
  ON CONFLICT (order_id) DO NOTHING;

  SELECT * INTO v_separation
  FROM public.order_separation
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF v_separation.separation_status = 'finalized' THEN
    UPDATE public.orders
    SET operational_status = 'finalized', updated_at = now()
    WHERE id = p_order_id;
    RETURN jsonb_build_object('already_finalized', true, 'stock_result', NULL);
  END IF;

  -- Transaction-scoped signal set only by the existing canonical separation
  -- finalization path. No parallel finalizer or direct stock writer.
  PERFORM set_config('app.p2_four_separation_order_id', p_order_id::text, true);
  v_stock_result := public.apply_order_stock_event(p_order_id, 'shipped');
  PERFORM set_config('app.p2_four_separation_order_id', '', true);

  UPDATE public.order_separation
  SET separation_status = 'finalized',
      finalized_at = now(),
      finalized_by = auth.uid(),
      updated_at = now()
  WHERE order_id = p_order_id;

  UPDATE public.orders
  SET operational_status = 'finalized',
      updated_at = now()
  WHERE id = p_order_id;

  RETURN jsonb_build_object('already_finalized', false, 'stock_result', v_stock_result);
END;
$function$;
