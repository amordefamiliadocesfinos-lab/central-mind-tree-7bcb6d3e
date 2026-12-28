-- OPE B9: daily working capital reference, without financial or inventory postings.
-- Physical sealed adapters use the exact existing conversion contracts. Costs are never hardcoded.
CREATE TABLE IF NOT EXISTS ope_economic_private.b9_capital_snapshots (
 position_date date PRIMARY KEY, observed_at timestamptz NOT NULL, summary jsonb NOT NULL, detail jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE ope_economic_private.b9_capital_snapshots ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE ope_economic_private.b9_capital_snapshots FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
DO $b9_seed$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.economic_rule_versions WHERE engine_key='ope-working-capital' AND rule_key='monthly') THEN
  INSERT INTO public.economic_rule_versions(id,engine_key,engine_version,rule_key,rule_version,marketplace,effective_from,status,parameters,source_summary)
  VALUES(gen_random_uuid(),'ope-working-capital','1.0','monthly','v1-20261228','all',date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date,'active',
   '{"driver":"commercial_revenue","monthlyRatePercent":null,"operatingReserve":null}'::jsonb,
   'Capital de giro gerencial por posição diária e taxa mensal configurável; sem taxa presumida.');
 END IF;
END $b9_seed$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.capture_b9_capital()
RETURNS date LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $b9_capture$
DECLARE at_time timestamptz:=clock_timestamp(); day date:=(at_time AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 -- No caller-supplied date or amount: never manufacture a historical balance.
 WITH raw_stock AS (
  SELECT 'inventory:'||i.id::text key,i.product_id,i.variant_id,i.quantity,i.location_id,i.location,'inventory' kind,NULL::text expected_unit
  FROM public.inventory i WHERE i.quantity<>0 OR i.quantity IS NULL
  UNION ALL
  SELECT 'amendoim:'||s.storage_location_id,'c177f332-a1c7-4276-9cef-7b81af920174'::uuid,NULL,s.sacks*24000::numeric,s.storage_location_id,NULL,'sealed','g' FROM public.amendoim_sealed_stock s WHERE s.sacks>0
  UNION ALL
  SELECT 'glucodry:'||s.storage_location_id,'92088a70-8cc0-40ef-a39d-564603df6866'::uuid,NULL,s.sacks*25000::numeric,s.storage_location_id,NULL,'sealed','g' FROM public.glucodry_sealed_stock s WHERE s.sacks>0
  UNION ALL
  SELECT 'malto:'||s.storage_location_id,'78fd74e2-1dc8-4c10-94a3-e661de6f8ba8'::uuid,NULL,s.sacks*25000::numeric,s.storage_location_id,NULL,'sealed','g' FROM public.maltodextrina_sealed_stock s WHERE s.sacks>0
  UNION ALL
  SELECT 'chocolate:'||s.variant_id||':'||s.storage_location_id,v.product_id,s.variant_id,s.sacks*20000::numeric,s.storage_location_id,NULL,'sealed','g' FROM public.chocolate_sealed_stock s LEFT JOIN public.product_variants v ON v.id=s.variant_id WHERE s.sacks>0
  UNION ALL
  SELECT 'trufa_pack:'||s.variant_id||':'||s.storage_location_id,v.product_id,s.variant_id,s.packs*100::numeric,s.storage_location_id,NULL,'sealed','un' FROM public.trufa_pack_sealed_stock s LEFT JOIN public.product_variants v ON v.id=s.variant_id WHERE s.packs>0
  UNION ALL
  SELECT 'p2:'||s.product_id||':'||s.storage_location_id||':'||s.physical_state,s.product_id,NULL,s.units::numeric*
   CASE s.physical_state WHEN 'originalBoxes27' THEN 10665 WHEN 'intactUnits395' THEN 395 WHEN 'originalPackages1kg' THEN 1000 WHEN 'originalBuckets98' THEN 9800 ELSE NULL END,s.storage_location_id,NULL,'sealed','g'
  FROM public.p2_four_sealed_stock s WHERE s.units>0
 ), stock AS (
  SELECT s.*,p.name product_name,v.variant_name,coalesce(v.unit,p.unit) unit,
   coalesce(l.name,s.location) location_name,
   coalesce(p.is_active AND p.deleted_at IS NULL AND (s.variant_id IS NULL OR (v.product_id=s.product_id AND v.is_active)),false)
    AND coalesce(v.unit,p.unit) IS NOT NULL AND (s.expected_unit IS NULL OR s.expected_unit=coalesce(v.unit,p.unit))
    AND s.quantity>0 AND CASE WHEN s.kind='inventory' THEN count(*) OVER(PARTITION BY s.kind,s.product_id,s.variant_id,coalesce(s.location_id::text,s.location))=1 ELSE true END valid,
   CASE WHEN s.variant_id IS NOT NULL AND v.cost_override>0 THEN v.cost_override WHEN coalesce(v.unit,p.unit)=p.unit AND p.cost>0 THEN p.cost END catalog_cost
  FROM raw_stock s LEFT JOIN public.products p ON p.id=s.product_id LEFT JOIN public.product_variants v ON v.id=s.variant_id LEFT JOIN public.storage_locations l ON l.id=s.location_id
 ), receipts AS (
  SELECT ri.purchase_order_item_id,sum(ri.received_purchase_qty) qty
  FROM public.purchase_receipt_items ri JOIN public.purchase_receipts r ON r.id=ri.purchase_receipt_id AND r.status='confirmed' AND r.confirmed_at<=at_time
  GROUP BY ri.purchase_order_item_id HAVING bool_and(ri.received_purchase_qty>=0 AND ri.received_purchase_qty IS NOT NULL)
 ), purchase_candidates AS (
  SELECT i.id,i.product_id,i.variant_id,i.stock_unit_label unit,i.unit_price/i.conversion_factor unit_cost,p.billed_at,
   dense_rank() OVER(PARTITION BY i.product_id,i.variant_id,i.stock_unit_label ORDER BY p.billed_at DESC) rank
  FROM public.purchase_order_items i JOIN public.purchase_orders p ON p.id=i.purchase_order_id JOIN receipts r ON r.purchase_order_item_id=i.id
  WHERE p.status='recebido' AND p.billing_status='invoiced' AND p.billed_at<=at_time AND i.unit_price>0 AND i.conversion_factor>0
    AND i.ordered_purchase_qty>0 AND r.qty=i.ordered_purchase_qty AND coalesce(i.presentation_snapshot->>'is_approximate','false')<>'true'
 ), purchase_reference AS (
  SELECT product_id,variant_id,unit,min(unit_cost) cost,min(id::text) source_id
  FROM purchase_candidates WHERE rank=1 GROUP BY product_id,variant_id,unit HAVING min(unit_cost)=max(unit_cost)
 ), valued AS (
  SELECT s.*,CASE WHEN NOT coalesce(s.valid,false) THEN NULL WHEN r.cost>0 THEN r.cost WHEN s.catalog_cost>0 THEN s.catalog_cost END cost,
   CASE WHEN NOT coalesce(s.valid,false) THEN 'identity_review' WHEN r.cost>0 THEN 'purchase' WHEN s.catalog_cost>0 THEN 'catalog_estimate' ELSE 'missing' END source,
   r.source_id
  FROM stock s LEFT JOIN purchase_reference r ON r.product_id=s.product_id AND r.variant_id IS NOT DISTINCT FROM s.variant_id AND r.unit=s.unit
 ), stock_total AS (
  SELECT count(*) positions,count(*) FILTER(WHERE kind='sealed') sealed_positions,count(*) FILTER(WHERE source='purchase') purchase_positions,
  count(*) FILTER(WHERE source='catalog_estimate') estimate_positions,count(*) FILTER(WHERE source IN ('missing','identity_review')) missing_positions,
  coalesce(round(sum(quantity*cost) FILTER(WHERE source='purchase'),2),0) purchase_value,
  coalesce(round(sum(quantity*cost) FILTER(WHERE source='catalog_estimate'),2),0) estimate_value,
  coalesce(jsonb_agg(jsonb_build_object('key',key,'name',coalesce(product_name,'Identidade não localizada'),'variant',variant_name,'location',location_name,'kind',kind,'quantity',quantity,'unit',unit,'source',source,'purchaseId',CASE WHEN source='purchase' THEN source_id END,'unitCost',cost,'value',CASE WHEN cost IS NOT NULL THEN round(quantity*cost,2) END) ORDER BY key),'[]') detail
  FROM valued
 ), obligations AS (
  SELECT e.id,e.type,e.order_id,e.purchase_order_id,
   e.value-e.value_paid-e.value_supplier_credit-e.value_historical_settlement balance,
   (e.value IS NULL OR e.value_paid IS NULL OR e.value_supplier_credit IS NULL OR e.value_historical_settlement IS NULL OR e.value<0 OR e.value_paid<0 OR e.value_supplier_credit<0 OR e.value_historical_settlement<0 OR e.value<e.value_paid+e.value_supplier_credit+e.value_historical_settlement) invalid,
   coalesce(o.id IS NOT NULL AND o.deleted_at IS NULL AND o.status<>'cancelado',false) valid_order,
   coalesce(po.id IS NOT NULL AND po.status='recebido' AND po.billing_status='invoiced' AND po.billed_at<=at_time
     AND EXISTS(SELECT 1 FROM public.purchase_order_items i WHERE i.purchase_order_id=po.id)
     AND NOT EXISTS(SELECT 1 FROM public.purchase_order_items i LEFT JOIN receipts r ON r.purchase_order_item_id=i.id WHERE i.purchase_order_id=po.id AND (i.ordered_purchase_qty IS NULL OR i.ordered_purchase_qty<=0 OR r.qty IS DISTINCT FROM i.ordered_purchase_qty)),false) valid_purchase,
   coalesce(lower(btrim(c.name))='fornecedores',false) supplier_category
  FROM public.financial_entries e LEFT JOIN public.orders o ON o.id=e.order_id LEFT JOIN public.purchase_orders po ON po.id=e.purchase_order_id
  LEFT JOIN public.financial_categories c ON c.id=e.category_id
  WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.lifecycle_status='active' AND e.type IN ('pagar','receber')
 ), finance AS (
  SELECT coalesce(round(sum(balance) FILTER(WHERE type='receber' AND valid_order AND NOT invalid AND balance>0),2),0) receivables,
   count(*) FILTER(WHERE type='receber' AND valid_order AND NOT invalid AND balance>0) receivable_count,
   coalesce(round(sum(balance) FILTER(WHERE type='pagar' AND valid_purchase AND NOT invalid AND balance>0),2),0) suppliers,
   count(*) FILTER(WHERE type='pagar' AND valid_purchase AND NOT invalid AND balance>0) supplier_count,
   count(*) FILTER(WHERE type='receber' AND (invalid OR (balance>0 AND NOT valid_order))) receivable_review,
   count(*) FILTER(WHERE type='pagar' AND (purchase_order_id IS NOT NULL OR supplier_category) AND (invalid OR (balance>0 AND NOT valid_purchase))) supplier_review,
   coalesce(round(sum(balance) FILTER(WHERE type='receber' AND balance>0 AND NOT valid_order),2),0) receivable_review_value,
   coalesce(round(sum(balance) FILTER(WHERE type='pagar' AND (purchase_order_id IS NOT NULL OR supplier_category) AND balance>0 AND NOT valid_purchase),2),0) supplier_review_value
   FROM obligations
 )
 INSERT INTO ope_economic_private.b9_capital_snapshots(position_date,observed_at,summary,detail)
 SELECT day,at_time,jsonb_build_object('stockPurchase',s.purchase_value::text,'stockEstimate',s.estimate_value::text,'stockPositions',s.positions,'stockRegistered',(SELECT count(*) FROM public.inventory),'sealedPositions',s.sealed_positions,'purchasePositions',s.purchase_positions,'estimatePositions',s.estimate_positions,'missingPositions',s.missing_positions,
  'receivables',f.receivables::text,'receivableCount',f.receivable_count,'suppliers',f.suppliers::text,'supplierCount',f.supplier_count,'receivableReview',f.receivable_review,'supplierReview',f.supplier_review,'receivableReviewValue',f.receivable_review_value::text,'supplierReviewValue',f.supplier_review_value::text),s.detail
 FROM stock_total s CROSS JOIN finance f
 ON CONFLICT(position_date) DO UPDATE SET observed_at=excluded.observed_at,summary=excluded.summary,detail=excluded.detail
 WHERE ope_economic_private.b9_capital_snapshots.observed_at<=excluded.observed_at;
 RETURN day;
END $b9_capture$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.capture_b9_capital() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.b9_read_month(p_month date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $b9_read$
DECLARE today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date; month_end date; scheduled boolean:=false; result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,false)
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador') THEN RAISE EXCEPTION 'Consulta disponível ao gestor financeiro'; END IF;
 IF p_month IS NULL OR NOT isfinite(p_month) OR p_month<>date_trunc('month',p_month)::date OR p_month>date_trunc('month',today)::date THEN RAISE EXCEPTION 'Competência inválida'; END IF;
 month_end:=(p_month+interval '1 month')::date;
 -- Automatic reading of today's position; never rewrite any previous day.
 IF today>=p_month AND today<month_end THEN PERFORM ope_economic_private.capture_b9_capital(); END IF;
 IF to_regclass('cron.job') IS NOT NULL THEN
  EXECUTE 'SELECT EXISTS(SELECT 1 FROM cron.job WHERE jobname=$1 AND active AND command=$2)' INTO scheduled USING 'ope-b9-capital-daily','SELECT ope_economic_private.capture_b9_capital();';
 END IF;
 SELECT jsonb_build_object('today',today,'scheduled',scheduled,
  'rules',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'version',r.rule_version,'parameters',r.parameters)),'[]') FROM public.economic_rule_versions r WHERE r.engine_key='ope-working-capital' AND r.rule_key='monthly' AND r.marketplace='all' AND r.status='active' AND r.effective_from<=p_month AND (r.effective_to IS NULL OR r.effective_to>=p_month)),
  'days',(SELECT coalesce(jsonb_agg(jsonb_build_object('date',s.position_date,'observedAt',s.observed_at,'summary',s.summary) ORDER BY s.position_date),'[]') FROM ope_economic_private.b9_capital_snapshots s WHERE s.position_date>=p_month AND s.position_date<month_end),
  'latestDetail',(SELECT s.detail FROM ope_economic_private.b9_capital_snapshots s WHERE s.position_date>=p_month AND s.position_date<month_end ORDER BY s.position_date DESC LIMIT 1)) INTO result;
 RETURN result;
