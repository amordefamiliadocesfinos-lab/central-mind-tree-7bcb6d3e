-- Disposable proof of the actual discovery, claim and recovery contracts.
DO $f064$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689';
 b uuid:='f81cb160-badf-4382-863e-b8fd78bdfe7a';
 x jsonb; cfg jsonb; l uuid; obs uuid; attempt uuid; oid uuid; proof_id uuid;
 sn text; shop bigint; cut bigint; stamp timestamptz; payload jsonb; ph text; w text;
 hashes jsonb:='{}'; items jsonb:='[]'; list_hash text; i integer; raw uuid; original_attempt uuid;
 names text[]:=ARRAY['F064GOOD001','F064PKG0001','F064READY01','F064DOC0001','F064TERM001'];
BEGIN
 cfg:=jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',true,'label',true,'refresh',false),
 'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',floor(extract(epoch FROM clock_timestamp()))::bigint-120,
 'expires_at','infinity','fiscal_mode','cpf_no_invoice_step','shipping_mode','simple_dropoff',
 'shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL');
 PERFORM set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
 SET LOCAL ROLE authenticated;
 x:=public.append_shopee_cycle_policy_revision(a,1,gen_random_uuid(),'configure',cfg,'fixture/f064');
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
  x:=public.record_shopee_cycle_observation(a,l,2,shop,sn,ph,payload,'f064_original_'||sn,stamp,clock_timestamp());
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
  END IF;
 END LOOP;
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_code) VALUES(b,names[1],'blocked','d11_effect_requires_review');
 UPDATE public.shopee_cycle_state SET d11_next_discovery=true WHERE channel_account_id=a;
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'candidate_order_sn' IS NOT NULL THEN RAISE EXCEPTION 'discovery lease %',x; END IF;
 l:=(x->>'lease_id')::uuid;
 SET LOCAL ROLE service_role;
 x:=public.reserve_shopee_d11_blocked_probe(a,l,2);
 IF x->>'order_sn' IS DISTINCT FROM names[1] THEN RAISE EXCEPTION 'probe reserve %',x; END IF;
 IF public.reserve_shopee_d11_blocked_probe(a,l,2) IS NOT NULL THEN RAISE EXCEPTION 'duplicate reservation'; END IF;
 IF public.finish_shopee_d11_blocked_probe(a,l,2,names[1],repeat('e',64)) IS NOT NULL THEN RAISE EXCEPTION 'missing proof admitted'; END IF;
 RESET ROLE;
 SELECT 'update_time:'||time_from||'-'||time_to||':cursor:'||coalesce(cursor,'root') INTO w FROM public.shopee_cycle_state WHERE channel_account_id=a;
 FOR i IN 1..5 LOOP
  sn:=names[i];
  payload:=jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object(
   'order_sn',sn,'create_time',cut+1,'order_status',CASE i WHEN 3 THEN 'READY_TO_SHIP' WHEN 5 THEN 'SHIPPED' ELSE 'PROCESSED' END,'split_up',false,
   'package_list',jsonb_build_array(jsonb_build_object('package_number',CASE i WHEN 2 THEN 'PKG2' ELSE 'PKG1' END,
   'logistics_status',CASE i WHEN 3 THEN 'LOGISTICS_READY' WHEN 5 THEN 'LOGISTICS_PICKUP_DONE' ELSE 'LOGISTICS_REQUEST_CREATED' END))))));
  payload:=payload||jsonb_build_object('request_id','f064_discovery_'||sn);
  ph:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
  INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
   VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,clock_timestamp(),payload) RETURNING id INTO raw;
  IF i=1 THEN
   proof_id:=raw;
   SET LOCAL ROLE service_role;
   x:=public.finish_shopee_d11_blocked_probe(a,l,2,sn,ph);
   RESET ROLE;
   IF x->>'status' IS DISTINCT FROM 'recorded' OR x->>'recovered' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'directed recovery %',x; END IF;
  END IF;
  items:=items||jsonb_build_array(jsonb_build_object('order_sn',sn));
  hashes:=hashes||jsonb_build_object(sn,ph);
 END LOOP;
 list_hash:=repeat('c',64);
 INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
 VALUES(a,'shopee_open_platform','live','order_list','/api/v2/order/get_order_list',w,list_hash,clock_timestamp(),
 jsonb_build_object('response',jsonb_build_object('more',false,'order_list',items)));
 SET LOCAL ROLE service_role;
 x:=public.finish_shopee_d11_discovery(a,gen_random_uuid(),2,list_hash,hashes);
 IF x->>'status'='finished' THEN RAISE EXCEPTION 'stale lease admitted'; END IF;
 x:=public.finish_shopee_d11_discovery(a,l,2,list_hash,hashes-names[1]);
 IF x->>'status'='finished' THEN RAISE EXCEPTION 'incomplete page admitted'; END IF;
 x:=public.finish_shopee_d11_discovery(a,l,2,list_hash,hashes);
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'discovery %',x; END IF;
 IF NOT EXISTS(SELECT FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=names[1]
  AND state='pending' AND last_code='d11_reobserve' AND d11_external_recovery_raw_id=proof_id
  AND d11_external_recovered_at IS NOT NULL AND recovery_lease IS NULL AND confirmation_missing_attempt IS NULL)
 THEN RAISE EXCEPTION 'positive recovery missing'; END IF;
 IF (SELECT count(*) FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=ANY(names[2:5]) AND state='blocked' AND d11_external_recovery_raw_id IS NULL)<>4
 OR (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=b AND order_sn=names[1]) IS DISTINCT FROM 'blocked'
 THEN RAISE EXCEPTION 'negative/cross-account case reopened'; END IF;
 IF NOT EXISTS(SELECT FROM public.shopee_shipping_arrangement_attempts WHERE id=original_attempt AND state='uncertain' AND outcome_source='transport_uncertain' AND resolved_at IS NOT NULL AND d11_evidence='transport_unknown')
 THEN RAISE EXCEPTION 'original attempt overwritten'; END IF;
 -- Recovery is explicitly label-only. The new processing lease must not
 -- authorize another ship even when its receipt would otherwise permit it.
 sn:=names[1];
 UPDATE public.shopee_cycle_orders SET last_checked_at=clock_timestamp()-interval '3 hours' WHERE channel_account_id=a AND order_sn=sn;
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 IF x->>'candidate_order_sn' IS DISTINCT FROM sn THEN RAISE EXCEPTION 'continuation %',x; END IF;
 l:=(x->>'lease_id')::uuid;
 x:=public.claim_shopee_cycle_effect(a,l,2,'ship',shop,sn,'PKG1',repeat('d',64),gen_random_uuid());
 IF x->>'status' IS DISTINCT FROM 'policy_external_state_refused' THEN RAISE EXCEPTION 'ship gate %',x; END IF;
 RESET ROLE;
 stamp:=clock_timestamp();
 SELECT r.payload,r.payload_hash INTO payload,ph FROM public.marketplace_raw_snapshots r WHERE r.id=proof_id;
 SET LOCAL ROLE service_role;
 x:=public.record_shopee_cycle_observation(a,l,2,shop,sn,ph,payload,'f064_new_receipt',stamp,clock_timestamp());
 IF x->>'status' IS DISTINCT FROM 'observation_recorded' THEN RAISE EXCEPTION 'new receipt %',x; END IF;
 obs:=(x->>'observation_id')::uuid;
 x:=public.claim_shopee_cycle_effect(a,l,2,'label',shop,sn,'PKG1',repeat('e',64),obs);
 IF x->>'status' IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'label claim %',x; END IF;
 x:=public.finish_shopee_d11_unconfirmed(a,l,2,sn,(x->>'attempt_id')::uuid,'label','transport_unknown');
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'label quarantine %',x; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=a AND order_sn=sn)<>1 THEN RAISE EXCEPTION 'ship duplication'; END IF;
 IF (SELECT d11_external_recovery_raw_id FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=sn) IS DISTINCT FROM proof_id THEN RAISE EXCEPTION 'marker lost'; END IF;
END $f064$;
