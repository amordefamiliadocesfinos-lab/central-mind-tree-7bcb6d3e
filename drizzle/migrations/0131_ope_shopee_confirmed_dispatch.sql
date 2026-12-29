-- OPE E08-R2: confirm physical dispatch from existing official Shopee evidence.
-- Reuses the canonical physical finalizer; no external API, separate stock writer,
-- finance mutation, invented observation or historical backfill during deployment.
ALTER TABLE public.order_separation ADD COLUMN IF NOT EXISTS external_finalization_evidence jsonb;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.shopee_dispatch_check(p_order_id uuid,p_recovery boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $check$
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
 SELECT jsonb_agg(jsonb_build_object('productId',d.product_id,'variantId',d.variant_id,'required',d.required,'available',d.available)) INTO v_missing FROM (
  SELECT i.product_id,i.variant_id,sum(i.quantity) required,coalesce((SELECT sum(inv.quantity) FROM public.inventory inv WHERE inv.product_id=i.product_id AND inv.variant_id IS NOT DISTINCT FROM i.variant_id AND inv.quantity>0),0) available
  FROM public.order_items i WHERE i.order_id=o.id GROUP BY i.product_id,i.variant_id
 ) d WHERE d.available<d.required;
 IF v_missing IS NOT NULL THEN RETURN v_base||jsonb_build_object('state','review','reason','Saldo físico insuficiente; nenhuma baixa presumida','shortages',v_missing); END IF;
 RETURN v_base||jsonb_build_object('state','ready','reason','Envio oficial e saldo físico compatíveis','itemCount',v_line_count);
END $check$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.shopee_dispatch_prospective(p_order_id uuid,p_cutoff timestamptz,p_proof jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $prospective$
DECLARE o public.orders%ROWTYPE; s public.order_separation%ROWTYPE; v_created timestamptz; v_observed timestamptz; v_prior text;
BEGIN
 IF p_cutoff IS NULL OR p_proof->>'state' IS DISTINCT FROM 'ready' OR p_proof->>'sourceCreatedAt' IS NULL OR p_proof->>'observedAt' IS NULL THEN RETURN false; END IF;
 v_created:=(p_proof->>'sourceCreatedAt')::timestamptz;v_observed:=(p_proof->>'observedAt')::timestamptz;
 IF v_observed<p_cutoff THEN RETURN false; END IF;
 SELECT * INTO o FROM public.orders WHERE id=p_order_id;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO s FROM public.order_separation WHERE order_id=p_order_id;
 -- An already shipped order before activation never becomes new merely because
 -- its official status changes from SHIPPED to COMPLETED afterwards.
 IF EXISTS(SELECT 1 FROM public.marketplace_raw_snapshots r WHERE r.source='shopee_open_platform' AND r.environment='live' AND r.external_entity_type='order'
   AND r.channel_account_id=o.channel_account_id AND r.external_entity_id=o.order_number AND r.endpoint='/api/v2/order/get_order_detail' AND r.observed_at<p_cutoff
   AND r.payload#>>'{response,order_list,0,order_status}' IN ('SHIPPED','TO_CONFIRM_RECEIVE','COMPLETED')) THEN RETURN false; END IF;
 IF v_created>=p_cutoff AND o.created_at>=p_cutoff AND s.first_printed_at>=p_cutoff THEN RETURN true; END IF;
 -- Printed open orders already present at activation (e.g. still PROCESSED)
 -- qualify only if a pre-activation official snapshot proves they were not sent.
 SELECT r.payload#>>'{response,order_list,0,order_status}' INTO v_prior FROM public.marketplace_raw_snapshots r
 WHERE r.source='shopee_open_platform' AND r.environment='live' AND r.external_entity_type='order' AND r.channel_account_id=o.channel_account_id
  AND r.external_entity_id=o.order_number AND r.endpoint='/api/v2/order/get_order_detail' AND r.observed_at<p_cutoff
  AND r.payload#>>'{response,order_list,0,order_sn}'=o.order_number
 ORDER BY r.observed_at DESC,r.id DESC LIMIT 1;
 RETURN coalesce(v_prior IN ('PROCESSED','READY_TO_SHIP'),false);
END $prospective$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.shopee_dispatch_apply(p_order_id uuid,p_recovery boolean,p_not_before timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $apply$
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
END $apply$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.shopee_dispatch_admin(p_references text[],p_apply boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $admin$
DECLARE v_rows jsonb:='[]'::jsonb; v_ref text; v_id uuid; v_count integer; v_result jsonb; v_job boolean;
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,p_apply IS TRUE)
  OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador') THEN RAISE EXCEPTION 'Acesso disponível à gestão empresarial'; END IF;
 IF p_apply IS NULL OR (p_apply AND (p_references IS NULL OR cardinality(p_references)=0))
 OR cardinality(p_references)>100 OR EXISTS(SELECT 1 FROM unnest(p_references) x(ref) WHERE ref IS NULL OR ref!~'^PED-[0-9]+$')
 OR cardinality(p_references)<>(SELECT count(DISTINCT ref) FROM unnest(p_references) x(ref))
 THEN RAISE EXCEPTION 'Informe uma lista explícita e única de até 100 pedidos'; END IF;
 IF p_apply THEN PERFORM pg_advisory_xact_lock(hashtext('ope-shopee-confirmed-dispatch')); END IF;
 SELECT active INTO v_job FROM cron.job WHERE jobname='ope-shopee-confirmed-dispatch';
 IF p_references IS NULL THEN
  SELECT count(*) INTO v_count FROM public.orders o JOIN public.order_separation s ON s.order_id=o.id WHERE o.channel='shopee' AND o.deleted_at IS NULL AND o.status<>'cancelado' AND s.separation_status='preparing';
  FOR v_id IN SELECT o.id FROM public.orders o JOIN public.order_separation s ON s.order_id=o.id WHERE o.channel='shopee' AND o.deleted_at IS NULL AND o.status<>'cancelado' AND s.separation_status='preparing' ORDER BY o.created_at,o.id LIMIT 200 LOOP
   v_rows:=v_rows||jsonb_build_array(ope_economic_private.shopee_dispatch_check(v_id,true));
  END LOOP;
 ELSE
  v_count:=cardinality(p_references);
  FOREACH v_ref IN ARRAY p_references LOOP
   SELECT id INTO v_id FROM public.orders WHERE internal_order_number=v_ref;
   IF NOT FOUND THEN v_result:=jsonb_build_object('reference',v_ref,'state','review','reason','Pedido não encontrado');
   ELSIF p_apply THEN v_result:=ope_economic_private.shopee_dispatch_apply(v_id,true);
   ELSE v_result:=ope_economic_private.shopee_dispatch_check(v_id,true); END IF;
   v_rows:=v_rows||jsonb_build_array(v_result||jsonb_build_object('reference',v_ref));
  END LOOP;
 END IF;
 RETURN jsonb_build_object('automaticActive',coalesce(v_job,false),'count',v_count,'results',v_rows);
END $admin$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_shopee_dispatch_reconcile(p_references text[],p_apply boolean)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $wrapper$
 SELECT ope_economic_private.shopee_dispatch_admin(p_references,p_apply)
$wrapper$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.run_shopee_dispatch_auto(p_not_before timestamptz)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $worker$
DECLARE v_id uuid; v_done integer:=0; v_result jsonb;
BEGIN
 IF p_not_before IS NULL OR NOT isfinite(p_not_before) THEN RAISE EXCEPTION 'Marco prospectivo obrigatório'; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtext('ope-shopee-confirmed-dispatch')) THEN RETURN 0; END IF;
 -- Only orders created after activation, with an already printed separation and
 -- a new official delivery-state snapshot. Older orders require explicit recovery.
 FOR v_id IN WITH checked AS MATERIALIZED (
   SELECT o.id,o.created_at,ope_economic_private.shopee_dispatch_check(o.id,false) proof
   FROM public.orders o JOIN public.order_separation s ON s.order_id=o.id
   WHERE o.channel='shopee' AND o.deleted_at IS NULL AND o.status<>'cancelado'
    AND o.operational_status='preparing' AND s.separation_status='preparing' AND s.first_printed_at IS NOT NULL
  ) SELECT id FROM checked WHERE proof->>'state'='ready'
   AND ope_economic_private.shopee_dispatch_prospective(id,p_not_before,proof)
  ORDER BY created_at,id LIMIT 25 LOOP
  v_result:=ope_economic_private.shopee_dispatch_apply(v_id,false,p_not_before);
  IF v_result->>'state'='finalized' THEN v_done:=v_done+1; END IF;
 END LOOP;
 RETURN v_done;
END $worker$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.shopee_dispatch_check(uuid,boolean),ope_economic_private.shopee_dispatch_prospective(uuid,timestamptz,jsonb),ope_economic_private.shopee_dispatch_apply(uuid,boolean,timestamptz),ope_economic_private.run_shopee_dispatch_auto(timestamptz) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.shopee_dispatch_admin(text[],boolean),public.ope_shopee_dispatch_reconcile(text[],boolean) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ope_economic_private.shopee_dispatch_admin(text[],boolean),public.ope_shopee_dispatch_reconcile(text[],boolean) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.shopee_dispatch_set_active(p_active boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $toggle$
DECLARE v_job bigint;
BEGIN
 IF p_active IS NULL OR auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador')
 THEN RAISE EXCEPTION 'Ajuste disponível à gestão empresarial'; END IF;
 SELECT jobid INTO v_job FROM cron.job WHERE jobname='ope-shopee-confirmed-dispatch';
 IF NOT FOUND THEN RAISE EXCEPTION 'Automação ainda não cadastrada'; END IF;
 PERFORM cron.alter_job(v_job,active=>p_active);
END $toggle$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_shopee_dispatch_set_active(p_active boolean)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $toggle_wrapper$
 SELECT ope_economic_private.shopee_dispatch_set_active(p_active)
$toggle_wrapper$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.shopee_dispatch_set_active(boolean),public.ope_shopee_dispatch_set_active(boolean) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ope_economic_private.shopee_dispatch_set_active(boolean),public.ope_shopee_dispatch_set_active(boolean) TO authenticated;
--> statement-breakpoint
DO $schedule$
DECLARE v_cutoff timestamptz:=now(); v_job bigint;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='ope-shopee-confirmed-dispatch') THEN
  v_job:=cron.schedule('ope-shopee-confirmed-dispatch','*/5 * * * *',format('SELECT ope_economic_private.run_shopee_dispatch_auto(%L::timestamptz);',v_cutoff));
  -- Activation is separate and visible in the manager UI after deployment proof.
  PERFORM cron.alter_job(v_job,active=>false);
 END IF;
END $schedule$;
