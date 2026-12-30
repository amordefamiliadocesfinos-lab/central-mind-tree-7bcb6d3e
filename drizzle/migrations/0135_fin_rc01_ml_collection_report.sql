-- FIN-RC01 E4: Mercado Pago collection report -> existing receivables only.
-- No bank movements, settlements, receipt creation or historical reconstruction.
CREATE OR REPLACE FUNCTION fin_mc_private.rc01_ml_collection_matches(o public.orders,r jsonb)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT coalesce(
  (nullif(r->>'operation_id','') IS NOT NULL AND o.marketplace_metadata->'fin_op_marketplace_v1'->>'mp_operation_id'=r->>'operation_id')
  OR (nullif(r->>'order_id','') IS NOT NULL AND (
   o.marketplace_metadata->'fin_op_marketplace_v1'->>'mp_report_order_id'=r->>'order_id'
   OR o.marketplace_metadata->'fin_op_marketplace_v1'->>'sale_report_order_id'=r->>'order_id'
   OR o.order_number='ML-'||(r->>'order_id') OR o.order_number=r->>'order_id'))
  OR (nullif(r->>'external_reference','') IS NOT NULL AND (
   o.order_number='ML-ENV-'||(r->>'external_reference')
   OR o.operational_destination_details->'mercado_livre_pdf'->>'shipment_id'=r->>'external_reference'
   OR o.marketplace_metadata->'fin_op_marketplace_v1'->>'shipment_id'=r->>'external_reference'))
  OR (nullif(r->>'tracking_number','') IS NOT NULL AND (
   coalesce(o.operational_destination_details->'mercado_livre_pdf'->'item_identifiers','[]'::jsonb) ? (r->>'tracking_number')
   OR o.marketplace_metadata->'fin_op_marketplace_v1'->>'tracking_number'=r->>'tracking_number')),false);
