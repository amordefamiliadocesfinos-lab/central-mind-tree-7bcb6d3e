-- FIN OP02: historical movements settle obligations, but do not move a balance
-- whose verified opening snapshot already includes them.
-- Opt-in per account. No new authorizations, no historical backfill or balance edits.
ALTER TABLE public.financial_accounts
 ADD COLUMN balance_opening_date date,
 ADD CONSTRAINT financial_accounts_balance_opening_cash_only CHECK (
   balance_opening_date IS NULL OR type IN ('banco','caixa')
 );
--> statement-breakpoint
COMMENT ON COLUMN public.financial_accounts.balance_opening_date IS
 'First movement date included in the recorded opening balance projection. Strictly earlier movements are historical and already reflected in the opening snapshot. NULL preserves legacy behavior. Configure only against a verified opening snapshot.';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.update_account_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance + (
      CASE WHEN (SELECT type FROM public.financial_entries WHERE id=NEW.entry_id)='receber'
           THEN NEW.value ELSE -NEW.value END
    ), updated_at=now()
    WHERE id=NEW.account_id AND
      (balance_opening_date IS NULL OR NEW.movement_date IS NULL OR NEW.movement_date >= balance_opening_date);
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance - (
      CASE WHEN (SELECT type FROM public.financial_entries WHERE id=OLD.entry_id)='receber'
           THEN OLD.value ELSE -OLD.value END
    ), updated_at=now()
    WHERE id=OLD.account_id AND
      (balance_opening_date IS NULL OR OLD.movement_date IS NULL OR OLD.movement_date >= balance_opening_date);
  END IF;
  RETURN NEW;
END;
$function$;
