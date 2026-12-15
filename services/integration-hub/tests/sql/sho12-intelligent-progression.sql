-- Disposable U03 proof. No external writer.
DO $progress$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689';
 x jsonb; l uuid; sn text:='IP76BUYER01'; epoch bigint; cut bigint; base timestamptz:=clock_timestamp();
 payload jsonb; cfg jsonb; q public.shopee_cycle_orders%ROWTYPE; i integer; expected integer;
BEGIN
 cfg:=jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',true,'label',true,'refresh',false),
 'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',floor(extract(epoch FROM clock_timestamp()))::bigint-120,
 'expires_at','infinity','fiscal_mode','cpf_no_invoice_step','shipping_mode','simple_dropoff',
 'shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL');
 PERFORM set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
 SET LOCAL ROLE authenticated;
 x:=public.append_shopee_cycle_policy_revision(a,1,gen_random_uuid(),'configure',cfg,'fixture/progression');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'policy failed %',x; END IF;
 cut:=(public.admit_shopee_cycle_policy(a,'intake')->>'history_cutoff')::bigint;
 epoch:=floor(extract(epoch from base))::bigint;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_checked_at,last_code)
 VALUES(a,sn,'pending',base-interval '10 hours','d11_effect_pending'),
 (a,'IP76BLOCKED','blocked',base-interval '12 hours','d11_effect_requires_review');
 payload:=jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(
 jsonb_build_object('order_sn',sn,'create_time',cut+1,'order_status','READY_TO_SHIP','ship_by_date',epoch+7200,
 'shipping_carrier','Retirada pelo Comprador','package_list',jsonb_build_array(jsonb_build_object('package_number','PKG1','logistics_status','LOGISTICS_READY'))))));
 INSERT INTO public.marketplace_raw_snapshots(source,environment,channel_account_id,external_entity_type,external_entity_id,endpoint,payload,payload_hash,observed_at)
 VALUES('shopee_open_platform','live',a,'order',sn,'/api/v2/order/get_order_detail',payload,encode(sha256(convert_to(payload::text,'UTF8')),'hex'),base);
 FOR i IN 0..4 LOOP
  -- Advance synthetic scheduling time only. Actual acquisition/finish remains fenced.
  UPDATE public.shopee_cycle_orders SET last_checked_at=clock_timestamp()-interval '1 hour',d11_next_check_at=clock_timestamp()-interval '1 second'
  WHERE channel_account_id=a AND order_sn=sn;
  UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
  SET LOCAL ROLE service_role;
  x:=public.acquire_shopee_engine_preflight(a);
  RESET ROLE;
  IF x->>'candidate_order_sn' IS DISTINCT FROM sn THEN RAISE EXCEPTION 'expected candidate %',x; END IF;
  l:=(x->>'lease_id')::uuid;
  SET LOCAL ROLE service_role;
  IF public.finish_shopee_d11_preflight(a,gen_random_uuid(),2,sn,'d11_effect_pending')->>'status' IS DISTINCT FROM 'stale_lease' THEN RAISE EXCEPTION 'stale lease accepted'; END IF;
  x:=public.finish_shopee_d11_preflight(a,l,2,sn,'d11_effect_pending');
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'finish failed %',x; END IF;
  SELECT * INTO q FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=sn;
  IF q.d11_no_progress_count<>i THEN RAISE EXCEPTION 'streak mismatch %',q.d11_no_progress_count; END IF;
  IF i=0 THEN
   IF q.d11_progress_reason IS DISTINCT FROM 'baseline_recorded' OR q.d11_next_check_at IS NOT NULL THEN RAISE EXCEPTION 'bad baseline'; END IF;
  ELSE
   expected:=CASE i WHEN 1 THEN 2 WHEN 2 THEN 5 WHEN 3 THEN 10 ELSE 30 END;
   IF q.d11_progress_reason IS DISTINCT FROM 'buyer_pickup_pending'
    OR q.d11_next_check_at<clock_timestamp()+make_interval(mins=>expected)-interval '2 seconds'
    OR q.d11_next_check_at>clock_timestamp()+make_interval(mins=>expected)+interval '2 seconds'
   THEN RAISE EXCEPTION 'bad backoff %',q.d11_next_check_at; END IF;
  END IF;
 END LOOP;
 -- Make existing candidate otherwise oldest: active backoff must not be bypassed.
 UPDATE public.shopee_cycle_orders SET last_checked_at=base-interval '10 hours' WHERE channel_account_id=a AND order_sn=sn;
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_checked_at,last_code)
 VALUES(a,'IP76NEW0001','pending',base-interval '2 minutes','discovered');
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'candidate_order_sn' IS DISTINCT FROM 'IP76NEW0001' THEN RAISE EXCEPTION 'new work starved %',x; END IF;
 SET LOCAL ROLE service_role;
 x:=public.finish_shopee_d11_preflight(a,(x->>'lease_id')::uuid,2,'IP76NEW0001','d11_effect_pending');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'release failed'; END IF;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND order_sn='IP76NEW0001';
 -- A semantic change, not merely another timestamp, permits immediate re-observation.
 payload:=jsonb_set(payload,'{response,order_list,0,package_list,0,logistics_status}','"LOGISTICS_REQUEST_CREATED"');
 payload:=jsonb_set(payload,'{response,order_list,0,order_status}','"PROCESSED"');
 INSERT INTO public.marketplace_raw_snapshots(source,environment,channel_account_id,external_entity_type,external_entity_id,endpoint,payload,payload_hash,observed_at)
 VALUES('shopee_open_platform','live',a,'order',sn,'/api/v2/order/get_order_detail',payload,encode(sha256(convert_to(payload::text,'UTF8')),'hex'),clock_timestamp());
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'candidate_order_sn' IS DISTINCT FROM sn THEN RAISE EXCEPTION 'changed evidence suppressed %',x; END IF;
 SET LOCAL ROLE service_role;
 x:=public.finish_shopee_d11_preflight(a,(x->>'lease_id')::uuid,2,sn,'d11_effect_pending');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'release failed'; END IF;
 SELECT * INTO q FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=sn;
 IF q.d11_no_progress_count<>0 OR q.d11_next_check_at IS NOT NULL OR q.d11_progress_reason IS DISTINCT FROM 'progress_observed' THEN RAISE EXCEPTION 'progress not reset'; END IF;
 IF (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn='IP76BLOCKED') IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'blocked changed'; END IF;
 IF has_function_privilege('anon','shopee_engine_private.d11_progress_evidence(uuid,text)','EXECUTE') OR has_function_privilege('authenticated','shopee_engine_private.d11_progress_evidence(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'unexpected helper access'; END IF;
END $progress$;
