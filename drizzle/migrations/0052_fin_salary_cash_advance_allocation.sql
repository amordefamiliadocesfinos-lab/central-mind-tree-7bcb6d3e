-- E02.5: reuse the existing allocation ledger and RPC contracts for bank/cash advances.
-- Existing rows are card by definition (0051); no historical entries or movements changed.
ALTER TABLE public.production_salary_card_allocations
 ADD COLUMN source_kind text NOT NULL DEFAULT 'card' CHECK(source_kind IN ('card','bank','cash','mixed'));
--> statement-breakpoint
-- Read actual recorded settlement, never infer cash from the payable's account or due date.
-- Initially accept fully settled entries whose positive bank/cash movements share one date.
CREATE FUNCTION public.salary_allocation_source_evidence(p_id uuid)
RETURNS TABLE(source_kind text,actual_date date,budget numeric,legacy_cash boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
 SELECT CASE WHEN a.type='cartao' THEN 'card' WHEN m.bank_count=m.n THEN 'bank' WHEN m.cash_count=m.n THEN 'cash' ELSE 'mixed' END,
 CASE WHEN a.type='cartao' THEN coalesce(e.import_transaction_date,e.competence_date) ELSE m.first_day END,
 e.value,coalesce(m.legacy,false)
 FROM financial_entries e LEFT JOIN financial_accounts a ON a.id=e.account_id
 CROSS JOIN LATERAL (
 SELECT count(*) n,count(*) FILTER(WHERE ma.type='banco') bank_count,count(*) FILTER(WHERE ma.type='caixa') cash_count,
 sum(fm.value) total,min(fm.movement_date) AS first_day,max(fm.movement_date) last_day,
 count(*) FILTER(WHERE fm.value>0 AND fm.movement_date IS NOT NULL) positives,
 bool_or(ma.type='caixa' AND ma.name ILIKE '%legado%') legacy
 FROM financial_movements fm LEFT JOIN financial_accounts ma ON ma.id=fm.account_id WHERE fm.entry_id=e.id
 ) m
 WHERE e.id=p_id AND e.type='pagar' AND e.lifecycle_status='active' AND e.value>0 AND e.value=round(e.value,2)
 AND coalesce(e.value_supplier_credit,0)=0
 AND ((a.type='cartao' AND coalesce(e.import_transaction_date,e.competence_date)<=(now() AT TIME ZONE 'America/Sao_Paulo')::date)
 OR (a.type IS DISTINCT FROM 'cartao' AND e.value_paid=e.value AND m.n>0 AND m.total=e.value AND m.positives=m.n
 AND m.bank_count+m.cash_count=m.n AND m.first_day=m.last_day AND m.first_day<=(now() AT TIME ZONE 'America/Sao_Paulo')::date));
$f$;
REVOKE ALL ON FUNCTION public.salary_allocation_source_evidence(uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
-- Do not allow the recorded payment supporting an active attribution to disappear or change.
-- Reversal of the allocation is available before correcting its underlying payment.
CREATE FUNCTION public.guard_salary_advance_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE ids uuid[];
BEGIN
 ids:=CASE TG_OP WHEN 'INSERT' THEN ARRAY[NEW.entry_id] WHEN 'DELETE' THEN ARRAY[OLD.entry_id] ELSE ARRAY[OLD.entry_id,NEW.entry_id] END;
 PERFORM 1 FROM financial_entries WHERE id=ANY(ids) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM production_salary_card_allocations x WHERE x.source_entry_id=ANY(ids) AND x.source_kind<>'card' AND x.reversed_at IS NULL) THEN
 RAISE EXCEPTION 'salary_advance_movement_allocated: desvincule a atribuição antes de corrigir a baixa';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END; $f$;
CREATE TRIGGER trg_guard_salary_advance_movement BEFORE INSERT OR UPDATE OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.guard_salary_advance_movement();
REVOKE ALL ON FUNCTION public.guard_salary_advance_movement() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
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
   OR (EXISTS(SELECT 1 FROM production_salary_card_allocations x WHERE x.source_entry_id=OLD.id AND x.reversed_at IS NULL AND x.source_kind<>'card') AND (NEW.value_paid IS DISTINCT FROM OLD.value_paid OR NEW.payment_date IS DISTINCT FROM OLD.payment_date))
   OR (source_allocated>0 AND (NEW.value IS DISTINCT FROM OLD.value OR NEW.import_transaction_date IS DISTINCT FROM OLD.import_transaction_date OR NEW.competence_date IS DISTINCT FROM OLD.competence_date))
   OR (NEW.value IS DISTINCT FROM OLD.value AND (base IS NULL OR k IN ('cash','card') OR NEW.value IS DISTINCT FROM base-allocated))
 ) THEN RAISE EXCEPTION 'salary_attribution_principal_or_identity_locked'; END IF;
 RETURN NEW;
