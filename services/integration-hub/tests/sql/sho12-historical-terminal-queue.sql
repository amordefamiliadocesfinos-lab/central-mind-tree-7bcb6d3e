-- Reuse configured progression fixture and released lease.
DO $history$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; b uuid:='f81cb160-badf-4382-863e-b8fd78bdfe7a';
 cut bigint; sn text; payload jsonb; x jsonb; old_time timestamptz:=clock_timestamp()-interval '2 hours'; marker uuid:=gen_random_uuid(); oid uuid; shop bigint;
BEGIN
 cut:=(public.admit_shopee_cycle_policy(a,'discover')->>'history_cutoff')::bigint;
 shop:=(public.admit_shopee_cycle_policy(a,'discover')->>'shop_id')::bigint;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 FOREACH sn IN ARRAY ARRAY['HISTDONE01','HISTACTIVE1','HISTUNCERT1','HISTFOREIGN1','HISTNEWEST1'] LOOP
  INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_checked_at,last_code,recovery_lease)
  VALUES(CASE WHEN sn='HISTFOREIGN1' THEN b ELSE a END,sn,'pending',old_time,'d11_preflight_reconciliation_refused',marker);
  payload:=jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object('order_sn',sn,'create_time',cut-1,'order_status',CASE WHEN sn='HISTACTIVE1' THEN 'READY_TO_SHIP' ELSE 'COMPLETED' END))));
  INSERT INTO public.marketplace_raw_snapshots(source,environment,channel_account_id,external_entity_type,external_entity_id,endpoint,payload,payload_hash,observed_at)
  VALUES('shopee_open_platform','live',CASE WHEN sn='HISTFOREIGN1' THEN b ELSE a END,'order',sn,'/api/v2/order/get_order_detail',payload,encode(sha256(convert_to(payload::text,'UTF8')),'hex'),old_time);
  IF sn='HISTNEWEST1' THEN
   payload:=jsonb_set(payload,'{response,order_list,0,order_status}','"READY_TO_SHIP"');
   INSERT INTO public.marketplace_raw_snapshots(source,environment,channel_account_id,external_entity_type,external_entity_id,endpoint,payload,payload_hash,observed_at)
   VALUES('shopee_open_platform','live',a,'order',sn,'/api/v2/order/get_order_detail',payload,encode(sha256(convert_to(payload::text,'UTF8')),'hex'),old_time+interval '1 second');
  END IF;
 END LOOP;
 INSERT INTO public.orders(channel_account_id,order_number,channel,sale_origin,status,operational_status)
 VALUES(a,'HISTUNCERT1','shopee','shopee_open_platform','pendente','todo') RETURNING id INTO oid;
 INSERT INTO public.shopee_shipping_document_attempts(channel_account_id,order_id,shop_id,order_sn,package_number,document_type,request_hash,state,resolved_at,outcome_source)
 VALUES(a,oid,shop,'HISTUNCERT1','PKG1','NORMAL_AIR_WAYBILL',repeat('b',64),'uncertain',old_time,'transport_uncertain');
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'candidate_order_sn' IS NOT NULL THEN RAISE EXCEPTION 'historical selection changed %',x; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn='HISTDONE01' AND state='complete' AND last_code='historical_external_terminal_reconciled' AND recovery_lease=marker AND last_checked_at=old_time) THEN RAISE EXCEPTION 'terminal history not closed or evidence changed'; END IF;
 IF (SELECT count(*) FROM public.shopee_cycle_orders WHERE order_sn IN ('HISTACTIVE1','HISTUNCERT1','HISTFOREIGN1','HISTNEWEST1') AND state='pending')<>4 THEN RAISE EXCEPTION 'nonterminal, uncertain or foreign history changed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts WHERE order_id=oid AND state='uncertain') THEN RAISE EXCEPTION 'claim changed'; END IF;
END $history$;
\echo SHO_F12_HISTORICAL_TERMINAL_QUEUE_PASS
