\set ON_ERROR_STOP on
-- CT04: observed Core trigger definitions, 02/12/2026, isolated E3 fixture.
-- Minimal dependent tables below are fixtures, NOT a full clone of production.
BEGIN;
DROP TRIGGER fixture_movement_effect ON public.financial_movements;
ALTER TABLE public.financial_accounts ADD COLUMN updated_at timestamptz DEFAULT now();
ALTER TABLE public.financial_entries ADD COLUMN purchase_installment_number integer;
CREATE TABLE public.contacts(id uuid PRIMARY KEY,lifetime_value numeric DEFAULT 0,paid_orders_count integer DEFAULT 0,last_payment_date date,client_classification text,updated_at timestamptz DEFAULT now());
CREATE TABLE public.orders(id uuid PRIMARY KEY,contact_id uuid REFERENCES public.contacts,channel_account_id uuid REFERENCES public.channel_accounts,channel text,marketplace_account text);
CREATE TABLE public.production_closings(id uuid PRIMARY KEY,status text NOT NULL,closed_at timestamptz);
-- Extend the earlier E3 fixture, without replacing its existing relation.
ALTER TABLE public.production_closing_financial_entries ADD COLUMN closing_id uuid REFERENCES public.production_closings;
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
    JOIN public.financial_movements fm ON fm.entry_id = fe.id
    WHERE fe.type = 'receber' AND fe.order_id IS NOT NULL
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
CREATE OR REPLACE FUNCTION public.refresh_production_closing_financial_status(p_closing_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_link_count integer; v_active_count integer; v_cancelled_count integer; v_total numeric; v_paid numeric; v_status text;
BEGIN
  SELECT count(*),count(*) FILTER(WHERE fe.lifecycle_status='active'),count(*) FILTER(WHERE fe.lifecycle_status='cancelled'),COALESCE(sum(fe.value) FILTER(WHERE fe.lifecycle_status='active'),0),COALESCE(sum(fe.value_paid) FILTER(WHERE fe.lifecycle_status='active'),0)
  INTO v_link_count,v_active_count,v_cancelled_count,v_total,v_paid
  FROM public.production_closing_financial_entries l JOIN public.financial_entries fe ON fe.id=l.financial_entry_id WHERE l.closing_id=p_closing_id;
  IF v_link_count=0 THEN RETURN NULL; END IF;
  IF v_active_count=0 AND v_cancelled_count>0 THEN v_status:='revisao_financeira'; ELSIF v_paid<=0 THEN v_status:='a_pagar'; ELSIF v_paid<v_total THEN v_status:='parcialmente_pago'; ELSE v_status:='pago'; END IF;
  UPDATE public.production_closings SET status=v_status,closed_at=CASE WHEN v_status='pago' THEN COALESCE(closed_at,now()) ELSE NULL END WHERE id=p_closing_id;
  RETURN v_status;
END; $function$;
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

  IF (
    NEW.value IS DISTINCT FROM OLD.value
    OR NEW.due_date IS DISTINCT FROM OLD.due_date
  ) AND NOT v_regularization_authorized THEN
    RAISE EXCEPTION 'Valor e vencimento da obrigação da compra exigem regularização explícita.';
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
CREATE OR REPLACE FUNCTION public.inherit_financial_channel_references()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ DECLARE v_channel_account_id uuid; v_platform_id uuid; v_channel text; v_marketplace_account text; BEGIN IF NEW.order_id IS NULL THEN RETURN NEW; END IF; SELECT o.channel_account_id, o.channel, o.marketplace_account, ca.platform_id INTO v_channel_account_id, v_channel, v_marketplace_account, v_platform_id FROM public.orders o LEFT JOIN public.channel_accounts ca ON ca.id = o.channel_account_id WHERE o.id = NEW.order_id; IF v_channel_account_id IS NOT NULL THEN NEW.channel_account_id := COALESCE(NEW.channel_account_id, v_channel_account_id); NEW.platform_id := COALESCE(NEW.platform_id, v_platform_id); END IF; NEW.sales_channel := COALESCE(NEW.sales_channel, v_channel); NEW.marketplace_account := COALESCE(NEW.marketplace_account, v_marketplace_account); RETURN NEW; END; $function$;
CREATE OR REPLACE FUNCTION public.trg_refresh_production_closing_from_financial()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT closing_id FROM public.production_closing_financial_entries
           WHERE financial_entry_id=COALESCE(NEW.id,OLD.id)
  LOOP
    PERFORM public.refresh_production_closing_financial_status(r.closing_id);
  END LOOP;
  RETURN COALESCE(NEW,OLD);
END;
$function$;
CREATE OR REPLACE FUNCTION public.guard_cancelled_financial_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_lifecycle text;
begin
  select lifecycle_status into v_lifecycle from public.financial_entries where id = new.entry_id;
  if v_lifecycle = 'cancelled' then
    raise exception 'Obrigação cancelada não aceita baixa financeira.';
  end if;
  return new;
end;
$function$;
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
    WHERE fe.id = v_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_contact_id);
  END IF;

  IF v_old_entry_id IS NOT NULL AND v_old_entry_id IS DISTINCT FROM v_entry_id THEN
    SELECT o.contact_id INTO v_old_contact_id
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id
    WHERE fe.id = v_old_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_old_contact_id);
  ELSIF TG_OP = 'DELETE' AND v_old_entry_id IS NOT NULL THEN
    SELECT o.contact_id INTO v_old_contact_id
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id
    WHERE fe.id = v_old_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_old_contact_id);
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.update_account_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Atualiza saldo: + para receber, - para pagar
    UPDATE public.financial_accounts 
    SET current_balance = current_balance + (
      CASE 
        WHEN (SELECT type FROM public.financial_entries WHERE id = NEW.entry_id) = 'receber' THEN NEW.value
        ELSE -NEW.value
      END
    ),
    updated_at = now()
    WHERE id = NEW.account_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.financial_accounts 
    SET current_balance = current_balance - (
      CASE 
        WHEN (SELECT type FROM public.financial_entries WHERE id = OLD.entry_id) = 'receber' THEN OLD.value
        ELSE -OLD.value
      END
    ),
    updated_at = now()
    WHERE id = OLD.account_id;
  END IF;
  RETURN NEW;