END $b9_read$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.b9_read_month(date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ope_economic_private.b9_read_month(date) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_b9_read_month(p_month date) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $wrapper$ SELECT ope_economic_private.b9_read_month(p_month) $wrapper$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ope_b9_read_month(date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ope_b9_read_month(date) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.b9_set_policy(p_monthly_rate numeric,p_operating_reserve numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $b9_policy$
DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date; old public.economic_rule_versions%ROWTYPE; new_id uuid:=gen_random_uuid(); params jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador') THEN RAISE EXCEPTION 'Ajuste disponível ao gestor financeiro'; END IF;
 IF (p_monthly_rate IS NOT NULL AND (p_monthly_rate::text IN ('NaN','Infinity','-Infinity') OR p_monthly_rate<0 OR p_monthly_rate>100 OR p_monthly_rate<>round(p_monthly_rate,4))) OR
 (p_operating_reserve IS NOT NULL AND (p_operating_reserve::text IN ('NaN','Infinity','-Infinity') OR p_operating_reserve<0 OR p_operating_reserve>1000000000 OR p_operating_reserve<>round(p_operating_reserve,2))) THEN RAISE EXCEPTION 'Parâmetros de capital inválidos'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ope-working-capital'));
 SELECT * INTO STRICT old FROM public.economic_rule_versions WHERE engine_key='ope-working-capital' AND rule_key='monthly' AND marketplace='all' AND status='active' AND effective_from<=m AND (effective_to IS NULL OR effective_to>=m);
 params:=jsonb_build_object('driver','commercial_revenue','monthlyRatePercent',p_monthly_rate,'operatingReserve',p_operating_reserve);
 IF old.parameters=params THEN RETURN; END IF;
 IF old.effective_from=m THEN UPDATE public.economic_rule_versions SET status='retired' WHERE id=old.id;
 ELSE UPDATE public.economic_rule_versions SET effective_to=m-1 WHERE id=old.id; END IF;
 INSERT INTO public.economic_rule_versions(id,engine_key,engine_version,rule_key,rule_version,marketplace,effective_from,status,parameters,source_summary,supersedes_rule_version_id)
 VALUES(new_id,'ope-working-capital','1.0','monthly','v1-'||new_id::text,'all',m,'active',params,'Capital de giro: referência gerencial ajustada pelo gestor, não custo financeiro realizado.',old.id);
END $b9_policy$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.b9_set_policy(numeric,numeric) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ope_economic_private.b9_set_policy(numeric,numeric) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_b9_set_policy(p_monthly_rate numeric,p_operating_reserve numeric) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $wrapper$ SELECT ope_economic_private.b9_set_policy(p_monthly_rate,p_operating_reserve) $wrapper$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ope_b9_set_policy(numeric,numeric) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ope_b9_set_policy(numeric,numeric) TO authenticated;
--> statement-breakpoint
-- Supabase Core already preloads pg_cron; use one small daily database job. If not
-- available in an environment, today's panel read still captures and gaps stay explicit.
DO $b9_schedule$
BEGIN
 IF to_regprocedure('cron.schedule(text,text,text)') IS NULL
 AND coalesce(current_setting('shared_preload_libraries',true),'') LIKE '%pg_cron%'
 AND EXISTS(SELECT 1 FROM pg_available_extensions WHERE name='pg_cron') THEN
  BEGIN EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'B9: agendamento indisponível (%). Captura ao abrir permanece ativa.',SQLERRM; END;
 END IF;
 IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
  BEGIN
   EXECUTE 'SELECT cron.schedule($1,$2,$3)' USING 'ope-b9-capital-daily','50 2 * * *','SELECT ope_economic_private.capture_b9_capital();';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'B9: agendamento indisponível (%). Captura ao abrir permanece ativa.',SQLERRM; END;
 END IF;
END $b9_schedule$;
--> statement-breakpoint
SELECT ope_economic_private.capture_b9_capital();
