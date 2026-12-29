-- E08-R3: minimal Glucodry sealed-to-loose opening, on confirmed physical dispatch.
-- No data mutation on migration; guard canonical source before replacing functions.
DO $guard$
BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.apply_order_stock_event(uuid,text)')) IS DISTINCT FROM '1824e474636bd1e2da782bf138687ce1' THEN RAISE EXCEPTION 'E08-R3: fonte apply_order_stock_event diverge'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.glucodry_convert_physical_stock(text,integer,uuid,text,boolean)')) IS DISTINCT FROM 'fe4752226c29df1784ef3fb2ecd4069f' THEN RAISE EXCEPTION 'E08-R3: fonte glucodry_convert_physical_stock diverge'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.glucodry_move_sealed_internal(uuid,integer,text,uuid,text,text)')) IS DISTINCT FROM 'e41f37af9daeb62f387c752cbffd4b64' THEN RAISE EXCEPTION 'E08-R3: fonte glucodry_move_sealed_internal diverge'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.finalize_order_separation_unguarded_01b(uuid)')) IS DISTINCT FROM '0fba5e26b1d2b5b4f6ca813c6e86978b' THEN RAISE EXCEPTION 'E08-R3: fonte finalize_order_separation_unguarded_01b diverge'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('ope_economic_private.shopee_dispatch_check(uuid,boolean)')) IS DISTINCT FROM '798272abe051e9ab7ad00ff901bd4bde' THEN RAISE EXCEPTION 'E08-R3: fonte shopee_dispatch_check diverge'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('ope_economic_private.shopee_dispatch_apply(uuid,boolean,timestamptz)')) IS DISTINCT FROM '6be87387a3ad38d00c4aee0e245ae5ba' THEN RAISE EXCEPTION 'E08-R3: fonte shopee_dispatch_apply diverge'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.glucodry_convert_core(p_direction text, p_sacks integer, p_location_id uuid, p_event_key text, p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_grams numeric; v_old numeric; v_new numeric; v_location text; v_event uuid:=gen_random_uuid();
BEGIN
 IF p_direction NOT IN ('open','reclassify') OR p_sacks IS NULL OR p_sacks<1 OR p_sacks>1000
 THEN RAISE EXCEPTION 'invalid_glucodry_physical_conversion'; END IF;
 IF nullif(btrim(p_event_key),'') IS NULL OR (p_order_id IS NOT NULL AND p_direction<>'open')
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
   PERFORM public.glucodry_move_sealed_internal(p_location_id,-p_sacks,'glucodry_conversion',v_event,p_event_key||':sacks',CASE WHEN p_order_id IS NULL THEN 'Abertura física de saco(s) lacrados' ELSE 'Conversão automática por expedição confirmada do pedido '||p_order_id::text END);
   v_new:=v_old+v_grams;
 END IF;
 UPDATE public.inventory SET quantity=v_new,updated_at=now() WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866'::uuid AND variant_id IS NULL AND location=v_location;
 INSERT INTO public.inventory_movements(product_id,variant_id,movement_type,quantity,previous_balance,new_balance,location,reference_type,reference_id,event_key,notes,created_by)
 VALUES('92088a70-8cc0-40ef-a39d-564603df6866'::uuid,NULL,CASE WHEN p_direction='open' THEN 'in' ELSE 'out' END,
 v_grams,v_old,v_new,v_location,'glucodry_physical_conversion',v_event,p_event_key||':grams',
 CASE WHEN p_direction='open' THEN CASE WHEN p_order_id IS NULL THEN 'Saco(s) abertos fisicamente: entrada de 25.000g por saco' ELSE 'Conversão automática: entrada de 25.000g por saco; pedido '||p_order_id::text END ELSE 'Reclassificação de saco(s) realmente lacrados: saída do saldo histórico em gramas' END,auth.uid()::text);
 RETURN jsonb_build_object('success',true,'already_processed',false,'direction',p_direction,'sacks',p_sacks,
 'grams',v_grams,'open_grams_balance',v_new,'event_key',p_event_key);
END;$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.glucodry_convert_physical_stock(p_direction text,p_sacks integer,p_location_id uuid,p_event_key text,p_confirmed boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
BEGIN
 IF (SELECT auth.uid()) IS NULL OR COALESCE(public.current_app_user_role(),'') NOT IN ('Administrador','LIDER PRODUÇÃO')
 THEN RAISE EXCEPTION 'inventory_manager_required'; END IF;
 IF p_confirmed IS DISTINCT FROM true OR p_direction NOT IN ('open','reclassify') OR p_sacks IS NULL OR p_sacks<1 OR p_sacks>1000
 THEN RAISE EXCEPTION 'invalid_glucodry_physical_conversion'; END IF;
 IF p_event_key IS NULL OR p_event_key !~ '^glucodry:[0-9a-f-]{36}$'
 THEN RAISE EXCEPTION 'invalid_glucodry_event_key'; END IF;
 RETURN ope_economic_private.glucodry_convert_core(p_direction,p_sacks,p_location_id,p_event_key,NULL);
END;$function$;
--> statement-breakpoint
-- Use the existing physical contract (GD2). Never treat a generic family or an original sack sale as loose grams.
CREATE OR REPLACE FUNCTION ope_economic_private.glucodry_loose_demand(p_order_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $d$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public.products p WHERE p.id='92088a70-8cc0-40ef-a39d-564603df6866' AND p.is_active AND p.deleted_at IS NULL AND p.unit='g' AND p.variation_mode='sem_variacao')
 AND EXISTS(SELECT 1 FROM public.commercial_presentations c WHERE c.id='8dd3b126-36bd-4bb2-a695-bdbfefdc8507' AND c.product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND c.variant_id IS NULL AND c.is_active AND c.composition_mode='single' AND c.conversion_factor=25000 AND c.commercial_unit_label='saco')
 AND NOT EXISTS(SELECT 1 FROM public.order_items i LEFT JOIN public.commercial_presentations c ON c.id=i.commercial_presentation_id WHERE i.order_id=p_order_id AND i.product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND i.commercial_presentation_id IS DISTINCT FROM '8dd3b126-36bd-4bb2-a695-bdbfefdc8507' AND
 (i.variant_id IS NOT NULL OR i.quantity<=0 OR i.quantity IS NULL OR (i.physical_unit_label IS NOT NULL AND i.physical_unit_label<>'g') OR
 (i.commercial_presentation_id IS NOT NULL AND NOT coalesce(c.is_active AND c.product_id=i.product_id AND c.variant_id IS NULL AND c.composition_mode='single' AND c.conversion_factor>0 AND c.commercial_unit_label IN ('kg','kit') AND (i.commercial_quantity IS NULL OR i.quantity=i.commercial_quantity*c.conversion_factor),false))))
 THEN coalesce((SELECT sum(i.quantity) FROM public.order_items i WHERE i.order_id=p_order_id AND i.product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND i.variant_id IS NULL AND i.commercial_presentation_id IS DISTINCT FROM '8dd3b126-36bd-4bb2-a695-bdbfefdc8507'),0) ELSE 0 END
$d$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.glucodry_sealed_capacity(p_order_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $c$
 SELECT CASE WHEN ope_economic_private.glucodry_loose_demand(p_order_id)>0 THEN
 coalesce((SELECT sum(s.sacks::numeric*25000) FROM public.glucodry_sealed_stock s JOIN public.storage_locations l ON l.id=s.storage_location_id AND l.is_active WHERE s.sacks>0),0)
 ELSE 0 END
$c$;
--> statement-breakpoint
-- Synchronize with manual conversion's location advisory locks before any inventory/sealed row lock.
CREATE OR REPLACE FUNCTION ope_economic_private.glucodry_lock_order(p_order_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $l$
DECLARE v_location uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.order_id=p_order_id AND i.product_id='92088a70-8cc0-40ef-a39d-564603df6866') THEN RETURN; END IF;
 FOR v_location IN SELECT l.id FROM public.storage_locations l WHERE l.is_active ORDER BY l.id LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('glucodry:conversion:'||v_location::text,0));
 END LOOP;
END $l$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.glucodry_prepare_order_loose(p_order_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $p$
DECLARE v_required numeric; v_available numeric; v_remaining numeric; v_sacks int; v_location record; v_transfer jsonb;
BEGIN
 -- Only the existing physical finalizer can authorize an implicit opening.
 IF current_setting('app.p2_four_separation_order_id',true) IS DISTINCT FROM p_order_id::text
 OR NOT EXISTS(SELECT 1 FROM public.orders o JOIN public.order_separation s ON s.order_id=o.id WHERE o.id=p_order_id AND o.deleted_at IS NULL AND o.operational_status IS DISTINCT FROM 'cancelled' AND s.separation_status IS DISTINCT FROM 'finalized')
 THEN RAISE EXCEPTION 'glucodry_open_requires_canonical_separation'; END IF;
 v_required:=ope_economic_private.glucodry_loose_demand(p_order_id);
 IF v_required<=0 THEN RETURN; END IF;
 PERFORM ope_economic_private.glucodry_lock_order(p_order_id);
 PERFORM i.id FROM public.inventory i WHERE i.product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND i.variant_id IS NULL ORDER BY i.id FOR UPDATE;
 PERFORM s.storage_location_id FROM public.glucodry_sealed_stock s JOIN public.storage_locations l ON l.id=s.storage_location_id AND l.is_active ORDER BY s.storage_location_id FOR UPDATE OF s;
 SELECT coalesce(sum(quantity),0) INTO v_available FROM public.inventory WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND variant_id IS NULL AND quantity>0;
 v_remaining:=v_required-v_available;
 IF v_remaining<=0 THEN RETURN; END IF;
 -- Do not open a part of an insufficient total. Existing ordinary shortage path remains.
 IF ope_economic_private.glucodry_sealed_capacity(p_order_id)<v_remaining THEN RETURN; END IF;
 FOR v_location IN SELECT s.storage_location_id,s.sacks FROM public.glucodry_sealed_stock s JOIN public.storage_locations l ON l.id=s.storage_location_id AND l.is_active WHERE s.sacks>0 ORDER BY s.storage_location_id LOOP
  EXIT WHEN v_remaining<=0;
  v_sacks:=least(v_location.sacks::numeric,ceil(v_remaining/25000))::int;
  v_transfer:=ope_economic_private.glucodry_convert_core('open',v_sacks,v_location.storage_location_id,'glucodry:order:'||p_order_id::text||':'||v_location.storage_location_id::text,p_order_id);
  IF NOT coalesce((v_transfer->>'success')::boolean,false) OR coalesce((v_transfer->>'already_processed')::boolean,false)
  THEN RAISE EXCEPTION 'glucodry_order_conversion_not_confirmed'; END IF;
  v_remaining:=v_remaining-v_sacks::numeric*25000;
 END LOOP;
 IF v_remaining>0 THEN RAISE EXCEPTION 'glucodry_order_conversion_incomplete'; END IF;
END $p$;
--> statement-breakpoint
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

  -- Reuse the manual-conversion lock before original/loose allocation.
  IF p_event='shipped' AND current_setting('app.p2_four_separation_order_id',true)=p_order_id::text THEN
    PERFORM ope_economic_private.glucodry_lock_order(p_order_id);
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

  -- Original sacks have already been allocated. Open only the minimum required
  -- for loose Glucodry before the unchanged, canonical ordinary-stock debit.
  IF p_event='shipped' AND current_setting('app.p2_four_separation_order_id',true)=p_order_id::text
    AND ope_economic_private.glucodry_loose_demand(p_order_id)>0 THEN
    PERFORM ope_economic_private.glucodry_prepare_order_loose(p_order_id);
  END IF;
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
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.shopee_dispatch_check(p_order_id uuid, p_recovery boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE o public.orders%ROWTYPE; s public.order_separation%ROWTYPE; r public.marketplace_raw_snapshots%ROWTYPE;
 v_raw jsonb; v_raw_items jsonb; v_line record; v_mapping public.marketplace_product_mappings%ROWTYPE;
 v_map_text text; v_item text; v_model text; v_pos_text text; v_q_text text; v_mult_text text;
 v_pos integer; v_q numeric; v_mult numeric; v_raw_count integer; v_raw_qty text;
 v_expected integer; v_expected_total integer:=0; v_line_count integer:=0; v_pair text; v_position_key text;
 v_pairs text[]:=ARRAY[]::text[]; v_positions text[]:=ARRAY[]::text[]; v_pair_maps jsonb:='{}'::jsonb;
 v_comp_count integer; v_comp record; v_state text; v_reason text; v_missing jsonb;
 v_base jsonb;
BEGIN
 SELECT * INTO o FROM public.orders WHERE id=p_order_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('state','review','reason','Pedido não encontrado'); END IF;
 SELECT * INTO s FROM public.order_separation WHERE order_id=o.id;
 v_base:=jsonb_build_object('orderId',o.id,'reference',o.internal_order_number,'accountId',o.channel_account_id,'operationalStatus',o.operational_status);
 IF o.channel IS DISTINCT FROM 'shopee' OR o.deleted_at IS NOT NULL OR o.status='cancelado' OR o.operational_status='cancelled' THEN
  RETURN v_base||jsonb_build_object('state','excluded','reason','Não é pedido Shopee ativo');
 END IF;
 IF s.separation_status='finalized' AND o.operational_status='finalized' THEN
  RETURN v_base||jsonb_build_object('state','already_finalized','reason','Separação já finalizada; não repetir');
 END IF;
 IF o.operational_status IS DISTINCT FROM 'preparing' OR s.separation_status IS DISTINCT FROM 'preparing'
  OR s.first_printed_at IS NULL OR coalesce(s.print_count,0)<=0 OR s.finalized_at IS NOT NULL OR s.external_finalization_evidence IS NOT NULL THEN
  RETURN v_base||jsonb_build_object('state','review','reason','Separação/impressão não confirmadas ou estado divergente');
 END IF;
 IF o.channel_account_id IS NULL OR o.order_number IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.channel_accounts a WHERE a.id=o.channel_account_id AND a.is_active) THEN
  RETURN v_base||jsonb_build_object('state','review','reason','Conta não confirmada ou inativa');
 END IF;
 SELECT * INTO r FROM public.marketplace_raw_snapshots x
 WHERE x.source='shopee_open_platform' AND x.environment='live' AND x.external_entity_type='order'
  AND x.channel_account_id=o.channel_account_id AND x.external_entity_id=o.order_number AND x.endpoint='/api/v2/order/get_order_detail'
 ORDER BY x.observed_at DESC,x.id DESC LIMIT 1;
 IF NOT FOUND OR jsonb_typeof(r.payload#>'{response,order_list}') IS DISTINCT FROM 'array' THEN
  RETURN v_base||jsonb_build_object('state','waiting','reason','Sem consulta oficial de envio');
 END IF;
 IF jsonb_array_length(r.payload#>'{response,order_list}')<>1 OR EXISTS(
  SELECT 1 FROM public.marketplace_raw_snapshots x WHERE x.source=r.source AND x.environment=r.environment
   AND x.external_entity_type=r.external_entity_type AND x.channel_account_id=r.channel_account_id
   AND x.external_entity_id=r.external_entity_id AND x.endpoint=r.endpoint AND x.observed_at=r.observed_at AND x.id<>r.id
   AND x.payload IS DISTINCT FROM r.payload) THEN
  RETURN v_base||jsonb_build_object('state','review','reason','Consulta oficial ambígua');
 END IF;
 v_raw:=r.payload#>'{response,order_list,0}';
 v_state:=v_raw->>'order_status';
 v_base:=v_base||jsonb_build_object('snapshotId',r.id,'sourceStatus',v_state,'observedAt',r.observed_at,'externalOrder',o.order_number,'sourceCreatedAt',CASE WHEN (v_raw->>'create_time')~'^[0-9]{1,10}$' THEN to_timestamp((v_raw->>'create_time')::double precision) ELSE NULL END);
 IF v_raw->>'order_sn' IS DISTINCT FROM o.order_number THEN
  RETURN v_base||jsonb_build_object('state','review','reason','Identidade externa divergente');
 END IF;
 IF coalesce(v_state,'') NOT IN ('SHIPPED','TO_CONFIRM_RECEIVE','COMPLETED') THEN
  RETURN v_base||jsonb_build_object('state','waiting','reason','Envio físico ainda não confirmado');
 END IF;
 IF jsonb_typeof(v_raw->'item_list') IS DISTINCT FROM 'array' THEN RETURN v_base||jsonb_build_object('state','review','reason','Composição externa ausente'); END IF;
 v_raw_items:=v_raw->'item_list';
 IF jsonb_array_length(v_raw_items)=0 OR EXISTS(
   SELECT 1 FROM jsonb_array_elements(v_raw_items) raw(value)
   GROUP BY value->>'item_id',coalesce(value->>'model_id','0') HAVING count(*)<>1)
  THEN RETURN v_base||jsonb_build_object('state','review','reason','Itens externos ausentes ou duplicados'); END IF;
 -- Do not call the physical finalizer when any prior ordinary/sealed event or
 -- separation incident exists. This is stronger than treating a missing balance as zero.
 IF EXISTS(SELECT 1 FROM public.inventory_movements m WHERE m.reference_id=o.id OR m.event_key LIKE 'order:'||o.id::text||':%')
 OR EXISTS(SELECT 1 FROM public.chocolate_sealed_events e WHERE e.reference_type='order_stock_event' AND e.reference_id=o.id)
 OR EXISTS(SELECT 1 FROM public.glucodry_sealed_events e WHERE e.reference_type='order_stock_event' AND e.reference_id=o.id)
 OR EXISTS(SELECT 1 FROM public.maltodextrina_sealed_events e WHERE e.reference_type='order_stock_event' AND e.reference_id=o.id)
 OR EXISTS(SELECT 1 FROM public.trufa_pack_sealed_events e WHERE e.reference_id=o.id AND e.direction='ship')
 OR EXISTS(SELECT 1 FROM public.amendoim_sealed_events e WHERE e.reference_type='order_stock_event' AND e.reference_id=o.id)
 OR EXISTS(SELECT 1 FROM public.p2_four_sealed_events e WHERE e.reference_type='order_stock_event' AND e.reference_id=o.id)
 OR EXISTS(SELECT 1 FROM public.operational_incidents e WHERE e.source_type='order_separation' AND e.source_id=o.id)
 THEN RETURN v_base||jsonb_build_object('state','review','reason','Já existe evento físico ou incidente; investigar antes de repetir'); END IF;
 -- Explicit fallback restrictions mirror the canonical special adapters. Rather
 -- than assume loose stock for original bags, leave those flows to their own proof.
 IF EXISTS(SELECT 1 FROM public.order_items i LEFT JOIN public.commercial_presentations cp ON cp.id=i.commercial_presentation_id
 WHERE i.order_id=o.id AND (
  i.product_id IN ('0d1fb8c8-4938-4bbf-b8f0-b0a525c78d9b','6f43ad65-74d5-4db9-b931-1ecd6d124987','ef118d1c-e7c7-45e3-b796-3a9908840f3c','d913f0f2-4893-4985-9976-fcd9119a57b1')
  OR i.commercial_presentation_id IN ('8dd3b126-36bd-4bb2-a695-bdbfefdc8507','2bad0e25-0000-4000-8000-000000002500','c8b30000-0000-4000-8000-000000000001','c8b30000-0000-4000-8000-000000000002','a3400000-0000-4000-8000-000000002400')
  OR (i.product_id='af7fe3c4-863c-4d1f-9fcd-b4ecb92e5322' AND cp.composition_mode='single' AND cp.conversion_factor=100 AND cp.commercial_unit_label='pacote')
 )) THEN RETURN v_base||jsonb_build_object('state','review','reason','Apresentação de estoque lacrado exige contraprova específica'); END IF;
 -- Reconcile every canonical line against official item/model, current exact
 -- account mapping, its component positions and physical conversion.
 FOR v_line IN SELECT i.*,p.is_active p_active,p.deleted_at p_deleted,p.variation_mode p_variation,p.unit p_unit,
   v.id v_id,v.is_active v_active,v.product_id v_product,v.unit v_unit
  FROM public.order_items i JOIN public.products p ON p.id=i.product_id LEFT JOIN public.product_variants v ON v.id=i.variant_id
  WHERE i.order_id=o.id ORDER BY i.id LOOP
  v_line_count:=v_line_count+1;
  IF v_line.quantity IS NULL OR v_line.quantity<=0 OR v_line.p_active IS DISTINCT FROM true OR v_line.p_deleted IS NOT NULL OR NOT coalesce((
    (v_line.p_variation='sem_variacao' AND v_line.variant_id IS NULL)
    OR (v_line.p_variation='variacoes_fisicas' AND v_line.variant_id IS NOT NULL AND v_line.v_id=v_line.variant_id AND v_line.v_active AND v_line.v_product=v_line.product_id)
   ),false) OR nullif(coalesce(v_line.v_unit,v_line.p_unit),'') IS NULL
   OR (v_line.physical_unit_label IS NOT NULL AND v_line.physical_unit_label<>coalesce(v_line.v_unit,v_line.p_unit))
  THEN RETURN v_base||jsonb_build_object('state','review','reason','Identidade física ativa/unidade divergente'); END IF;
  v_map_text:=substring(v_line.notes from 'mapping_id=([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})');
  v_item:=substring(v_line.notes from '(?:^|[|][[:space:]]*)item_id=([0-9]+)[[:space:]]*(?:[|]|$)');
  v_model:=substring(v_line.notes from '(?:^|[|][[:space:]]*)model_id=([0-9]+)[[:space:]]*(?:[|]|$)');
  v_pos_text:=substring(v_line.notes from 'composition_position=([0-9]+)[[:space:]]*(?:[|]|$)');
  v_q_text:=substring(v_line.notes from 'commercial_quantity=([0-9]+(?:[.][0-9]+)?)[[:space:]]*(?:[|]|$)');
  v_mult_text:=substring(v_line.notes from 'physical_multiplier=([0-9]+(?:[.][0-9]+)?)[[:space:]]*(?:[|]|$)');
  IF v_map_text IS NULL OR v_item IS NULL OR v_model IS NULL OR v_pos_text IS NULL OR length(v_pos_text)>6
   OR v_q_text IS NULL OR length(v_q_text)>18 OR v_mult_text IS NULL OR length(v_mult_text)>18
  THEN RETURN v_base||jsonb_build_object('state','review','reason','Evidência de mapping/quantidade ausente'); END IF;
  v_pos:=v_pos_text::integer; v_q:=v_q_text::numeric; v_mult:=v_mult_text::numeric;
  IF v_q<=0 OR v_q<>trunc(v_q) OR v_mult<=0 OR v_line.quantity<>v_q*v_mult
   THEN RETURN v_base||jsonb_build_object('state','review','reason','Quantidade física divergente'); END IF;
  SELECT count(*),min(raw.value->>'model_quantity_purchased') INTO v_raw_count,v_raw_qty
   FROM jsonb_array_elements(v_raw_items) raw(value)
   WHERE raw.value->>'item_id'=v_item AND coalesce(raw.value->>'model_id','0')=v_model;
  IF v_raw_count<>1 OR v_raw_qty IS NULL OR v_raw_qty!~'^[0-9]{1,12}$' THEN RETURN v_base||jsonb_build_object('state','review','reason','Item/Model externo divergente'); END IF;
  IF v_raw_qty::numeric<>v_q THEN RETURN v_base||jsonb_build_object('state','review','reason','Quantidade comercial externa divergente'); END IF;
  SELECT * INTO v_mapping FROM public.marketplace_product_mappings m
   WHERE m.id=v_map_text::uuid AND m.marketplace='shopee' AND m.channel_account_id=o.channel_account_id
    AND m.external_item_id=v_item AND coalesce(m.external_model_id,'0')=v_model;
  IF NOT FOUND THEN RETURN v_base||jsonb_build_object('state','review','reason','Mapping de conta/Item/Model divergente'); END IF;
  SELECT count(*) INTO v_expected FROM public.marketplace_product_mapping_items WHERE mapping_id=v_mapping.id;
  IF v_expected>0 THEN
   SELECT count(*) INTO v_comp_count FROM public.marketplace_product_mapping_items c WHERE c.mapping_id=v_mapping.id AND c.position=v_pos;
   SELECT c.product_id,c.variant_id,c.physical_multiplier INTO v_comp FROM public.marketplace_product_mapping_items c WHERE c.mapping_id=v_mapping.id AND c.position=v_pos LIMIT 1;
   IF v_comp_count<>1 OR v_comp.product_id IS DISTINCT FROM v_line.product_id OR v_comp.variant_id IS DISTINCT FROM v_line.variant_id OR v_comp.physical_multiplier<>v_mult
   THEN RETURN v_base||jsonb_build_object('state','review','reason','Componente físico do mapping divergente'); END IF;
  ELSE
   v_expected:=1;
   IF v_pos<>0 OR v_mapping.product_id IS DISTINCT FROM v_line.product_id OR v_mapping.variant_id IS DISTINCT FROM v_line.variant_id OR v_mapping.physical_multiplier<>v_mult
   THEN RETURN v_base||jsonb_build_object('state','review','reason','Mapping simples divergente'); END IF;
  END IF;
  v_pair:=v_item||':'||v_model; v_position_key:=v_pair||':'||v_pos::text;
  IF v_position_key=ANY(v_positions) THEN RETURN v_base||jsonb_build_object('state','review','reason','Posição de composição duplicada'); END IF;
  v_positions:=array_append(v_positions,v_position_key);
  IF NOT (v_pair=ANY(v_pairs)) THEN v_pairs:=array_append(v_pairs,v_pair);v_expected_total:=v_expected_total+v_expected;v_pair_maps:=jsonb_set(v_pair_maps,ARRAY[v_pair],to_jsonb(v_map_text),true);
  ELSIF v_pair_maps->>v_pair IS DISTINCT FROM v_map_text THEN RETURN v_base||jsonb_build_object('state','review','reason','Mais de um mapping para o mesmo Item/Model'); END IF;
 END LOOP;
 IF v_line_count=0 OR v_line_count<>v_expected_total OR cardinality(v_pairs)<>jsonb_array_length(v_raw_items) OR v_line_count<>(SELECT count(*) FROM public.order_items WHERE order_id=o.id)
 THEN RETURN v_base||jsonb_build_object('state','review','reason','Cobertura de itens/composição incompleta'); END IF;
 -- Historical recovery is explicit; a later recorded inventory adjustment is
 -- an exceptional possible double-count, not guessed consumption.
 IF EXISTS(SELECT 1 FROM public.inventory_movements m JOIN public.order_items i ON i.order_id=o.id AND i.product_id=m.product_id AND i.variant_id IS NOT DISTINCT FROM m.variant_id
  WHERE m.created_at>=CASE WHEN p_recovery THEN o.created_at ELSE s.first_printed_at END
   AND (m.movement_type ILIKE '%adjust%' OR m.reference_type ILIKE '%adjust%' OR m.reference_type ILIKE '%invent%'))
 THEN RETURN v_base||jsonb_build_object('state','review','reason','Ajuste de estoque posterior; conferir possível baixa prévia'); END IF;
 -- A later sealed inventory count could already absorb a historic dispatch.
 IF ope_economic_private.glucodry_loose_demand(o.id)>0 AND EXISTS(
   SELECT 1 FROM public.glucodry_sealed_events e WHERE e.created_at>=CASE WHEN p_recovery THEN o.created_at ELSE s.first_printed_at END
   AND (e.reference_type ILIKE '%adjust%' OR e.reference_type ILIKE '%invent%'))
 THEN RETURN v_base||jsonb_build_object('state','review','reason','Inventário lacrado posterior; revisar possível saída já considerada'); END IF;
 SELECT jsonb_agg(jsonb_build_object('productId',d.product_id,'variantId',d.variant_id,'required',d.required,'available',d.available)) INTO v_missing FROM (
  SELECT i.product_id,i.variant_id,sum(i.quantity) required,coalesce((SELECT sum(inv.quantity) FROM public.inventory inv WHERE inv.product_id=i.product_id AND inv.variant_id IS NOT DISTINCT FROM i.variant_id AND inv.quantity>0),0)
  + CASE WHEN i.product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND i.variant_id IS NULL THEN ope_economic_private.glucodry_sealed_capacity(o.id) ELSE 0 END available
  FROM public.order_items i WHERE i.order_id=o.id GROUP BY i.product_id,i.variant_id
 ) d WHERE d.available<d.required;
 IF v_missing IS NOT NULL THEN RETURN v_base||jsonb_build_object('state','review','reason','Saldo físico insuficiente; nenhuma baixa presumida','shortages',v_missing); END IF;
 RETURN v_base||jsonb_build_object('state','ready','reason',CASE WHEN ope_economic_private.glucodry_loose_demand(o.id)>coalesce((SELECT sum(inv.quantity) FROM public.inventory inv WHERE inv.product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND inv.variant_id IS NULL AND inv.quantity>0),0) THEN 'Envio oficial e estoque total compatíveis; conversão mínima do Glucodry' ELSE 'Envio oficial e saldo físico compatíveis' END,'itemCount',v_line_count);
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.shopee_dispatch_apply(p_order_id uuid, p_recovery boolean, p_not_before timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE v_check jsonb; v_result jsonb; v_order uuid; v_s uuid; v_stock jsonb;
BEGIN
 -- Serialize on the same order/separation/inventory rows and lock order as the
 -- canonical finalizer. No partial debit; exceptions roll back this subtransaction.
 SELECT id INTO v_order FROM public.orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('orderId',p_order_id,'state','review','reason','Pedido não encontrado'); END IF;
 SELECT id INTO v_s FROM public.order_separation WHERE order_id=p_order_id FOR UPDATE;
 v_check:=ope_economic_private.shopee_dispatch_check(p_order_id,p_recovery);
 IF v_check->>'state' IS DISTINCT FROM 'ready' THEN RETURN v_check; END IF;
 IF NOT p_recovery AND NOT ope_economic_private.shopee_dispatch_prospective(p_order_id,p_not_before,v_check) THEN RETURN v_check||jsonb_build_object('state','review','reason','Pedido anterior ao marco da automação'); END IF;
 -- Match the canonical finalizer/manual converter's lock order.
 PERFORM ope_economic_private.glucodry_lock_order(p_order_id);
 PERFORM inv.id FROM public.inventory inv WHERE EXISTS(SELECT 1 FROM public.order_items i WHERE i.order_id=p_order_id AND i.product_id=inv.product_id AND i.variant_id IS NOT DISTINCT FROM inv.variant_id)
 ORDER BY inv.product_id,inv.variant_id,inv.id FOR UPDATE;
 v_check:=ope_economic_private.shopee_dispatch_check(p_order_id,p_recovery);
 IF v_check->>'state' IS DISTINCT FROM 'ready' THEN RETURN v_check; END IF;
 IF NOT p_recovery AND NOT ope_economic_private.shopee_dispatch_prospective(p_order_id,p_not_before,v_check) THEN RETURN v_check||jsonb_build_object('state','review','reason','Pedido anterior ao marco da automação'); END IF;
 -- This private entrypoint is exclusively called by the authenticated admin
 -- wrapper or the trusted Postgres job below. It uses the exact transaction
 -- shared by the existing manual finalizer; no separate stock writes.
 v_result:=public.finalize_order_separation_unguarded_01b(p_order_id);
 v_stock:=v_result->'stock_result';
 IF coalesce((v_result->>'already_finalized')::boolean,true) OR NOT coalesce((v_stock->>'applied')::boolean,false)
  OR coalesce((v_stock->>'already_applied')::boolean,true) OR coalesce((v_stock->>'adjustment_required')::boolean,true)
  OR EXISTS(
   WITH expected AS (SELECT product_id,variant_id,sum(quantity) qty FROM public.order_items WHERE order_id=p_order_id GROUP BY 1,2),
   actual AS (SELECT product_id,variant_id,sum(quantity) qty FROM public.inventory_movements WHERE reference_id=p_order_id AND reference_type='order_stock_event' AND movement_type='out' GROUP BY 1,2)
   SELECT 1 FROM ((SELECT product_id,variant_id,qty FROM expected EXCEPT SELECT product_id,variant_id,qty FROM actual)
   UNION ALL (SELECT product_id,variant_id,qty FROM actual EXCEPT SELECT product_id,variant_id,qty FROM expected)) diff)
 THEN RAISE EXCEPTION 'Canonical finalizer did not prove full single exit'; END IF;
 UPDATE public.order_separation SET external_finalization_evidence=jsonb_build_object('snapshotId',v_check->>'snapshotId','sourceStatus',v_check->>'sourceStatus','observedAt',v_check->>'observedAt','accountId',v_check->>'accountId','externalOrder',v_check->>'externalOrder','mode',CASE WHEN p_recovery THEN 'authorized_recovery' ELSE 'automatic' END)
 WHERE order_id=p_order_id AND separation_status='finalized';
 IF NOT FOUND THEN RAISE EXCEPTION 'Canonical separation not finalized'; END IF;
 RETURN v_check||jsonb_build_object('state','finalized','reason','Finalizado pelo fluxo canônico, saída confirmada');
EXCEPTION WHEN OTHERS THEN
 -- PL/pgSQL exception block rolls back all writes above on failure. Preserve
 -- future retry and never expose raw SQL errors/customer details to the caller.
 RAISE LOG 'OPE Shopee dispatch order % failed SQLSTATE %',p_order_id,SQLSTATE;
 RETURN coalesce(v_check,jsonb_build_object('orderId',p_order_id))||jsonb_build_object('state','review','reason','Finalizador não confirmou saída integral; nenhuma baixa deste processamento foi mantida');
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.glucodry_convert_core(text,integer,uuid,text,uuid),ope_economic_private.glucodry_loose_demand(uuid),ope_economic_private.glucodry_sealed_capacity(uuid),ope_economic_private.glucodry_lock_order(uuid),ope_economic_private.glucodry_prepare_order_loose(uuid) FROM PUBLIC,anon,authenticated,service_role;
