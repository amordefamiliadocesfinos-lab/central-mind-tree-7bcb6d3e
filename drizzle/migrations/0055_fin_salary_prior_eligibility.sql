-- E02.7A: one eligibility rule for preview and actual confirmation.
-- Existing attributed or linked payments are evidence, not new salary credit.
CREATE FUNCTION public.salary_closing_prior_eligibility(p_entry uuid,p_start date,p_end date)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE e financial_entries%ROWTYPE;
BEGIN
 SELECT * INTO e FROM financial_entries WHERE id=p_entry;
 IF NOT FOUND OR e.type<>'pagar' OR e.lifecycle_status<>'active' OR e.value<=0 OR e.value<>round(e.value,2) OR coalesce(e.value_supplier_credit,0)<>0 OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.id=e.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') THEN RETURN 'salary_prior_entry_invalid'; END IF;
 IF EXISTS(SELECT 1 FROM production_closing_financial_entries l WHERE l.financial_entry_id=e.id) THEN RETURN 'salary_prior_already_linked'; END IF;
 IF EXISTS(SELECT 1 FROM production_salary_card_allocations x WHERE x.source_entry_id=e.id AND x.reversed_at IS NULL) THEN RETURN 'salary_prior_already_allocated'; END IF;
 IF EXISTS(SELECT 1 FROM financial_accounts a WHERE a.id=e.account_id AND a.type='cartao') THEN
  IF coalesce(e.import_transaction_date,e.competence_date) IS NULL OR coalesce(e.import_transaction_date,e.competence_date) NOT BETWEEN p_start AND p_end THEN RETURN 'salary_card_use_date_invalid'; END IF;
 ELSE
  IF e.value_paid IS DISTINCT FROM e.value OR NOT EXISTS(SELECT 1 FROM financial_movements fm WHERE fm.entry_id=e.id) OR (SELECT coalesce(sum(fm.value),0) FROM financial_movements fm WHERE fm.entry_id=e.id)<>e.value OR EXISTS(SELECT 1 FROM financial_movements fm LEFT JOIN financial_accounts a ON a.id=fm.account_id WHERE fm.entry_id=e.id AND (coalesce(a.type,'') NOT IN ('banco','caixa') OR fm.movement_date IS NULL OR fm.movement_date NOT BETWEEN p_start AND p_end OR fm.value<=0)) THEN RETURN 'salary_cash_payment_unproven'; END IF;
 END IF;
 RETURN 'eligible';
END; $f$;
REVOKE ALL ON FUNCTION public.salary_closing_prior_eligibility(uuid,date,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE FUNCTION public.list_salary_closing_candidates(p_start date,p_end date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_start IS NULL OR p_end IS NULL OR p_end<p_start OR p_end-p_start>31 THEN RAISE EXCEPTION 'salary_period_invalid'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.due_date NULLS LAST,z.id),'[]'::jsonb) INTO result
 FROM (
 SELECT e.id,e.contact_id,e.description,e.value,e.value_paid,e.competence_date,e.import_transaction_date,e.due_date,e.payment_date,e.account_id,
 public.salary_closing_prior_eligibility(e.id,p_start,p_end) eligibility,
 CASE WHEN a.type='cartao' THEN 'card' ELSE 'cash' END AS source_kind,
 EXISTS(SELECT 1 FROM financial_movements m JOIN financial_accounts ma ON ma.id=m.account_id WHERE m.entry_id=e.id AND ma.type='caixa' AND ma.name ILIKE '%legado%') AS legacy_cash
 FROM financial_entries e JOIN contacts c ON c.id=e.contact_id AND c.is_active
 JOIN financial_categories fc ON fc.id=e.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários'
 LEFT JOIN financial_accounts a ON a.id=e.account_id
 WHERE e.type='pagar' AND e.lifecycle_status='active'
 AND EXISTS(SELECT 1 FROM financial_salary_terms t WHERE t.contact_id=e.contact_id)
 AND (e.competence_date BETWEEN p_start AND p_end OR e.import_transaction_date BETWEEN p_start AND p_end OR e.due_date BETWEEN p_start AND p_end OR e.payment_date BETWEEN p_start AND p_end
 OR EXISTS(SELECT 1 FROM financial_movements m WHERE m.entry_id=e.id AND m.movement_date BETWEEN p_start AND p_end))
 ) z;
 RETURN result;
END; $f$;
REVOKE ALL ON FUNCTION public.list_salary_closing_candidates(date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_salary_closing_candidates(date,date) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.integrated_salary_closing(p_closing_id uuid,p_due_date date,p_first jsonb,p_prior uuid[],p_expected jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE c production_closings%ROWTYPE; m date; cs date; ss date; ce date; cat uuid; r record; e financial_entries%ROWTYPE;
 rows jsonb:='[]'; prior jsonb; plan jsonb; existing jsonb; first_amount numeric; gross numeric; used numeric; kind text; entry_id uuid; eligibility text; selected_count int:=0; fixed_count int:=0; v_status text;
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
   eligibility:=public.salary_closing_prior_eligibility(e.id,ss,ce);
   IF eligibility<>'eligible' THEN RAISE EXCEPTION '%',eligibility; END IF;
   kind:=CASE WHEN EXISTS(SELECT 1 FROM financial_accounts a WHERE a.id=e.account_id AND a.type='cartao') THEN 'card' ELSE 'cash' END;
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
