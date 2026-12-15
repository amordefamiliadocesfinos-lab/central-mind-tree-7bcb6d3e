-- E02A: post-closing card attribution. One existing expense may cover several salaries.
-- No new financial entries, cash movement, invoice settlement or supplier credit.
CREATE TABLE public.production_salary_card_allocations (
 id uuid PRIMARY KEY,
 target_entry_id uuid NOT NULL REFERENCES public.financial_entries(id) ON DELETE RESTRICT,
 source_entry_id uuid NOT NULL REFERENCES public.financial_entries(id) ON DELETE RESTRICT,
 amount numeric NOT NULL CHECK(amount>0 AND amount=round(amount,2)),
 target_gross numeric NOT NULL CHECK(target_gross>0),
 source_use_date date NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason))>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid NOT NULL,
 reversed_at timestamptz,
 reversed_by uuid,
 reversal_reason text,
 CHECK(target_entry_id<>source_entry_id),
 CHECK((reversed_at IS NULL AND reversed_by IS NULL AND reversal_reason IS NULL) OR (reversed_at IS NOT NULL AND reversed_by IS NOT NULL AND length(btrim(reversal_reason))>0))
);
CREATE INDEX ON public.production_salary_card_allocations(target_entry_id) WHERE reversed_at IS NULL;
CREATE INDEX ON public.production_salary_card_allocations(source_entry_id) WHERE reversed_at IS NULL;
ALTER TABLE public.production_salary_card_allocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.production_salary_card_allocations FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
-- Existing salary link remains the authority for the target; protect original source and reconstructed principal.
CREATE OR REPLACE FUNCTION public.guard_salary_attributed_entry() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE k text; base numeric; allocated numeric; source_allocated numeric;
BEGIN
 SELECT salary_attribution_kind,salary_attributed_value INTO k,base FROM production_closing_financial_entries WHERE financial_entry_id=OLD.id;
 SELECT coalesce(sum(amount) FILTER(WHERE reversed_at IS NULL),0),max(target_gross) INTO allocated,base
 FROM production_salary_card_allocations WHERE target_entry_id=OLD.id HAVING count(*)>0;
 IF NOT FOUND THEN
  SELECT salary_attribution_kind,salary_attributed_value INTO k,base FROM production_closing_financial_entries WHERE financial_entry_id=OLD.id;
  allocated:=0;
 END IF;
 SELECT coalesce(sum(amount),0) INTO source_allocated FROM production_salary_card_allocations WHERE source_entry_id=OLD.id AND reversed_at IS NULL;
 IF (k IS NOT NULL OR base IS NOT NULL OR source_allocated>0) AND (
   NEW.contact_id IS DISTINCT FROM OLD.contact_id OR NEW.category_id IS DISTINCT FROM OLD.category_id OR NEW.type IS DISTINCT FROM OLD.type
   OR ((k IN ('cash','card') OR source_allocated>0) AND NEW.account_id IS DISTINCT FROM OLD.account_id)
   OR (source_allocated>0 AND (NEW.value IS DISTINCT FROM OLD.value OR NEW.import_transaction_date IS DISTINCT FROM OLD.import_transaction_date OR NEW.competence_date IS DISTINCT FROM OLD.competence_date))
   OR (NEW.value IS DISTINCT FROM OLD.value AND (base IS NULL OR k IN ('cash','card') OR NEW.value IS DISTINCT FROM base-allocated))
 ) THEN RAISE EXCEPTION 'salary_attribution_principal_or_identity_locked'; END IF;
 RETURN NEW;
END; $f$;
--> statement-breakpoint
-- Full-at-confirmation (0049) and partial-after-confirmation share the same source budget.
CREATE FUNCTION public.guard_salary_card_source_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
 IF EXISTS(SELECT 1 FROM production_salary_card_allocations a WHERE a.source_entry_id=NEW.financial_entry_id AND a.reversed_at IS NULL) THEN
  RAISE EXCEPTION 'salary_card_already_allocated';
 END IF;
 RETURN NEW;
