-- E06.6-R B8: versioned management policy and narrow merchandise evidence reader.
-- No expense, order, production, inventory or financial allocation records are changed.
DO $b8_seed$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.economic_rule_versions WHERE engine_key='ope-structural-allocation' AND rule_key='monthly') THEN
  IF (SELECT count(*) FROM public.financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND type='pagar' AND is_active AND id IN (
    'ff8bb33c-ac14-4da7-a509-1e003a12d258','e469af29-1de7-4ac7-b1dc-7cec4d57c481','add63501-7bd7-41a7-ade8-0b7ba1df6fd2','68202a84-20cd-403f-b1b8-b6ab872d5259','d88f74e0-c672-499b-a943-02717d826c76'))<>5 THEN
   RAISE EXCEPTION 'Categorias estruturais canônicas não confirmadas';
  END IF;
  INSERT INTO public.economic_rule_versions(id,engine_key,engine_version,rule_key,rule_version,marketplace,effective_from,status,parameters,source_summary)
  VALUES('e87a3b75-d347-4d78-99e1-4ea443a79b0f','ope-structural-allocation','1.0','monthly','v1-20261228','all','2026-12-01','active',
   '{"driver":"commercial_revenue","categoryIds":["ff8bb33c-ac14-4da7-a509-1e003a12d258","e469af29-1de7-4ac7-b1dc-7cec4d57c481","add63501-7bd7-41a7-ade8-0b7ba1df6fd2","68202a84-20cd-403f-b1b8-b6ab872d5259","d88f74e0-c672-499b-a943-02717d826c76"]}'::jsonb,
   'B8 gerencial por competência e receita comercial comparável de pedidos concluídos; folha já apropriada excluída. Aprovado em 28/12.');
 END IF;
