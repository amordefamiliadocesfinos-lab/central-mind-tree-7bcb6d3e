-- Reuse existing released progression fixture, before historical fixture.
DO $fiscal$
DECLARE a uuid:='d26c7a30-aa4a-4441-8012-600d70453689'; sn text:='FISCALWAIT01'; x jsonb; c text; l uuid;
BEGIN
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND state='pending';
 INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state,last_code) VALUES(a,sn,'pending','discovered');
 FOREACH c IN ARRAY ARRAY['invoice_pending_in_seller_center','fiscal_not_confirmed_by_shopee','fiscal_review_required','fiscal_profile_not_configured'] LOOP
  UPDATE public.shopee_cycle_orders SET last_checked_at=clock_timestamp()-interval '1 hour',d11_next_check_at=NULL WHERE channel_account_id=a AND order_sn=sn;
  UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=a;
  SET LOCAL ROLE service_role;
  x:=public.acquire_shopee_engine_preflight(a);
  RESET ROLE;
  IF x->>'candidate_order_sn' IS DISTINCT FROM sn THEN RAISE EXCEPTION 'candidate refused %',x; END IF;
  l:=(x->>'lease_id')::uuid;
  SET LOCAL ROLE service_role;
  x:=public.finish_shopee_d11_preflight(a,l,2,sn,c);
  RESET ROLE;
  IF x->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'fiscal finish refused %',x; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders WHERE channel_account_id=a AND order_sn=sn AND state='pending' AND last_code=c AND d11_progress_reason='fiscal_wait_pending') THEN RAISE EXCEPTION 'fiscal reason lost'; END IF;
 END LOOP;
 UPDATE public.shopee_cycle_orders SET state='complete' WHERE channel_account_id=a AND order_sn=sn;
END $fiscal$;
\echo SHO_F12_FISCAL_WAIT_REASON_PASS
