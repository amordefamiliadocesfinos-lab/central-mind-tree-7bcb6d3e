\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database()<>'fin_e3_disposable' THEN RAISE EXCEPTION 'disposable only'; END IF; END $$;
-- Synthetic counterpart of the production capability catalog. Never run against production.
CREATE TABLE public.app_admin_capabilities(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 capability text NOT NULL,active boolean NOT NULL DEFAULT true,granted_by_auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),revoked_at timestamptz,
 CONSTRAINT app_admin_capabilities_capability_check CHECK(capability IN('provision_users','nucleo_manage','shopee_manage_cycle_policy')),
 CHECK((active AND revoked_at IS NULL) OR NOT active)
);
ALTER TABLE public.app_admin_capabilities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_admin_capabilities FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.app_admin_capabilities TO authenticated;
CREATE POLICY app_admin_capabilities_select_own ON public.app_admin_capabilities FOR SELECT TO authenticated USING(auth_user_id=auth.uid() AND active AND revoked_at IS NULL);
CREATE UNIQUE INDEX app_admin_capabilities_active_uidx ON public.app_admin_capabilities(auth_user_id,capability) WHERE active;
\ir ../../docs/architecture/proposals/FIN_OP02_CARD_REVIEWED_RESIDUAL_NAO_APLICAR.sql
-- Synthetic Auth row for the fixed deployment designation, in this disposable DB only.
INSERT INTO auth.users VALUES('701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid,false);
INSERT INTO public.app_users(auth_user_id,role,access_model,is_active) VALUES('701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid,'Administrador','legacy',true);
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES
 ('701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid,'nucleo_manage'),('701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid,'provision_users');
\ir ../../drizzle/migrations/0027_fin_g3_owner_policy.sql

-- Additional minimal purchase relations for the real billing function.
CREATE TABLE public.contacts(id uuid PRIMARY KEY,name text);
CREATE TABLE public.purchase_orders(id uuid PRIMARY KEY,internal_purchase_number text,status text,billing_status text,billed_at timestamptz,updated_at timestamptz,supplier_contact_id uuid,freight_amount numeric);
CREATE TABLE public.purchase_order_items(purchase_order_id uuid,ordered_purchase_qty numeric,unit_price numeric);
CREATE TABLE public.purchase_final_closures(purchase_order_id uuid,effective_amount numeric);
ALTER TABLE public.financial_entries ADD COLUMN IF NOT EXISTS purchase_installment_number integer, ADD COLUMN IF NOT EXISTS payment_method text, ADD COLUMN IF NOT EXISTS document_number text;
CREATE UNIQUE INDEX fixture_purchase_installment_unique ON public.financial_entries(purchase_order_id,purchase_installment_number) WHERE purchase_order_id IS NOT NULL;
CREATE OR REPLACE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql AS $$ SELECT role FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active LIMIT 1 $$;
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
CREATE TRIGGER fixture_purchase_guard BEFORE DELETE OR UPDATE ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_financial_entry();
\ir ../../drizzle/migrations/0039_fin02_card_purchase_link.sql
REVOKE ALL ON FUNCTION public.register_purchase_billing(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.register_purchase_billing(uuid,jsonb) TO authenticated,service_role;

DO $test$
DECLARE actor uuid:='701c0612-a2da-4a8e-b9f1-4322d801ca8c'; sess uuid:=gen_random_uuid();
 card uuid:='00000000-0000-0000-0000-000000000013'; bank uuid:='00000000-0000-0000-0000-000000000012';
 supplier uuid:=gen_random_uuid(); pc1 uuid:=gen_random_uuid(); pc2 uuid:=gen_random_uuid(); pc3 uuid:=gen_random_uuid(); cat uuid;
 d date:='2029-01-10'; due date:='2029-02-10'; rid uuid:=gen_random_uuid(); h text; h2 text; ordinary jsonb; res jsonb; ent1 uuid; ent2 uuid; payload jsonb; rows jsonb; n bigint; m bigint; balances jsonb;
BEGIN
 SELECT id INTO STRICT cat FROM public.financial_categories WHERE name='Fixture expense';
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '1 hour');
 INSERT INTO public.contacts VALUES(supplier,'Synthetic supplier');
 INSERT INTO public.purchase_orders(id,internal_purchase_number,status,billing_status,supplier_contact_id,freight_amount)
 VALUES(pc1,'FIX-1','confirmado','pending',supplier,0),(pc2,'FIX-2','confirmado','pending',supplier,0),(pc3,'FIX-3','confirmado','pending',supplier,0);
 INSERT INTO public.purchase_order_items VALUES(pc1,1,38.75),(pc2,1,67.23),(pc3,1,67.23);
 SELECT count(*) INTO n FROM public.financial_entries;
 SELECT count(*) INTO m FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 h:=fin_e3_card_private.statement_hash(card,d,38.75,'pagar','Fixture supplier first','FIN02-FIRST');
 h2:=fin_e3_card_private.statement_hash(card,d,67.23,'pagar','Fixture supplier reverse','FIN02-REVERSE');
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true);PERFORM set_config('fin_fixture.actor',actor::text,true);PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 -- Billing first: the selected card survives and the normal importer cannot duplicate it.
 rows:=jsonb_build_array(jsonb_build_object('installment_number',1,'value',38.75,'due_date',due-5,'payment_method','cartao','account_id',card));
 res:=public.register_purchase_billing(pc1,rows); ent1:=(res->'financial_entry_ids'->>0)::uuid;
 IF (public.register_purchase_billing(pc1,rows)->>'already_invoiced')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'billing replay mismatch'; END IF;
 ordinary:=jsonb_build_array(jsonb_build_object('mode','new','type','pagar','hash',h,'description','Fixture supplier first','external_id','FIN02-FIRST','movement_date',d,'value',38.75,'category_id',cat));
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',ordinary);RAISE EXCEPTION 'unexpected duplicate import';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'possible existing card purchase requires review' THEN RAISE; END IF;END;
 payload:=jsonb_build_array(jsonb_build_object('mode','link','source_date',d,'amount',38.75,'description','Fixture supplier first','external_id','FIN02-FIRST','hash',h,'category_id',cat,'entry_id',ent1,'due_date',due));
 PERFORM public.fin_g3_prepare_owner_residual_v1(rid,card,'fixture.ofx',repeat('a',64),payload);
 res:=public.fin_op02_apply_reviewed_residual_v1(rid);
 IF (res->>'new_count')::int<>0 OR (public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',ordinary)->>'new_count')::int<>0 THEN RAISE EXCEPTION 'linked purchase replay duplicated'; END IF;
 -- OFX first: bill against the original entry, with no new obligation.
 ordinary:=jsonb_build_array(jsonb_build_object('mode','new','type','pagar','hash',h2,'description','Fixture supplier reverse','external_id','FIN02-REVERSE','movement_date',d,'value',67.23,'category_id',cat));
 res:=public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',ordinary);ent2:=(res->'rows'->0->>'entry_id')::uuid;
 rows:=jsonb_build_array(jsonb_build_object('installment_number',1,'value',67.23,'due_date',due,'payment_method','cartao','account_id',card));
 BEGIN PERFORM public.register_purchase_billing(pc2,rows);RAISE EXCEPTION 'unexpected duplicate billing';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Já existe possível parcela no cartão. Vincule o lançamento ou confirme uma compra distinta.' THEN RAISE; END IF;END;
 rows:=jsonb_build_array(jsonb_build_object('installment_number',1,'value',67.23,'due_date',due,'payment_method','cartao','account_id',card,'existing_entry_id',ent2));
 res:=public.register_purchase_billing(pc2,rows);
 IF (res->'financial_entry_ids'->>0)::uuid IS DISTINCT FROM ent2 THEN RAISE EXCEPTION 'reverse link changed identity';END IF;
 BEGIN PERFORM public.register_purchase_billing(pc3,jsonb_build_array(jsonb_build_object('installment_number',1,'value',67.23,'due_date',due,'payment_method','cartao','account_id',bank))); RAISE EXCEPTION 'unexpected bank selection';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Cartão financeiro inválido ou inativo.' THEN RAISE; END IF;END;
 BEGIN PERFORM public.register_purchase_billing(pc3,rows);RAISE EXCEPTION 'unexpected second link';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Parcela de cartão selecionada mudou ou não corresponde à compra.' THEN RAISE; END IF;END;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.financial_entries)<>n+2 OR (SELECT count(*) FROM public.financial_movements)<>m OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'cash or duplicate invariant failed';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=ent1 AND purchase_order_id=pc1 AND purchase_installment_number=1 AND account_id=card AND payment_method='cartao' AND due_date=due AND original_due_date=due-5 AND import_hash=h AND value_paid=0)
 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=ent2 AND purchase_order_id=pc2 AND purchase_installment_number=1 AND account_id=card AND payment_method='cartao' AND due_date=due AND original_due_date=d AND import_hash=h2 AND value_paid=0)
 OR (SELECT count(*) FROM public.purchase_orders WHERE id IN(pc1,pc2) AND billing_status='invoiced')<>2 THEN RAISE EXCEPTION 'purchase/card readback failed'; END IF;
 RAISE NOTICE 'PASS FIN-02: billing-first, import-first, duplicate rejection, invoice due-date correction, replay, card validation, no cash or duplicate obligation';
END $test$;

\ir ../../drizzle/migrations/0040_fin02_complete_linked_installments.sql
DO $partial$
DECLARE actor uuid:='701c0612-a2da-4a8e-b9f1-4322d801ca8c'; sess uuid:=gen_random_uuid();
 card uuid:='00000000-0000-0000-0000-000000000013'; bank uuid:='00000000-0000-0000-0000-000000000012';
 supplier uuid:=gen_random_uuid(); pc uuid:=gen_random_uuid(); otherpc uuid:=gen_random_uuid(); first_id uuid; second_id uuid; other_id uuid; mid uuid;
 d date:='2029-06-10'; due date:='2029-07-17'; h text; h2 text; cat uuid; rows jsonb; res jsonb; old_first jsonb; n bigint; m bigint; balances jsonb;
BEGIN
 SELECT id INTO STRICT cat FROM public.financial_categories WHERE name='Fixture expense';
 INSERT INTO auth.sessions VALUES(sess,actor,now()+interval '1 hour');
 INSERT INTO public.contacts VALUES(supplier,'Synthetic supplier partial');
 INSERT INTO public.purchase_orders(id,internal_purchase_number,status,billing_status,supplier_contact_id,freight_amount)
 VALUES(pc,'FIX-PART','recebido','pending',supplier,0),(otherpc,'FIX-OTHER','confirmado','pending',supplier,0);
 INSERT INTO public.purchase_order_items VALUES(pc,1,3267.82),(otherpc,1,1633.91);
 h:=fin_e3_card_private.statement_hash(card,d,1633.91,'pagar','Fixture partial 1/2','FIN028-FIRST');
 h2:=fin_e3_card_private.statement_hash(card,d+30,1633.91,'pagar','Fixture partial 2/2','FIN028-SECOND');
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,category_id,purchase_order_id,purchase_installment_number,import_source,import_hash,import_transaction_date)
 VALUES('pagar','Fixture partial 1/2',1633.91,due,card,cat,pc,1,'extrato_cartao',h,d) RETURNING id INTO first_id;
 -- Preserve an already settled first installment (including an actual fixture movement).
 INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date) VALUES(first_id,bank,1633.91,due) RETURNING id INTO mid;
 UPDATE public.financial_entries SET payment_date=due,is_conciliated=true WHERE id=first_id;
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,category_id,purchase_order_id,purchase_installment_number)
 VALUES('pagar','Fixture other purchase',1633.91,due+31,card,cat,otherpc,1) RETURNING id INTO other_id;
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,category_id,import_source,import_hash,import_transaction_date)
 VALUES('pagar','Fixture partial 2/2',1633.91,due+31,card,cat,'extrato_cartao',h2,d+30) RETURNING id INTO second_id;
 SELECT to_jsonb(e) INTO old_first FROM public.financial_entries e WHERE id=first_id;
 SELECT count(*) INTO n FROM public.financial_entries; SELECT count(*) INTO m FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 rows:=jsonb_build_array(
 jsonb_build_object('installment_number',1,'value',1633.91,'due_date',due,'payment_method','cartao','account_id',card,'existing_entry_id',first_id),
 jsonb_build_object('installment_number',2,'value',1633.91,'due_date',due+31,'payment_method','cartao','account_id',card,'existing_entry_id',second_id));
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true); PERFORM set_config('fin_fixture.actor',actor::text,true); PERFORM set_config('fin_fixture.session',sess::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.register_purchase_billing(pc,rows #- '{0,existing_entry_id}');RAISE EXCEPTION 'unexpected omission';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Preserve todas as parcelas já vinculadas, com seus identificadores, valores, vencimentos e cartão.' THEN RAISE; END IF; END;
 BEGIN PERFORM public.register_purchase_billing(pc,jsonb_set(rows,'{0,due_date}',to_jsonb(due+1)));RAISE EXCEPTION 'unexpected changed due';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Preserve todas as parcelas já vinculadas, com seus identificadores, valores, vencimentos e cartão.' THEN RAISE; END IF; END;
 BEGIN PERFORM public.register_purchase_billing(pc,jsonb_set(rows,'{1,existing_entry_id}',to_jsonb(other_id)));RAISE EXCEPTION 'unexpected foreign link';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Parcela de cartão selecionada mudou ou não corresponde à compra.' THEN RAISE; END IF; END;
 res:=public.register_purchase_billing(pc,rows);
 IF res->>'billing_status'<>'invoiced' OR res->'financial_entry_ids'<>jsonb_build_array(first_id,second_id) THEN RAISE EXCEPTION 'partial completion identity mismatch'; END IF;
 IF (public.register_purchase_billing(pc,rows)->>'already_invoiced')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'partial replay mismatch'; END IF;
 EXECUTE 'RESET ROLE';
 IF (SELECT to_jsonb(e) FROM public.financial_entries e WHERE id=first_id) IS DISTINCT FROM old_first
 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=second_id AND purchase_order_id=pc AND purchase_installment_number=2 AND import_hash=h2)
 OR NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE id=mid AND entry_id=first_id AND value=1633.91)
 OR (SELECT count(*) FROM public.financial_entries)<>n
 OR (SELECT count(*) FROM public.financial_movements)<>m
 OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances
 THEN RAISE EXCEPTION 'partial completion mutated existing paid entry or cash'; END IF;
 RAISE NOTICE 'PASS FIN-02.8: partial purchase completed using original paid and imported installments; omission, changed date and foreign purchase rejected; replay and cash invariant';
