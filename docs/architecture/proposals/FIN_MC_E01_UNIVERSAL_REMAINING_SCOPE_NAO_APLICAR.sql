-- Candidate, not production. Live signatures and source hash guards.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_cancelled_financial_payment' AND md5(pg_get_functiondef(p.oid))='ebc09622f95d9f2ce6714716a68a8cce') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_cancelled_financial_payment'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.guard_cancelled_financial_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_lifecycle text;
begin
  select lifecycle_status into v_lifecycle from public.financial_entries where context_id = new.context_id and id = new.entry_id;
  if v_lifecycle = 'cancelled' then
    raise exception 'Obrigação cancelada não aceita baixa financeira.';
  end if;
  return new;
end;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_commercial_cash_account_v1' AND md5(pg_get_functiondef(p.oid))='0e3c3635e3da6f76fe899d795749975a') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_commercial_cash_account_v1'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.guard_commercial_cash_account_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
    SELECT EXISTS (SELECT 1 FROM public.financial_entries e WHERE e.context_id=NEW.context_id AND e.id = NEW.entry_id
      AND e.order_id IS NOT NULL AND (e.type = 'receber' OR
      (e.type = 'pagar' AND COALESCE(e.notes,'') LIKE '%FIN-F17:order-logistics%'))) INTO protected_context;
  END IF;
  IF protected_context AND target_account IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.financial_accounts a WHERE a.context_id=NEW.context_id AND a.id = target_account AND a.is_active AND a.type IN ('banco','caixa')
  ) THEN
    RAISE EXCEPTION 'Conta comercial incompatível: selecione banco ou caixa ativo.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_purchase_financial_entry' AND md5(pg_get_functiondef(p.oid))='d60025e3fdd18898b43461a3dd7716b3') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_purchase_financial_entry'; END IF;
END $guard$;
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
        OR EXISTS (SELECT 1 FROM public.financial_movements WHERE context_id=OLD.context_id AND entry_id=OLD.id) THEN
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
      WHERE context_id=OLD.context_id AND entry_id = OLD.id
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

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_supplier_credit_movement' AND md5(pg_get_functiondef(p.oid))='1706196e1e203a6e94a9a056b47010c9') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_supplier_credit_movement'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.guard_supplier_credit_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE old_id uuid; new_id uuid; e record;
BEGIN
 IF TG_OP<>'INSERT' THEN old_id:=OLD.entry_id; END IF;
 IF TG_OP<>'DELETE' THEN new_id:=NEW.entry_id; END IF;
 -- Serialize against credit registration, including a movement already starting.
 FOR e IN SELECT id,value_supplier_credit FROM public.financial_entries
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id IN(old_id,new_id) AND purchase_order_id IS NOT NULL ORDER BY id FOR UPDATE
 LOOP
  IF e.value_supplier_credit>0 THEN
   IF TG_OP='UPDATE' THEN
    IF ROW(NEW.entry_id,NEW.value,NEW.account_id,NEW.movement_date) IS NOT DISTINCT FROM ROW(OLD.entry_id,OLD.value,OLD.account_id,OLD.movement_date) THEN CONTINUE; END IF;
   END IF;
   RAISE EXCEPTION 'Obrigação liquidada por crédito: não registre nem altere baixa de caixa.';
  END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='update_account_balance' AND md5(pg_get_functiondef(p.oid))='56cfe87e60398bbbcf16dcf532b609b3') THEN RAISE EXCEPTION 'Legacy definition drift: public.update_account_balance'; END IF;
END $guard$;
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
      CASE WHEN (SELECT type FROM public.financial_entries WHERE context_id=NEW.context_id AND id=NEW.entry_id)='receber'
           THEN NEW.value ELSE -NEW.value END
    ), updated_at=now()
    WHERE context_id=NEW.context_id AND id=NEW.account_id AND
      (balance_opening_date IS NULL OR NEW.movement_date IS NULL OR NEW.movement_date >= balance_opening_date);
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance - (
      CASE WHEN (SELECT type FROM public.financial_entries WHERE context_id=OLD.context_id AND id=OLD.entry_id)='receber'
           THEN OLD.value ELSE -OLD.value END
    ), updated_at=now()
    WHERE context_id=OLD.context_id AND id=OLD.account_id AND
      (balance_opening_date IS NULL OR OLD.movement_date IS NULL OR OLD.movement_date >= balance_opening_date);
  END IF;
  RETURN NEW;
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='update_entry_value_paid' AND md5(pg_get_functiondef(p.oid))='b7ed983c74621123bd16b841434b86c5') THEN RAISE EXCEPTION 'Legacy definition drift: public.update_entry_value_paid'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.update_entry_value_paid()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    UPDATE public.financial_entries 
    SET value_paid = COALESCE((
      SELECT SUM(value) FROM public.financial_movements WHERE context_id=NEW.context_id AND entry_id = NEW.entry_id
    ), 0),
    updated_at = now()
    WHERE context_id=NEW.context_id AND id = NEW.entry_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.financial_entries 
    SET value_paid = COALESCE((
      SELECT SUM(value) FROM public.financial_movements WHERE context_id=OLD.context_id AND entry_id = OLD.entry_id
    ), 0),
    updated_at = now()
    WHERE context_id=OLD.context_id AND id = OLD.entry_id;
  END IF;
  RETURN NEW;
END;
$function$;