END;
$function$;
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
      SELECT SUM(value) FROM public.financial_movements WHERE entry_id = NEW.entry_id
    ), 0),
    updated_at = now()
    WHERE id = NEW.entry_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.financial_entries 
    SET value_paid = COALESCE((
      SELECT SUM(value) FROM public.financial_movements WHERE entry_id = OLD.entry_id
    ), 0),
    updated_at = now()
    WHERE id = OLD.entry_id;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER trg_guard_purchase_financial_entry BEFORE DELETE OR UPDATE ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION guard_purchase_financial_entry();
CREATE TRIGGER trg_inherit_financial_channel_references BEFORE INSERT OR UPDATE OF order_id ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION inherit_financial_channel_references();
CREATE TRIGGER trg_refresh_production_closing_from_financial AFTER UPDATE OF value, value_paid, payment_date, lifecycle_status ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION trg_refresh_production_closing_from_financial();
CREATE TRIGGER trg_guard_cancelled_financial_payment BEFORE INSERT ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION guard_cancelled_financial_payment();
CREATE TRIGGER trg_sync_contact_on_payment AFTER INSERT OR DELETE OR UPDATE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION sync_contact_on_payment();
CREATE TRIGGER update_balance_on_movement AFTER INSERT OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION update_account_balance();
CREATE TRIGGER update_value_paid_on_movement AFTER INSERT OR DELETE OR UPDATE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION update_entry_value_paid();
DO $ct04$
DECLARE a uuid:='00000000-0000-0000-0000-000000000011'; b uuid:='00000000-0000-0000-0000-000000000012'; card uuid:='00000000-0000-0000-0000-000000000013';
 contact uuid:=gen_random_uuid(); ord uuid:=gen_random_uuid(); closing uuid:=gen_random_uuid(); purchase uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); sale uuid:=gen_random_uuid(); bad uuid:=gen_random_uuid();
 d date:='2027-12-20'; k uuid:=gen_random_uuid(); result jsonb; ba numeric; bb numeric; bc numeric; n bigint; m bigint; snapshot jsonb;
