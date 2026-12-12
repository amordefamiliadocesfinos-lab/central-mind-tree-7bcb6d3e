-- Backend oficial: xkskyutmtlhivvpfxkjg. Somente leitura.
-- Não reenviar ship_order/create_shipping_document e não finalizar separação.
BEGIN READ ONLY;
SELECT o.id, o.channel_account_id, o.order_number, o.status, o.operational_status,
 q.state AS integration_queue_state, q.last_checked_at, q.last_code
FROM public.orders o
LEFT JOIN public.shopee_cycle_orders q
 ON q.channel_account_id=o.channel_account_id AND q.order_sn=o.order_number
WHERE o.order_number='261212PK7HQ4XN' AND o.sale_origin='shopee_open_platform';

SELECT o.order_number, d.id AS document_id, d.document_type, d.source,
 d.storage_bucket, d.storage_path, d.mime_type, d.file_size,
 s.id AS private_object_id, s.metadata->>'size' AS stored_size,
 b.public AS bucket_is_public
FROM public.orders o
LEFT JOIN public.order_documents d ON d.order_id=o.id AND d.document_type='shipping_label'
LEFT JOIN storage.objects s ON s.bucket_id=d.storage_bucket AND s.name=d.storage_path
LEFT JOIN storage.buckets b ON b.id=d.storage_bucket
WHERE o.order_number='261212PK7HQ4XN' AND o.sale_origin='shopee_open_platform';

-- O órfão permanece visível mesmo antes de order_documents existir.
SELECT o.order_number, s.id, s.name, s.metadata->>'size' AS stored_size, s.updated_at
FROM public.orders o JOIN storage.objects s
 ON s.bucket_id='shopee-labels' AND s.name LIKE o.id::text||'/shopee-%.pdf'
WHERE o.order_number='261212PK7HQ4XN' AND o.sale_origin='shopee_open_platform';

SELECT pg_get_functiondef('public.read_shopee_cycle_observation(uuid,uuid,integer,text)'::regprocedure);
SELECT has_function_privilege('service_role','public.read_shopee_cycle_observation(uuid,uuid,integer,text)','EXECUTE') AS service_execute,
 has_function_privilege('anon','public.read_shopee_cycle_observation(uuid,uuid,integer,text)','EXECUTE') AS anon_execute,
 has_function_privilege('authenticated','public.read_shopee_cycle_observation(uuid,uuid,integer,text)','EXECUTE') AS authenticated_execute;
ROLLBACK;
