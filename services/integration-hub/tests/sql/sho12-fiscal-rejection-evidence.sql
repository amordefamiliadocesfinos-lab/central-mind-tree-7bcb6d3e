-- Disposable proof of the actual discovery, claim and recovery contracts.
DO $f062$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689';
 b uuid:='f81cb160-badf-4382-863e-b8fd78bdfe7a';
 x jsonb; cfg jsonb; l uuid; obs uuid; attempt uuid; oid uuid; proof_id uuid;
 sn text; shop bigint; cut bigint; stamp timestamptz; payload jsonb; ph text; w text;
 hashes jsonb:='{}'; items jsonb:='[]'; list_hash text; i integer; raw uuid; original_attempt uuid;
 names text[]:=ARRAY['F062FISCAL01'];
BEGIN
 cfg:=jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',true,'label',true,'refresh',false),
 'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',floor(extract(epoch FROM clock_timestamp()))::bigint-120,
 'expires_at','infinity','fiscal_mode','cpf_no_invoice_step','shipping_mode','simple_dropoff',
 'shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL');
 PERFORM set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
 SET LOCAL ROLE authenticated;
 x:=public.append_shopee_cycle_policy_revision(a,1,gen_random_uuid(),'configure',cfg,'fixture/ip24');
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
  x:=public.record_shopee_cycle_observation(a,l,2,shop,sn,ph,payload,'ip78_original_'||sn,stamp,clock_timestamp());
  IF x->>'status' IS DISTINCT FROM 'observation_recorded' THEN RAISE EXCEPTION 'observation %',x; END IF;
  obs:=(x->>'observation_id')::uuid;
  x:=public.claim_shopee_cycle_effect(a,l,2,'ship',shop,sn,'PKG1',repeat('a',64),obs);
  IF x->>'status' IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'ship claim %',x; END IF;
  attempt:=(x->>'attempt_id')::uuid;
  x:=public.resolve_shopee_d11_fiscal_rejection(a,l,2,obs,'ship',attempt,repeat('a',64),'uncertain','negative_response','logistics.error_param');
  IF x->>'status' IS DISTINCT FROM 'invalid_request' THEN RAISE EXCEPTION 'invalid fiscal code accepted'; END IF;
  x:=public.resolve_shopee_d11_fiscal_rejection(a,l,2,obs,'ship',attempt,repeat('a',64),'uncertain','negative_response','logistics.lack_of_invoice_data');
  IF x->>'status' IS DISTINCT FROM 'resolved' THEN RAISE EXCEPTION 'fiscal resolution %',x; END IF;
  x:=public.resolve_shopee_d11_fiscal_rejection(a,l,2,obs,'ship',attempt,repeat('a',64),'uncertain','negative_response','logistics.lack_of_invoice_data');
  IF x->>'status' IS DISTINCT FROM 'already_resolved' THEN RAISE EXCEPTION 'fiscal replay %',x; END IF;
  RESET ROLE;
  IF NOT EXISTS(SELECT FROM public.shopee_shipping_arrangement_attempts WHERE id=attempt AND state='uncertain' AND d11_evidence='negative_response' AND d11_shopee_error_code='logistics.lack_of_invoice_data') THEN RAISE EXCEPTION 'fiscal evidence missing'; END IF;
 END LOOP;
END $f062$;