BEGIN
 INSERT INTO public.contacts(id,client_classification) VALUES(contact,'regular');
 INSERT INTO public.orders VALUES(ord,contact,'00000000-0000-0000-0000-000000000021','shopee','Loja A');
 INSERT INTO public.production_closings VALUES(closing,'a_pagar',NULL);
 INSERT INTO public.financial_entries(id,type,description,value,due_date,account_id,purchase_order_id,purchase_installment_number) VALUES(e,'pagar','Fixture linked purchase',31.27,d,card,purchase,1);
 INSERT INTO public.production_closing_financial_entries(closing_id,financial_entry_id) VALUES(closing,e);
 INSERT INTO public.financial_entries(id,type,description,value,due_date,account_id,order_id) VALUES(sale,'receber','Fixture linked sale',20,d,b,ord);
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=sale AND channel_account_id='00000000-0000-0000-0000-000000000021' AND platform_id='00000000-0000-0000-0000-000000000020' AND sales_channel='shopee' AND marketplace_account='Loja A') THEN RAISE EXCEPTION 'channel inheritance mismatch';END IF;
 SELECT current_balance INTO ba FROM public.financial_accounts WHERE id=a;
 SELECT current_balance INTO bb FROM public.financial_accounts WHERE id=b;
 SELECT current_balance INTO bc FROM public.financial_accounts WHERE id=card;
 SELECT count(*) INTO n FROM public.financial_entries;
 SELECT count(*) INTO m FROM public.financial_movements;
 result:=public.fin_e3_transfer_candidate(k,a,b,11.19,d,'CT04');
 IF (SELECT count(*) FROM public.financial_entries)<>n+2 OR (SELECT count(*) FROM public.financial_movements)<>m+2 OR (SELECT current_balance FROM public.financial_accounts WHERE id=a)<>ba-11.19 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>bb+11.19 THEN RAISE EXCEPTION 'real trigger transfer mismatch';END IF;
 result:=public.fin_e3_invoice_candidate(gen_random_uuid(),card,b,d,d,d,jsonb_build_array(jsonb_build_object('id',e,'value',31.27,'paid',0,'due_date',d)));
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=e AND purchase_order_id=purchase AND purchase_installment_number=1 AND value=31.27 AND value_paid=31.27 AND payment_date=d AND due_date=d AND NOT is_conciliated) OR NOT EXISTS(SELECT 1 FROM public.production_closings WHERE id=closing AND status='pago' AND closed_at IS NOT NULL) OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>bb+11.19-31.27 OR (SELECT current_balance FROM public.financial_accounts WHERE id=card)<>bc THEN RAISE EXCEPTION 'purchase/production invoice contract mismatch';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.contacts WHERE id=contact AND lifetime_value=0 AND paid_orders_count=0) THEN RAISE EXCEPTION 'unrelated contact changed';END IF;
 INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date) VALUES(sale,b,20,d);
 IF NOT EXISTS(SELECT 1 FROM public.contacts WHERE id=contact AND lifetime_value=20 AND paid_orders_count=1 AND last_payment_date=d) THEN RAISE EXCEPTION 'CRM legacy receipt mismatch';END IF;
 INSERT INTO public.financial_entries(id,type,description,value,due_date,account_id,lifecycle_status) VALUES(bad,'pagar','Cancelled fixture',5,d,card,'cancelled');
 SELECT jsonb_object_agg(id,current_balance) INTO snapshot FROM public.financial_accounts;
 SELECT count(*) INTO m FROM public.financial_movements;
 BEGIN INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date) VALUES(bad,b,5,d);RAISE EXCEPTION 'unexpected cancelled payment';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Obrigação cancelada não aceita baixa financeira.' THEN RAISE;END IF;END;
 IF (SELECT count(*) FROM public.financial_movements)<>m OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM snapshot THEN RAISE EXCEPTION 'cancelled guard changed facts';END IF;
 BEGIN UPDATE public.financial_entries SET value=32 WHERE id=e;RAISE EXCEPTION 'unexpected purchase mutation';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Valor e vencimento da obrigação da compra exigem regularização explícita.' THEN RAISE;END IF;END;
 RAISE NOTICE 'PASS CT04 observed trigger definitions: transfer, linked invoice, production closing, CRM receipt, channel inheritance and guards';
END $ct04$;
ROLLBACK;
