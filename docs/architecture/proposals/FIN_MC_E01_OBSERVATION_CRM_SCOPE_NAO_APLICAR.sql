-- Candidate only. Exact live definitions and source hash guards.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='recalculate_contact_payment_metrics' AND md5(pg_get_functiondef(p.oid))='b8f082f2986f6ff9a4d861ca1015bf6e') THEN RAISE EXCEPTION 'Legacy definition drift: public.recalculate_contact_payment_metrics'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.recalculate_contact_payment_metrics(p_contact_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_lifetime_value numeric(20,10) := 0;
  v_paid_orders_count integer := 0;
  v_last_payment_date date := NULL;
BEGIN
  IF p_contact_id IS NULL THEN RETURN; END IF;

  WITH paid_entries AS (
    SELECT fe.id, fe.order_id, fe.value, max(fm.movement_date) AS paid_at, sum(fm.value) AS total_paid
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id AND o.contact_id = p_contact_id
    JOIN public.financial_movements fm ON fm.entry_id = fe.id AND fm.context_id=fe.context_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.type = 'receber' AND fe.order_id IS NOT NULL
    GROUP BY fe.id, fe.order_id, fe.value
    HAVING sum(fm.value) >= fe.value
  ), paid_orders AS (
    SELECT order_id, sum(value) AS order_value, max(paid_at) AS paid_at
    FROM paid_entries
    GROUP BY order_id
  )
  SELECT COALESCE(sum(order_value), 0), count(*)::integer, max(paid_at)
  INTO v_lifetime_value, v_paid_orders_count, v_last_payment_date
  FROM paid_orders;

  UPDATE public.contacts
  SET lifetime_value = v_lifetime_value,
      paid_orders_count = v_paid_orders_count,
      last_payment_date = v_last_payment_date,
      client_classification = CASE WHEN v_paid_orders_count >= 5 THEN 'vip' ELSE client_classification END,
      updated_at = now()
  WHERE id = p_contact_id;
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='record_fin_bank_account_observation' AND md5(pg_get_functiondef(p.oid))='ddb523ca08926422357acbc5ad486568') THEN RAISE EXCEPTION 'Legacy definition drift: public.record_fin_bank_account_observation'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.record_fin_bank_account_observation(p_account_id uuid, p_observed_on date, p_source text, p_observed_balance numeric, p_cutoff_kind text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_id uuid; v_today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador'
 OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
 OR nullif(auth.jwt()->>'client_id','') IS NOT NULL THEN
  RAISE EXCEPTION 'bank_position_admin_required' USING ERRCODE='42501';
 END IF;
 IF p_observed_on IS NULL OR NOT isfinite(p_observed_on) OR p_observed_on>v_today
    OR (p_cutoff_kind='end_of_day' AND p_observed_on>=v_today) THEN
  RAISE EXCEPTION 'Informe a data real. Saldo final do dia exige um dia já encerrado.' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account_id AND type='banco' AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Conta bancária ativa não localizada.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.fin_bank_account_observations(account_id,observed_on,source,observed_balance,cutoff_kind,recorded_by)
 VALUES(p_account_id,p_observed_on,btrim(p_source),p_observed_balance,p_cutoff_kind,auth.uid()) RETURNING id INTO v_id;
 RETURN v_id;
END; $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='record_fin_credit_card_observation' AND md5(pg_get_functiondef(p.oid))='6bade615f723bb10a2fb7fc028082416') THEN RAISE EXCEPTION 'Legacy definition drift: public.record_fin_credit_card_observation'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.record_fin_credit_card_observation(p_account_id uuid, p_observed_on date, p_source text, p_total_limit numeric DEFAULT NULL::numeric, p_available_limit numeric DEFAULT NULL::numeric, p_observed_invoice_amount numeric DEFAULT NULL::numeric, p_invoice_state text DEFAULT 'unknown'::text, p_closing_date date DEFAULT NULL::date, p_due_date date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_id uuid;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador'
 OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
 OR nullif(auth.jwt()->>'client_id','') IS NOT NULL THEN
   RAISE EXCEPTION 'credit_card_admin_required' USING ERRCODE='42501';
 END IF;
 IF p_observed_on IS NULL OR NOT isfinite(p_observed_on) OR p_observed_on > (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
   RAISE EXCEPTION 'Informe a data real da observação, sem data futura.' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account_id AND type='cartao' AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Cartão ativo não localizado.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.fin_credit_card_observations(account_id,observed_on,source,total_limit,available_limit,observed_invoice_amount,invoice_state,closing_date,due_date,recorded_by)
 VALUES(p_account_id,p_observed_on,btrim(p_source),p_total_limit,p_available_limit,p_observed_invoice_amount,p_invoice_state,p_closing_date,p_due_date,auth.uid())
 RETURNING id INTO v_id;
 RETURN v_id;
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='sync_contact_on_payment' AND md5(pg_get_functiondef(p.oid))='cb97b4f04f8a5517a4cc3899cabb8ca0') THEN RAISE EXCEPTION 'Legacy definition drift: public.sync_contact_on_payment'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.sync_contact_on_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_entry_id uuid;
  v_old_entry_id uuid;
  v_contact_id uuid;
  v_old_contact_id uuid;
BEGIN
  v_entry_id := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.entry_id END;
  v_old_entry_id := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.entry_id END;

  IF v_entry_id IS NOT NULL THEN
    SELECT o.contact_id INTO v_contact_id
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.id = v_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_contact_id);
  END IF;

  IF v_old_entry_id IS NOT NULL AND v_old_entry_id IS DISTINCT FROM v_entry_id THEN
    SELECT o.contact_id INTO v_old_contact_id
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.id = v_old_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_old_contact_id);
  ELSIF TG_OP = 'DELETE' AND v_old_entry_id IS NOT NULL THEN
    SELECT o.contact_id INTO v_old_contact_id
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.id = v_old_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_old_contact_id);
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
