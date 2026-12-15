-- Narrow change to the existing purchase obligation guard; no tables or financial facts changed.
CREATE OR REPLACE FUNCTION public.guard_purchase_financial_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cancel_authorized boolean;
  v_regularization_authorized boolean;
BEGIN
  IF OLD.purchase_order_id IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Obrigação financeira vinculada a compra não pode ser excluída; o histórico deve ser preservado.';
  END IF;

  v_regularization_authorized :=
    COALESCE(current_setting('app.purchase_regularization_authorized', true), '') = '1';

  -- Vínculos estruturais permanecem imutáveis mesmo durante regularização.
  IF NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
     OR NEW.purchase_installment_number IS DISTINCT FROM OLD.purchase_installment_number
     OR NEW.type IS DISTINCT FROM OLD.type THEN
    RAISE EXCEPTION 'Vínculo estrutural da obrigação da compra não pode ser alterado.';
  END IF;

  -- Ordinary Finance edit: a due-date correction does not change the purchase.
  -- Preserve the existing canonical invoice regularization path.
  IF NOT v_regularization_authorized THEN
    IF NEW.value IS DISTINCT FROM OLD.value THEN
      RAISE EXCEPTION 'Valor da obrigação da compra exige regularização explícita.';
    END IF;
    IF NEW.due_date IS DISTINCT FROM OLD.due_date THEN
      IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated'
        OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
        RAISE EXCEPTION 'A correção do vencimento exige administrador autenticado.';
      END IF;
      IF OLD.type <> 'pagar' OR OLD.lifecycle_status <> 'active'
        OR NEW.lifecycle_status <> 'active' OR NEW.due_date IS NULL
        OR OLD.value_paid <> 0 OR NEW.value_paid <> 0
        OR COALESCE(OLD.value_supplier_credit,0) <> 0 OR COALESCE(NEW.value_supplier_credit,0) <> 0
        OR OLD.payment_date IS NOT NULL OR NEW.payment_date IS NOT NULL
        OR OLD.is_conciliated OR NEW.is_conciliated
        OR EXISTS (SELECT 1 FROM public.financial_movements WHERE entry_id=OLD.id) THEN
        RAISE EXCEPTION 'Somente parcelas ativas, sem baixa, crédito ou conciliação podem ter o vencimento editado.';
      END IF;
      NEW.original_due_date := COALESCE(OLD.original_due_date, OLD.due_date);
      NEW.notes := concat_ws(E'\n', NULLIF(OLD.notes,''),
        CASE WHEN NEW.notes IS DISTINCT FROM OLD.notes THEN NULLIF(NEW.notes,'') END,
        format('FIN: correção de vencimento %s → %s | administrador %s | %s',
          OLD.due_date, NEW.due_date, auth.uid(), clock_timestamp()));
    END IF;
  END IF;

  IF OLD.lifecycle_status = 'active' AND NEW.lifecycle_status = 'cancelled' THEN
    v_cancel_authorized := COALESCE(current_setting('app.purchase_cancel_authorized', true), '') = '1';
    IF NOT v_cancel_authorized THEN
      RAISE EXCEPTION 'Obrigação vinculada a compra só pode ser cancelada pela rotina canônica da compra.';
    END IF;
    IF COALESCE(OLD.value_paid,0) > 0 OR EXISTS (
      SELECT 1
      FROM public.financial_movements
      WHERE entry_id = OLD.id
    ) THEN
      RAISE EXCEPTION 'Obrigação com pagamento registrado não pode ser cancelada automaticamente.';
    END IF;
  END IF;

  IF OLD.lifecycle_status = 'cancelled'
     AND NEW.lifecycle_status <> OLD.lifecycle_status THEN
    RAISE EXCEPTION 'Obrigação cancelada não pode ser reativada sem regularização explícita.';
  END IF;

  RETURN NEW;
END;
$function$;
