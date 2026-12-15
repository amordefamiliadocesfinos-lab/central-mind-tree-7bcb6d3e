-- Exercise the actual U03 acquisition path inside the disposable proof transaction.
DO $fairness$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689';
 x jsonb; l uuid; sn text; epoch bigint; cut bigint; base timestamptz:=clock_timestamp();
 payload jsonb; shop bigint; oid uuid; cfg jsonb;
BEGIN
 cfg:=jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',true,'label',true,'refresh',false),
 'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',floor(extract(epoch FROM clock_timestamp()))::bigint-120,
 'expires_at','infinity','fiscal_mode','cpf_no_invoice_step','shipping_mode','simple_dropoff',
 'shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL');
 PERFORM set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
 SET LOCAL ROLE authenticated;
 x:=public.append_shopee_cycle_policy_revision(a,1,gen_random_uuid(),'configure',cfg,'fixture/commercial-priority');
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'policy failed %',x; END IF;
 cut:=(public.admit_shopee_cycle_policy(a,'intake')->>'history_cutoff')::bigint;
 shop:=(public.admit_shopee_cycle_policy(a,'label')->>'shop_id')::bigint;
 IF cut IS NULL OR shop IS NULL THEN RAISE EXCEPTION 'policy fixture missing'; END IF;
 epoch:=floor(extract(epoch from base))::bigint;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_checked_at,last_code,recovery_lease)
 VALUES
 (a,'CP75OLD0001','pending',base-interval '10 days','d11_reobserve',gen_random_uuid()),
 (a,'CP75BOUNDARY','pending',base-interval '9 days','d11_reobserve',gen_random_uuid()),
 (a,'CP75UNKNOWN','pending',base-interval '8 days','d11_reobserve',gen_random_uuid()),
 (a,'CP75WAITING','pending',base-interval '7 minutes','d11_preflight_reconciliation_refused',NULL),
 (a,'CP75COOLDOWN','pending',base-interval '2 minutes','d11_preflight_reconciliation_refused',NULL),
 (a,'CP75CURRENT','pending',base-interval '10 minutes','discovered',NULL),
 (a,'CP75LABEL01','pending',base-interval '2 minutes','d11_effect_pending',NULL),
 (a,'CP75BLOCKED','blocked',base-interval '20 days','d11_effect_requires_review',NULL);
 FOREACH sn IN ARRAY ARRAY['CP75OLD0001','CP75BOUNDARY','CP75WAITING','CP75COOLDOWN','CP75CURRENT','CP75LABEL01'] LOOP
  payload:=jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(
   jsonb_build_object('order_sn',sn,'create_time',CASE WHEN sn='CP75OLD0001' THEN cut-1 WHEN sn='CP75BOUNDARY' THEN cut ELSE cut+1 END,
   'order_status',CASE WHEN sn IN ('CP75OLD0001','CP75BOUNDARY') THEN 'CANCELLED' WHEN sn='CP75LABEL01' THEN 'PROCESSED' ELSE 'READY_TO_SHIP' END,
   'ship_by_date',CASE WHEN sn IN ('CP75WAITING','CP75COOLDOWN') THEN 0 ELSE epoch+7200 END,
   'package_list',jsonb_build_array(jsonb_build_object('package_number','PKG1','logistics_status',
   CASE WHEN sn IN ('CP75WAITING','CP75COOLDOWN') THEN 'LOGISTICS_NOT_START' WHEN sn='CP75LABEL01' THEN 'LOGISTICS_REQUEST_CREATED' ELSE 'LOGISTICS_READY' END))))));
  INSERT INTO public.marketplace_raw_snapshots(source,environment,channel_account_id,external_entity_type,external_entity_id,endpoint,payload,payload_hash,observed_at)
  VALUES('shopee_open_platform','live',a,'order',sn,'/api/v2/order/get_order_detail',payload,encode(sha256(convert_to(payload::text,'UTF8')),'hex'),base);
 END LOOP;
 -- Use the newly configured fixture label policy, as in prior journey proof.
 INSERT INTO public.orders(channel_account_id,order_number,channel,sale_origin,status,operational_status)
 VALUES(a,'CP75LABEL01','shopee','shopee_open_platform','pendente','todo') RETURNING id INTO oid;
 INSERT INTO public.shopee_shipping_document_attempts(channel_account_id,order_id,shop_id,order_sn,package_number,document_type,request_hash,state,resolved_at,outcome_source)
 VALUES(a,oid,shop,'CP75LABEL01','PKG1','NORMAL_AIR_WAYBILL',repeat('d',64),'succeeded',base-interval '2 minutes','api_success');
 -- Fresh external wait yields to current work; old wait must eventually win.
 FOREACH sn IN ARRAY ARRAY['CP75LABEL01','CP75WAITING','CP75CURRENT','CP75UNKNOWN'] LOOP
  IF sn='CP75WAITING' THEN
   UPDATE public.shopee_cycle_orders SET last_checked_at=base-interval '7 hours' WHERE channel_account_id=a AND order_sn=sn;
  END IF;
  SET LOCAL ROLE service_role;
  x:=public.acquire_shopee_engine_preflight(a);
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'candidate_order_sn' IS DISTINCT FROM sn THEN
   RAISE EXCEPTION 'commercial priority expected % got %',sn,x;
  END IF;
  l:=(x->>'lease_id')::uuid;
  SET LOCAL ROLE service_role;
  IF public.acquire_shopee_engine_preflight(a)->>'status' IS DISTINCT FROM 'busy' THEN RAISE EXCEPTION 'duplicate lease'; END IF;
  x:=public.finish_shopee_d11_preflight(a,l,(x->>'policy_revision')::integer,sn,'d11_effect_pending');
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'release refused %',x; END IF;
  UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND order_sn=sn;
  UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
 END LOOP;
 -- Only pre-cutoff recovery and still-cooling external wait remain: no candidate.
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_preflight(a);
 RESET ROLE;
 IF x->>'status' IS DISTINCT FROM 'acquired' OR x->>'candidate_order_sn' IS NOT NULL THEN RAISE EXCEPTION 'outside-cutoff or cooldown selected %',x; END IF;
 IF (SELECT count(*) FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn IN ('CP75OLD0001','CP75BOUNDARY') AND state='pending' AND recovery_lease IS NOT NULL AND last_code='d11_reobserve')<>2 THEN
  RAISE EXCEPTION 'recovered history mutated'; END IF;
 IF (SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn='CP75BLOCKED') IS DISTINCT FROM 'blocked' THEN RAISE EXCEPTION 'blocked candidate changed'; END IF;
END $fairness$;
