-- FIN-RC01-C / 0105 — Automatic, simple Shopee receivable admission.
-- Owner decision: order + canonical shop + valid amount, no commercial attestation engine.
-- Future orders only; no historical backfill, no cash, no settlement, no D11/Hub change.
-- Keep the original 0104 function for audit compatibility but remove browser execution:
REVOKE ALL ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,jsonb) FROM authenticated;
REVOKE ALL ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.fin_rc01_c_auto_new_shopee_receivable_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_account public.channel_accounts%ROWTYPE;
  v_platform public.digital_platforms%ROWTYPE;
  v_due_date date;
BEGIN
  -- No updates, backfills or automatic admission for legacy/historical orders.
  IF TG_OP <> 'INSERT'
    OR NEW.channel IS DISTINCT FROM 'shopee'
    OR NEW.sale_origin IS DISTINCT FROM 'shopee_open_platform'
    OR NEW.deleted_at IS NOT NULL
    OR NEW.channel_account_id IS NULL
    OR NULLIF(btrim(NEW.order_number), '') IS NULL
    OR NEW.status IN ('cancelado','cancelled','devolvido','refunded')
    OR NEW.payment_status IS DISTINCT FROM 'pendente'
    OR NEW.created_at IS NULL
    OR NEW.created_at < '2026-12-19 00:00:00+00'::timestamptz
    OR NEW.total_value IS NULL
    OR NEW.total_value <= 0
    OR NEW.total_value IS DISTINCT FROM round(NEW.total_value,2)
  THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_account FROM public.channel_accounts
    WHERE id = NEW.channel_account_id AND is_active = true;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT * INTO v_platform FROM public.digital_platforms
    WHERE id = v_account.platform_id
      AND is_active = true
      AND group_type = 'marketplace'
      AND name ILIKE '%shopee%';
  IF NOT FOUND THEN RETURN NEW; END IF;

  -- D+21 calendar days from first Core registration, Sao Paulo local date.
  v_due_date := (NEW.created_at AT TIME ZONE 'America/Sao_Paulo')::date + 21;

  -- The unique partial index also covers cancelled FIN14 receivables.
  -- Never overwrite, reopen or create a second receivable for an order.
  INSERT INTO public.financial_entries (
    type, description, value, value_paid, due_date, order_id, context_id,
    sales_channel, channel_account_id, platform_id, marketplace_account,
    lifecycle_status, notes, import_source
  )
  VALUES (
    'receber',
    'Pedido Shopee ' || NEW.order_number || ' — recebível previsto',
    NEW.total_value, 0, v_due_date, NEW.id,
    '10000000-0000-4000-8000-000000000001'::uuid,
    'shopee', v_account.id, v_platform.id, v_account.name,
    'active',
    'FIN-RC01-C | Registro automático | Previsão gerencial D+21; não é repasse confirmado',
    'fin_rc01_c_shopee_new_order'
  )
  ON CONFLICT (order_id)
    WHERE order_id IS NOT NULL AND type = 'receber' AND parent_entry_id IS NULL
    DO NOTHING;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.fin_rc01_c_auto_new_shopee_receivable_v1() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fin_rc01_c_auto_new_shopee_receivable_v1() FROM anon;
REVOKE ALL ON FUNCTION public.fin_rc01_c_auto_new_shopee_receivable_v1() FROM authenticated;

DROP TRIGGER IF EXISTS trg_fin_rc01_c_new_shopee_receivable ON public.orders;
CREATE TRIGGER trg_fin_rc01_c_new_shopee_receivable
AFTER INSERT ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.fin_rc01_c_auto_new_shopee_receivable_v1();
