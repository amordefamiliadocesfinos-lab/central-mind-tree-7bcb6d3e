-- FIN-OP03 E03: dated bank observations, separate from the monetary ledger.
CREATE TABLE public.fin_credit_card_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  observed_on date NOT NULL CHECK (isfinite(observed_on)),
  source text NOT NULL CHECK (length(btrim(source)) BETWEEN 1 AND 500),
  total_limit numeric CHECK (total_limit >= 0 AND total_limit <= 999999999999.99 AND total_limit = round(total_limit,2)),
  available_limit numeric CHECK (abs(available_limit) <= 999999999999.99 AND available_limit = round(available_limit,2)),
  observed_invoice_amount numeric CHECK (observed_invoice_amount >= 0 AND observed_invoice_amount <= 999999999999.99 AND observed_invoice_amount = round(observed_invoice_amount,2)),
  invoice_state text NOT NULL DEFAULT 'unknown' CHECK (invoice_state IN ('unknown','open','closed')),
  closing_date date CHECK (closing_date IS NULL OR isfinite(closing_date)),
  due_date date CHECK (due_date IS NULL OR isfinite(due_date)),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid NOT NULL,
  CHECK (closing_date IS NULL OR due_date IS NULL OR closing_date <= due_date),
  CHECK (total_limit IS NOT NULL OR available_limit IS NOT NULL OR observed_invoice_amount IS NOT NULL OR closing_date IS NOT NULL OR due_date IS NOT NULL)
);
CREATE INDEX fin_credit_card_observations_latest ON public.fin_credit_card_observations(account_id, observed_on DESC, recorded_at DESC, id DESC);
ALTER TABLE public.fin_credit_card_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_credit_card_observations FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE FUNCTION public.record_fin_credit_card_observation(
 p_account_id uuid, p_observed_on date, p_source text,
 p_total_limit numeric DEFAULT NULL, p_available_limit numeric DEFAULT NULL,
 p_observed_invoice_amount numeric DEFAULT NULL, p_invoice_state text DEFAULT 'unknown',
 p_closing_date date DEFAULT NULL, p_due_date date DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_id uuid;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
   RAISE EXCEPTION 'credit_card_admin_required' USING ERRCODE='42501';
 END IF;
 IF p_observed_on IS NULL OR NOT isfinite(p_observed_on) OR p_observed_on > (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
   RAISE EXCEPTION 'Informe a data real da observação, sem data futura.' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public.financial_accounts WHERE id=p_account_id AND type='cartao' AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Cartão ativo não localizado.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.fin_credit_card_observations(account_id,observed_on,source,total_limit,available_limit,observed_invoice_amount,invoice_state,closing_date,due_date,recorded_by)
 VALUES(p_account_id,p_observed_on,btrim(p_source),p_total_limit,p_available_limit,p_observed_invoice_amount,p_invoice_state,p_closing_date,p_due_date,auth.uid())
 RETURNING id INTO v_id;
 RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.record_fin_credit_card_observation(uuid,date,text,numeric,numeric,numeric,text,date,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_fin_credit_card_observation(uuid,date,text,numeric,numeric,numeric,text,date,date) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.list_fin_credit_card_management()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
   RAISE EXCEPTION 'credit_card_admin_required' USING ERRCODE='42501';
 END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(card) ORDER BY card.name,card.id),'[]'::jsonb) INTO v_result
 FROM (
   SELECT a.id,a.name,
     (SELECT jsonb_build_object(
       'id',o.id,'observed_on',o.observed_on,'source',o.source,'total_limit',o.total_limit::text,
       'available_limit',o.available_limit::text,'observed_invoice_amount',o.observed_invoice_amount::text,
       'invoice_state',o.invoice_state,'closing_date',o.closing_date,'due_date',o.due_date,'recorded_at',o.recorded_at
     ) FROM public.fin_credit_card_observations o WHERE o.account_id=a.id
     ORDER BY o.observed_on DESC,o.recorded_at DESC,o.id DESC LIMIT 1) AS observation,
     COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.due_date)
     FROM (SELECT e.due_date,count(*) AS entries,sum(e.value)::text AS principal,
       sum(coalesce(e.value_paid,0))::text AS paid,
       sum(coalesce(e.value_supplier_credit,0))::text AS credit,
       sum(e.value-coalesce(e.value_paid,0)-coalesce(e.value_supplier_credit,0))::text AS remaining
       FROM public.financial_entries e
       WHERE e.account_id=a.id AND e.type='pagar' AND e.lifecycle_status='active'
       GROUP BY e.due_date
       HAVING sum(e.value-coalesce(e.value_paid,0)-coalesce(e.value_supplier_credit,0))<>0
       OR e.due_date >= ((now() AT TIME ZONE 'America/Sao_Paulo')::date - 90)
     ) c),'[]'::jsonb) AS cycles
   FROM public.financial_accounts a WHERE a.type='cartao' AND a.is_active
 ) card;
 RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.list_fin_credit_card_management() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_fin_credit_card_management() TO authenticated;
