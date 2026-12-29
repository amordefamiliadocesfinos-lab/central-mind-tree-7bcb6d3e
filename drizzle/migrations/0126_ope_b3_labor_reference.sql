-- OPE B3/B8-R3: one managerial activity-rate policy, using existing salary terms.
-- No salary, preparation observation, financial entry, stock, or realized-cost writes.
CREATE OR REPLACE FUNCTION ope_economic_private.b3_labor_month(p_month date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $b3_read$
DECLARE v_rule jsonb; v_rows jsonb; v_count integer;
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,false)
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador')
 THEN RAISE EXCEPTION 'Consulta disponível à gestão'; END IF;
 IF p_month IS NULL OR NOT isfinite(p_month) OR p_month<>date_trunc('month',p_month)::date THEN RAISE EXCEPTION 'Competência inválida'; END IF;
 SELECT count(*) INTO v_count FROM public.economic_rule_versions WHERE engine_key='ope-preparation-labor' AND rule_key='monthly' AND marketplace='all' AND status='active'
 AND effective_from<=p_month AND (effective_to IS NULL OR effective_to>=p_month);
 IF v_count>1 THEN RAISE EXCEPTION 'Políticas de preparo conflitantes'; END IF;
 SELECT jsonb_build_object('id',id,'version',rule_version,'parameters',parameters) INTO v_rule
 FROM public.economic_rule_versions WHERE engine_key='ope-preparation-labor' AND rule_key='monthly' AND marketplace='all' AND status='active'
 AND effective_from<=p_month AND (effective_to IS NULL OR effective_to>=p_month);
 -- Exclude cancelled/deleted orders. Choose latest revision globally BEFORE filtering month.
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'orderId',x.order_id,'reference',coalesce(o.internal_order_number,o.order_number,o.id::text),
   'channel',coalesce(o.channel,'Não informado'),'observedAt',x.observed_at,'seconds',x.preparation_seconds)
   ORDER BY x.observed_at DESC,x.id),'[]'::jsonb)
 INTO v_rows
 FROM (SELECT DISTINCT ON (order_id) id,order_id,observed_at,preparation_seconds FROM public.order_preparation_observations ORDER BY order_id,revision DESC,id) x
 JOIN public.orders o ON o.id=x.order_id AND o.deleted_at IS NULL AND o.status<>'cancelado' AND o.operational_status IS DISTINCT FROM 'cancelled'
 WHERE (x.observed_at AT TIME ZONE 'America/Sao_Paulo')::date>=p_month AND (x.observed_at AT TIME ZONE 'America/Sao_Paulo')::date<(p_month+interval '1 month')::date;
 RETURN jsonb_build_object('rule',v_rule,'rows',v_rows);
END $b3_read$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ope_economic_private.set_b3_labor_policy(p_mode text,p_contact_id uuid,p_monthly_minutes integer,p_hourly_cents integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $b3_set$
DECLARE v_month date:=date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date;
 v_old public.economic_rule_versions%ROWTYPE; v_new uuid:=gen_random_uuid(); v_params jsonb; v_term public.financial_salary_terms%ROWTYPE; v_count integer;
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador')
 THEN RAISE EXCEPTION 'Ajuste disponível à gestão'; END IF;
 IF p_mode='salary' AND p_contact_id IS NOT NULL AND p_monthly_minutes BETWEEN 1 AND 44640 AND p_hourly_cents IS NULL THEN
  SELECT * INTO v_term FROM public.financial_salary_terms t WHERE t.contact_id=p_contact_id AND t.effective_from<=v_month ORDER BY t.effective_from DESC,t.revision DESC LIMIT 1;
  IF v_term.mode IS DISTINCT FROM 'fixed' OR v_term.monthly_amount IS NULL OR v_term.monthly_amount<=0
   OR NOT EXISTS(SELECT 1 FROM public.contacts c WHERE c.id=p_contact_id AND c.is_active)
   OR EXISTS(SELECT 1 FROM public.financial_salary_terms t WHERE t.contact_id=p_contact_id AND t.effective_from>v_month AND t.effective_from<(v_month+interval '1 month')::date AND (t.mode IS DISTINCT FROM 'fixed' OR t.monthly_amount IS DISTINCT FROM v_term.monthly_amount))
  THEN RAISE EXCEPTION 'Termo salarial fixo vigente e consistente necessário'; END IF;
  v_params:=jsonb_build_object('mode','salary','contactId',p_contact_id,'monthlyMinutes',p_monthly_minutes);
 ELSIF p_mode='service' AND p_contact_id IS NULL AND p_monthly_minutes IS NULL AND p_hourly_cents BETWEEN 1 AND 100000000 THEN
  v_params:=jsonb_build_object('mode','service','hourlyCents',p_hourly_cents);
 ELSIF p_mode='unset' AND p_contact_id IS NULL AND p_monthly_minutes IS NULL AND p_hourly_cents IS NULL THEN
  v_params:='{"mode":"unset"}'::jsonb;
 ELSE RAISE EXCEPTION 'Parâmetros de preparo inválidos'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ope-preparation-labor-v1'));
 SELECT count(*) INTO v_count FROM public.economic_rule_versions WHERE engine_key='ope-preparation-labor' AND rule_key='monthly' AND marketplace='all' AND status='active' AND effective_from<=v_month AND (effective_to IS NULL OR effective_to>=v_month);
 IF v_count>1 OR EXISTS(SELECT 1 FROM public.economic_rule_versions WHERE engine_key='ope-preparation-labor' AND rule_key='monthly' AND marketplace='all' AND status='active' AND effective_from>v_month) THEN RAISE EXCEPTION 'Políticas de preparo conflitantes'; END IF;
 SELECT * INTO v_old FROM public.economic_rule_versions WHERE engine_key='ope-preparation-labor' AND rule_key='monthly' AND marketplace='all' AND status='active'
 AND effective_from<=v_month AND (effective_to IS NULL OR effective_to>=v_month);
 IF v_old.parameters=v_params THEN RETURN; END IF;
 IF v_old.id IS NOT NULL THEN
  IF v_old.effective_from=v_month THEN UPDATE public.economic_rule_versions SET status='retired' WHERE id=v_old.id;
  ELSE UPDATE public.economic_rule_versions SET effective_to=v_month-1 WHERE id=v_old.id; END IF;
 END IF;
 INSERT INTO public.economic_rule_versions(id,engine_key,engine_version,rule_key,rule_version,marketplace,effective_from,status,parameters,source_summary,supersedes_rule_version_id)
 VALUES(v_new,'ope-preparation-labor','1.0','monthly','v1-'||v_new::text,'all',v_month,'active',v_params,'Referência gerencial de atividade: não identifica executor, não apropria salário nem duplica B8.',v_old.id);
END $b3_set$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.b3_labor_month(date),ope_economic_private.set_b3_labor_policy(text,uuid,integer,integer) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ope_economic_private.b3_labor_month(date),ope_economic_private.set_b3_labor_policy(text,uuid,integer,integer) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_b3_labor_month(p_month date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $wrapper$
 SELECT ope_economic_private.b3_labor_month(p_month)
$wrapper$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_b3_set_labor_policy(p_mode text,p_contact_id uuid,p_monthly_minutes integer,p_hourly_cents integer)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $wrapper$
 SELECT ope_economic_private.set_b3_labor_policy(p_mode,p_contact_id,p_monthly_minutes,p_hourly_cents)
$wrapper$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ope_b3_labor_month(date),public.ope_b3_set_labor_policy(text,uuid,integer,integer) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ope_b3_labor_month(date),public.ope_b3_set_labor_policy(text,uuid,integer,integer) TO authenticated;
