\set ON_ERROR_STOP on
-- Only on disposable E3 after previous suites. Replace lab functions with the
-- exact staged installation candidate. Retain card subsystem and financial facts.
DROP FUNCTION public.fin_e3_request_operation_v1(uuid,text,jsonb),public.fin_e3_operation_status_v1(uuid),public.fin_e3_apply_operation_v1(uuid),public.fin_e3_review_operation_v1(uuid),public.fin_e3_decide_operation_v1(uuid,uuid,uuid,text,text,boolean);
DROP SCHEMA fin_e3_operations_private CASCADE;
\ir ../../docs/architecture/proposals/FIN_GR01_INSTALL_STAGED_V1_NAO_APLICAR.sql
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

CREATE TABLE auth.mfa_factors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES auth.users(id),factor_type text NOT NULL,status text NOT NULL);
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $fixture_jwt$ SELECT jsonb_build_object('role',current_setting('fin_fixture.jwt_role',true),'session_id',current_setting('fin_fixture.session',true),'aal',current_setting('fin_fixture.aal',true),'amr',coalesce(nullif(current_setting('fin_fixture.amr',true),''),'[]')::jsonb) $fixture_jwt$;
DO $cut$
DECLARE a uuid:='00000000-0000-0000-0000-000000000011'; b uuid:='00000000-0000-0000-0000-000000000012'; card uuid:='00000000-0000-0000-0000-000000000013';
 actor uuid; sess uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); i uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); sale uuid:=gen_random_uuid(); contact uuid:=gen_random_uuid(); ord uuid:=gen_random_uuid(); closing uuid:=gen_random_uuid(); purchase uuid:=gen_random_uuid();
 d date:='2027-12-27'; tp jsonb; ip jsonb; th text; ih text; epoch bigint; result jsonb; ba numeric; bb numeric; bc numeric; n bigint; m bigint;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN(SELECT id FROM auth.users WHERE NOT is_anonymous);
 IF to_regprocedure('fin_e3_operations_private.approve_operation(uuid,uuid,uuid,text,text,text)') IS NOT NULL OR EXISTS(SELECT 1 FROM fin_e3_operations_private.decision_authorities) THEN RAISE EXCEPTION 'lab approval or automatic grant present';END IF;
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '2 hours');
 INSERT INTO public.contacts(id,client_classification) VALUES(contact,'regular');
 INSERT INTO public.orders VALUES(ord,contact,'00000000-0000-0000-0000-000000000021','shopee','Loja A');
 INSERT INTO public.production_closings VALUES(closing,'a_pagar',NULL);
 INSERT INTO public.financial_entries(id,type,description,value,due_date,account_id,purchase_order_id,purchase_installment_number) VALUES(e,'pagar','Fixture linked purchase',31.27,d,card,purchase,1);
 INSERT INTO public.production_closing_financial_entries(closing_id,financial_entry_id) VALUES(closing,e);
 INSERT INTO public.financial_entries(id,type,description,value,due_date,account_id,order_id) VALUES(sale,'receber','Fixture linked sale',20,d,b,ord);
 tp:=jsonb_build_object('source_id',a,'target_id',b,'value','11.19','movement_date',d,'note','CT05');
 ip:=jsonb_build_object('card_id',card,'source_id',b,'movement_date',d,'period_start',d,'period_end',d,'items',jsonb_build_array(jsonb_build_object('id',e,'value','31.27','paid','0.00','due_date',d)));
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true);PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.fin_gr01_cut_status_v1()->>'mode' IS DISTINCT FROM 'staged' THEN RAISE EXCEPTION 'installation not staged';END IF;
 BEGIN PERFORM public.fin_e3_request_operation_v1(t,'transfer',tp);RAISE EXCEPTION 'unexpected staged request';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GR01 cut not active' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 -- Test-only grants to exercise actual API-role writes; do not copy into migration.
 GRANT SELECT,INSERT,UPDATE,DELETE ON public.financial_entries,public.financial_movements,public.financial_accounts TO authenticated;
 INSERT INTO fin_e3_operations_private.decision_authorities VALUES(actor,'transfer','fixture owner designation',now()+interval '2 hours',true),(actor,'invoice','fixture owner designation',now()+interval '2 hours',true);
 INSERT INTO auth.mfa_factors(user_id,factor_type,status) VALUES(actor,'totp','verified');
 UPDATE fin_e3_operations_private.cut_state SET mode='active';
 SELECT current_balance INTO ba FROM public.financial_accounts WHERE id=a;
 SELECT current_balance INTO bb FROM public.financial_accounts WHERE id=b;
 SELECT current_balance INTO bc FROM public.financial_accounts WHERE id=card;
 SELECT count(*) INTO n FROM public.financial_entries;SELECT count(*) INTO m FROM public.financial_movements;
 EXECUTE 'SET LOCAL ROLE authenticated';
 th:=public.fin_e3_request_operation_v1(t,'transfer',tp)->>'payload_hash';
 ih:=public.fin_e3_request_operation_v1(i,'invoice',ip)->>'payload_hash';
 BEGIN INSERT INTO fin_e3_operations_private.cut_permits VALUES(pg_current_xact_id(),i);RAISE EXCEPTION 'unexpected permit grant';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('pagar','Transferência para Banco',11.19,d,a);RAISE EXCEPTION 'unexpected legacy transfer';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GR01 protected entry requires coordinated operation' THEN RAISE;END IF;END;
 BEGIN INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date) VALUES(e,b,31.27,d);RAISE EXCEPTION 'unexpected generic card payment';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GR01 protected movement requires coordinated operation' THEN RAISE;END IF;END;
 BEGIN UPDATE public.financial_entries SET payment_date=d WHERE id=e;RAISE EXCEPTION 'unexpected direct payment date';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GR01 protected entry requires coordinated operation' THEN RAISE;END IF;END;
 BEGIN UPDATE public.financial_accounts SET type='banco' WHERE id=card;RAISE EXCEPTION 'unexpected card reclassification';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GR01 card identity requires review' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 UPDATE fin_e3_operations_private.requests SET requested_at=clock_timestamp()-interval '20 seconds' WHERE id IN(t,i);
 epoch:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 PERFORM set_config('fin_fixture.aal','aal2',true);PERFORM set_config('fin_fixture.amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',epoch-2))::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM public.fin_e3_decide_operation_v1(t,actor,sess,'transfer',th,true);
 result:=public.fin_e3_apply_operation_v1(t);
 IF result->>'contract' IS DISTINCT FROM 'fin-e3-operation-v1' THEN RAISE EXCEPTION 'protected transfer receipt missing';END IF;
 PERFORM set_config('fin_fixture.amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',epoch-1))::text,true);
 PERFORM public.fin_e3_decide_operation_v1(i,actor,sess,'invoice',ih,true);
 result:=public.fin_e3_apply_operation_v1(i);
 IF result->>'contract' IS DISTINCT FROM 'fin-e3-operation-v1' THEN RAISE EXCEPTION 'protected invoice receipt missing';END IF;
 BEGIN INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date) VALUES(e,b,1,d);RAISE EXCEPTION 'unexpected post-apply permit';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GR01 protected movement requires coordinated operation' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 IF EXISTS(SELECT 1 FROM fin_e3_operations_private.cut_permits) OR (SELECT count(*) FROM public.financial_entries)<>n+2 OR (SELECT count(*) FROM public.financial_movements)<>m+3 OR (SELECT current_balance FROM public.financial_accounts WHERE id=a)<>ba-11.19 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>bb+11.19-31.27 OR (SELECT current_balance FROM public.financial_accounts WHERE id=card)<>bc THEN RAISE EXCEPTION 'protected financial readback mismatch';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.production_closings WHERE id=closing AND status='pago') OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=e AND value_paid=31.27 AND payment_date=d AND purchase_order_id=purchase) THEN RAISE EXCEPTION 'linked purchase/production lost';END IF;
 -- Non-card CRM receipt remains legitimate. Pause preserves guard.
 UPDATE fin_e3_operations_private.cut_state SET mode='paused';
 INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date) VALUES(sale,b,20,d);
 IF NOT EXISTS(SELECT 1 FROM public.contacts WHERE id=contact AND lifetime_value=20 AND paid_orders_count=1) THEN RAISE EXCEPTION 'CRM receipt lost';END IF;
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.fin_gr01_cut_status_v1()->>'mode' IS DISTINCT FROM 'paused' OR public.fin_e3_operation_status_v1(i)->>'state' IS DISTINCT FROM 'executed' THEN RAISE EXCEPTION 'pause recovery lost';END IF;
 BEGIN PERFORM public.fin_e3_request_operation_v1(gen_random_uuid(),'transfer',tp);RAISE EXCEPTION 'unexpected paused request';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GR01 cut not active' THEN RAISE;END IF;END;
 BEGIN INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date) VALUES(e,b,1,d);RAISE EXCEPTION 'unexpected paused legacy payment';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GR01 protected movement requires coordinated operation' THEN RAISE;END IF;END;
 EXECUTE 'RESET ROLE';
 RAISE NOTICE 'PASS GR01 staged install, owner transfer/invoice, seven Core triggers, legacy guard, private permit and paused recovery';
END $cut$;
ROLLBACK;