$$;
REVOKE ALL ON FUNCTION fin_mc_private.rc01_ml_collection_matches(public.orders,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fin_rc01_ml_collection_v1(p_shop uuid,p_file text,p_sha text,p_date date,p_rows jsonb,p_tokens jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,fin_mc_private AS $$
DECLARE
 ctx constant uuid:='10000000-0000-4000-8000-000000000001';
 ml_platform constant uuid:='d4c36799-b1cd-43e5-b9fa-0ab310e45b41';
 actor uuid:=auth.uid();
 row_item record; r jsonb; row_result jsonb; results jsonb:='[]'::jsonb;
 candidates uuid[]; receipts uuid[]; o public.orders%ROWTYPE; e public.financial_entries%ROWTYPE;
 doc jsonb; prior_fin jsonb; new_fin jsonb; new_doc jsonb;
 op text; sale text; release_day date; created_day date; approved_day date;
 net numeric; gross numeric; fee numeric; platform_fee numeric; freight numeric; coupon numeric; financing numeric;
 difference numeric; prev_day date; prior_hash text; token text; reason text; status text;
BEGIN
 IF actor IS NULL OR NOT public.fin_mc_can_access(ctx,false) THEN
  RAISE EXCEPTION 'business_scope_required' USING ERRCODE='42501';
 END IF;
 IF p_tokens IS NOT NULL AND fin_e3_card_private.lock_owner_capability() IS NULL THEN
  RAISE EXCEPTION 'finance_owner_required' USING ERRCODE='42501';
 END IF;
 IF p_shop IS NULL OR NOT EXISTS(SELECT 1 FROM public.channel_accounts a WHERE a.id=p_shop AND a.platform_id=ml_platform AND a.is_active)
  OR p_file IS NULL OR length(p_file)>250 OR trim(p_file)='' OR p_sha IS NULL OR p_sha!~'^[0-9a-f]{64}$'
  OR p_date IS NULL OR p_date>current_date OR p_date<'2020-01-01'::date
  OR jsonb_typeof(p_rows) IS DISTINCT FROM 'array'
  OR (p_tokens IS NOT NULL AND jsonb_typeof(p_tokens) IS DISTINCT FROM 'object') THEN
   RAISE EXCEPTION 'invalid_collection_report';
 END IF;
 IF jsonb_array_length(p_rows) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid_collection_size';END IF;
 -- Serialize imports. The receipt is also locked before evaluating existing bank facts.
 IF p_tokens IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('fin-rc01-ml-collection-v1',0));END IF;
 FOR row_item IN SELECT value,ordinality FROM jsonb_array_elements(p_rows) WITH ORDINALITY LOOP
  r:=row_item.value; op:=coalesce(r->>'operation_id','');sale:=coalesce(r->>'order_id','');
  row_result:=jsonb_build_object('operation_id',left(op,80));
  status:='review';reason:='invalid_row';
  BEGIN
   IF jsonb_typeof(r) IS DISTINCT FROM 'object' OR op!~'^[0-9]{6,30}$' OR sale!~'^[0-9]{6,30}$'
    OR r->>'marketplace' IS DISTINCT FROM 'MELI' OR r->>'operation_type' IS DISTINCT FROM 'regular_payment'
    OR r->>'status' IS DISTINCT FROM 'approved' OR r->>'status_detail' IS DISTINCT FROM 'accredited'
    OR r->>'disputed' IS DISTINCT FROM 'false' OR r->>'refunded_cents' IS DISTINCT FROM '0'
    OR coalesce(r->>'external_reference','')!~'^[A-Za-z0-9_-]{0,120}$'
    OR coalesce(r->>'tracking_number','')!~'^[A-Za-z0-9_-]{0,120}$'
    OR length(coalesce(r->>'item_id',''))>100 OR length(coalesce(r->>'sku',''))>100 OR length(coalesce(r->>'shipment_status',''))>80
    OR EXISTS(SELECT 1 FROM unnest(ARRAY['gross_cents','net_cents','mp_fee_cents','platform_fee_cents','shipping_cents','coupon_cents','financing_cents']) key WHERE coalesce(r->>key,'')!~'^-?[0-9]{1,12}$')
    OR coalesce(r->>'created_date','')!~'^\d{4}-\d{2}-\d{2}$'
    OR coalesce(r->>'approved_date','')!~'^\d{4}-\d{2}-\d{2}$'
    OR coalesce(r->>'release_date','')!~'^\d{4}-\d{2}-\d{2}$'
   THEN results:=results||jsonb_build_array(row_result||jsonb_build_object('status',status,'reason',reason));CONTINUE;END IF;
   net:=(r->>'net_cents')::numeric;gross:=(r->>'gross_cents')::numeric;
   fee:=(r->>'mp_fee_cents')::numeric;platform_fee:=(r->>'platform_fee_cents')::numeric;
   freight:=(r->>'shipping_cents')::numeric;coupon:=(r->>'coupon_cents')::numeric;financing:=(r->>'financing_cents')::numeric;
   release_day:=(r->>'release_date')::date;created_day:=(r->>'created_date')::date;approved_day:=(r->>'approved_date')::date;
   IF net<=0 OR gross<net OR created_day>approved_day OR approved_day>p_date OR release_day<approved_day
    OR created_day<'2020-01-01'::date OR release_day>p_date+366
    OR fee>0 OR platform_fee>0 OR freight>0 OR financing>0
   THEN results:=results||jsonb_build_array(row_result||jsonb_build_object('status',status,'reason',reason));CONTINUE;END IF;
  EXCEPTION WHEN invalid_text_representation OR datetime_field_overflow OR invalid_datetime_format OR numeric_value_out_of_range THEN
   results:=results||jsonb_build_array(row_result||jsonb_build_object('status',status,'reason',reason));CONTINUE;
  END;
  row_result:=row_result||jsonb_build_object('net_cents',net,'release_date',release_day);
  IF (SELECT count(*) FROM jsonb_array_elements(p_rows) x WHERE x->>'operation_id'=op OR x->>'order_id'=sale)<>1 THEN
   results:=results||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','duplicate_report'));CONTINUE;END IF;
  SELECT array_agg(z.id ORDER BY z.id) INTO candidates FROM public.orders z
   WHERE z.channel='mercado_livre' AND fin_mc_private.rc01_ml_collection_matches(z,r);
  IF coalesce(cardinality(candidates),0)=0 THEN
   -- A registered transfer is a separate financial fact, not a new order.
   reason:=CASE WHEN EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.context_id=ctx AND m.import_external_id=op) THEN 'bank_fact' ELSE 'no_order' END;
   results:=results||jsonb_build_array(row_result||jsonb_build_object('status','not_found','reason',reason));CONTINUE;END IF;
  IF cardinality(candidates)<>1 THEN results:=results||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','ambiguous_identity'));CONTINUE;END IF;
  SELECT * INTO o FROM public.orders z WHERE z.id=candidates[1] FOR UPDATE;
  IF o.channel_account_id IS DISTINCT FROM p_shop OR o.channel IS DISTINCT FROM 'mercado_livre' OR NOT fin_mc_private.rc01_ml_collection_matches(o,r) THEN
   results:=results||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','ambiguous_identity'));CONTINUE;END IF;
  row_result:=row_result||jsonb_build_object('order_number',coalesce(o.internal_order_number,o.order_number));
  IF o.deleted_at IS NOT NULL OR o.status IN ('cancelado','cancelled','devolvido','refunded') OR o.operational_status='cancelled' THEN
   results:=results||jsonb_build_array(row_result||jsonb_build_object('status','preserved','reason','receipt_protected'));CONTINUE;END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(p_rows) x WHERE fin_mc_private.rc01_ml_collection_matches(o,x))<>1 THEN
   results:=results||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','multiple_payments'));CONTINUE;END IF;
  doc:=coalesce(o.marketplace_metadata->'fin_op_marketplace_v1','{}'::jsonb);
  prior_fin:=coalesce(doc->'financial','{}'::jsonb);
  IF jsonb_typeof(doc)<>'object' OR jsonb_typeof(prior_fin)<>'object'
   OR (nullif(doc->>'mp_operation_id','') IS NOT NULL AND doc->>'mp_operation_id'<>op)
   OR (nullif(doc->>'mp_report_order_id','') IS NOT NULL AND doc->>'mp_report_order_id'<>sale)
  THEN results:=results||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','identity_conflict'));CONTINUE;END IF;
  IF EXISTS(SELECT 1 FROM public.orders d WHERE d.id<>o.id AND (d.marketplace_metadata->'fin_op_marketplace_v1'->>'mp_operation_id'=op OR d.marketplace_metadata->'fin_op_marketplace_v1'->>'mp_report_order_id'=sale)) THEN
   results:=results||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','duplicate_operation'));CONTINUE;END IF;
  SELECT array_agg(f.id ORDER BY f.id) INTO receipts FROM public.financial_entries f
   WHERE f.order_id=o.id AND f.context_id=ctx AND f.type='receber' AND f.lifecycle_status='active';
  IF coalesce(cardinality(receipts),0)<>1 THEN
   results:=results||jsonb_build_array(row_result||jsonb_build_object('status','preserved','reason','no_active_receivable'));CONTINUE;END IF;
  SELECT * INTO e FROM public.financial_entries f WHERE f.id=receipts[1] FOR UPDATE;
  row_result:=row_result||jsonb_build_object('entry_id',e.id,'old_cents',e.value*100,'old_due',e.due_date);
  IF e.context_id IS DISTINCT FROM ctx OR e.order_id IS DISTINCT FROM o.id OR e.type IS DISTINCT FROM 'receber'
   OR e.lifecycle_status IS DISTINCT FROM 'active' OR e.sales_channel IS DISTINCT FROM 'mercado_livre' OR e.channel_account_id IS DISTINCT FROM p_shop OR e.platform_id IS DISTINCT FROM ml_platform
   OR e.parent_entry_id IS NOT NULL OR e.value IS NULL OR e.value<=0 OR e.value<>round(e.value,2)
   OR e.value_paid IS DISTINCT FROM 0 OR e.value_supplier_credit IS DISTINCT FROM 0 OR e.value_historical_settlement IS DISTINCT FROM 0 OR e.payment_date IS NOT NULL OR e.is_conciliated IS DISTINCT FROM false
   OR (nullif(e.import_external_id,'') IS NOT NULL AND e.import_external_id<>op)
   OR coalesce(prior_fin->>'release_state','forecast_not_bank_confirmed')<>'forecast_not_bank_confirmed'
   OR EXISTS(SELECT 1 FROM public.financial_entries d WHERE d.id<>e.id AND (d.import_external_id=op OR (d.order_id=o.id AND d.type='receber' AND d.lifecycle_status='active') OR d.parent_entry_id=e.id))
   OR EXISTS(SELECT 1 FROM public.marketplace_settlement_orders s WHERE s.order_id=o.id)
   OR EXISTS(SELECT 1 FROM public.financial_order_links l WHERE l.order_id=o.id OR l.financial_entry_id=e.id)
  THEN results:=results||jsonb_build_array(row_result||jsonb_build_object('status','preserved','reason','receipt_protected'));CONTINUE;END IF;
  IF EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.entry_id=e.id OR m.import_external_id=op) THEN
   results:=results||jsonb_build_array(row_result||jsonb_build_object('status','preserved','reason','bank_fact'));CONTINUE;END IF;
  -- No stale report can overwrite a different previously identified liquid/date.
  IF prior_fin->>'mp_report_net' IS NOT NULL AND
    (prior_fin->>'mp_report_net' IS DISTINCT FROM (net/100)::text OR prior_fin->>'reported_release_date' IS DISTINCT FROM release_day::text)
  THEN
   BEGIN
    IF (prior_fin->>'mp_report_net')::numeric=net/100 AND prior_fin->>'reported_release_date'=release_day::text THEN prev_day:=NULL;
    ELSE
     prev_day:=greatest((doc->>'payment_report_as_of')::date,(doc->>'release_update_report_as_of')::date,(doc->>'collection_report_as_of')::date);
     IF prev_day IS NULL OR p_date<=prev_day THEN
      results:=results||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','stale_report'));CONTINUE;
     END IF;
    END IF;
   EXCEPTION WHEN OTHERS THEN
    results:=results||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','source_unavailable'));CONTINUE;
   END;
  END IF;
  IF doc->>'mp_operation_id'=op AND doc->>'mp_report_order_id'=sale AND prior_fin->>'release_state'='forecast_not_bank_confirmed'
   AND prior_fin->>'reported_release_date'=release_day::text AND coalesce(prior_fin->>'mp_report_net','')~'^\d+(\.\d+)?$'
   AND (prior_fin->>'mp_report_net')::numeric=net/100 AND e.value=net/100 AND e.due_date=release_day
  THEN results:=results||jsonb_build_array(row_result||jsonb_build_object('status','unchanged','reason','already_current'));CONTINUE;END IF;
  token:=md5(jsonb_build_array(p_shop,p_sha,p_date,r,o.id,o.channel_account_id,o.updated_at,doc,e.id,e.updated_at,e.value,e.due_date,e.original_due_date,e.account_id)::text);
  IF p_tokens IS NULL THEN results:=results||jsonb_build_array(row_result||jsonb_build_object('status','eligible','reason','exact_identity','token',token));CONTINUE;END IF;
  IF p_tokens->>op IS DISTINCT FROM token THEN
   results:=results||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','changed_since_preview'));CONTINUE;END IF;
  difference:=net-(gross+fee+platform_fee+freight+coupon+financing);
  new_fin:=prior_fin||jsonb_build_object('mp_report_net',net/100,'reported_release_date',release_day,'release_state','forecast_not_bank_confirmed',
   'product_gross',gross/100,'mp_fee',-fee/100,'mp_platform_fee',-platform_fee/100,'mp_shipping',-freight/100,'coupon_fee_signed',coupon/100,'financing_fee',-financing/100,
   'mp_fee_breakdown_unexplained_difference',difference/100,'payment_status','approved','payment_detail','accredited','refund_amount',0);
  prior_hash:=coalesce(doc->>'collection_report_sha256',doc->>'release_update_report_sha256',doc->>'source_payments_sha256');
  new_doc:=doc||jsonb_build_object(
   'schema',coalesce(doc->>'schema','fin_op_marketplace_collection_v1'),
   'authority',coalesce(doc->>'authority','relatorio_original_loja_canonica_identidade_exata'),
   'mp_operation_id',op,'mp_report_order_id',sale,'mp_shipment_status',r->>'shipment_status',
   'collection_report_file',p_file,'collection_report_sha256',p_sha,'collection_report_as_of',p_date,
   'collection_previous_report_sha256',prior_hash,'collection_confirmed_by',actor,'collection_match_method','identidade exata e loja canônica; sem baixa',
   'collection_reference',r->>'external_reference','collection_tracking_number',r->>'tracking_number',
   'collection_listing_id',r->>'item_id','collection_sku',r->>'sku','collection_sale_date',created_day,
   'original_receivable_id',coalesce(doc->>'original_receivable_id',e.id::text),
   'original_core_value',coalesce(doc->'original_core_value',to_jsonb(e.value)),
   'original_core_due_date',coalesce(doc->'original_core_due_date',to_jsonb(e.due_date)),
   'financial',new_fin);
  UPDATE public.orders SET marketplace_metadata=jsonb_set(coalesce(marketplace_metadata,'{}'::jsonb),'{fin_op_marketplace_v1}',new_doc,true),updated_at=now() WHERE id=o.id;
  UPDATE public.financial_entries SET value=net/100,due_date=release_day,updated_at=now(),notes=concat_ws(E'\n',nullif(notes,''),format(
   'FIN-RC01 — Relatório Mercado Pago %s, SHA-256 %s, operação %s, venda %s. Recebível anterior %s (%s); líquido %s (%s). Sem baixa ou movimento bancário.',p_file,p_sha,op,sale,e.value,e.due_date,net/100,release_day))
   WHERE id=e.id AND context_id=ctx;
  results:=results||jsonb_build_array(row_result||jsonb_build_object('status','updated','reason','exact_identity'));
 END LOOP;
 RETURN jsonb_build_object('contract','fin-rc01-ml-collection-v1','rows',results);
END;
$$;
REVOKE ALL ON FUNCTION public.fin_rc01_ml_collection_v1(uuid,text,text,date,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_rc01_ml_collection_v1(uuid,text,text,date,jsonb,jsonb) TO authenticated;
