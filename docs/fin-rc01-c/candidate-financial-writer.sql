-- FIN-RC01-C — candidate only; DO NOT deploy before homologation.
-- Finance-only explicit admission of a new Shopee receivable.
-- No changes to operational writer, bank movements, settlement or historical rows.
-- Manual documentary verification is a required FINANCE approval, not a Shopee push event.
-- SECURITY HOLD: this is a NON-DEPLOYABLE DESIGN CANDIDATE. Approval provenance
-- must be verified against a separate, server-owned immutable approval record.
-- Caller-provided JSON booleans and source strings are NOT proof of authorization.
-- Do not grant EXECUTE to authenticated until independent authorization exists.
CREATE OR REPLACE FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(
  p_order_id uuid,
  p_due_date date,
  p_evidence jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_account public.channel_accounts%ROWTYPE;
  v_platform public.digital_platforms%ROWTYPE;
  v_existing public.financial_entries%ROWTYPE;
  v_id uuid;
  v_gross numeric;
  v_context uuid := '10000000-0000-4000-8000-000000000001'::uuid;
BEGIN
  IF auth.role() <> 'authenticated'
    OR COALESCE(public.current_app_user_role(), '') <> 'Administrador'
    OR auth.uid() IS NULL
  THEN
    RAISE EXCEPTION 'fin_rc01_c_finance_approval_required';
  END IF;

  IF p_order_id IS NULL OR p_due_date IS NULL
    OR p_evidence IS NULL OR jsonb_typeof(p_evidence) <> 'object'
  THEN
    RAISE EXCEPTION 'fin_rc01_c_required_evidence_missing';
  END IF;

  -- An authorized Finance reviewer must attest a verifiable source and due date.
  -- Never treat Shopee pay_time, push status or shipping as bank-credit evidence.
  IF p_evidence->>'source' IS DISTINCT FROM 'shopee_order_detail_verified'
    OR p_evidence->>'commercial_obligation_confirmed' IS DISTINCT FROM 'true'
    OR NULLIF(btrim(p_evidence->>'source_reference'), '') IS NULL
    OR NULLIF(btrim(p_evidence->>'verified_at'), '') IS NULL
    OR p_evidence->>'order_id' IS DISTINCT FROM p_order_id::text
  THEN
    RAISE EXCEPTION 'fin_rc01_c_commercial_evidence_not_approved';
  END IF;

  -- FAIL CLOSED pending an independent server-side approval registry and
  -- reviewer authorization binding to order, due date, amount and source.
  -- Never infer approval from caller-provided p_evidence alone.
  RAISE EXCEPTION 'fin_rc01_c_independent_finance_approval_not_implemented';

  -- One order per transaction; UNIQUE index remains the ultimate concurrency guard.
  PERFORM pg_advisory_xact_lock(hashtextextended('fin_rc01_c:' || p_order_id::text, 0));
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'fin_rc01_c_order_not_found'; END IF;

  IF v_order.channel IS DISTINCT FROM 'shopee'
    OR v_order.sale_origin IS DISTINCT FROM 'shopee_open_platform'
    OR v_order.deleted_at IS NOT NULL
    OR v_order.channel_account_id IS NULL
    OR NULLIF(btrim(v_order.order_number), '') IS NULL
    OR v_order.status IN ('cancelado','cancelled','devolvido','refunded')
    OR v_order.payment_status IS DISTINCT FROM 'pendente'
    OR v_order.created_at < '2026-12-19 00:00:00+00'::timestamptz
  THEN
    RAISE EXCEPTION 'fin_rc01_c_order_not_eligible_or_historical';
  END IF;

  IF p_evidence->>'channel_account_id' IS DISTINCT FROM v_order.channel_account_id::text
    OR p_evidence->>'external_order_id' IS DISTINCT FROM v_order.order_number
  THEN
    RAISE EXCEPTION 'fin_rc01_c_order_evidence_identity_mismatch';
  END IF;

  SELECT * INTO v_account FROM public.channel_accounts
   WHERE id = v_order.channel_account_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'fin_rc01_c_seller_account_inactive'; END IF;
  SELECT * INTO v_platform FROM public.digital_platforms
   WHERE id = v_account.platform_id AND is_active = true
     AND group_type = 'marketplace' AND name ILIKE '%shopee%';
  IF NOT FOUND THEN RAISE EXCEPTION 'fin_rc01_c_marketplace_identity_invalid'; END IF;

  v_gross := v_order.total_value;
  IF v_gross IS NULL OR v_gross <= 0 OR v_gross IS DISTINCT FROM round(v_gross, 2)
  THEN RAISE EXCEPTION 'fin_rc01_c_gross_amount_invalid'; END IF;

  -- Explicit review if ANY receivable exists, including cancelled FIN14.
  SELECT * INTO v_existing FROM public.financial_entries
   WHERE order_id = p_order_id AND type = 'receber' AND parent_entry_id IS NULL
   LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('status',
      CASE WHEN v_existing.lifecycle_status = 'cancelled' THEN 'blocked_existing_cancelled' ELSE 'already_registered' END,
      'order_id',p_order_id,
      'financial_entry_id',v_existing.id,'lifecycle_status',v_existing.lifecycle_status);
  END IF;

  INSERT INTO public.financial_entries
    (type,description,value,value_paid,due_date,order_id,context_id,
     sales_channel,channel_account_id,platform_id,marketplace_account,
     lifecycle_status,notes,import_source)
  VALUES
    ('receber','Pedido Shopee ' || v_order.order_number || ' — recebível previsto',
     v_gross,0,p_due_date,p_order_id,v_context,
     'shopee',v_account.id,v_platform.id,v_account.name,
     'active',
     'FIN-RC01-C | Evidência financeira aprovada: ' ||
       left(p_evidence->>'source_reference',160) ||
       ' | Verificado: ' || left(p_evidence->>'verified_at',40),
     'fin_rc01_c_shopee_new_order')
  RETURNING id INTO v_id;

  -- No financial_movements, no value_paid, no settlement, no cash reconciliation.
  RETURN jsonb_build_object('status','created','order_id',p_order_id,
    'financial_entry_id',v_id,'gross_value',v_gross,'cash_movement_created',false);
END;
$function$;

REVOKE ALL ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,date,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,date,jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,date,jsonb) FROM authenticated;
-- No grant until the independent finance approval registry and audit are homologated.
