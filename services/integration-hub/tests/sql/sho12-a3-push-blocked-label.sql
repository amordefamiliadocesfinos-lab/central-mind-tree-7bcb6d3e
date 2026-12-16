-- Disposable proof of Push-triggered existing label-only reconciliation. No Shopee HTTP.
DO $push_recovery$
DECLARE a uuid:='8a8ad166-0317-4597-8be6-e43fb46b4d1b';
 b uuid:='f81cb160-badf-4382-863e-b8fd78bdfe7a';
 x jsonb; cfg jsonb; l uuid; obs uuid; attempt uuid; oid uuid; proof_id uuid;
 sn text; shop bigint; cut bigint; stamp timestamptz; payload jsonb; ph text; w text;
 hashes jsonb:='{}'; items jsonb:='[]'; list_hash text; i integer; raw uuid; original_attempt uuid;
 names text[]:=ARRAY['F063GOOD001','F063PKG0001','F063READY01','F063DOC0001','F063TERM001','F063DELETED','F063COMPLETE','F063WORKER01'];
 k text; good_key text; epoch bigint; m uuid; since timestamptz:=clock_timestamp()-interval '1 minute'; win jsonb;
BEGIN
 cfg:=jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',true,'label',true,'refresh',false),
 'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',(public.admit_shopee_cycle_policy(a,'intake')->>'history_cutoff')::bigint,
 'expires_at','infinity','fiscal_mode','pj_shopee_issuer','shipping_mode','simple_dropoff',
 'shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL');
 PERFORM set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
 SET LOCAL ROLE authenticated;
 x:=public.append_shopee_cycle_policy_revision(a,1,gen_random_uuid(),'configure',cfg,'fixture/f063');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'policy failed %',x; END IF;
 SELECT (p->>'shop_id')::bigint,(p->>'history_cutoff')::bigint INTO shop,cut
 FROM (SELECT public.admit_shopee_cycle_policy(a,'ship') p)v;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 FOREACH sn IN ARRAY names LOOP
  INSERT INTO public.orders(channel_account_id,order_number,channel,sale_origin,status,operational_status)
   VALUES(a,sn,'shopee','shopee_open_platform','pendente','todo') RETURNING id INTO oid;
  INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_checked_at)
   VALUES(a,sn,'pending',clock_timestamp()-interval '3 hours');
  UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
  SET LOCAL ROLE service_role;
  x:=public.acquire_shopee_engine_preflight(a);
  RESET ROLE;
  IF x->>'candidate_order_sn' IS DISTINCT FROM sn THEN RAISE EXCEPTION 'initial lease %',x; END IF;
  l:=(x->>'lease_id')::uuid; stamp:=clock_timestamp();
  payload:=jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object(
   'order_sn',sn,'create_time',cut+1,'order_status','READY_TO_SHIP','split_up',false,
   'package_list',jsonb_build_array(jsonb_build_object('package_number','PKG1','logistics_status','LOGISTICS_READY'))))));
  ph:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
  INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
   VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,stamp,payload);
  SET LOCAL ROLE service_role;
  x:=public.record_shopee_cycle_observation(a,l,2,shop,sn,ph,payload,'f063_original_'||sn,stamp,clock_timestamp());
  IF x->>'status' IS DISTINCT FROM 'observation_recorded' THEN RAISE EXCEPTION 'observation %',x; END IF;
  obs:=(x->>'observation_id')::uuid;
  x:=public.claim_shopee_cycle_effect(a,l,2,'ship',shop,sn,'PKG1',repeat('a',64),obs);
  IF x->>'status' IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'ship claim %',x; END IF;
  attempt:=(x->>'attempt_id')::uuid;
  x:=public.resolve_shopee_d11_evidenced(a,l,2,obs,'ship',attempt,repeat('a',64),'uncertain','transport_unknown');
  IF x->>'status' IS DISTINCT FROM 'resolved' THEN RAISE EXCEPTION 'resolve %',x; END IF;
  x:=public.finish_shopee_d11_preflight(a,l,2,sn,'d11_effect_requires_review');
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'quarantine %',x; END IF;
  IF sn=names[1] THEN original_attempt:=attempt; END IF;
  IF sn=names[4] THEN
   INSERT INTO public.shopee_shipping_document_attempts(channel_account_id,order_id,shop_id,order_sn,package_number,document_type,request_hash)
   VALUES(a,oid,shop,sn,'PKG1','NORMAL_AIR_WAYBILL',repeat('b',64));
  ELSIF sn=names[6] THEN
   UPDATE public.orders SET deleted_at=clock_timestamp() WHERE id=oid;
  ELSIF sn=names[7] THEN
   UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND order_sn=sn;
  ELSIF sn=names[8] THEN
   UPDATE public.shopee_cycle_orders SET last_code='worker_lost_requires_review' WHERE channel_account_id=a AND order_sn=sn;
  END IF;
 END LOOP;
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_code) VALUES(b,names[1],'blocked','d11_effect_requires_review');
 INSERT INTO shopee_push_private.accept_scope(account_id,shop_id) VALUES(a,shop);
 SELECT jsonb_build_array(time_from,time_to,cursor,d11_next_discovery) INTO win FROM public.shopee_cycle_state WHERE channel_account_id=a;
 FOR i IN 1..8 LOOP
  sn:=names[i]; k:=repeat(i::text,64); epoch:=floor(extract(epoch FROM clock_timestamp()))::bigint;
  SET LOCAL ROLE service_role;
  x:=public.accept_shopee_push_shadow_event(k,2047685,shop,sn,CASE WHEN i=3 THEN 'READY_TO_SHIP' ELSE 'PROCESSED' END,epoch,epoch);
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'stored' THEN RAISE EXCEPTION 'event storage %',x; END IF;
  UPDATE shopee_push_private.outbox SET dispatch_state='dispatched',dispatched_at=clock_timestamp() WHERE event_key=k;
  INSERT INTO shopee_push_private.shadow_work(event_key,generation,status,observed_at,result_code) VALUES(k,1,'completed',clock_timestamp(),'shadow_busy');
  SET LOCAL ROLE service_role;
  IF public.shopee_d11_push_event('reserve',k,ARRAY[b],since)->>'status' IS DISTINCT FROM 'ignored' THEN RAISE EXCEPTION 'foreign scope'; END IF;
  x:=public.shopee_d11_push_event('reserve',k,ARRAY[a],since);
  RESET ROLE;
  IF i IN (3,7,8) THEN
   IF x->>'status' IS DISTINCT FROM 'ignored' THEN RAISE EXCEPTION 'nonrecoverable queue admitted % %',i,x; END IF;
   CONTINUE;
  END IF;
  IF x->>'status' IS DISTINCT FROM 'reading' THEN RAISE EXCEPTION 'directed read % %',i,x; END IF;
  l:=(x->>'lease_id')::uuid;
  SET LOCAL ROLE service_role;
  IF public.acquire_shopee_engine_preflight(a)->>'status' IS DISTINCT FROM 'busy' THEN RAISE EXCEPTION 'overlap'; END IF;
  IF public.shopee_d11_push_event('finish_read',k,ARRAY[a],since,l,repeat('f',64))->>'status' IS DISTINCT FROM 'refused' THEN RAISE EXCEPTION 'missing proof accepted'; END IF;
  RESET ROLE;
  IF (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=sn) IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'notification alone reopened'; END IF;
  payload:=jsonb_build_object('request_id','a3_push_'||sn,'response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object(
   'order_sn',sn,'create_time',cut+1,'update_time',epoch,'order_status',CASE WHEN i=5 THEN 'SHIPPED' ELSE 'PROCESSED' END,'split_up',false,
   'package_list',jsonb_build_array(jsonb_build_object('package_number',CASE WHEN i=2 THEN 'PKG2' ELSE 'PKG1' END,
   'logistics_status',CASE WHEN i=5 THEN 'LOGISTICS_PICKUP_DONE' ELSE 'LOGISTICS_REQUEST_CREATED' END))))));
  -- The terminal fixture returns a newer official version than the event.
  IF i=5 THEN
   -- Same-second contradictory status is refused instead of reopening.
   NULL;
  END IF;
  ph:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
  INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
   VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,clock_timestamp(),payload) RETURNING id INTO raw;
  SET LOCAL ROLE service_role;
  x:=public.shopee_d11_push_event('finish_read',k,ARRAY[a],since,l,ph);
  IF i=5 THEN
   IF x->>'status' IS DISTINCT FROM 'refused' THEN RAISE EXCEPTION 'terminal contradiction accepted %',x; END IF;
   x:=public.shopee_d11_push_event('release_read',k,ARRAY[a],since,l);
   IF x->>'status' IS DISTINCT FROM 'retry' THEN RAISE EXCEPTION 'release %',x; END IF;
  ELSIF i=1 THEN
   IF x->>'status' IS DISTINCT FROM 'ready' THEN RAISE EXCEPTION 'positive admission %',x; END IF;
   proof_id:=raw; good_key:=k;
  ELSE
   IF x->>'status' IS DISTINCT FROM 'ignored' THEN RAISE EXCEPTION 'negative admission % %',i,x; END IF;
  END IF;
  RESET ROLE;
  IF (SELECT jsonb_build_array(time_from,time_to,cursor,d11_next_discovery) FROM public.shopee_cycle_state WHERE channel_account_id=a) IS DISTINCT FROM win THEN RAISE EXCEPTION 'poll cursor/turn changed'; END IF;
 END LOOP;
 IF (SELECT d11_reason FROM shopee_push_private.inbox WHERE event_key=good_key) IS DISTINCT FROM 'external_ship_reconciled' THEN RAISE EXCEPTION 'missing outcome reason'; END IF;
 IF (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=a AND order_sn=ANY(names))<>8 THEN RAISE EXCEPTION 'Push produced ship'; END IF;
 IF NOT EXISTS(SELECT FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=names[1]
  AND state='pending' AND last_code='d11_reobserve' AND d11_external_recovery_raw_id=proof_id
  AND d11_external_recovered_at IS NOT NULL AND recovery_lease IS NULL AND confirmation_missing_attempt IS NULL)
 THEN RAISE EXCEPTION 'positive recovery missing'; END IF;
 IF (SELECT count(*) FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=ANY(names[2:6]||ARRAY[names[8]]) AND state='blocked' AND d11_external_recovery_raw_id IS NULL)<>6
 OR (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=names[7]) IS DISTINCT FROM 'complete'
 OR (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=b AND order_sn=names[1]) IS DISTINCT FROM 'blocked'
 THEN RAISE EXCEPTION 'negative/cross-account case reopened'; END IF;
 IF NOT EXISTS(SELECT FROM public.shopee_shipping_arrangement_attempts WHERE id=original_attempt AND state='uncertain' AND outcome_source='transport_uncertain' AND resolved_at IS NOT NULL AND d11_evidence='transport_unknown')
 THEN RAISE EXCEPTION 'original attempt overwritten'; END IF;
 -- Recovery is explicitly label-only. The new processing lease must not
 -- authorize another ship even when its receipt would otherwise permit it.
 sn:=names[1];
 SET LOCAL ROLE service_role;
 x:=public.shopee_d11_push_event('reserve',good_key,ARRAY[a],since);
 IF x->>'status' IS DISTINCT FROM 'processing' OR x->>'candidate_order_sn' IS DISTINCT FROM sn THEN RAISE EXCEPTION 'continuation %',x; END IF;
 l:=(x->>'lease_id')::uuid;
 x:=public.claim_shopee_cycle_effect(a,l,2,'ship',shop,sn,'PKG1',repeat('d',64),gen_random_uuid());
 IF x->>'status' IS DISTINCT FROM 'policy_external_state_refused' THEN RAISE EXCEPTION 'ship gate %',x; END IF;
 RESET ROLE;
 stamp:=clock_timestamp();
 SELECT r.payload,r.payload_hash INTO payload,ph FROM public.marketplace_raw_snapshots r WHERE r.id=proof_id;
 SET LOCAL ROLE service_role;
 x:=public.record_shopee_cycle_observation(a,l,2,shop,sn,ph,payload,'f063_new_receipt',stamp,clock_timestamp());
 IF x->>'status' IS DISTINCT FROM 'observation_recorded' THEN RAISE EXCEPTION 'new receipt %',x; END IF;
 obs:=(x->>'observation_id')::uuid;
 x:=public.claim_shopee_cycle_effect(a,l,2,'label',shop,sn,'PKG1',repeat('e',64),obs);
 IF x->>'status' IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'label claim %',x; END IF;
 x:=public.resolve_shopee_d11_evidenced(a,l,2,obs,'label',(x->>'attempt_id')::uuid,repeat('e',64),'succeeded','acknowledged');
 IF x->>'status' IS DISTINCT FROM 'resolved' THEN RAISE EXCEPTION 'label resolution %',x; END IF;
 x:=public.finish_shopee_d11_preflight(a,l,2,sn,'d11_effect_pending');
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'label finish %',x; END IF;
 IF public.shopee_d11_push_event('ack',good_key,ARRAY[a],since,l)->>'status' IS DISTINCT FROM 'done' THEN RAISE EXCEPTION 'ack'; END IF;
 IF public.shopee_d11_push_event('reserve',good_key,ARRAY[a],since)->>'status' IS DISTINCT FROM 'done' THEN RAISE EXCEPTION 'replay'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=a AND order_sn=sn)<>1 THEN RAISE EXCEPTION 'ship duplication'; END IF;
 IF (SELECT d11_external_recovery_raw_id FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=sn) IS DISTINCT FROM proof_id THEN RAISE EXCEPTION 'marker lost'; END IF;
END $push_recovery$;
