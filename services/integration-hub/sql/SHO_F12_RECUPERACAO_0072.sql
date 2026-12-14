-- Run after 0072. Keep the original pre-migration inventory usable.
BEGIN READ ONLY;
SELECT channel_account_id,state,recovered_from,last_code,
 confirmation_missing_effect,confirmation_missing_evidence,count(*) AS orders,
 min(recovered_at) AS first_recovery,max(recovered_at) AS last_recovery
FROM public.shopee_cycle_orders
WHERE recovery_lease IS NOT NULL OR confirmation_missing_attempt IS NOT NULL OR state='blocked'
GROUP BY 1,2,3,4,5,6 ORDER BY 1,2,3,4;
WITH attempts AS (
 SELECT 'ship' AS effect,channel_account_id,id,d11_lease_id,state,d11_evidence,claimed_at
 FROM public.shopee_shipping_arrangement_attempts
 UNION ALL
 SELECT 'label',channel_account_id,id,d11_lease_id,state,d11_evidence,claimed_at
 FROM public.shopee_shipping_document_attempts
)
SELECT channel_account_id,effect,state,d11_evidence,count(*) attempts,
 count(*) FILTER (WHERE d11_evidence='acknowledged' AND state<>'succeeded'
 OR d11_evidence IS NOT NULL AND d11_evidence<>'acknowledged' AND state<>'uncertain') inconsistencies
FROM attempts WHERE d11_lease_id IS NOT NULL GROUP BY 1,2,3,4 ORDER BY 1,2,3,4;
SELECT channel_account_id,time_to,lease_expires_at,d11_next_discovery
FROM public.shopee_cycle_state WHERE time_to>extract(epoch FROM clock_timestamp());
SELECT oid::regprocedure,has_function_privilege('service_role',oid,'execute') service_access,
 has_function_privilege('anon',oid,'execute') anon_access,
 has_function_privilege('authenticated',oid,'execute') user_access
FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
 ('resolve_shopee_d11_evidenced','finish_shopee_d11_unconfirmed','acquire_shopee_engine_recovering');
ROLLBACK;
