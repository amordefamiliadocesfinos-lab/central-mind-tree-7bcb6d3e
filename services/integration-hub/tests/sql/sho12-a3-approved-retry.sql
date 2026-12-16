-- Synthetic proof, existing D11 lease and original attempt; no HTTP.
DO $retry$
DECLARE a uuid:='8a8ad166-0317-4597-8be6-e43fb46b4d1b'; sn text:='A3RETRYTEST001';
 cfg jsonb; p jsonb; x jsonb; shop bigint; cut bigint; rev integer; l uuid; obs uuid; orig uuid; second uuid;
 oid uuid; stamp timestamptz; payload jsonb; ph text; proof uuid; w text; list_hash text:=repeat('9',64);
 dedup boolean:=coalesce(current_setting('d11.test_dedup',true),'off')='on';
 canonical_raw uuid; canonical_payload jsonb; canonical_hash text; lease_start timestamptz;
BEGIN
 p:=public.admit_shopee_cycle_policy(a,'intake'); rev:=(p->>'revision')::integer;
 cfg:=jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',true,'label',true,'refresh',false),
 'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',(p->>'history_cutoff')::bigint,
 'expires_at','infinity','fiscal_mode','pj_shopee_issuer','shipping_mode','simple_dropoff','shipping_evidence_ref','fixture/a3','document_type','NORMAL_AIR_WAYBILL');
 PERFORM set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
 SET LOCAL ROLE authenticated;
 x:=public.append_shopee_cycle_policy_revision(a,rev,gen_random_uuid(),'configure',cfg,'fixture/a3');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'retry policy %',x; END IF;
 p:=public.admit_shopee_cycle_policy(a,'ship'); rev:=(p->>'revision')::integer; shop:=(p->>'shop_id')::bigint; cut:=(p->>'history_cutoff')::bigint;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 UPDATE public.shopee_cycle_state SET lease_id=NULL,lease_expires_at=NULL,candidate_order_sn=NULL,d11_next_discovery=false WHERE channel_account_id=a;
 INSERT INTO public.orders(channel_account_id,order_number,channel,sale_origin,status,operational_status)
 VALUES(a,sn,'shopee','shopee_open_platform','pendente','todo') RETURNING id INTO oid;
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_checked_at) VALUES(a,sn,'pending',clock_timestamp()-interval '3 hours');
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'candidate_order_sn' IS DISTINCT FROM sn THEN RAISE EXCEPTION 'initial lease %',x; END IF;
 l:=(x->>'lease_id')::uuid; stamp:=clock_timestamp();
 payload:=jsonb_build_object('request_id','a3_original','response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object(
 'order_sn',sn,'create_time',cut+1,'order_status','READY_TO_SHIP','shipping_carrier','Shopee Express','split_up',false,
 'package_list',jsonb_build_array(jsonb_build_object('package_number','PKG1','logistics_status','LOGISTICS_READY'))))));
 IF dedup THEN payload:=payload-'request_id'; END IF;
 ph:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
 INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
 VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,CASE WHEN dedup THEN stamp-interval '62 minutes' ELSE stamp END,payload) RETURNING id INTO canonical_raw;
 canonical_payload:=payload; canonical_hash:=ph;
 SET LOCAL ROLE service_role;
 x:=public.record_shopee_cycle_observation(a,l,rev,shop,sn,ph,payload,'a3_original',stamp,clock_timestamp());
 IF x->>'status' IS DISTINCT FROM 'observation_recorded' THEN RAISE EXCEPTION 'original observation %',x; END IF;
 obs:=(x->>'observation_id')::uuid;
 x:=public.claim_shopee_cycle_effect(a,l,rev,'ship',shop,sn,'PKG1',repeat('a',64),obs);
 IF x->>'status' IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'original claim %',x; END IF;
 orig:=(x->>'attempt_id')::uuid;
 x:=public.resolve_shopee_d11_evidenced(a,l,rev,obs,'ship',orig,repeat('a',64),'uncertain','transport_unknown');
 IF x->>'status' IS DISTINCT FROM 'resolved' THEN RAISE EXCEPTION 'original resolve %',x; END IF;
 x:=public.finish_shopee_d11_preflight(a,l,rev,sn,'d11_effect_requires_review');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'quarantine %',x; END IF;
 -- Age ONLY this disposable fixture; no production attempt is rewritten.
 UPDATE public.shopee_shipping_arrangement_attempts SET claimed_at=clock_timestamp()-interval '61 minutes',resolved_at=clock_timestamp()-interval '60 minutes' WHERE id=orig;
 UPDATE public.shopee_cycle_state SET d11_next_discovery=true WHERE channel_account_id=a;
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'candidate_order_sn' IS NOT NULL THEN RAISE EXCEPTION 'discovery lease %',x; END IF;
 l:=(x->>'lease_id')::uuid; stamp:=clock_timestamp();
 payload:=payload||jsonb_build_object('request_id','a3_discovery');
 ph:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
 INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
 VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,stamp,payload) RETURNING id INTO proof;
 IF shopee_engine_private.d11_ready_retry_original(a,sn,rev,proof,stamp) IS NOT NULL THEN RAISE EXCEPTION 'unapproved retry'; END IF;
 INSERT INTO public.shopee_shipping_arrangement_recovery_approvals(original_attempt_id,api_error_code,enabled) VALUES(orig,'d11_fresh_ready_recovery',true);
 IF shopee_engine_private.d11_ready_retry_original(a,sn,rev,proof,stamp) IS NOT NULL THEN RAISE EXCEPTION 'single observation admitted'; END IF;
 INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
 VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,encode(sha256(convert_to((payload||jsonb_build_object('request_id','a3_prior'))::text,'UTF8')),'hex'),stamp-interval '2 minutes',payload||jsonb_build_object('request_id','a3_prior'));
 IF shopee_engine_private.d11_ready_retry_original(a,sn,rev,proof,stamp) IS DISTINCT FROM orig THEN RAISE EXCEPTION 'two fresh independent reads refused'; END IF;
 IF shopee_engine_private.d11_ready_retry_original(a,sn,rev,proof,stamp+interval '1 second') IS NOT NULL THEN RAISE EXCEPTION 'stale proof admitted'; END IF;
 IF shopee_engine_private.d11_ready_retry_original('f81cb160-badf-4382-863e-b8fd78bdfe7a',sn,rev,proof,stamp) IS NOT NULL THEN RAISE EXCEPTION 'foreign account admitted'; END IF;
 SELECT 'update_time:'||time_from||'-'||time_to||':cursor:'||coalesce(cursor,'root') INTO w FROM public.shopee_cycle_state WHERE channel_account_id=a;
 INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
 VALUES(a,'shopee_open_platform','live','order_list','/api/v2/order/get_order_list',w,list_hash,clock_timestamp(),
 jsonb_build_object('response',jsonb_build_object('more',false,'order_list',jsonb_build_array(jsonb_build_object('order_sn',sn)))));
 SET LOCAL ROLE service_role;
 x:=public.finish_shopee_d11_discovery(a,l,rev,list_hash,jsonb_build_object(sn,ph));
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'finished' OR (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=sn) IS DISTINCT FROM 'pending'
 THEN RAISE EXCEPTION 'approved recovery failed %',x; END IF;
 UPDATE public.shopee_cycle_orders SET last_checked_at=clock_timestamp()-interval '3 hours' WHERE channel_account_id=a AND order_sn=sn;
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'candidate_order_sn' IS DISTINCT FROM sn THEN RAISE EXCEPTION 'retry processing lease %',x; END IF;
 l:=(x->>'lease_id')::uuid;
 IF EXISTS(SELECT FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=a AND order_sn=sn AND attempt_sequence=2)
 THEN RAISE EXCEPTION 'discovery produced commercial claim'; END IF;
 SET LOCAL ROLE service_role;
 x:=public.claim_shopee_cycle_effect(a,l,rev,'ship',shop,sn,'PKG1',repeat('a',64),obs);
 RESET ROLE;
 IF x->>'status'='claimed' THEN RAISE EXCEPTION 'old observation admitted'; END IF;
 SELECT updated_at INTO lease_start FROM public.shopee_cycle_state WHERE channel_account_id=a;
 stamp:=clock_timestamp();
 IF dedup THEN
  payload:=canonical_payload; ph:=canonical_hash;
  IF shopee_engine_private.d11_ready_retry_original(a,sn,rev,canonical_raw,lease_start) IS NOT NULL THEN RAISE EXCEPTION 'old raw without receipt admitted'; END IF;
 ELSE
  payload:=payload||jsonb_build_object('request_id','a3_processing');
  ph:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
  INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
  VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,ph,stamp,payload);
 END IF;
 SET LOCAL ROLE service_role;
 x:=public.record_shopee_cycle_observation(a,l,rev,shop,sn,ph,payload,'a3_processing',stamp,clock_timestamp());
 IF x->>'status' IS DISTINCT FROM 'observation_recorded' THEN RAISE EXCEPTION 'retry observation %',x; END IF;
 obs:=(x->>'observation_id')::uuid;
 IF dedup THEN
  IF x->>'raw_id' IS DISTINCT FROM canonical_raw::text
   OR shopee_engine_private.d11_ready_retry_original(a,sn,rev,canonical_raw,lease_start) IS DISTINCT FROM orig
   OR shopee_engine_private.d11_ready_retry_original(a,sn,rev,proof,lease_start) IS NOT NULL
   OR shopee_engine_private.d11_ready_retry_original(a,sn,rev,canonical_raw,lease_start+interval '1 second') IS NOT NULL
  THEN RAISE EXCEPTION 'deduplicated receipt binding failed'; END IF;
 END IF;
 x:=public.claim_shopee_cycle_effect(a,l,rev,'ship',shop,sn,'PKG1',repeat('a',64),obs);
 IF x->>'status' IS DISTINCT FROM 'claimed' OR x->'fresh' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'retry claim %',x; END IF;
 second:=(x->>'attempt_id')::uuid;
 IF second=orig OR public.claim_shopee_cycle_effect(a,l,rev,'ship',shop,sn,'PKG1',repeat('a',64),obs)->>'status'='claimed'
 THEN RAISE EXCEPTION 'retry replay'; END IF;
 x:=public.resolve_shopee_d11_evidenced(a,l,rev,obs,'ship',second,repeat('a',64),'succeeded','acknowledged');
 IF x->>'status' IS DISTINCT FROM 'resolved' THEN RAISE EXCEPTION 'retry resolution %',x; END IF;
 x:=public.finish_shopee_d11_preflight(a,l,rev,sn,'d11_effect_pending');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'retry finish %',x; END IF;
 IF NOT EXISTS(SELECT FROM public.shopee_shipping_arrangement_attempts WHERE id=orig AND state='uncertain' AND attempt_sequence=1 AND d11_evidence='transport_unknown')
 OR NOT EXISTS(SELECT FROM public.shopee_shipping_arrangement_attempts WHERE id=second AND state='succeeded' AND attempt_sequence=2 AND d11_observation_id=obs)
 OR NOT EXISTS(SELECT FROM public.shopee_shipping_arrangement_recovery_approvals WHERE original_attempt_id=orig AND consumed AND consumed_at IS NOT NULL)
 OR (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=a AND order_sn=sn)<>2
 THEN RAISE EXCEPTION 'history or approval not preserved'; END IF;
 IF dedup AND NOT EXISTS(SELECT FROM public.marketplace_raw_snapshots z WHERE z.id=canonical_raw AND z.observed_at<clock_timestamp()-interval '1 hour' AND z.payload->>'request_id' IS NULL) THEN RAISE EXCEPTION 'canonical raw renewed'; END IF;
 IF has_function_privilege('anon','shopee_engine_private.d11_ready_retry_original(uuid,text,integer,uuid,timestamptz)','EXECUTE')
 OR has_function_privilege('authenticated','shopee_engine_private.d11_ready_retry_original(uuid,text,integer,uuid,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'retry exposed'; END IF;
END $retry$;
