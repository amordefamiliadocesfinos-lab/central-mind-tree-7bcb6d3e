-- Actual D11 and Push migration contracts in disposable database. No Shopee HTTP.
DO $a2$
DECLARE a uuid; b uuid:='f81cb160-badf-4382-863e-b8fd78bdfe7a'; ids uuid[]:=ARRAY[
 'd26c7a30-aa4a-4441-8012-600d70453689'::uuid,b,'8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid,'b4027369-5abf-4ac1-ab24-862334fae892'::uuid];
 k text; sn text:='A2FIXTURE001'; shop bigint; p jsonb; x jsonb; l uuid; m uuid; rev integer;
 stamp timestamptz; cutoff bigint; epoch bigint; since timestamptz:=clock_timestamp()-interval '1 minute';
 ph text; payload jsonb; raw uuid; obs uuid; win jsonb; i integer:=0;
BEGIN
 -- The fixture simulates a clean scheduler boundary. No production data.
 UPDATE public.shopee_cycle_state SET lease_id=NULL,lease_expires_at=NULL,candidate_order_sn=NULL,d11_next_discovery=false WHERE channel_account_id=ANY(ids);
 FOREACH a IN ARRAY ids LOOP
  i:=i+1; k:=repeat(i::text,64);
  p:=public.admit_shopee_cycle_policy(a,'discover');
  IF p IS NULL THEN RAISE EXCEPTION 'fixture policy missing %',a; END IF;
  shop:=(p->>'shop_id')::bigint; rev:=(p->>'revision')::integer; cutoff:=(p->>'history_cutoff')::bigint;
  epoch:=floor(extract(epoch FROM clock_timestamp()))::bigint;
  INSERT INTO shopee_push_private.accept_scope(account_id,shop_id) VALUES(a,shop);
  SET LOCAL ROLE service_role;
  x:=public.accept_shopee_push_shadow_event(k,2047685,shop,sn,'READY_TO_SHIP',epoch,epoch);
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'stored' THEN RAISE EXCEPTION 'push storage %',x; END IF;
  -- Synthetic dispatch/Shadow receipts, actual ingress and A2 contracts.
  UPDATE shopee_push_private.outbox SET dispatch_state='dispatched',dispatched_at=clock_timestamp() WHERE event_key=k;
  INSERT INTO shopee_push_private.shadow_work(event_key,generation,status,observed_at,result_code)
   VALUES(k,1,'completed',clock_timestamp(),'shadow_busy');
  SELECT jsonb_build_array(time_from,time_to,cursor,d11_next_discovery) INTO win FROM public.shopee_cycle_state WHERE channel_account_id=a;
  SET LOCAL ROLE service_role;
  IF public.shopee_d11_push_event('reserve',k,ARRAY[gen_random_uuid()],since)->>'status' IS DISTINCT FROM 'ignored' THEN RAISE EXCEPTION 'foreign allowed'; END IF;
  x:=public.shopee_d11_push_event('reserve',k,ids,since);
  IF x->>'status' IS DISTINCT FROM 'reading' OR x->>'channel_account_id' IS DISTINCT FROM a::text OR x->>'order_sn' IS DISTINCT FROM sn THEN RAISE EXCEPTION 'read acquire %',x; END IF;
  l:=(x->>'lease_id')::uuid;
  IF public.shopee_d11_push_event('reserve',k,ids,since)->>'status' IS DISTINCT FROM 'retry' THEN RAISE EXCEPTION 'duplicate lease'; END IF;
  IF public.acquire_shopee_engine_preflight(a)->>'status' IS DISTINCT FROM 'busy' THEN RAISE EXCEPTION 'scheduler overlapping'; END IF;
  IF public.shopee_d11_push_event('finish_read',k,ids,since,l,repeat('a',64))->>'status' IS DISTINCT FROM 'refused' THEN RAISE EXCEPTION 'missing raw allowed'; END IF;
  RESET ROLE;
  IF EXISTS(SELECT 1 FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=sn) THEN RAISE EXCEPTION 'Push alone enqueued'; END IF;
  -- Old version is not sufficient to consume a newer event.
  payload:=jsonb_build_object('request_id','a2_stale_'||i,'response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object(
   'order_sn',sn,'order_status','READY_TO_SHIP','create_time',cutoff+1,'update_time',epoch-1,'split_up',false,
   'package_list',jsonb_build_array(jsonb_build_object('package_number','PKG1','logistics_status','LOGISTICS_READY'))))));
  ph:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
  INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
   VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,clock_timestamp(),payload);
  SET LOCAL ROLE service_role;
  IF public.shopee_d11_push_event('finish_read',k,ids,since,l,ph)->>'status' IS DISTINCT FROM 'refused' THEN RAISE EXCEPTION 'stale proof allowed'; END IF;
  RESET ROLE;
  payload:=jsonb_set(payload,'{response,order_list,0,update_time}',to_jsonb(epoch))||jsonb_build_object('request_id','a2_fresh_'||i);
  ph:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
  INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
   VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,clock_timestamp(),payload);
  SET LOCAL ROLE service_role;
  x:=public.shopee_d11_push_event('finish_read',k,ids,since,l,ph);
  IF x->>'status' IS DISTINCT FROM 'ready' THEN RAISE EXCEPTION 'admission %',x; END IF;
  RESET ROLE;
  IF (SELECT jsonb_build_array(time_from,time_to,cursor,d11_next_discovery) FROM public.shopee_cycle_state WHERE channel_account_id=a) IS DISTINCT FROM win THEN RAISE EXCEPTION 'poll cursor/turn changed'; END IF;
  SET LOCAL ROLE service_role;
  x:=public.shopee_d11_push_event('reserve',k,ids,since);
  IF x->>'status' IS DISTINCT FROM 'processing' OR x->>'candidate_order_sn' IS DISTINCT FROM sn OR x->>'channel_account_id' IS DISTINCT FROM a::text THEN RAISE EXCEPTION 'processing %',x; END IF;
  m:=(x->>'lease_id')::uuid;
  IF m=l THEN RAISE EXCEPTION 'lease reused'; END IF;
  IF public.shopee_d11_push_event('reserve',k,ids,since)->>'status' IS DISTINCT FROM 'retry' THEN RAISE EXCEPTION 'duplicate processing'; END IF;
  RESET ROLE;
  stamp:=clock_timestamp();payload:=payload||jsonb_build_object('request_id','a2_preflight_'||i);
  ph:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
  INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
   VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,stamp,payload);
  SET LOCAL ROLE service_role;
  x:=public.record_shopee_cycle_observation(a,m,rev,shop,sn,ph,payload,'a2_preflight_'||i,stamp,clock_timestamp());
  IF x->>'status' IS DISTINCT FROM 'observation_recorded' THEN RAISE EXCEPTION 'fresh existing D11 observation %',x; END IF;
  x:=public.finish_shopee_d11_preflight(a,m,rev,sn,'d11_effect_pending');
  IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'existing D11 finish %',x; END IF;
  IF public.shopee_d11_push_event('ack',k,ids,since,m)->>'status' IS DISTINCT FROM 'done' THEN RAISE EXCEPTION 'receipt missing'; END IF;
  IF public.shopee_d11_push_event('reserve',k,ids,since)->>'status' IS DISTINCT FROM 'done' THEN RAISE EXCEPTION 'replay failed'; END IF;
  IF public.shopee_push_worker_receipt(k)->>'d11Phase' IS DISTINCT FROM 'done' THEN RAISE EXCEPTION 'wake receipt missing'; END IF;
  RESET ROLE;
 END LOOP;
 IF (SELECT count(*) FROM public.shopee_cycle_orders WHERE channel_account_id=ANY(ids) AND order_sn=sn)<>4 THEN RAISE EXCEPTION 'cross-account isolation'; END IF;
 IF EXISTS(SELECT 1 FROM public.orders WHERE channel_account_id=ANY(ids) AND order_number=sn)
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=ANY(ids) AND order_sn=sn)
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts WHERE channel_account_id=ANY(ids) AND order_sn=sn) THEN RAISE EXCEPTION 'Push alone produced commercial effect'; END IF;
 IF has_function_privilege('anon','public.shopee_d11_push_event(text,text,uuid[],timestamptz,uuid,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.shopee_d11_push_event(text,text,uuid[],timestamptz,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'RPC exposed'; END IF;
END $a2$;
