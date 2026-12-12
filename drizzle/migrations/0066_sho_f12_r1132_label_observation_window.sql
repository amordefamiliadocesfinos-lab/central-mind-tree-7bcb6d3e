-- SHO-F12 R1.13.2: align label observation read window with existing 48s round.
-- Production 12/12: label scope refused at observation age 30.246s, with 9.986s round budget remaining.
CREATE OR REPLACE FUNCTION public.read_shopee_cycle_observation(p_account uuid, p_lease uuid, p_revision integer, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_cycle_state%ROWTYPE; p jsonb; e public.shopee_cycle_observations%ROWTYPE;
 r public.marketplace_raw_snapshots%ROWTYPE;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('intake','ship','label')
   OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,p_action)
 THEN RETURN NULL; END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account;
 p:=public.admit_shopee_cycle_policy(p_account,p_action);
 IF NOT FOUND OR v.halted_code IS NOT NULL OR v.lease_id IS DISTINCT FROM p_lease
   OR v.lease_policy_revision IS DISTINCT FROM p_revision OR p IS NULL
   OR (p->>'revision')::integer IS DISTINCT FROM p_revision
 THEN RETURN NULL; END IF;
 SELECT * INTO e FROM public.shopee_cycle_observations
   WHERE channel_account_id=p_account AND lease_id=p_lease AND policy_revision=p_revision
   ORDER BY recorded_at DESC LIMIT 1;
 IF NOT FOUND OR e.order_sn IS DISTINCT FROM v.candidate_order_sn
   OR e.shop_id IS DISTINCT FROM (p->>'shop_id')::bigint
   OR e.request_started_at<v.updated_at OR e.response_received_at>clock_timestamp()
   -- Label read/download/private storage confirmation fits the existing 48s work budget.
   -- Keep ship and intake observation freshness at 30s; all lease/identity checks remain.
   OR clock_timestamp()-e.response_received_at>(CASE WHEN p_action='label' THEN interval '48 seconds' ELSE interval '30 seconds' END)
   OR NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders WHERE channel_account_id=p_account AND order_sn=e.order_sn AND state='pending')
 THEN RETURN NULL; END IF;
 SELECT * INTO r FROM public.marketplace_raw_snapshots WHERE id=e.raw_id AND channel_account_id=p_account
   AND source='shopee_open_platform' AND environment='live' AND external_entity_type='order'
   AND endpoint='/api/v2/order/get_order_detail' AND external_entity_id=e.order_sn AND payload_hash=e.payload_hash;
 IF NOT FOUND OR encode(sha256(convert_to(r.payload::text,'UTF8')),'hex') IS DISTINCT FROM e.content_digest
   OR EXISTS(SELECT 1 FROM public.marketplace_raw_snapshots WHERE channel_account_id=p_account
   AND source='shopee_open_platform' AND environment='live' AND external_entity_type='order'
   AND endpoint='/api/v2/order/get_order_detail' AND external_entity_id=e.order_sn
   AND id<>e.raw_id AND observed_at>=e.response_received_at)
 THEN RETURN NULL; END IF;
 IF NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,p_action) THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('observation_id',e.id,'raw_id',r.id,'channel_account_id',p_account,
   'shop_id',e.shop_id,'order_sn',e.order_sn,'payload_hash',e.payload_hash,
   'response_received_at',e.response_received_at,'recorded_at',e.recorded_at,
   'original_observed_at',r.observed_at,'created_at',r.created_at,'payload',r.payload);
END $function$;
