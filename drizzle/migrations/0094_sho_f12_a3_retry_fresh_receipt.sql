-- A3: current fenced D11 receipt for processing freshness; discovery still requires fresh Raw.
-- No change to approval scope, attempt count, fiscal rules or data.
CREATE OR REPLACE FUNCTION shopee_engine_private.d11_ready_retry_original(
 p_account uuid,p_order text,p_revision integer,p_raw uuid,p_started timestamptz)
RETURNS uuid LANGUAGE sql SET search_path TO '' AS $$
 SELECT a.id
 FROM public.shopee_shipping_arrangement_attempts a
 JOIN public.shopee_shipping_arrangement_recovery_approvals ar ON ar.original_attempt_id=a.id
 JOIN public.shopee_cycle_orders q ON q.channel_account_id=a.channel_account_id AND q.order_sn=a.order_sn
 JOIN public.orders c ON c.id=a.order_id AND c.channel_account_id=a.channel_account_id AND c.order_number=a.order_sn
 JOIN public.shopee_cycle_observations e ON e.id=a.d11_observation_id AND e.channel_account_id=a.channel_account_id
  AND e.order_sn=a.order_sn AND e.shop_id=a.shop_id AND e.lease_id=a.d11_lease_id AND e.policy_revision=a.d11_policy_revision
 JOIN public.marketplace_raw_snapshots r ON r.id=p_raw AND r.channel_account_id=a.channel_account_id AND r.external_entity_id=a.order_sn
 JOIN public.shopee_cycle_state v ON v.channel_account_id=p_account
 -- Processing uses a current official receipt bound to the canonical Raw.
 LEFT JOIN LATERAL (
  SELECT cur.official_request_id,cur.response_received_at,cur.request_started_at
  FROM public.shopee_cycle_observations cur
  WHERE v.candidate_order_sn=p_order AND cur.raw_id=r.id
   AND cur.channel_account_id=p_account AND cur.order_sn=p_order
   AND cur.lease_id=v.lease_id AND cur.policy_revision=p_revision
   AND cur.shop_id=a.shop_id
   AND cur.id::text=(public.read_shopee_cycle_observation(p_account,v.lease_id,p_revision,'ship')->>'observation_id')
 ) receipt ON true
 CROSS JOIN LATERAL (
  SELECT CASE WHEN q.state='blocked' THEN r.observed_at ELSE receipt.response_received_at END AS seen_at,
         CASE WHEN q.state='blocked' THEN r.payload->>'request_id' ELSE receipt.official_request_id END AS request_id
 ) fresh
 CROSS JOIN LATERAL (SELECT public.admit_shopee_cycle_policy(p_account,'ship') p) sp
 WHERE p_account='8a8ad166-0317-4597-8be6-e43fb46b4d1b'::uuid AND a.channel_account_id=p_account AND a.order_sn=p_order
 -- Discovery callers already validate their lease and page/probe before this
 -- reconciliation; finish_discovery releases that lease first. Retain 0093
 -- Raw freshness there. Only a pending processing candidate needs live lease.
 AND (q.state='blocked'
   OR (q.state='pending' AND v.lease_id IS NOT NULL AND v.lease_expires_at>clock_timestamp()
     AND v.lease_policy_revision=p_revision AND v.halted_code IS NULL
     AND v.candidate_order_sn=p_order AND receipt.request_started_at>=p_started
     AND p_started=v.updated_at))
 AND a.shop_id=531736366 AND a.operation='ship_order' AND a.attempt_sequence=1
 AND a.state='uncertain' AND a.outcome_source='transport_uncertain' AND a.resolved_at IS NOT NULL
 AND (a.d11_evidence IS NULL OR a.d11_evidence IN ('transport_unknown','negative_response','before_transport'))
 AND a.d11_policy_revision=p_revision AND sp.p->>'revision'=p_revision::text
 AND sp.p->>'shop_id'=a.shop_id::text AND sp.p->>'shipping_mode'='simple_dropoff'
 AND public.read_shopee_engine_scope(p_account)->>'mode'='d11'
 AND public.admit_shopee_cycle_policy(p_account,'intake')->>'revision'=p_revision::text
 AND ar.api_error_code='d11_fresh_ready_recovery' AND ar.enabled AND NOT ar.consumed
 AND q.state IN ('pending','blocked') AND (q.state='pending' OR q.last_code='d11_effect_requires_review')
 AND q.recovery_lease IS NULL AND q.d11_external_recovery_raw_id IS NULL
 AND q.confirmation_missing_attempt IS NULL AND q.confirmation_missing_effect IS NULL AND q.confirmation_missing_evidence IS NULL
 AND c.channel='shopee' AND c.sale_origin='shopee_open_platform' AND c.deleted_at IS NULL
 AND c.status NOT IN ('cancelado','finalizado') AND c.operational_status IN ('todo','preparing')
 AND (SELECT count(*) FROM public.orders z WHERE z.channel_account_id=p_account AND z.order_number=p_order AND z.channel='shopee')=1
 AND (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=p_order)=1
 AND NOT EXISTS(SELECT FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=p_order)
 AND NOT EXISTS(SELECT FROM public.order_documents z WHERE z.order_id=c.id AND z.document_type='shipping_label')
 AND r.source='shopee_open_platform' AND r.environment='live' AND r.external_entity_type='order'
 AND r.endpoint='/api/v2/order/get_order_detail' AND coalesce(r.payload->>'error','')=''
 AND coalesce(fresh.request_id,'') ~ '^[A-Za-z0-9_.:-]{1,160}$'
 AND fresh.seen_at>=p_started AND fresh.seen_at>=clock_timestamp()-interval '2 minutes'
 AND fresh.seen_at>=a.resolved_at+interval '30 minutes' AND fresh.seen_at<=clock_timestamp()
 AND CASE WHEN jsonb_typeof(r.payload#>'{response,order_list}')='array'
  THEN jsonb_array_length(r.payload#>'{response,order_list}')=1 ELSE false END
 AND r.payload#>>'{response,order_list,0,order_sn}'=p_order
 AND r.payload#>>'{response,order_list,0,order_status}'='READY_TO_SHIP'
 AND r.payload#>>'{response,order_list,0,shipping_carrier}'='Shopee Express'
 AND jsonb_typeof(r.payload#>'{response,order_list,0,split_up}')='boolean'
 AND CASE WHEN jsonb_typeof(r.payload#>'{response,order_list,0,package_list}')='array'
  THEN jsonb_array_length(r.payload#>'{response,order_list,0,package_list}')=1 ELSE false END
 AND r.payload#>>'{response,order_list,0,package_list,0,package_number}'=a.package_number
 AND r.payload#>>'{response,order_list,0,package_list,0,logistics_status}'='LOGISTICS_READY'
 -- No prior affirmative shipment or terminal result after the uncertain attempt.
 AND NOT EXISTS(SELECT FROM public.marketplace_raw_snapshots z WHERE z.channel_account_id=p_account AND z.external_entity_id=p_order
  AND z.source=r.source AND z.environment=r.environment AND z.external_entity_type=r.external_entity_type AND z.endpoint=r.endpoint
  AND z.observed_at>a.resolved_at AND (z.payload#>>'{response,order_list,0,order_status}' IN
  ('PROCESSED','SHIPPED','TO_CONFIRM_RECEIVE','COMPLETED','CANCELLED','IN_CANCEL','TO_RETURN')
  OR z.payload#>>'{response,order_list,0,package_list,0,logistics_status}'='LOGISTICS_REQUEST_CREATED'))
 AND NOT EXISTS(SELECT FROM public.marketplace_raw_snapshots z WHERE z.channel_account_id=p_account AND z.external_entity_id=p_order
  AND z.source=r.source AND z.environment=r.environment AND z.external_entity_type=r.external_entity_type AND z.endpoint=r.endpoint
  AND ((q.state='blocked' AND (z.observed_at,z.id)>(r.observed_at,r.id))
   OR (q.state='pending' AND z.id<>r.id AND z.observed_at>=fresh.seen_at)))
 AND NOT EXISTS(SELECT FROM public.shopee_cycle_observations ce
  JOIN public.marketplace_raw_snapshots cz ON cz.id=ce.raw_id
  WHERE ce.channel_account_id=p_account AND ce.order_sn=p_order AND ce.shop_id=a.shop_id
   AND ce.response_received_at>a.resolved_at
   AND (ce.response_received_at>fresh.seen_at OR
     cz.payload#>>'{response,order_list,0,order_status}' IN ('PROCESSED','SHIPPED','TO_CONFIRM_RECEIVE','COMPLETED','CANCELLED','IN_CANCEL','TO_RETURN')
     OR cz.payload#>>'{response,order_list,0,package_list,0,logistics_status}'='LOGISTICS_REQUEST_CREATED'))
 -- Independent official read, same package, separated by at least one minute.
 AND EXISTS(SELECT FROM public.marketplace_raw_snapshots z WHERE z.channel_account_id=p_account AND z.external_entity_id=p_order
  AND z.source=r.source AND z.environment=r.environment AND z.external_entity_type=r.external_entity_type AND z.endpoint=r.endpoint
  AND coalesce(z.payload->>'error','')='' AND coalesce(z.payload->>'request_id','') ~ '^[A-Za-z0-9_.:-]{1,160}$'
  AND z.payload->>'request_id'<>fresh.request_id
  AND z.observed_at>=a.resolved_at+interval '30 minutes' AND z.observed_at<=fresh.seen_at-interval '1 minute'
  AND z.payload#>>'{response,order_list,0,order_sn}'=p_order
  AND z.payload#>>'{response,order_list,0,order_status}'='READY_TO_SHIP'
  AND z.payload#>>'{response,order_list,0,shipping_carrier}'='Shopee Express'
  AND z.payload#>'{response,order_list,0,split_up}'=r.payload#>'{response,order_list,0,split_up}'
  AND CASE WHEN jsonb_typeof(z.payload#>'{response,order_list,0,package_list}')='array'
    THEN jsonb_array_length(z.payload#>'{response,order_list,0,package_list}')=1 ELSE false END
  AND z.payload#>>'{response,order_list,0,package_list,0,package_number}'=a.package_number
  AND z.payload#>>'{response,order_list,0,package_list,0,logistics_status}'='LOGISTICS_READY');
$$;
