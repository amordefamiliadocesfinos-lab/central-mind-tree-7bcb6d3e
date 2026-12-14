-- Single JSON value for local audit. No order, buyer, title, token or URL.
BEGIN READ ONLY;
WITH m AS (
 SELECT id,channel_account_id,external_item_id::text,external_model_id::text,
  product_id,variant_id,physical_multiplier
 FROM public.marketplace_product_mappings
 WHERE marketplace='shopee' AND channel_account_id IN (
 '8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892',
 'd26c7a30-aa4a-4441-8012-600d70453689','f81cb160-badf-4382-863e-b8fd78bdfe7a')
), c AS (
 SELECT i.mapping_id,i.product_id,i.variant_id,i.physical_multiplier,i.position
 FROM public.marketplace_product_mapping_items i JOIN m ON m.id=i.mapping_id
), ids AS (SELECT product_id FROM m UNION SELECT product_id FROM c)
SELECT jsonb_build_object(
 'mappings',coalesce((SELECT jsonb_agg(to_jsonb(m)||jsonb_build_object('marketplace','shopee',
  'components',coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY position) FROM c WHERE mapping_id=m.id),'[]'))) FROM m),'[]'),
 'products',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM
  (SELECT id,unit,is_active,deleted_at FROM public.products WHERE id IN (SELECT product_id FROM ids))p),'[]'),
 'product_variants',coalesce((SELECT jsonb_agg(jsonb_build_object('id',v.id,'product_id',v.product_id,
  'unit',to_jsonb(v)->>'unit','is_active',v.is_active)) FROM public.product_variants v
  WHERE product_id IN (SELECT product_id FROM ids)),'[]'),
 'commercial_presentations',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM
  (SELECT product_id,variant_id,conversion_factor,is_active,composition_mode FROM public.commercial_presentations
   WHERE product_id IN (SELECT product_id FROM ids))p),'[]'));
ROLLBACK;