END; $f$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.list_salary_card_allocations(p_target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE t financial_entries%ROWTYPE; l production_closing_financial_entries%ROWTYPE; result jsonb; hist jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 SELECT * INTO l FROM production_closing_financial_entries WHERE financial_entry_id=p_target;
 IF NOT FOUND OR coalesce(l.salary_attribution_kind,'balance')<>'balance' THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 SELECT * INTO t FROM financial_entries WHERE id=p_target;
 IF NOT FOUND OR t.contact_id IS NULL OR t.type<>'pagar' OR t.lifecycle_status<>'active' OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.id=t.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.use_date DESC,z.id),'[]'::jsonb) INTO result FROM (
 SELECT e.id,e.description,e.value,e.value_paid,e.due_date,ev.actual_date use_date,ev.source_kind,ev.legacy_cash,ev.budget-coalesce((SELECT sum(x.amount) FROM production_salary_card_allocations x WHERE x.source_entry_id=e.id AND x.reversed_at IS NULL),0) available
 FROM financial_entries e CROSS JOIN LATERAL salary_allocation_source_evidence(e.id) ev JOIN financial_categories fc ON fc.id=e.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários'
 WHERE e.contact_id=t.contact_id AND e.id<>t.id AND e.type='pagar' AND e.lifecycle_status='active' AND coalesce(e.value_supplier_credit,0)=0
 AND NOT EXISTS(SELECT 1 FROM production_closing_financial_entries fl WHERE fl.financial_entry_id=e.id)
 ) z WHERE z.available>0;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'source_entry_id',x.source_entry_id,'description',e.description,'amount',x.amount,'use_date',x.source_use_date,'reason',x.reason,'reversed_at',x.reversed_at,'reversal_reason',x.reversal_reason,'source_status',e.lifecycle_status,'source_kind',x.source_kind) ORDER BY x.created_at,x.id),'[]'::jsonb)
 INTO hist FROM production_salary_card_allocations x JOIN financial_entries e ON e.id=x.source_entry_id WHERE x.target_entry_id=t.id;
 RETURN jsonb_build_object('target_id',t.id,'gross',t.value+coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL),0),'principal',t.value,'paid',t.value_paid,'remaining',greatest(0,t.value-t.value_paid-coalesce(t.value_supplier_credit,0)),'card_attributed',coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL AND source_kind='card'),0),'advance_attributed',coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL AND source_kind<>'card'),0),'candidates',result,'history',hist);
END; $f$;
REVOKE ALL ON FUNCTION public.list_salary_card_allocations(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_salary_card_allocations(uuid) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.apply_salary_card_allocation(p_id uuid,p_target uuid,p_source uuid,p_amount numeric,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE t financial_entries%ROWTYPE; s financial_entries%ROWTYPE; l production_closing_financial_entries%ROWTYPE; c production_closings%ROWTYPE; old production_salary_card_allocations%ROWTYPE; used numeric; gross numeric; actual date; new_value numeric; evidence record;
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
 IF t.id IS NULL OR s.id IS NULL OR t.type<>'pagar' OR s.type<>'pagar' OR t.lifecycle_status<>'active' OR s.lifecycle_status<>'active' OR t.contact_id IS NULL OR s.contact_id IS DISTINCT FROM t.contact_id OR t.value<>round(t.value,2) OR s.value<>round(s.value,2) OR t.value_paid<>round(t.value_paid,2) OR coalesce(t.value_supplier_credit,0)<>0 OR coalesce(s.value_supplier_credit,0)<>0 OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.id=t.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.id=s.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') OR EXISTS(SELECT 1 FROM production_closing_financial_entries WHERE financial_entry_id=s.id) THEN RAISE EXCEPTION 'salary_allocation_entries_invalid'; END IF;
 SELECT * INTO evidence FROM salary_allocation_source_evidence(s.id);
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_source_payment_unproven'; END IF;
 actual:=evidence.actual_date;
 -- Outside competence is allowed only by explicit selection and reason; keep actual date.
 SELECT coalesce(sum(amount),0) INTO used FROM production_salary_card_allocations WHERE source_entry_id=s.id AND reversed_at IS NULL;
 IF p_amount>evidence.budget-used OR p_amount>t.value-t.value_paid THEN RAISE EXCEPTION 'salary_allocation_exceeds_balance'; END IF;
 IF (SELECT coalesce(sum(value),0) FROM financial_movements WHERE entry_id=t.id) IS DISTINCT FROM t.value_paid THEN RAISE EXCEPTION 'salary_target_payment_mismatch'; END IF;
 SELECT t.value+coalesce(sum(amount) FILTER(WHERE reversed_at IS NULL),0) INTO gross FROM production_salary_card_allocations WHERE target_entry_id=t.id;
 IF EXISTS(SELECT 1 FROM production_salary_card_allocations WHERE target_entry_id=t.id AND target_gross IS DISTINCT FROM gross) OR (l.salary_attribution_kind='balance' AND l.salary_attributed_value IS DISTINCT FROM gross) THEN RAISE EXCEPTION 'salary_target_principal_mismatch'; END IF;
 new_value:=t.value-p_amount;
 INSERT INTO production_salary_card_allocations(id,target_entry_id,source_entry_id,amount,target_gross,source_use_date,reason,created_by,source_kind)
 VALUES(p_id,t.id,s.id,p_amount,gross,actual,btrim(p_reason),auth.uid(),evidence.source_kind);
 UPDATE financial_entries SET value=new_value,payment_date=CASE WHEN new_value=value_paid AND value_paid>0 THEN (SELECT max(movement_date) FROM financial_movements WHERE entry_id=t.id) ELSE NULL END WHERE id=t.id;
 RETURN jsonb_build_object('id',p_id,'gross',gross,'attributed',p_amount,'remaining',new_value-t.value_paid,'status',refresh_production_closing_financial_status(c.id));
END; $f$;
REVOKE ALL ON FUNCTION public.apply_salary_card_allocation(uuid,uuid,uuid,numeric,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_salary_card_allocation(uuid,uuid,uuid,numeric,text) TO authenticated;
--> statement-breakpoint
