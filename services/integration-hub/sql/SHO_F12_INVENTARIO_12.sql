-- Executar no Core com leitura autorizada, sem exportar identificadores.
BEGIN READ ONLY;
SET LOCAL statement_timeout='20s';
SELECT channel_account_id,state,last_code,count(*) quantidade,
 min(last_checked_at) ultima_verificacao_mais_antiga
FROM public.shopee_cycle_orders GROUP BY 1,2,3 ORDER BY 1,2,3;

WITH inventory AS (
 SELECT q.channel_account_id,q.order_sn,q.state,q.last_code,q.last_checked_at,
 c.lease_expires_at,c.candidate_order_sn=q.order_sn AS selecionado,
 o.id,o.deleted_at,o.status,o.operational_status,
 count(o.id) OVER(PARTITION BY q.channel_account_id,q.order_sn) AS pedidos,
 (SELECT count(*) FROM public.order_documents d WHERE d.order_id=o.id
  AND d.document_type='shipping_label') AS documentos,
 (SELECT count(*) FROM public.order_documents d
   JOIN storage.objects s ON s.bucket_id=d.storage_bucket AND s.name=d.storage_path
   JOIN storage.buckets b ON b.id=s.bucket_id AND NOT b.public
   WHERE d.order_id=o.id AND d.document_type='shipping_label'
   AND d.storage_bucket='shopee-labels' AND d.mime_type='application/pdf'
   AND d.file_size>0 AND d.file_size::text=s.metadata->>'size') AS pdf_privado,
 (SELECT count(*) FROM storage.objects s WHERE s.bucket_id='shopee-labels'
   AND s.name LIKE o.id::text||'/shopee-%.pdf') AS objetos,
 a.tentativas,a.incerto
 FROM public.shopee_cycle_orders q
 LEFT JOIN public.shopee_cycle_state c USING(channel_account_id)
 LEFT JOIN public.orders o ON o.channel_account_id=q.channel_account_id
  AND o.order_number=q.order_sn AND o.sale_origin='shopee_open_platform'
 LEFT JOIN LATERAL (
  SELECT jsonb_agg(jsonb_build_array(tipo,state,package_number)) tentativas,
   bool_or(state<>'succeeded') incerto FROM (
   SELECT 'ship' tipo,state,package_number FROM public.shopee_shipping_arrangement_attempts
    WHERE channel_account_id=q.channel_account_id AND order_sn=q.order_sn
   UNION ALL
   SELECT 'label',state,package_number FROM public.shopee_shipping_document_attempts
    WHERE channel_account_id=q.channel_account_id AND order_sn=q.order_sn
  ) t
 ) a ON true WHERE q.state IN ('pending','blocked')
)
SELECT *,CASE
 WHEN selecionado AND lease_expires_at>now() THEN 'aguardar_lease'
 WHEN pedidos>1 OR documentos>1 THEN 'revisar_duplicidade'
 WHEN deleted_at IS NOT NULL OR last_code='deleted_order_reconciliation' THEN 'preservar_exclusao'
 WHEN incerto THEN 'reconciliar_efeito_sem_post'
 WHEN pedidos=0 THEN 'verificar_estado_oficial_e_mappings'
 WHEN pdf_privado=1 THEN 'conferir_hash_pacote_e_conclusao'
 WHEN objetos>0 OR documentos>0 THEN 'reconciliar_storage'
 ELSE 'reler_estado_fiscal_e_logistica' END AS triagem
FROM inventory ORDER BY last_checked_at,channel_account_id,order_sn;

WITH attempts AS (
 SELECT 'ship' etapa,claimed_at,resolved_at,state FROM public.shopee_shipping_arrangement_attempts
 UNION ALL
 SELECT 'label',claimed_at,resolved_at,state FROM public.shopee_shipping_document_attempts
)
SELECT date_trunc('hour',claimed_at) hora_reserva,etapa,state,count(*),
 percentile_cont(ARRAY[0.50,0.95,0.99]) WITHIN GROUP
 (ORDER BY extract(epoch FROM resolved_at-claimed_at)) segundos_ate_resolucao
FROM attempts WHERE claimed_at>=now()-interval '7 days' GROUP BY 1,2,3 ORDER BY 1,2,3;
ROLLBACK;
