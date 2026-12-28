-- B4.6-R: padrão por plataforma e regra gerencial híbrida, sem lançamento ou rateio contábil.
DO $b4_platform$
DECLARE seeded integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='digital_platforms' AND column_name='dispatch_default_mode') THEN
   ALTER TABLE public.digital_platforms ADD COLUMN dispatch_default_mode text
     CONSTRAINT digital_platforms_dispatch_default_mode_check CHECK(dispatch_default_mode IN ('company_dropoff','carrier_pickup','customer_uber','unknown'));
   UPDATE public.digital_platforms SET dispatch_default_mode='company_dropoff'
    WHERE (id='e6a9e9cf-3c5b-4119-8d5c-7469201de95e' AND name='SHOPEE''S ( IA )  - SH')
       OR (id='d4c36799-b1cd-43e5-b9fa-0ab310e45b41' AND name='MERCADO LIVRE''S  ( IA ) - ML');
   GET DIAGNOSTICS seeded=ROW_COUNT;
   IF seeded<>2 THEN RAISE EXCEPTION 'Plataformas canônicas não confirmadas'; END IF;
   -- As duas configurações provenientes da 0121 passam a herdar o padrão
   -- idêntico da plataforma. Outras exceções criadas desde então são preservadas.
   UPDATE public.channel_accounts SET dispatch_default_mode=NULL
    WHERE id IN ('f81cb160-badf-4382-863e-b8fd78bdfe7a','8a8ad166-0317-4597-8be6-e43fb46b4d1b')
      AND platform_id='e6a9e9cf-3c5b-4119-8d5c-7469201de95e' AND dispatch_default_mode='company_dropoff';
 END IF;
 ALTER TABLE public.channel_accounts DROP CONSTRAINT IF EXISTS channel_accounts_dispatch_default_mode_check;
 ALTER TABLE public.channel_accounts ADD CONSTRAINT channel_accounts_dispatch_default_mode_check
 CHECK(dispatch_default_mode IN ('company_dropoff','carrier_pickup','customer_uber','unknown'));
END $b4_platform$;
--> statement-breakpoint
INSERT INTO public.economic_rule_versions(id,engine_key,engine_version,rule_key,rule_version,marketplace,effective_from,status,parameters,source_summary)
SELECT 'bb721007-4b5e-4075-b608-67b72cee1220','ope-dispatch-allocation','1.0','hybrid','v1-20261228','all','2026-12-01','active',
 '{"fixedPct":30,"envelopeDepthCm":5,"fallbackOrderLiters":null}'::jsonb,
 'Método gerencial aprovado 28/12: 30% pedido, 70% cubagem. Envelope 20×30 com 5 cm de espessura é estimativa editável, não medida.'
WHERE NOT EXISTS(SELECT 1 FROM public.economic_rule_versions WHERE engine_key='ope-dispatch-allocation' AND rule_key='hybrid');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.economic_dispatch_route_sources(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 financial_entry_id uuid NOT NULL UNIQUE REFERENCES public.financial_entries(id) ON DELETE RESTRICT,
 route_id uuid NOT NULL REFERENCES public.delivery_routes(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE public.economic_dispatch_route_sources ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $b4_read$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='economic_dispatch_route_sources' AND policyname='B4 business read') THEN
  CREATE POLICY "B4 business read" ON public.economic_dispatch_route_sources FOR SELECT TO authenticated
  USING (public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,false)
      AND EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.id=financial_entry_id AND e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.lifecycle_status='active'));
 END IF;
