-- Only for sho12-u03.cjs, in a transaction rolled back on disposable P4.
DO $load$
DECLARE ids uuid[]:=ARRAY['b4027369-5abf-4ac1-ab24-862334fae892','8a8ad166-0317-4597-8be6-e43fb46b4d1b',
 'd26c7a30-aa4a-4441-8012-600d70453689','f81cb160-badf-4382-863e-b8fd78bdfe7a']::uuid[];
 volume integer:=current_setting('fixture.volume')::integer;
 a uuid; x jsonb; l uuid; w text; h text; sn text; i integer:=0; n integer:=0;
 rev integer; p jsonb; payload jsonb; ts timestamptz; started timestamptz; lap timestamptz;
 counts integer[]:=ARRAY[0,0,0,0]; k integer;
BEGIN
 ASSERT current_database()='p4_shopee_writer_disposable';
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE state='pending' AND channel_account_id=ANY(ids);
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_checked_at)
 SELECT ids[g%4+1],'LOAD12SN'||g,'pending',clock_timestamp()-interval '90 seconds' FROM generate_series(1,volume) g;
 started:=clock_timestamp();
 WHILE n<volume LOOP
  lap:=clock_timestamp();
  i:=i+1;
  ASSERT i<=volume*3+10,'starvation';
  SET LOCAL ROLE service_role;
  x:=public.select_shopee_engine_account();
  a:=(x->>'account_id')::uuid;
  x:=public.acquire_shopee_engine_recovering(a);
  ASSERT x->>'status'='acquired',x::text;
  l:=(x->>'lease_id')::uuid; rev:=(x->>'policy_revision')::integer;
  sn:=x->>'candidate_order_sn'; h:=lpad(to_hex(i+123456),64,'0');
  RESET ROLE;
  IF sn IS NULL THEN
   SELECT 'update_time:'||time_from||'-'||time_to||':cursor:'||coalesce(cursor,'root') INTO w
    FROM public.shopee_cycle_state WHERE channel_account_id=a;
   INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
    VALUES(a,'shopee_open_platform','live','order_list','/api/v2/order/get_order_list',w,h,clock_timestamp(),
    '{"response":{"more":false,"order_list":[]}}');
   SET LOCAL ROLE service_role;
   x:=public.finish_shopee_d11_discovery(a,l,rev,h,'{}'::jsonb);
   RESET ROLE;
   ASSERT x->>'status'='finished',x::text;
  ELSE
   p:=public.admit_shopee_cycle_policy(a,'intake');
   ts:=clock_timestamp();
   payload:=jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object(
    'order_sn',sn,'order_status',(ARRAY['CANCELLED','SHIPPED','COMPLETED','TO_CONFIRM_RECEIVE'])[n%4+1],
    'create_time',(p->>'history_cutoff')::bigint+1))));
   INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload_hash,observed_at,payload)
    VALUES(a,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',sn,h,ts,payload);
   SET LOCAL ROLE service_role;
   x:=public.record_shopee_cycle_observation(a,l,rev,(p->>'shop_id')::bigint,sn,h,payload,'fixture_'||sn,ts,clock_timestamp());
   RESET ROLE;
   ASSERT x->>'status'='terminal_closed',x::text;
   k:=array_position(ids,a);counts[k]:=counts[k]+1;n:=n+1;
  END IF;
  INSERT INTO timings VALUES(extract(epoch from clock_timestamp()-lap)*1000);
 END LOOP;
 ASSERT (SELECT count(*) FROM public.shopee_cycle_orders WHERE order_sn LIKE 'LOAD12SN%' AND state='complete')=volume;
 ASSERT counts=ARRAY[volume/4,volume/4,volume/4,volume/4];
 INSERT INTO results SELECT volume,i,counts,extract(epoch from clock_timestamp()-started)*1000,
  percentile_cont(ARRAY[0.5,0.95,0.99]) WITHIN GROUP (ORDER BY ms) FROM timings;
END $load$;
