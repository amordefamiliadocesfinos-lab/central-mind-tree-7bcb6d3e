-- B3: independent value per projected label impression, not a physical ink inventory price.
-- Initial R$0.03 explicitly confirmed by owner 23/12 and reaffirmed 29/12.
DO $seed_print$
DECLARE v_id uuid:=gen_random_uuid(); v_date date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('ope-preparation-print-v1'));
 IF EXISTS(SELECT 1 FROM public.economic_rule_versions WHERE engine_key='ope-preparation-print' AND rule_key='label-impression' AND marketplace='all') THEN RETURN; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.products p JOIN public.product_variants v ON v.product_id=p.id
 WHERE p.id='dc0156f5-56d2-4f8f-94b3-f433649c313e' AND p.is_active AND p.deleted_at IS NULL
 AND v.id='e07e3f52-05ee-4d76-96eb-b440d8befacb' AND v.is_active AND v.cost_override=0.03)
 THEN RAISE EXCEPTION 'Referência original de tinta divergente; conferir antes de implantar'; END IF;
 INSERT INTO public.economic_rule_versions(id,engine_key,engine_version,rule_key,rule_version,marketplace,effective_from,status,parameters,source_summary)
 VALUES(v_id,'ope-preparation-print','1.0','label-impression','v1-'||v_id::text,'all',v_date,'active','{"centsPerPrint":3}'::jsonb,
 'Estimativa por impressão confirmada pelo proprietário; não é preço do litro, ficha de consumo físico, aquisição ou custo realizado. Vigência prospectiva.');
END $seed_print$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.set_b3_print_reference(p_cents_per_print integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $set_print$
DECLARE v_date date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
 v_old public.economic_rule_versions%ROWTYPE; v_new uuid:=gen_random_uuid(); v_params jsonb; v_count integer;
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador')
 THEN RAISE EXCEPTION 'Ajuste disponível à gestão empresarial'; END IF;
 IF p_cents_per_print IS NOT NULL AND p_cents_per_print NOT BETWEEN 1 AND 100000000 THEN RAISE EXCEPTION 'Referência por impressão inválida'; END IF;
 v_params:=jsonb_build_object('centsPerPrint',p_cents_per_print);
 PERFORM pg_advisory_xact_lock(hashtext('ope-preparation-print-v1'));
 SELECT count(*) INTO v_count FROM public.economic_rule_versions WHERE engine_key='ope-preparation-print' AND rule_key='label-impression' AND marketplace='all' AND status='active'
 AND effective_from<=v_date AND (effective_to IS NULL OR effective_to>=v_date);
 IF v_count>1 OR EXISTS(SELECT 1 FROM public.economic_rule_versions WHERE engine_key='ope-preparation-print' AND rule_key='label-impression' AND marketplace='all' AND status='active' AND effective_from>v_date) THEN RAISE EXCEPTION 'Referências de impressão conflitantes'; END IF;
 SELECT * INTO v_old FROM public.economic_rule_versions WHERE engine_key='ope-preparation-print' AND rule_key='label-impression' AND marketplace='all' AND status='active'
 AND effective_from<=v_date AND (effective_to IS NULL OR effective_to>=v_date);
 IF v_old.parameters=v_params THEN RETURN; END IF;
 IF v_old.id IS NOT NULL THEN
  IF v_old.effective_from=v_date THEN UPDATE public.economic_rule_versions SET status='retired' WHERE id=v_old.id;
  ELSE UPDATE public.economic_rule_versions SET effective_to=v_date-1 WHERE id=v_old.id; END IF;
 END IF;
 INSERT INTO public.economic_rule_versions(id,engine_key,engine_version,rule_key,rule_version,marketplace,effective_from,status,parameters,source_summary,supersedes_rule_version_id)
 VALUES(v_new,'ope-preparation-print','1.0','label-impression','v1-'||v_new::text,'all',v_date,'active',v_params,
 'Referência gerencial por impressão ajustada pela gestão; não é consumo físico, aquisição ou custo realizado.',v_old.id);
END $set_print$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.set_b3_print_reference(integer) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ope_economic_private.set_b3_print_reference(integer) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_b3_set_print_reference(p_cents_per_print integer)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $wrapper$
 SELECT ope_economic_private.set_b3_print_reference(p_cents_per_print)
$wrapper$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ope_b3_set_print_reference(integer) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ope_b3_set_print_reference(integer) TO authenticated;
