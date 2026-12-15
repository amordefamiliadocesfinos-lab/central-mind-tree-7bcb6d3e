-- E02.7B: append production to the original salary-only closing, not a second payroll.
ALTER TABLE public.production_salary_assessments
 ADD COLUMN complements jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(complements)='array');
ALTER TABLE public.production_closings ADD COLUMN salary_complemented boolean NOT NULL DEFAULT false;
--> statement-breakpoint
-- Shared source selection, extracted from the existing canonical create RPC.
CREATE FUNCTION public.unclosed_production_sources(p_start_date date,p_end_date date)
RETURNS TABLE(source_type text,source_id uuid,source_date date,employee_name text,employee_user_id uuid,process_id uuid,process_name_snapshot text,quantity numeric,total_value numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
SELECT 'production_entry',pe.id,pe.date,pe.employee_name,au.id,pe.process_id,COALESCE(pr.name,'Processo'),pe.quantity,COALESCE(pe.total_value,0)
  FROM public.production_entries pe LEFT JOIN public.processes pr ON pr.id=pe.process_id
  LEFT JOIN LATERAL (SELECT u.id FROM public.app_users u WHERE u.is_active AND lower(btrim(u.name))=lower(btrim(pe.employee_name)) ORDER BY u.created_at ASC LIMIT 1) au ON true
  WHERE pe.date BETWEEN p_start_date AND p_end_date AND NOT EXISTS(SELECT 1 FROM public.production_closing_sources s WHERE s.source_type='production_entry' AND s.source_id=pe.id)
 UNION ALL
SELECT 'production_fact_process_entry',fpe.id,(fpe.occurred_at AT TIME ZONE 'America/Sao_Paulo')::date,fpe.operator_name,fpe.operator_user_id,fpe.process_id,COALESCE(pr.name,'Processo'),fpe.quantity,COALESCE(fpe.total_value,0)
  FROM public.production_fact_process_entries fpe JOIN public.production_facts pf ON pf.id=fpe.production_fact_id AND pf.status='confirmed'
  LEFT JOIN public.processes pr ON pr.id=fpe.process_id
  WHERE (fpe.occurred_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_start_date AND p_end_date AND NOT EXISTS(SELECT 1 FROM public.production_closing_sources s WHERE s.source_type='production_fact_process_entry' AND s.source_id=fpe.id)
 UNION ALL
SELECT 'production_log',pl.id,pl.date,pl.employee_name,au.id,NULL,COALESCE(pl.process,'Processo'),pl.quantity,0
  FROM public.production_logs pl LEFT JOIN LATERAL (SELECT u.id FROM public.app_users u WHERE u.is_active AND lower(btrim(u.name))=lower(btrim(pl.employee_name)) ORDER BY u.created_at ASC LIMIT 1) au ON true
  WHERE pl.date BETWEEN p_start_date AND p_end_date AND NOT EXISTS(SELECT 1 FROM public.production_closing_sources s WHERE s.source_type='production_log' AND s.source_id=pl.id);
$f$;
REVOKE ALL ON FUNCTION public.unclosed_production_sources(date,date) FROM PUBLIC,anon,authenticated;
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
  IF EXISTS(SELECT 1 FROM public.production_closings WHERE (salary_only OR salary_complemented) AND start_date<=p_end_date AND end_date>=p_start_date) THEN
    RETURN jsonb_build_object('success',false,'reason','salary_only_overlap');
  END IF;
  INSERT INTO public.production_closings(start_date,end_date,status,total_value,notes) VALUES(p_start_date,p_end_date,'aberto',0,NULLIF(btrim(COALESCE(p_notes,'')),'')) RETURNING id INTO v_closing_id;

  INSERT INTO public.production_closing_sources(closing_id,source_type,source_id,source_date,employee_name,employee_user_id,process_id,process_name_snapshot,quantity,total_value)
  SELECT v_closing_id,s.* FROM public.unclosed_production_sources(p_start_date,p_end_date) s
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
-- The original plan is immutable; each complement records its exact inputs and new payable IDs.
CREATE FUNCTION public.complement_salary_only_closing(p_closing_id uuid,p_due_date date,p_request_id uuid,p_expected jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE c production_closings%ROWTYPE; a production_salary_assessments%ROWTYPE; event jsonb;
 src jsonb; amounts jsonb:='[]'; plan jsonb; created jsonb:='[]'; r record; row_data jsonb;
 cat uuid; contact uuid; contact_name text; fixed boolean; previous numeric; delta numeric; eid uuid;
 total numeric; n integer; inserted integer; result_status text;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_due_date IS NULL OR NOT isfinite(p_due_date) THEN RAISE EXCEPTION 'salary_complement_inputs_invalid'; END IF;
 -- The same lock ordering as the canonical creation/confirmation path.
 IF p_expected IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('production-closing-create',0)); END IF;
 SELECT * INTO c FROM production_closings WHERE id=p_closing_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_closing_missing'; END IF;
 SELECT * INTO a FROM production_salary_assessments WHERE closing_id=c.id FOR UPDATE;
 IF NOT FOUND OR a.plan->>'salary_only' IS DISTINCT FROM 'true' OR c.status NOT IN ('a_pagar','parcialmente_pago','pago','fechado_sem_valor') THEN RAISE EXCEPTION 'salary_complement_requires_confirmed_salary_only'; END IF;
 SELECT x INTO event FROM jsonb_array_elements(a.complements) x WHERE x->>'request_id'=p_request_id::text;
 IF FOUND THEN
  IF p_expected IS DISTINCT FROM event->'plan' THEN RAISE EXCEPTION 'salary_complement_request_conflict'; END IF;
  RETURN jsonb_build_object('confirmed',true,'already_confirmed',true,'event',event);
 END IF;
 IF EXISTS(SELECT 1 FROM production_closings z WHERE z.id<>c.id AND z.start_date<=c.end_date AND z.end_date>=c.start_date) THEN RAISE EXCEPTION 'salary_overlapping_closing'; END IF;
 IF c.salary_only THEN
  IF c.total_value<>0 OR EXISTS(SELECT 1 FROM production_closing_sources WHERE closing_id=c.id) OR EXISTS(SELECT 1 FROM production_closing_items WHERE closing_id=c.id) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 ELSIF NOT c.salary_complemented OR NOT coalesce((validate_production_closing_integrity(c.id)->>'valid')::boolean,false) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.source_type,s.source_id),'[]'::jsonb),count(*),coalesce(sum(s.total_value),0)
 INTO src,n,total FROM public.unclosed_production_sources(c.start_date,c.end_date) s;
 IF n=0 THEN RETURN jsonb_build_object('confirmed',false,'no_sources',true,'history',a.complements); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(src) z(employee_user_id uuid,total_value numeric) WHERE z.total_value IS NULL OR z.total_value<0 OR (z.total_value>0 AND z.employee_user_id IS NULL)) THEN RAISE EXCEPTION 'salary_complement_source_invalid'; END IF;
 -- Positive production must have an unambiguous salary contact; zero logs need no fictitious employee.
 FOR r IN SELECT z.employee_user_id,min(z.employee_name) name,sum(z.total_value) exact_amount
  FROM jsonb_to_recordset(src) z(employee_user_id uuid,employee_name text,total_value numeric)
  GROUP BY z.employee_user_id HAVING sum(z.total_value)>0 ORDER BY z.employee_user_id
 LOOP
  SELECT l.contact_id,co.name INTO contact,contact_name FROM production_salary_contact_links l JOIN contacts co ON co.id=l.contact_id AND co.is_active WHERE l.employee_user_id=r.employee_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'salary_complement_contact_required: %',r.name; END IF;
  -- Preserve fixed remuneration as decided in the original assessment, even if terms later change.
  SELECT EXISTS(SELECT 1 FROM jsonb_array_elements(a.plan->'rows') z WHERE z->>'contact_id'=contact::text AND z->>'mode'='fixed') INTO fixed;
  IF NOT fixed AND (SELECT t.mode FROM financial_salary_terms t WHERE t.contact_id=contact AND t.effective_from<=a.competence_start ORDER BY t.effective_from DESC,t.revision DESC LIMIT 1)='fixed' THEN RAISE EXCEPTION 'salary_complement_term_conflict'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(a.complements) h CROSS JOIN LATERAL jsonb_array_elements(h->'plan'->'rows') z WHERE z->>'employee_user_id'=r.employee_user_id::text AND (z->>'contact_id' IS DISTINCT FROM contact::text OR z->>'mode' IS DISTINCT FROM CASE WHEN fixed THEN 'fixed' ELSE 'production' END)) THEN RAISE EXCEPTION 'salary_complement_identity_changed'; END IF;
  SELECT coalesce(sum(s.total_value),0) INTO previous FROM production_closing_sources s WHERE s.closing_id=c.id AND s.employee_user_id=r.employee_user_id;
  -- Cumulative rounding per employee prevents repeated sub-cent supplements from accumulating rounding drift.
  delta:=CASE WHEN fixed THEN 0 ELSE round(previous+r.exact_amount,2)-round(previous,2) END;
  amounts:=amounts||jsonb_build_array(jsonb_build_object('employee_user_id',r.employee_user_id,'name',r.name,'contact_id',contact,'contact_name',contact_name,'mode',CASE WHEN fixed THEN 'fixed' ELSE 'production' END,'previous_production',previous,'new_production',r.exact_amount,'amount',delta));
 END LOOP;
 plan:=jsonb_build_object('closing_id',c.id,'due_date',p_due_date,'competence_start',a.competence_start,'competence_end',c.end_date,'source_count',n,'production_delta',total,'sources',src,'rows',amounts,'salary_delta',(SELECT coalesce(sum((z->>'amount')::numeric),0) FROM jsonb_array_elements(amounts) z));
 IF p_expected IS NULL THEN RETURN jsonb_build_object('confirmed',false,'plan',plan,'history',a.complements); END IF;
 IF p_expected IS DISTINCT FROM plan THEN RAISE EXCEPTION 'salary_complement_preview_changed'; END IF;
 SELECT id INTO cat FROM financial_categories WHERE is_active AND type='pagar' AND lower(btrim(name))='salários' ORDER BY created_at,id LIMIT 1;
 IF cat IS NULL AND (plan->>'salary_delta')::numeric>0 THEN RAISE EXCEPTION 'salary_category_missing'; END IF;
 INSERT INTO production_closing_sources(closing_id,source_type,source_id,source_date,employee_name,employee_user_id,process_id,process_name_snapshot,quantity,total_value)
 SELECT c.id,z.* FROM jsonb_to_recordset(src) z(source_type text,source_id uuid,source_date date,employee_name text,employee_user_id uuid,process_id uuid,process_name_snapshot text,quantity numeric,total_value numeric)
 ON CONFLICT(source_type,source_id) DO NOTHING;
 GET DIAGNOSTICS inserted=ROW_COUNT;
 IF inserted<>n THEN RAISE EXCEPTION 'salary_complement_preview_changed'; END IF;
 -- Items are the existing derived consolidation; exact old and new sources remain intact.
 DELETE FROM production_closing_items WHERE closing_id=c.id;
 INSERT INTO production_closing_items(closing_id,employee_name,employee_user_id,process_id,process_name_snapshot,total_quantity,total_value)
 SELECT c.id,min(employee_name),min(employee_user_id::text)::uuid,process_id,min(process_name_snapshot),sum(quantity),sum(total_value)
 FROM production_closing_sources WHERE closing_id=c.id GROUP BY lower(btrim(employee_name)),process_id,lower(btrim(process_name_snapshot));
 UPDATE production_closings SET salary_only=false,salary_complemented=true,total_value=(SELECT coalesce(sum(s.total_value),0) FROM production_closing_sources s WHERE s.closing_id=c.id) WHERE id=c.id;
 IF NOT coalesce((validate_production_closing_integrity(c.id)->>'valid')::boolean,false) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 FOR row_data IN SELECT z FROM jsonb_array_elements(amounts) z LOOP
  IF (row_data->>'amount')::numeric>0 THEN
   INSERT INTO financial_entries(type,description,value,value_paid,due_date,category_id,contact_id,notes,issue_date,competence_date,lifecycle_status)
   VALUES('pagar',format('Complemento de produção — %s — %s a %s',row_data->>'name',a.competence_start,c.end_date),(row_data->>'amount')::numeric,0,p_due_date,cat,(row_data->>'contact_id')::uuid,format('Complemento %s do fechamento %s. Não repete remuneração fixa nem baixas anteriores.',p_request_id,c.id),(now() AT TIME ZONE 'America/Sao_Paulo')::date,c.end_date,'active') RETURNING id INTO eid;
   INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id,salary_attribution_kind,salary_attributed_value)
   VALUES(c.id,row_data->>'name',eid,'balance',(row_data->>'amount')::numeric);
   created:=created||jsonb_build_array(jsonb_build_object('financial_entry_id',eid,'contact_id',row_data->>'contact_id','amount',row_data->'amount'));
  END IF;
 END LOOP;
 event:=jsonb_build_object('request_id',p_request_id,'confirmed_at',now(),'confirmed_by',auth.uid(),'plan',plan,'financial_entries',created);
 UPDATE production_salary_assessments SET complements=complements||jsonb_build_array(event) WHERE closing_id=c.id;
 result_status:=refresh_production_closing_financial_status(c.id);
 RETURN jsonb_build_object('confirmed',true,'already_confirmed',false,'event',event,'status',result_status);
END; $f$;
REVOKE ALL ON FUNCTION public.complement_salary_only_closing(uuid,date,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.complement_salary_only_closing(uuid,date,uuid,jsonb) TO authenticated;