END; $f$;
CREATE TRIGGER trg_guard_salary_card_source_link BEFORE INSERT OR UPDATE OF financial_entry_id ON public.production_closing_financial_entries FOR EACH ROW EXECUTE FUNCTION public.guard_salary_card_source_link();
REVOKE ALL ON FUNCTION public.guard_salary_card_source_link() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.refresh_production_closing_financial_status(p_closing_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE n integer; a integer; c integer; total numeric; paid numeric; st text; integrated boolean; alloc numeric; bad boolean;
BEGIN
 SELECT EXISTS(SELECT 1 FROM production_salary_assessments WHERE closing_id=p_closing_id) INTO integrated;
 SELECT coalesce(sum(x.amount),0),coalesce(bool_or(src.lifecycle_status<>'active' OR dst.lifecycle_status<>'active'),false)
 INTO alloc,bad FROM production_salary_card_allocations x JOIN production_closing_financial_entries l ON l.financial_entry_id=x.target_entry_id
 JOIN financial_entries src ON src.id=x.source_entry_id JOIN financial_entries dst ON dst.id=x.target_entry_id
 WHERE l.closing_id=p_closing_id AND x.reversed_at IS NULL;
 SELECT count(*),count(*) FILTER(WHERE e.lifecycle_status='active'),count(*) FILTER(WHERE e.lifecycle_status='cancelled'),
 coalesce(sum(e.value) FILTER(WHERE e.lifecycle_status='active'),0),
 coalesce(sum(CASE WHEN l.salary_attribution_kind='card' THEN l.salary_attributed_value ELSE e.value_paid END) FILTER(WHERE e.lifecycle_status='active'),0)
 INTO n,a,c,total,paid FROM production_closing_financial_entries l JOIN financial_entries e ON e.id=l.financial_entry_id WHERE l.closing_id=p_closing_id;
 total:=total+alloc;paid:=paid+alloc;
 IF n=0 THEN IF NOT integrated THEN RETURN NULL; END IF; st:='fechado_sem_valor';
 ELSIF bad OR (integrated AND (c>0 OR EXISTS(
 SELECT 1 FROM production_closing_financial_entries l JOIN financial_entries e ON e.id=l.financial_entry_id WHERE l.closing_id=p_closing_id AND
 (e.value+coalesce((SELECT sum(x.amount) FROM production_salary_card_allocations x WHERE x.target_entry_id=e.id AND x.reversed_at IS NULL),0) IS DISTINCT FROM l.salary_attributed_value OR (l.salary_attribution_kind='cash' AND e.value_paid IS DISTINCT FROM e.value))
 ))) OR (a=0 AND c>0) THEN st:='revisao_financeira';
 ELSIF paid>=total AND (total>0 OR alloc>0) THEN st:='pago'; ELSIF paid<=0 THEN st:='a_pagar'; ELSE st:='parcialmente_pago'; END IF;
 UPDATE production_closings SET status=st,closed_at=CASE WHEN st IN ('pago','fechado_sem_valor') THEN coalesce(closed_at,now()) ELSE NULL END WHERE id=p_closing_id;
 RETURN st;
END; $f$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.trg_refresh_production_closing_from_financial()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE r record;
BEGIN
 FOR r IN SELECT closing_id FROM production_closing_financial_entries WHERE financial_entry_id=COALESCE(NEW.id,OLD.id)
 UNION SELECT l.closing_id FROM production_salary_card_allocations x JOIN production_closing_financial_entries l ON l.financial_entry_id=x.target_entry_id WHERE x.source_entry_id=COALESCE(NEW.id,OLD.id) AND x.reversed_at IS NULL
 LOOP PERFORM refresh_production_closing_financial_status(r.closing_id); END LOOP;
 RETURN COALESCE(NEW,OLD);
END; $f$;
--> statement-breakpoint
CREATE FUNCTION public.list_salary_card_allocations(p_target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE t financial_entries%ROWTYPE; l production_closing_financial_entries%ROWTYPE; result jsonb; hist jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 SELECT * INTO l FROM production_closing_financial_entries WHERE financial_entry_id=p_target;
 IF NOT FOUND OR coalesce(l.salary_attribution_kind,'balance')<>'balance' THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 SELECT * INTO t FROM financial_entries WHERE id=p_target;
 IF NOT FOUND OR t.contact_id IS NULL OR t.type<>'pagar' OR t.lifecycle_status<>'active' OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.id=t.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.use_date DESC,z.id),'[]'::jsonb) INTO result FROM (
 SELECT e.id,e.description,e.value,e.value_paid,e.due_date,coalesce(e.import_transaction_date,e.competence_date) use_date,e.value-coalesce((SELECT sum(x.amount) FROM production_salary_card_allocations x WHERE x.source_entry_id=e.id AND x.reversed_at IS NULL),0) available
 FROM financial_entries e JOIN financial_accounts a ON a.id=e.account_id AND a.type='cartao' JOIN financial_categories fc ON fc.id=e.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários'
 WHERE e.contact_id=t.contact_id AND e.id<>t.id AND e.type='pagar' AND e.lifecycle_status='active' AND coalesce(e.value_supplier_credit,0)=0 AND coalesce(e.import_transaction_date,e.competence_date)<=(now() AT TIME ZONE 'America/Sao_Paulo')::date
 AND NOT EXISTS(SELECT 1 FROM production_closing_financial_entries fl WHERE fl.financial_entry_id=e.id)
 ) z WHERE z.available>0;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'source_entry_id',x.source_entry_id,'description',e.description,'amount',x.amount,'use_date',x.source_use_date,'reason',x.reason,'reversed_at',x.reversed_at,'reversal_reason',x.reversal_reason,'source_status',e.lifecycle_status) ORDER BY x.created_at,x.id),'[]'::jsonb)
 INTO hist FROM production_salary_card_allocations x JOIN financial_entries e ON e.id=x.source_entry_id WHERE x.target_entry_id=t.id;
 RETURN jsonb_build_object('target_id',t.id,'gross',t.value+coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL),0),'principal',t.value,'paid',t.value_paid,'remaining',greatest(0,t.value-t.value_paid-coalesce(t.value_supplier_credit,0)),'candidates',result,'history',hist);