END $b8_seed$;
--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS ope_economic_private;
--> statement-breakpoint
REVOKE ALL ON SCHEMA ope_economic_private FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT USAGE ON SCHEMA ope_economic_private TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.set_structural_policy(p_category_ids uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $b8_policy$
DECLARE v_month date:=date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date;
 old_rule public.economic_rule_versions%ROWTYPE; new_id uuid:=gen_random_uuid(); canonical_ids uuid[]; new_parameters jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador')
 THEN RAISE EXCEPTION 'Ajuste disponível ao gestor financeiro'; END IF;
 IF p_category_ids IS NULL OR cardinality(p_category_ids)<1 OR cardinality(p_category_ids)>120
 OR array_position(p_category_ids,NULL) IS NOT NULL THEN RAISE EXCEPTION 'Categorias inválidas'; END IF;
 SELECT array_agg(DISTINCT x ORDER BY x) INTO canonical_ids FROM unnest(p_category_ids) x;
 IF cardinality(canonical_ids)<>cardinality(p_category_ids) OR
 (SELECT count(*) FROM public.financial_categories c WHERE c.id=ANY(canonical_ids) AND c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.type='pagar' AND c.is_active
 AND lower(btrim(c.name)) NOT IN ('fornecedores','transporte','deslocamento para expedição','impostos'))<>cardinality(canonical_ids)
 THEN RAISE EXCEPTION 'Categorias ausentes, duplicadas ou de custo direto'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ope-structural-allocation-v1'));
 SELECT * INTO STRICT old_rule FROM public.economic_rule_versions WHERE engine_key='ope-structural-allocation' AND rule_key='monthly' AND marketplace='all'
 AND status='active' AND effective_from<=v_month AND (effective_to IS NULL OR effective_to>=v_month);
 new_parameters:=jsonb_build_object('driver','commercial_revenue','categoryIds',to_jsonb(canonical_ids));
 IF old_rule.parameters->>'driver'='commercial_revenue'
 AND (old_rule.parameters->'categoryIds') @> (new_parameters->'categoryIds') AND (new_parameters->'categoryIds') @> (old_rule.parameters->'categoryIds') THEN RETURN; END IF;
 IF old_rule.effective_from=v_month THEN UPDATE public.economic_rule_versions SET status='retired' WHERE id=old_rule.id;
 ELSE UPDATE public.economic_rule_versions SET effective_to=v_month-1 WHERE id=old_rule.id; END IF;
 INSERT INTO public.economic_rule_versions(id,engine_key,engine_version,rule_key,rule_version,marketplace,effective_from,status,parameters,source_summary,supersedes_rule_version_id)
 VALUES(new_id,'ope-structural-allocation','1.0','monthly','v1-'||new_id::text,'all',v_month,'active',new_parameters,'Ajuste gerencial B8 por categoria; não contabiliza folha já vinculada.',old_rule.id);
END $b8_policy$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.set_structural_policy(uuid[]) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ope_economic_private.set_structural_policy(uuid[]) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_b8_set_structural_policy(p_category_ids uuid[])
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $b8_wrapper$
 SELECT ope_economic_private.set_structural_policy(p_category_ids)
$b8_wrapper$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ope_b8_set_structural_policy(uuid[]) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ope_b8_set_structural_policy(uuid[]) TO authenticated;
--> statement-breakpoint
-- Narrow projection of merchandise values only. Existing raw snapshots stay private.
-- Never expose payload, contact, shipping address, credentials, or checkout total.
CREATE OR REPLACE FUNCTION ope_economic_private.shopee_merchandise(p_order_ids uuid[])
RETURNS TABLE(id uuid,merchandise_value numeric,source_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $b8_read$
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,false)
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador')
 THEN RAISE EXCEPTION 'Consulta disponível ao gestor financeiro'; END IF;
 IF p_order_ids IS NULL OR cardinality(p_order_ids)>100 OR array_position(p_order_ids,NULL) IS NOT NULL
 THEN RAISE EXCEPTION 'Identidades inválidas'; END IF;
 RETURN QUERY
 SELECT o.id,CASE WHEN valid.valid_count>0 AND valid.valid_count=valid.item_count AND valid.total>0
   AND abs(valid.total-lines.total)<0.01 AND doc.order_row->>'currency'='BRL'
   AND doc.order_row->>'order_sn'=o.order_number
   AND doc.order_row->>'order_status' IN ('READY_TO_SHIP','PROCESSED','SHIPPED','TO_CONFIRM_RECEIVE','COMPLETED')
   AND NOT EXISTS(SELECT 1 FROM public.orders dup WHERE dup.id<>o.id AND dup.channel='shopee' AND dup.channel_account_id=o.channel_account_id AND dup.order_number=o.order_number AND dup.deleted_at IS NULL AND dup.status<>'cancelado')
   THEN round(valid.total,2) ELSE NULL END,
   s.id
 FROM public.orders o
 LEFT JOIN LATERAL (
   SELECT r.id,r.payload FROM public.marketplace_raw_snapshots r
   WHERE r.source='shopee_open_platform' AND r.environment='live' AND r.external_entity_type='order'
   AND r.channel_account_id=o.channel_account_id AND r.external_entity_id=o.order_number
   AND r.endpoint='/api/v2/order/get_order_detail'
   ORDER BY r.observed_at DESC,r.id DESC LIMIT 1
 ) s ON true
 LEFT JOIN LATERAL (
  SELECT CASE WHEN jsonb_typeof(s.payload#>'{response,order_list}')='array' THEN
   CASE WHEN jsonb_array_length(s.payload#>'{response,order_list}')=1 THEN s.payload#>'{response,order_list,0}' END END order_row
 ) doc ON true
 LEFT JOIN LATERAL (
  SELECT count(*) item_count,count(*) FILTER(WHERE x.price IS NOT NULL AND x.qty IS NOT NULL AND x.price>=0 AND x.qty>0) valid_count,
    sum(x.price*x.qty) total
  FROM (
   SELECT CASE WHEN i->>'model_discounted_price' ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' THEN (i->>'model_discounted_price')::numeric END price,
      CASE WHEN i->>'model_quantity_purchased' ~ '^[0-9]{1,9}$' THEN (i->>'model_quantity_purchased')::numeric END qty
   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(doc.order_row->'item_list')='array' THEN doc.order_row->'item_list' ELSE '[]'::jsonb END) i
  ) x
 ) valid ON true
 LEFT JOIN LATERAL (
   SELECT CASE WHEN count(*)>0 AND count(*)=count(*) FILTER(WHERE oi.quantity>0 AND oi.unit_price>=0) THEN sum(oi.quantity*oi.unit_price) END total
   FROM public.order_items oi WHERE oi.order_id=o.id
 ) lines ON true
 WHERE o.id=ANY(p_order_ids) AND o.channel='shopee' AND o.deleted_at IS NULL AND o.status<>'cancelado'
 AND o.operational_status='finalized';
END $b8_read$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.shopee_merchandise(uuid[]) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ope_economic_private.shopee_merchandise(uuid[]) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_b8_shopee_merchandise(p_order_ids uuid[])
RETURNS TABLE(id uuid,merchandise_value numeric,source_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $b8_reader_wrapper$
 SELECT * FROM ope_economic_private.shopee_merchandise(p_order_ids)
$b8_reader_wrapper$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ope_b8_shopee_merchandise(uuid[]) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ope_b8_shopee_merchandise(uuid[]) TO authenticated;
