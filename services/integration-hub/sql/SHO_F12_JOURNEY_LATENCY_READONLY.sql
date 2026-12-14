-- SHO-F12 / D11: acceptance baseline for continuous per-order journey.
-- Read-only, no writer invocation, no user data, no raw payload or credentials.
-- Set the SAME cutoff on before/after measurements; do not equate intake with fiscal eligibility.
-- Cohort: packages with a confirmed API success (ship or document task) in the window.
-- PDF evidence = exact canonical document metadata; not byte download, UI, or physical handoff.
WITH params AS (
 SELECT statement_timestamp()-interval '24 hours' AS since,
        statement_timestamp() AS as_of
), attempts AS (
 SELECT channel_account_id,order_id,order_sn,shop_id,package_number,'ship' AS stage,resolved_at
 FROM public.shopee_shipping_arrangement_attempts
 WHERE state='succeeded' AND outcome_source='api_success' AND resolved_at IS NOT NULL
 UNION ALL
 SELECT channel_account_id,order_id,order_sn,shop_id,package_number,'task' AS stage,resolved_at
 FROM public.shopee_shipping_document_attempts
 WHERE state='succeeded' AND outcome_source='api_success' AND resolved_at IS NOT NULL
), packages AS (
 SELECT channel_account_id,order_id,order_sn,shop_id,package_number,
 min(resolved_at) FILTER (WHERE stage='ship') AS ship_at,
 min(resolved_at) FILTER (WHERE stage='task') AS task_at
 FROM attempts GROUP BY 1,2,3,4,5
 HAVING max(resolved_at)>=(SELECT since FROM params)
), journey AS (
 SELECT p.*,o.created_at AS intake_at,q.state AS queue_state,
 count(d.id) AS exact_pdf_count,min(d.created_at) AS pdf_at,
 coalesce(p.package_number,'') ~ '^[A-Za-z0-9_-]{1,100}$' AS exact_package
 FROM packages p
 JOIN public.orders o ON o.id=p.order_id AND o.channel_account_id=p.channel_account_id
  AND o.order_number=p.order_sn AND o.sale_origin='shopee_open_platform'
 LEFT JOIN public.shopee_cycle_orders q ON q.channel_account_id=p.channel_account_id AND q.order_sn=p.order_sn
 LEFT JOIN public.order_documents d ON d.order_id=p.order_id AND d.document_type='shipping_label'
  AND d.source='shopee_open_platform' AND d.storage_bucket='shopee-labels'
  AND coalesce(p.package_number,'') ~ '^[A-Za-z0-9_-]{1,100}$'
  AND d.storage_path=p.order_id::text||'/shopee-'||encode(sha256(convert_to(
    p.channel_account_id::text||':'||p.shop_id::text||':'||p.order_sn||':'||p.package_number,'UTF8')),'hex')||'.pdf'
  AND d.mime_type='application/pdf' AND d.file_size BETWEEN 16 AND 4194304
 GROUP BY p.channel_account_id,p.order_id,p.order_sn,p.shop_id,p.package_number,p.ship_at,p.task_at,o.created_at,q.state
), measured AS (
 SELECT j.*,params.since,params.as_of,
  CASE WHEN j.task_at>=j.ship_at THEN extract(epoch FROM j.task_at-j.ship_at)/60 END AS ship_to_task,
  CASE WHEN j.exact_pdf_count=1 AND j.pdf_at>=j.task_at THEN extract(epoch FROM j.pdf_at-j.task_at)/60 END AS task_to_pdf,
  CASE WHEN j.exact_pdf_count=1 AND j.pdf_at>=j.ship_at THEN extract(epoch FROM j.pdf_at-j.ship_at)/60 END AS ship_to_pdf,
  CASE WHEN j.exact_pdf_count=1 AND j.pdf_at>=j.intake_at THEN extract(epoch FROM j.pdf_at-j.intake_at)/60 END AS intake_to_pdf
 FROM journey j CROSS JOIN params
)
SELECT a.name,m.since,m.as_of,
 count(*) AS observed_packages,
 -- Same 24h cohort. Preserve NULL when no attributable billing is available.
 count(DISTINCT order_id) FILTER (WHERE queue_state='complete' AND exact_package
   AND ship_at<=task_at AND task_at<=pdf_at AND intake_at<=ship_at
   AND exact_pdf_count=1 AND pdf_at BETWEEN since AND as_of) AS full_journeys,
 percentile_cont(ARRAY[0.5,0.95,0.99]) WITHIN GROUP (ORDER BY intake_to_pdf)
   FILTER (WHERE queue_state='complete' AND exact_package AND ship_at<=task_at
    AND task_at<=pdf_at AND intake_at<=ship_at AND exact_pdf_count=1
    AND pdf_at BETWEEN since AND as_of) AS full_latency_minutes,
 count(*) FILTER (WHERE NOT exact_package) AS package_identity_unconfirmed,
 count(*) FILTER (WHERE ship_at>=since AND exact_package) AS new_ship_cohort,
 count(*) FILTER (WHERE ship_at>=since AND exact_package AND ship_to_pdf IS NOT NULL) AS new_ship_with_pdf,
 count(*) FILTER (WHERE ship_at>=since AND exact_package AND ship_to_pdf IS NULL) AS new_ship_without_proven_pdf,
 count(*) FILTER (WHERE task_at>=since AND exact_package) AS new_task_cohort,
 count(*) FILTER (WHERE task_at>=since AND exact_package AND exact_pdf_count=0) AS new_task_without_pdf,
 count(*) FILTER (WHERE exact_pdf_count>1) AS duplicate_exact_pdf_metadata,
 count(*) FILTER (WHERE exact_pdf_count=1 AND pdf_at>=since) AS pdf_metadata_in_window,
 count(*) FILTER (WHERE exact_pdf_count=1 AND pdf_at>=since AND queue_state='complete') AS pdf_and_queue_complete,
 count(*) FILTER (WHERE exact_pdf_count=1 AND pdf_at>=since AND queue_state IS DISTINCT FROM 'complete') AS pdf_queue_not_complete,
 count(*) FILTER (WHERE ship_at>=since AND exact_package AND ship_to_task IS NOT NULL) AS ship_to_task_sample_n,
 round((percentile_cont(0.5) WITHIN GROUP (ORDER BY ship_to_task) FILTER (WHERE ship_at>=since AND exact_package))::numeric,1) AS ship_to_task_p50_min,
 round((percentile_cont(0.95) WITHIN GROUP (ORDER BY ship_to_task) FILTER (WHERE ship_at>=since AND exact_package))::numeric,1) AS ship_to_task_p95_min,
 count(*) FILTER (WHERE task_at>=since AND exact_package AND task_to_pdf IS NOT NULL) AS task_to_pdf_sample_n,
 round((percentile_cont(0.5) WITHIN GROUP (ORDER BY task_to_pdf) FILTER (WHERE task_at>=since AND exact_package))::numeric,1) AS task_to_pdf_p50_min,
 round((percentile_cont(0.95) WITHIN GROUP (ORDER BY task_to_pdf) FILTER (WHERE task_at>=since AND exact_package))::numeric,1) AS task_to_pdf_p95_min,
 count(*) FILTER (WHERE ship_at>=since AND exact_package AND ship_to_pdf IS NOT NULL) AS ship_to_pdf_sample_n,
 round((percentile_cont(0.5) WITHIN GROUP (ORDER BY ship_to_pdf) FILTER (WHERE ship_at>=since AND exact_package))::numeric,1) AS ship_to_pdf_p50_min,
 round((percentile_cont(0.95) WITHIN GROUP (ORDER BY ship_to_pdf) FILTER (WHERE ship_at>=since AND exact_package))::numeric,1) AS ship_to_pdf_p95_min,
 round((percentile_cont(0.5) WITHIN GROUP (ORDER BY intake_to_pdf) FILTER (WHERE intake_at>=since AND exact_package))::numeric,1) AS intake_to_pdf_p50_min,
 round(max(extract(epoch FROM as_of-task_at)/60) FILTER (WHERE task_at>=since AND exact_package AND exact_pdf_count=0),1) AS oldest_open_task_min
FROM measured m JOIN public.channel_accounts a ON a.id=m.channel_account_id
GROUP BY a.name,m.channel_account_id,m.since,m.as_of ORDER BY a.name;
