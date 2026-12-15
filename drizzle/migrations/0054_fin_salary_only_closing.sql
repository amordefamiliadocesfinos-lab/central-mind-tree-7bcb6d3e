-- E02.6: the same canonical closing can contain only fixed salary, with no fictitious production.
ALTER TABLE public.production_closings ADD COLUMN salary_only boolean NOT NULL DEFAULT false;
ALTER TABLE public.production_closings ADD CONSTRAINT production_closing_salary_only_zero CHECK(NOT salary_only OR total_value=0);
--> statement-breakpoint
-- A zero-source closing is allowed only when the actual operational period contains no production.
CREATE FUNCTION public.salary_only_period_has_production(p_start date,p_end date) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
 SELECT EXISTS(SELECT 1 FROM production_entries WHERE date BETWEEN p_start AND p_end)
 OR EXISTS(SELECT 1 FROM production_fact_process_entries f JOIN production_facts pf ON pf.id=f.production_fact_id AND pf.status='confirmed' WHERE (f.occurred_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_start AND p_end)
 OR EXISTS(SELECT 1 FROM production_logs WHERE date BETWEEN p_start AND p_end);
$f$;
REVOKE ALL ON FUNCTION public.salary_only_period_has_production(date,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE FUNCTION public.salary_only_has_fixed_terms(p_competence date) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
 SELECT EXISTS(SELECT 1 FROM (
 SELECT DISTINCT ON(t.contact_id) t.mode FROM financial_salary_terms t JOIN contacts c ON c.id=t.contact_id AND c.is_active
 WHERE t.effective_from<=p_competence ORDER BY t.contact_id,t.effective_from DESC,t.revision DESC
 ) terms WHERE mode='fixed');
$f$;
REVOKE ALL ON FUNCTION public.salary_only_has_fixed_terms(date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.create_production_closing(p_start_date date, p_end_date date, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_closing_id uuid; v_source_count integer:=0; v_total numeric:=0; m date; cs date; ce date; ss date; existing_id uuid;
BEGIN
  PERFORM public.assert_production_closing_manager();
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date<p_start_date THEN RETURN jsonb_build_object('success',false,'reason','invalid_period'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('production-closing-create',0));
  -- An existing salary-only draft is reused; never create overlapping empty periods.
  SELECT id INTO existing_id FROM public.production_closings WHERE salary_only AND start_date=p_start_date AND end_date=p_end_date AND status='aberto';
  IF FOUND THEN
    IF public.salary_only_period_has_production(p_start_date,p_end_date) THEN
      RETURN jsonb_build_object('success',false,'reason','salary_only_late_production');
    END IF;
    RETURN jsonb_build_object('success',true,'closing_id',existing_id,'source_count',0,'total_value',0,'salary_only',true,'already_exists',true);
  END IF;
  -- Late production may require an explicit correction; do not silently consume it in a second period.
  IF EXISTS(SELECT 1 FROM public.production_closings WHERE salary_only AND start_date<=p_end_date AND end_date>=p_start_date) THEN
    RETURN jsonb_build_object('success',false,'reason','salary_only_overlap');
  END IF;
  INSERT INTO public.production_closings(start_date,end_date,status,total_value,notes) VALUES(p_start_date,p_end_date,'aberto',0,NULLIF(btrim(COALESCE(p_notes,'')),'')) RETURNING id INTO v_closing_id;

  INSERT INTO public.production_closing_sources(closing_id,source_type,source_id,source_date,employee_name,employee_user_id,process_id,process_name_snapshot,quantity,total_value)
  SELECT v_closing_id,'production_entry',pe.id,pe.date,pe.employee_name,au.id,pe.process_id,COALESCE(pr.name,'Processo'),pe.quantity,COALESCE(pe.total_value,0)
  FROM public.production_entries pe LEFT JOIN public.processes pr ON pr.id=pe.process_id
  LEFT JOIN LATERAL (SELECT u.id FROM public.app_users u WHERE u.is_active AND lower(btrim(u.name))=lower(btrim(pe.employee_name)) ORDER BY u.created_at ASC LIMIT 1) au ON true
  WHERE pe.date BETWEEN p_start_date AND p_end_date AND NOT EXISTS(SELECT 1 FROM public.production_closing_sources s WHERE s.source_type='production_entry' AND s.source_id=pe.id)
  ON CONFLICT(source_type,source_id) DO NOTHING;

  INSERT INTO public.production_closing_sources(closing_id,source_type,source_id,source_date,employee_name,employee_user_id,process_id,process_name_snapshot,quantity,total_value)
  SELECT v_closing_id,'production_fact_process_entry',fpe.id,(fpe.occurred_at AT TIME ZONE 'America/Sao_Paulo')::date,fpe.operator_name,fpe.operator_user_id,fpe.process_id,COALESCE(pr.name,'Processo'),fpe.quantity,COALESCE(fpe.total_value,0)
  FROM public.production_fact_process_entries fpe JOIN public.production_facts pf ON pf.id=fpe.production_fact_id AND pf.status='confirmed'
  LEFT JOIN public.processes pr ON pr.id=fpe.process_id
  WHERE (fpe.occurred_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_start_date AND p_end_date AND NOT EXISTS(SELECT 1 FROM public.production_closing_sources s WHERE s.source_type='production_fact_process_entry' AND s.source_id=fpe.id)
  ON CONFLICT(source_type,source_id) DO NOTHING;

  INSERT INTO public.production_closing_sources(closing_id,source_type,source_id,source_date,employee_name,employee_user_id,process_id,process_name_snapshot,quantity,total_value)
  SELECT v_closing_id,'production_log',pl.id,pl.date,pl.employee_name,au.id,NULL,COALESCE(pl.process,'Processo'),pl.quantity,0
  FROM public.production_logs pl LEFT JOIN LATERAL (SELECT u.id FROM public.app_users u WHERE u.is_active AND lower(btrim(u.name))=lower(btrim(pl.employee_name)) ORDER BY u.created_at ASC LIMIT 1) au ON true
  WHERE pl.date BETWEEN p_start_date AND p_end_date AND NOT EXISTS(SELECT 1 FROM public.production_closing_sources s WHERE s.source_type='production_log' AND s.source_id=pl.id)
  ON CONFLICT(source_type,source_id) DO NOTHING;

  SELECT count(*),COALESCE(sum(total_value),0) INTO v_source_count,v_total FROM public.production_closing_sources WHERE closing_id=v_closing_id;
  IF v_source_count=0 THEN
    m:=date_trunc('month',p_end_date)::date;
    cs:=CASE WHEN extract(day FROM p_end_date)<=15 THEN m ELSE m+15 END;
    ce:=CASE WHEN cs=m THEN m+14 ELSE least(m+29,(m+interval '1 month')::date-1) END;
    ss:=CASE WHEN cs=m AND extract(day FROM m-1)=31 THEN m-1 ELSE cs END;
    IF p_start_date=ss AND p_end_date=ce AND ce<=(now() AT TIME ZONE 'America/Sao_Paulo')::date
      AND auth.uid() IS NOT NULL AND auth.role()='authenticated' AND public.current_app_user_role()='Administrador' THEN
      IF EXISTS(SELECT 1 FROM public.production_closings WHERE id<>v_closing_id AND start_date<=ce AND end_date>=ss) OR public.salary_only_period_has_production(ss,ce) THEN
        DELETE FROM public.production_closings WHERE id=v_closing_id;
        RETURN jsonb_build_object('success',false,'reason','salary_only_overlap');
      END IF;
      IF public.salary_only_has_fixed_terms(cs) THEN
        UPDATE public.production_closings SET salary_only=true WHERE id=v_closing_id;
        RETURN jsonb_build_object('success',true,'closing_id',v_closing_id,'source_count',0,'total_value',0,'salary_only',true);
      END IF;
      DELETE FROM public.production_closings WHERE id=v_closing_id;
      RETURN jsonb_build_object('success',false,'reason','salary_only_fixed_terms_required');
    END IF;
    DELETE FROM public.production_closings WHERE id=v_closing_id;
    RETURN jsonb_build_object('success',false,'reason','no_unclosed_entries');
  END IF;

  INSERT INTO public.production_closing_items(closing_id,employee_name,employee_user_id,process_id,process_name_snapshot,total_quantity,total_value)
  SELECT v_closing_id,min(employee_name),min(employee_user_id::text)::uuid,process_id,min(process_name_snapshot),sum(quantity),sum(total_value)
  FROM public.production_closing_sources WHERE closing_id=v_closing_id
  GROUP BY lower(btrim(employee_name)),process_id,lower(btrim(process_name_snapshot));
  UPDATE public.production_closings SET total_value=v_total WHERE id=v_closing_id;
  RETURN jsonb_build_object('success',true,'closing_id',v_closing_id,'source_count',v_source_count,'total_value',v_total);
END; $function$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.integrated_salary_closing(p_closing_id uuid,p_due_date date,p_first jsonb,p_prior uuid[],p_expected jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE c production_closings%ROWTYPE; m date; cs date; ss date; ce date; cat uuid; r record; e financial_entries%ROWTYPE;
 rows jsonb:='[]'; prior jsonb; plan jsonb; existing jsonb; first_amount numeric; gross numeric; used numeric; kind text; entry_id uuid; selected_count int:=0; fixed_count int:=0; v_status text;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_due_date IS NULL OR p_first IS NULL OR jsonb_typeof(p_first)<>'object' OR p_prior IS NULL OR array_position(p_prior,NULL::uuid) IS NOT NULL OR cardinality(p_prior)<>(SELECT count(DISTINCT x) FROM unnest(p_prior) x) THEN RAISE EXCEPTION 'salary_inputs_invalid'; END IF;
 -- Serialize only actual confirmation with the existing production creation lock.
 IF p_expected IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('production-closing-create',0)); END IF;
 SELECT * INTO c FROM production_closings WHERE id=p_closing_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_closing_missing'; END IF;
 SELECT a.plan INTO existing FROM production_salary_assessments a WHERE a.closing_id=c.id;
 IF FOUND THEN RETURN jsonb_build_object('confirmed',true,'already_confirmed',true,'plan',existing); END IF;
 IF c.status<>'aberto' OR EXISTS(SELECT 1 FROM production_closing_financial_entries l WHERE l.closing_id=c.id) THEN RAISE EXCEPTION 'salary_closing_not_open'; END IF;
 m:=date_trunc('month',c.end_date)::date;
 cs:=CASE WHEN extract(day FROM c.end_date)<=15 THEN m ELSE m+15 END;
 ce:=CASE WHEN cs=m THEN m+14 ELSE least(m+29,(m+interval '1 month')::date-1) END;
 ss:=CASE WHEN cs=m AND extract(day FROM m-1)=31 THEN m-1 ELSE cs END;
 IF c.start_date<>ss OR c.end_date<>ce OR ce>(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'salary_period_not_complete'; END IF;
 IF EXISTS(SELECT 1 FROM production_closings x WHERE x.id<>c.id AND x.start_date<=ce AND x.end_date>=ss) THEN RAISE EXCEPTION 'salary_overlapping_closing'; END IF;
 IF c.salary_only THEN
  IF c.total_value<>0 OR EXISTS(SELECT 1 FROM production_closing_sources WHERE closing_id=c.id) OR EXISTS(SELECT 1 FROM production_closing_items WHERE closing_id=c.id) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
  IF public.salary_only_period_has_production(ss,ce) THEN RAISE EXCEPTION 'salary_only_late_production'; END IF;
  IF NOT public.salary_only_has_fixed_terms(cs) THEN RAISE EXCEPTION 'salary_only_fixed_terms_required'; END IF;
 ELSE
  IF NOT coalesce((validate_production_closing_integrity(c.id)->>'valid')::boolean,false) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM production_closing_sources s WHERE s.closing_id=c.id GROUP BY lower(btrim(s.employee_name)) HAVING sum(s.total_value)>0 AND (count(s.employee_user_id)<>count(*) OR count(DISTINCT s.employee_user_id)<>1)) THEN RAISE EXCEPTION 'salary_source_identity_ambiguous'; END IF;
 IF EXISTS(SELECT 1 FROM production_closing_sources s WHERE s.closing_id=c.id AND s.total_value<0) THEN RAISE EXCEPTION 'salary_negative_production'; END IF;
 SELECT id INTO cat FROM financial_categories WHERE is_active AND type='pagar' AND lower(btrim(name))='salários' ORDER BY created_at,id LIMIT 1;
 IF cat IS NULL THEN RAISE EXCEPTION 'salary_category_missing'; END IF;
 IF p_expected IS NOT NULL THEN
  PERFORM 1 FROM contacts WHERE id IN (SELECT contact_id FROM financial_salary_terms UNION SELECT contact_id FROM production_salary_contact_links) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM financial_entries WHERE id=ANY(p_prior) ORDER BY id FOR UPDATE;
 END IF;
 IF EXISTS(SELECT 1 FROM financial_salary_terms t JOIN contacts co ON co.id=t.contact_id AND co.is_active WHERE t.effective_from>cs AND t.effective_from<=ce) THEN RAISE EXCEPTION 'salary_term_changes_mid_period'; END IF;
 IF EXISTS(SELECT 1 FROM financial_salary_terms t JOIN contacts co ON co.id=t.contact_id AND co.is_active WHERE t.mode='fixed' AND t.effective_from IS NULL AND NOT EXISTS(SELECT 1 FROM financial_salary_terms v WHERE v.contact_id=t.contact_id AND v.effective_from IS NOT NULL)) THEN RAISE EXCEPTION 'salary_fixed_effective_date_required'; END IF;
 FOR r IN
 WITH terms AS (
  SELECT DISTINCT ON(t.contact_id) t.* FROM financial_salary_terms t JOIN contacts co ON co.id=t.contact_id AND co.is_active WHERE t.effective_from<=cs ORDER BY t.contact_id,t.effective_from DESC,t.revision DESC
 ), src AS (
  SELECT s.employee_user_id,min(s.employee_name) name,sum(s.total_value) value FROM production_closing_sources s WHERE s.closing_id=c.id AND s.employee_user_id IS NOT NULL GROUP BY s.employee_user_id HAVING sum(s.total_value)>0
 ), vars AS (
  SELECT s.name,l.contact_id,t.revision,s.value FROM src s LEFT JOIN production_salary_contact_links l ON l.employee_user_id=s.employee_user_id LEFT JOIN terms t ON t.contact_id=l.contact_id WHERE coalesce(t.mode,'production')<>'fixed'
 ), cents AS (
  SELECT *,floor(value*100) low,row_number() OVER(ORDER BY value*100-floor(value*100) DESC,name,contact_id NULLS LAST) rank,round(sum(value) OVER()*100)-sum(floor(value*100)) OVER() extra FROM vars
 )
 SELECT name,contact_id,revision,'production'::text mode,(low+CASE WHEN rank<=extra THEN 1 ELSE 0 END)/100 variable,NULL::numeric monthly FROM cents
 UNION ALL
 SELECT co.name,t.contact_id,t.revision,'fixed',NULL::numeric,t.monthly_amount FROM terms t JOIN contacts co ON co.id=t.contact_id WHERE t.mode='fixed'
 ORDER BY 1,2
 LOOP
  first_amount:=NULL;
  IF r.mode='fixed' THEN
   fixed_count:=fixed_count+1;
   IF NOT (p_first ? r.contact_id::text) THEN RAISE EXCEPTION 'salary_fixed_split_required'; END IF;
   first_amount:=(p_first->>r.contact_id::text)::numeric;
   IF first_amount IS NULL OR first_amount<0 OR first_amount>r.monthly OR first_amount<>round(first_amount,2) THEN RAISE EXCEPTION 'salary_fixed_split_invalid'; END IF;
   -- The two halves of the same month must use the same agreed distribution and monthly value.
   IF EXISTS(SELECT 1 FROM production_salary_assessments a CROSS JOIN LATERAL jsonb_array_elements(a.plan->'rows') z WHERE a.competence_start BETWEEN m AND m+15 AND z->>'contact_id'=r.contact_id::text AND z->>'mode'='fixed' AND ((z->>'first')::numeric IS DISTINCT FROM first_amount OR (z->>'monthly')::numeric IS DISTINCT FROM r.monthly)) THEN RAISE EXCEPTION 'salary_monthly_split_conflict'; END IF;
   gross:=CASE WHEN cs=m THEN first_amount ELSE r.monthly-first_amount END;
  ELSE gross:=r.variable; END IF;
  prior:='[]';used:=0;
  FOR e IN SELECT * FROM financial_entries f WHERE f.id=ANY(p_prior) AND f.contact_id=r.contact_id ORDER BY f.id LOOP
   IF e.type<>'pagar' OR e.lifecycle_status<>'active' OR e.value<=0 OR e.value<>round(e.value,2) OR coalesce(e.value_supplier_credit,0)<>0 OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.id=e.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') OR EXISTS(SELECT 1 FROM production_closing_financial_entries l WHERE l.financial_entry_id=e.id) OR EXISTS(SELECT 1 FROM production_salary_card_allocations x WHERE x.source_entry_id=e.id AND x.reversed_at IS NULL) THEN RAISE EXCEPTION 'salary_prior_entry_invalid'; END IF;
   IF EXISTS(SELECT 1 FROM financial_accounts a WHERE a.id=e.account_id AND a.type='cartao') THEN
    IF coalesce(e.import_transaction_date,e.competence_date) IS NULL OR coalesce(e.import_transaction_date,e.competence_date) NOT BETWEEN ss AND ce THEN RAISE EXCEPTION 'salary_card_use_date_invalid'; END IF;
    kind:='card';
   ELSE
    IF e.value_paid IS DISTINCT FROM e.value OR NOT EXISTS(SELECT 1 FROM financial_movements fm WHERE fm.entry_id=e.id) OR (SELECT coalesce(sum(fm.value),0) FROM financial_movements fm WHERE fm.entry_id=e.id)<>e.value OR EXISTS(SELECT 1 FROM financial_movements fm LEFT JOIN financial_accounts a ON a.id=fm.account_id WHERE fm.entry_id=e.id AND (coalesce(a.type,'') NOT IN ('banco','caixa') OR fm.movement_date NOT BETWEEN ss AND ce OR fm.value<=0)) THEN RAISE EXCEPTION 'salary_cash_payment_unproven'; END IF;
    kind:='cash';
   END IF;
   used:=used+e.value;selected_count:=selected_count+1;
   prior:=prior||jsonb_build_array(jsonb_build_object('id',e.id,'value',e.value,'kind',kind,'description',e.description));
  END LOOP;
  IF used>gross THEN RAISE EXCEPTION 'salary_prior_exceeds_gross'; END IF;
  rows:=rows||jsonb_build_array(jsonb_build_object('name',r.name,'contact_id',r.contact_id,'mode',r.mode,'revision',r.revision,'monthly',r.monthly,'first',first_amount,'gross',gross,'attributed',used,'remaining',gross-used,'prior',prior));
 END LOOP;
 IF selected_count<>cardinality(p_prior) OR fixed_count<>(SELECT count(*) FROM jsonb_object_keys(p_first)) THEN RAISE EXCEPTION 'salary_unmatched_inputs'; END IF;
 plan:=jsonb_build_object('closing_id',c.id,'salary_only',c.salary_only,'competence_start',cs,'competence_end',ce,'due_date',p_due_date,'rows',rows,'gross',(SELECT coalesce(sum((z->>'gross')::numeric),0) FROM jsonb_array_elements(rows) z),'attributed',(SELECT coalesce(sum((z->>'attributed')::numeric),0) FROM jsonb_array_elements(rows) z),'remaining',(SELECT coalesce(sum((z->>'remaining')::numeric),0) FROM jsonb_array_elements(rows) z));
 IF p_expected IS NULL THEN RETURN jsonb_build_object('confirmed',false,'plan',plan); END IF;
 IF p_expected IS DISTINCT FROM plan THEN RAISE EXCEPTION 'salary_preview_changed'; END IF;
 INSERT INTO production_salary_assessments(closing_id,competence_start,plan,confirmed_by) VALUES(c.id,cs,plan,auth.uid());
 FOR r IN SELECT z FROM jsonb_array_elements(rows) z LOOP
  INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id,salary_attribution_kind,salary_attributed_value)
   SELECT c.id,r.z->>'name',(x->>'id')::uuid,x->>'kind',(x->>'value')::numeric FROM jsonb_array_elements(r.z->'prior') x;
  IF (r.z->>'remaining')::numeric>0 THEN
   INSERT INTO financial_entries(type,description,value,value_paid,due_date,category_id,contact_id,notes,issue_date,competence_date,lifecycle_status)
   VALUES('pagar',format('Salário — %s — %s a %s',r.z->>'name',cs,ce),(r.z->>'remaining')::numeric,0,p_due_date,cat,(r.z->>'contact_id')::uuid,format('Saldo da apuração salarial do fechamento %s. Valores já atribuídos preservados.',c.id),(now() AT TIME ZONE 'America/Sao_Paulo')::date,ce,'active') RETURNING id INTO entry_id;
   INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id,salary_attribution_kind,salary_attributed_value) VALUES(c.id,r.z->>'name',entry_id,'balance',(r.z->>'remaining')::numeric);
  END IF;
 END LOOP;
 v_status:=refresh_production_closing_financial_status(c.id);
 RETURN jsonb_build_object('confirmed',true,'already_confirmed',false,'plan',plan,'status',v_status);
END; $f$;
REVOKE ALL ON FUNCTION public.integrated_salary_closing(uuid,date,jsonb,uuid[],jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.integrated_salary_closing(uuid,date,jsonb,uuid[],jsonb) TO authenticated;
