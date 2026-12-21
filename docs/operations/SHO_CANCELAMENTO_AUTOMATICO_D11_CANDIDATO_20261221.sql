-- SHO-F12 / OPE-SHO-CAN01: candidate, GitHub First.
-- CANDIDATE ONLY: not complete for previously completed D11 cycle orders.\n-- Do NOT deploy this trigger alone. Must also handle verified terminal discovery\n-- when a once-labelled (state=complete) order later becomes CANCELLED.\n-- Activate only after review/test; does not backfill or alter already-finalized orders.
-- Uses existing orders, financial_entries, and Shopee snapshot. No new event/metric table.
CREATE OR REPLACE FUNCTION public.shopee_cancel_core_on_terminal_v1()
RETURNS trigger LANGUAGE plpgsql
SET search_path TO public, pg_temp
AS $fn$
DECLARE
  v_order public.orders%ROWTYPE;
  v_sep public.order_separation%ROWTYPE;
  v_snapshot record;
  v_receivable record;
  v_count integer;
BEGIN
  IF NEW.state <> 'complete'
     OR NEW.last_code <> 'external_order_terminal'
     OR (OLD.state = 'complete' AND OLD.last_code = 'external_order_terminal')
  THEN RETURN NEW; END IF;

  -- A terminal event also represents shipped/completed orders.
  -- Only a fresh, exact official CANCELLED observation may cancel a sale.
  SELECT r.id, r.observed_at, r.payload
    INTO v_snapshot
  FROM public.marketplace_raw_snapshots r
  WHERE r.channel_account_id = NEW.channel_account_id
    AND r.external_entity_id = NEW.order_sn
    AND r.source = 'shopee_open_platform'
    AND r.environment = 'live'
    AND r.external_entity_type = 'order'
    AND r.endpoint = '/api/v2/order/get_order_detail'
    AND r.payload #>> '{response,order_list,0,order_sn}' = NEW.order_sn
  ORDER BY r.observed_at DESC, r.id DESC LIMIT 1;
  IF NOT FOUND OR v_snapshot.payload #>> '{response,order_list,0,order_status}' <> 'CANCELLED'
    THEN RETURN NEW; END IF;

  SELECT * INTO v_order FROM public.orders
  WHERE channel='shopee' AND sale_origin='shopee_open_platform'
    AND deleted_at IS NULL AND order_number=NEW.order_sn
    AND channel_account_id=NEW.channel_account_id
  FOR UPDATE;
  IF NOT FOUND OR v_order.operational_status='cancelled' OR v_order.status='cancelado'
    THEN RETURN NEW; END IF;

  -- No automatic reversal of prepared/shipped/paid goods.
  IF v_order.operational_status <> 'todo' OR v_order.status <> 'pendente'\n    OR v_order.payment_status IN ('pago','recebido')
    THEN RETURN NEW; END IF;
  SELECT * INTO v_sep FROM public.order_separation
   WHERE order_id=v_order.id FOR UPDATE;
  IF NOT FOUND OR v_sep.separation_status <> 'todo'
    OR v_sep.finalized_at IS NOT NULL OR v_sep.first_printed_at IS NOT NULL
    OR coalesce(v_sep.print_count,0)<>0
    THEN RETURN NEW; END IF;

  IF EXISTS (SELECT 1 FROM public.inventory_movements
             WHERE reference_id=v_order.id)
     OR EXISTS (SELECT 1 FROM fin_settlement_private.historical_marketplace_settlements\n                WHERE order_id=v_order.id AND reversed_at IS NULL)\n     OR EXISTS (SELECT 1 FROM public.production_orders
                WHERE source_order_id=v_order.id AND status NOT IN ('cancelado'))
    THEN RETURN NEW; END IF;

  -- Financial ownership: only the untouched automatic forecast may be cancelled.
  -- Any paid/conciliated/historical/other receivable requires separate FIN review.
  SELECT count(*) INTO v_count FROM public.financial_entries
  WHERE order_id=v_order.id;
  IF v_count > 1 THEN RETURN NEW; END IF;
  IF v_count=1 THEN
    SELECT id,lifecycle_status,type,value_paid,is_conciliated,payment_date,import_source
      INTO v_receivable
    FROM public.financial_entries WHERE order_id=v_order.id FOR UPDATE;
    IF v_receivable.lifecycle_status <> 'active'
      OR v_receivable.type <> 'receber'
      OR coalesce(v_receivable.value_paid,0)<>0
      OR coalesce(v_receivable.is_conciliated,false)\n      OR v_receivable.payment_date IS NOT NULL
      OR v_receivable.import_source <> 'fin_rc01_c_shopee_new_order'
    THEN RETURN NEW; END IF;
  END IF;

  -- Existing operational routine preserves order history and never ships stock.
  UPDATE public.orders SET status='cancelado',operational_status='cancelled',
    updated_at=clock_timestamp() WHERE id=v_order.id;
  IF v_count=1 THEN
    UPDATE public.financial_entries
       SET lifecycle_status='cancelled', cancelled_at=clock_timestamp(),
           cancelled_reason='Shopee CANCELLED (D11; observed order ' || NEW.order_sn || ')',
           updated_at=clock_timestamp()
     WHERE id=v_receivable.id;
  END IF;
  -- Keep separation row for audit; UI isSeparationEligible hides cancelled orders.
  RETURN NEW;
END
$fn$;

DROP TRIGGER IF EXISTS trg_shopee_cancel_core_on_terminal_v1
  ON public.shopee_cycle_orders;
CREATE TRIGGER trg_shopee_cancel_core_on_terminal_v1
AFTER UPDATE OF state,last_code ON public.shopee_cycle_orders
FOR EACH ROW
WHEN (NEW.state='complete' AND NEW.last_code='external_order_terminal')
EXECUTE FUNCTION public.shopee_cancel_core_on_terminal_v1();

-- Required production acceptance:
-- (1) CANCELLED, untouched order -> orders.cancelled + forecast.cancelled, zero stock.
-- (2) Repeat terminal update -> no changes.
-- (3) SHIPPED / TO_CONFIRM_RECEIVE -> no cancellation.
-- (4) Paid/conciliated/finalized/printed/preparing -> unchanged; FIN/OPE review.
-- (5) No new orders, inventory movements or financial entries.
-- (6) D11 discoveries still succeed with valid authenticated Core lease.\n-- (7) D11 complete/label_available then CANCELLED requires verified discovery hook.\n-- This candidate ALONE is insufficient for automated lifecycle coverage.
