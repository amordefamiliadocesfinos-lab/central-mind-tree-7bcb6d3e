-- FIN OP02: prevent own credit cards being used as commercial cash accounts.
-- Prospective checks only; no historical data correction, no G3 or ACL changes.
CREATE OR REPLACE FUNCTION public.guard_commercial_cash_account_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $guard$
DECLARE target_account uuid;
DECLARE protected_context boolean;
BEGIN
  IF TG_TABLE_NAME = 'financial_entries' THEN
    target_account := NEW.account_id;
    protected_context := NEW.order_id IS NOT NULL AND
      (NEW.type = 'receber' OR (NEW.type = 'pagar' AND COALESCE(NEW.notes,'') LIKE '%FIN-F17:order-logistics%'));
    IF TG_OP = 'UPDATE' THEN
      IF NEW.account_id IS NOT DISTINCT FROM OLD.account_id
        AND NEW.order_id IS NOT DISTINCT FROM OLD.order_id
        AND NEW.type IS NOT DISTINCT FROM OLD.type
        AND NEW.notes IS NOT DISTINCT FROM OLD.notes THEN RETURN NEW; END IF;
    END IF;
  ELSE
    target_account := NEW.account_id;
    SELECT EXISTS (SELECT 1 FROM public.financial_entries e WHERE e.id = NEW.entry_id
      AND e.order_id IS NOT NULL AND (e.type = 'receber' OR
      (e.type = 'pagar' AND COALESCE(e.notes,'') LIKE '%FIN-F17:order-logistics%'))) INTO protected_context;
  END IF;
  IF protected_context AND target_account IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.financial_accounts a WHERE a.id = target_account AND a.is_active AND a.type IN ('banco','caixa')
  ) THEN
    RAISE EXCEPTION 'Conta comercial incompatível: selecione banco ou caixa ativo.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$guard$;
--> statement-breakpoint
CREATE TRIGGER trg_guard_commercial_entry_account_v1 BEFORE INSERT OR UPDATE OF account_id, order_id, type, notes ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION public.guard_commercial_cash_account_v1();
--> statement-breakpoint
CREATE TRIGGER trg_guard_commercial_movement_account_v1 BEFORE INSERT OR UPDATE OF account_id, entry_id ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.guard_commercial_cash_account_v1();