END $partial$;

-- FIN: ordinary editing of the due date of an unpaid installment on a received purchase.
-- This fixture uses the existing disposable authentication functions, never production identity.
ALTER TABLE public.financial_entries ADD COLUMN IF NOT EXISTS value_supplier_credit numeric NOT NULL DEFAULT 0;
\ir ../../drizzle/migrations/0044_fin_purchase_due_date_edit.sql
-- The inherited fixture auth.role() returns NULL; model the synthetic JWT role only in this rollback fixture.
CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $role$ SELECT nullif(current_setting('fin_fixture.jwt_role',true),'') $role$;
-- Mirror production Auth schema access in this disposable fixture only.
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid(),auth.role() TO authenticated;
GRANT SELECT,UPDATE,DELETE ON public.financial_entries TO authenticated;
GRANT SELECT ON public.financial_movements,public.app_users TO authenticated;
DO $due$
DECLARE actor uuid:='701c0612-a2da-4a8e-b9f1-4322d801ca8c'; pc uuid; paid_id uuid; open_id uuid; prev_due date; new_due date; old_first jsonb; old_entry jsonb; balances jsonb; old_purchase jsonb; n bigint; m bigint;
BEGIN
 SELECT id INTO STRICT pc FROM public.purchase_orders WHERE internal_purchase_number='FIX-PART' AND status='recebido' AND billing_status='invoiced';
 SELECT id,to_jsonb(e) INTO STRICT paid_id,old_first FROM public.financial_entries e WHERE purchase_order_id=pc AND purchase_installment_number=1;
 SELECT id,due_date INTO STRICT open_id,prev_due FROM public.financial_entries WHERE purchase_order_id=pc AND purchase_installment_number=2;
 new_due:=prev_due+1;
 SELECT to_jsonb(e) INTO STRICT old_entry FROM public.financial_entries e WHERE id=open_id;
 SELECT to_jsonb(p) INTO STRICT old_purchase FROM public.purchase_orders p WHERE id=pc;
 SELECT count(*) INTO n FROM public.financial_entries; SELECT count(*) INTO m FROM public.financial_movements; SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 PERFORM set_config('app.purchase_regularization_authorized','0',true);
 PERFORM set_config('fin_fixture.jwt_role','authenticated',true);
 PERFORM set_config('fin_fixture.actor',gen_random_uuid()::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN UPDATE public.financial_entries SET due_date=new_due WHERE id=open_id; RAISE EXCEPTION 'unexpected non-admin correction'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'A correção do vencimento exige administrador autenticado.' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('fin_fixture.actor',actor::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN UPDATE public.financial_entries SET due_date=new_due,value=value+1 WHERE id=open_id; RAISE EXCEPTION 'unexpected value correction'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Valor da obrigação da compra exige regularização explícita.' THEN RAISE; END IF; END;
 BEGIN UPDATE public.financial_entries SET due_date=new_due WHERE id=paid_id; RAISE EXCEPTION 'unexpected paid correction'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Somente parcelas ativas, sem baixa, crédito ou conciliação podem ter o vencimento editado.' THEN RAISE; END IF; END;
 BEGIN UPDATE public.financial_entries SET due_date=new_due,purchase_installment_number=3 WHERE id=open_id; RAISE EXCEPTION 'unexpected structural change'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Vínculo estrutural da obrigação da compra não pode ser alterado.' THEN RAISE; END IF; END;
 UPDATE public.financial_entries SET due_date=new_due,notes='Correção de teste' WHERE id=open_id;
 EXECUTE 'RESET ROLE';
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=open_id AND due_date=new_due AND original_due_date=COALESCE((old_entry->>'original_due_date')::date,prev_due) AND notes LIKE '%FIN: correção de vencimento%' AND notes LIKE '%Correção de teste%')
 OR (SELECT to_jsonb(e)-ARRAY['due_date','original_due_date','notes','updated_at'] FROM public.financial_entries e WHERE id=open_id) IS DISTINCT FROM (old_entry-ARRAY['due_date','original_due_date','notes','updated_at'])
 OR (SELECT to_jsonb(e) FROM public.financial_entries e WHERE id=paid_id) IS DISTINCT FROM old_first
 OR (SELECT to_jsonb(p) FROM public.purchase_orders p WHERE id=pc) IS DISTINCT FROM old_purchase
 OR (SELECT count(*) FROM public.financial_entries)<>n OR (SELECT count(*) FROM public.financial_movements)<>m
 OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'due date correction invariant failed'; END IF;
 RAISE NOTICE 'PASS FIN: received purchase due date edit, admin only, paid/value/structure rejected, original history and cash preserved';
END $due$;
ROLLBACK;