END; $f$;
REVOKE ALL ON FUNCTION public.list_salary_card_allocations(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_salary_card_allocations(uuid) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.apply_salary_card_allocation(p_id uuid,p_target uuid,p_source uuid,p_amount numeric,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE t financial_entries%ROWTYPE; s financial_entries%ROWTYPE; l production_closing_financial_entries%ROWTYPE; c production_closings%ROWTYPE; old production_salary_card_allocations%ROWTYPE; used numeric; gross numeric; actual date; new_value numeric;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_target IS NULL OR p_source IS NULL OR p_target=p_source OR p_amount IS NULL OR p_amount<=0 OR p_amount<>round(p_amount,2) OR p_amount>999999999999.99 OR nullif(btrim(p_reason),'') IS NULL THEN RAISE EXCEPTION 'salary_allocation_invalid'; END IF;
 SELECT * INTO l FROM production_closing_financial_entries WHERE financial_entry_id=p_target;
 IF NOT FOUND OR coalesce(l.salary_attribution_kind,'balance')<>'balance' THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 SELECT * INTO c FROM production_closings WHERE id=l.closing_id FOR UPDATE;
 PERFORM 1 FROM financial_entries WHERE id IN(p_target,p_source) ORDER BY id FOR UPDATE;
 SELECT * INTO old FROM production_salary_card_allocations WHERE id=p_id;
 IF FOUND THEN
  IF old.target_entry_id<>p_target OR old.source_entry_id<>p_source OR old.amount<>p_amount OR old.reason<>btrim(p_reason) THEN RAISE EXCEPTION 'salary_allocation_id_conflict'; END IF;
  RETURN jsonb_build_object('id',old.id,'already_applied',true,'reversed',old.reversed_at IS NOT NULL);
 END IF;
 SELECT * INTO t FROM financial_entries WHERE id=p_target;
 SELECT * INTO s FROM financial_entries WHERE id=p_source;
 IF t.id IS NULL OR s.id IS NULL OR t.type<>'pagar' OR s.type<>'pagar' OR t.lifecycle_status<>'active' OR s.lifecycle_status<>'active' OR t.contact_id IS NULL OR s.contact_id IS DISTINCT FROM t.contact_id OR t.value<>round(t.value,2) OR s.value<>round(s.value,2) OR t.value_paid<>round(t.value_paid,2) OR coalesce(t.value_supplier_credit,0)<>0 OR coalesce(s.value_supplier_credit,0)<>0 OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.id=t.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.id=s.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') OR EXISTS(SELECT 1 FROM production_closing_financial_entries WHERE financial_entry_id=s.id) OR NOT EXISTS(SELECT 1 FROM financial_accounts WHERE id=s.account_id AND type='cartao') THEN RAISE EXCEPTION 'salary_allocation_entries_invalid'; END IF;
 actual:=coalesce(s.import_transaction_date,s.competence_date);
 IF actual IS NULL OR actual>(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'salary_card_date_invalid'; END IF;
 -- Outside competence is allowed only by explicit selection and reason; keep actual date.
 SELECT coalesce(sum(amount),0) INTO used FROM production_salary_card_allocations WHERE source_entry_id=s.id AND reversed_at IS NULL;
 IF p_amount>s.value-used OR p_amount>t.value-t.value_paid THEN RAISE EXCEPTION 'salary_allocation_exceeds_balance'; END IF;
 IF (SELECT coalesce(sum(value),0) FROM financial_movements WHERE entry_id=t.id) IS DISTINCT FROM t.value_paid THEN RAISE EXCEPTION 'salary_target_payment_mismatch'; END IF;
 SELECT t.value+coalesce(sum(amount) FILTER(WHERE reversed_at IS NULL),0) INTO gross FROM production_salary_card_allocations WHERE target_entry_id=t.id;
 IF EXISTS(SELECT 1 FROM production_salary_card_allocations WHERE target_entry_id=t.id AND target_gross IS DISTINCT FROM gross) OR (l.salary_attribution_kind='balance' AND l.salary_attributed_value IS DISTINCT FROM gross) THEN RAISE EXCEPTION 'salary_target_principal_mismatch'; END IF;
 new_value:=t.value-p_amount;
 INSERT INTO production_salary_card_allocations(id,target_entry_id,source_entry_id,amount,target_gross,source_use_date,reason,created_by)
 VALUES(p_id,t.id,s.id,p_amount,gross,actual,btrim(p_reason),auth.uid());
 UPDATE financial_entries SET value=new_value,payment_date=CASE WHEN new_value=value_paid AND value_paid>0 THEN (SELECT max(movement_date) FROM financial_movements WHERE entry_id=t.id) ELSE NULL END WHERE id=t.id;
 RETURN jsonb_build_object('id',p_id,'gross',gross,'attributed',p_amount,'remaining',new_value-t.value_paid,'status',refresh_production_closing_financial_status(c.id));
END; $f$;
REVOKE ALL ON FUNCTION public.apply_salary_card_allocation(uuid,uuid,uuid,numeric,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_salary_card_allocation(uuid,uuid,uuid,numeric,text) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.reverse_salary_card_allocation(p_id uuid,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE x production_salary_card_allocations%ROWTYPE; t financial_entries%ROWTYPE; l production_closing_financial_entries%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF nullif(btrim(p_reason),'') IS NULL THEN RAISE EXCEPTION 'salary_reversal_reason_required'; END IF;
 SELECT * INTO x FROM production_salary_card_allocations WHERE id=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_allocation_missing'; END IF;
 SELECT * INTO l FROM production_closing_financial_entries WHERE financial_entry_id=x.target_entry_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 PERFORM 1 FROM production_closings WHERE id=l.closing_id FOR UPDATE;
 PERFORM 1 FROM financial_entries WHERE id IN(x.target_entry_id,x.source_entry_id) ORDER BY id FOR UPDATE;
 SELECT * INTO x FROM production_salary_card_allocations WHERE id=p_id FOR UPDATE;
 IF x.reversed_at IS NOT NULL THEN RETURN jsonb_build_object('id',x.id,'already_reversed',true); END IF;
 SELECT * INTO t FROM financial_entries WHERE id=x.target_entry_id;
 IF t.lifecycle_status<>'active' OR coalesce(t.value_supplier_credit,0)<>0 OR t.value+coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL),0) IS DISTINCT FROM x.target_gross THEN RAISE EXCEPTION 'salary_target_principal_mismatch'; END IF;
 UPDATE production_salary_card_allocations SET reversed_at=now(),reversed_by=auth.uid(),reversal_reason=btrim(p_reason) WHERE id=x.id;
 UPDATE financial_entries SET value=value+x.amount,payment_date=NULL WHERE id=t.id;
 RETURN jsonb_build_object('id',x.id,'remaining',t.value+x.amount-t.value_paid,'status',refresh_production_closing_financial_status(l.closing_id));
END; $f$;
REVOKE ALL ON FUNCTION public.reverse_salary_card_allocation(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_salary_card_allocation(uuid,text) TO authenticated;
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
 IF NOT coalesce((validate_production_closing_integrity(c.id)->>'valid')::boolean,false) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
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
 plan:=jsonb_build_object('closing_id',c.id,'competence_start',cs,'competence_end',ce,'due_date',p_due_date,'rows',rows,'gross',(SELECT coalesce(sum((z->>'gross')::numeric),0) FROM jsonb_array_elements(rows) z),'attributed',(SELECT coalesce(sum((z->>'attributed')::numeric),0) FROM jsonb_array_elements(rows) z),'remaining',(SELECT coalesce(sum((z->>'remaining')::numeric),0) FROM jsonb_array_elements(rows) z));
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