END $b4_read$;
--> statement-breakpoint
REVOKE ALL ON public.economic_dispatch_route_sources FROM anon,authenticated;
--> statement-breakpoint
GRANT SELECT ON public.economic_dispatch_route_sources TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_b4_set_dispatch_policy(p_fixed_pct integer,p_envelope_depth_cm numeric,p_fallback_order_liters numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $b4_policy$
DECLARE v_month date:=date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date;
 old_rule public.economic_rule_versions%ROWTYPE; new_id uuid:=gen_random_uuid();
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
    OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador')
 THEN RAISE EXCEPTION 'Ajuste disponível ao gestor financeiro'; END IF;
 IF p_fixed_pct IS NULL OR p_fixed_pct<0 OR p_fixed_pct>100 OR (p_envelope_depth_cm IS NOT NULL AND NOT(p_envelope_depth_cm>0 AND p_envelope_depth_cm<=100))
  OR (p_fallback_order_liters IS NOT NULL AND NOT(p_fallback_order_liters>0 AND p_fallback_order_liters<=100000))
 THEN RAISE EXCEPTION 'Parâmetros inválidos'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ope-dispatch-allocation-v1'));
 SELECT * INTO STRICT old_rule FROM public.economic_rule_versions
  WHERE engine_key='ope-dispatch-allocation' AND rule_key='hybrid' AND marketplace='all'
    AND status='active' AND effective_from<=v_month AND (effective_to IS NULL OR effective_to>=v_month);
 IF old_rule.parameters=jsonb_build_object('fixedPct',p_fixed_pct,'envelopeDepthCm',p_envelope_depth_cm,'fallbackOrderLiters',p_fallback_order_liters) THEN RETURN; END IF;
 IF old_rule.effective_from=v_month THEN UPDATE public.economic_rule_versions SET status='retired' WHERE id=old_rule.id;
 ELSE UPDATE public.economic_rule_versions SET effective_to=v_month-1 WHERE id=old_rule.id; END IF;
 INSERT INTO public.economic_rule_versions(id,engine_key,engine_version,rule_key,rule_version,marketplace,effective_from,status,parameters,source_summary,supersedes_rule_version_id)
  VALUES(new_id,'ope-dispatch-allocation','1.0','hybrid','v1-'||new_id::text,'all',v_month,'active',
  jsonb_build_object('fixedPct',p_fixed_pct,'envelopeDepthCm',p_envelope_depth_cm,'fallbackOrderLiters',p_fallback_order_liters),
  'Ajuste gerencial da política de rateio B4; estimativa, não custo realizado.',old_rule.id);
END $b4_policy$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ope_b4_set_dispatch_policy(integer,numeric,numeric) FROM PUBLIC,anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ope_b4_set_dispatch_policy(integer,numeric,numeric) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_b4_link_dispatch_route(p_entry_id uuid,p_route_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $b4_link$
DECLARE own_order uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
    OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador')
 THEN RAISE EXCEPTION 'Vínculo disponível ao gestor financeiro'; END IF;
 SELECT e.order_id INTO STRICT own_order FROM public.financial_entries e JOIN public.financial_categories c ON c.id=e.category_id
 WHERE e.id=p_entry_id AND e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.type='pagar' AND e.lifecycle_status='active' AND c.name='Deslocamento para expedição'
 AND e.purchase_order_id IS NULL AND e.external_freight_purchase_order_id IS NULL FOR UPDATE OF e;
 IF p_route_id IS NULL THEN DELETE FROM public.economic_dispatch_route_sources WHERE financial_entry_id=p_entry_id; RETURN; END IF;
 IF own_order IS NOT NULL OR EXISTS(SELECT 1 FROM public.financial_order_links WHERE financial_entry_id=p_entry_id)
 OR EXISTS(SELECT 1 FROM public.economic_financial_attributions WHERE financial_entry_id=p_entry_id)
 THEN RAISE EXCEPTION 'Despesa já tem atribuição; não duplicar'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.delivery_routes WHERE id=p_route_id AND completed_at IS NOT NULL)
 OR NOT EXISTS(SELECT 1 FROM public.delivery_stops WHERE route_id=p_route_id)
 OR EXISTS(SELECT 1 FROM public.delivery_stops WHERE route_id=p_route_id AND (order_id IS NULL OR delivered_at IS NULL))
 OR EXISTS(SELECT 1 FROM public.delivery_stops WHERE route_id=p_route_id GROUP BY order_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'Viagem sem conclusão e pedidos comprovados'; END IF;
 INSERT INTO public.economic_dispatch_route_sources(financial_entry_id,route_id) VALUES(p_entry_id,p_route_id)
 ON CONFLICT(financial_entry_id) DO UPDATE SET route_id=excluded.route_id;
END $b4_link$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ope_b4_link_dispatch_route(uuid,uuid) FROM PUBLIC,anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ope_b4_link_dispatch_route(uuid,uuid) TO authenticated;
