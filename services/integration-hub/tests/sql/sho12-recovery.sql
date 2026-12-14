-- Isolated P4 fixture inside the proof transaction only.
DO $proof$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; x jsonb; l uuid; n integer; i integer;
BEGIN
 ASSERT NOT has_function_privilege('anon','public.acquire_shopee_engine_recovering(uuid)','EXECUTE');
 ASSERT NOT has_function_privilege('authenticated','public.resolve_shopee_d11_evidenced(uuid,uuid,integer,uuid,text,uuid,text,text,text)','EXECUTE');
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_code,last_checked_at)
 SELECT a,'SHO12FIX'||g,'blocked',
 CASE WHEN g<=62 THEN 'worker_lost_requires_review' WHEN g<=70 THEN 'cycle_intake_blocked'
 WHEN g<=76 THEN 'd11_effect_requires_review' ELSE 'deleted_order_reconciliation' END,
 clock_timestamp()-interval '2 days'+g*interval '1 second' FROM generate_series(1,78) g;
 INSERT INTO public.orders(channel_account_id,order_number,channel,sale_origin,status,operational_status,deleted_at)
 SELECT a,'SHO12FIX'||g,'shopee','shopee_open_platform',
 CASE g WHEN 1 THEN 'cancelado' WHEN 2 THEN 'finalizado' ELSE 'pendente' END,'todo',
 CASE WHEN g IN (3,77,78) THEN now() END FROM unnest(array[1,2,3,4,77,78]) g;
 UPDATE public.shopee_cycle_state SET d11_next_discovery=true WHERE channel_account_id=a;
 FOR i IN 1..58 LOOP
  SET LOCAL ROLE service_role;
  x:=public.acquire_shopee_engine_recovering(a);
  ASSERT x->>'status'='acquired',x::text;
  l:=(x->>'lease_id')::uuid;
  ASSERT public.acquire_shopee_engine_recovering(a)->>'status'='busy';
  ASSERT public.finish_shopee_d11_preflight(a,gen_random_uuid(),1,NULL,'d11_preflight_no_candidate')->>'status'='stale_lease';
  ASSERT public.finish_shopee_d11_preflight(a,l,1,NULL,'d11_preflight_no_candidate')->>'status'='finished';
  RESET ROLE;
  UPDATE public.shopee_cycle_state SET d11_next_discovery=true WHERE channel_account_id=a;
 END LOOP;
 SELECT count(DISTINCT recovery_lease) INTO n FROM public.shopee_cycle_orders WHERE channel_account_id=a
 AND order_sn LIKE 'SHO12FIX%' AND state='pending' AND recovered_from='worker_lost_requires_review';
 ASSERT n=58,n::text;
 ASSERT (SELECT count(*) FROM public.shopee_cycle_orders WHERE order_sn LIKE 'SHO12FIX%' AND state='blocked')=20;
 -- Another interruption must not restart the same abandoned order repeatedly.
 UPDATE public.shopee_cycle_orders SET state='blocked',last_code='worker_lost_requires_review' WHERE order_sn='SHO12FIX5';
 SET LOCAL ROLE service_role;
 x:=public.acquire_shopee_engine_recovering(a);
 ASSERT x->>'status'='acquired';
 RESET ROLE;
 ASSERT (SELECT state FROM public.shopee_cycle_orders WHERE order_sn='SHO12FIX5')='blocked';
END $proof$;
