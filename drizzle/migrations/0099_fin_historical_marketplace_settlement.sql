-- FIN-OP MP-F01.5 / #1803. Recognition of pre-opening marketplace releases.
-- No cash posting. Single-operation, fully approved, delivered, no-refund sales only.
-- Explicit bank/shop mapping is provisioned separately by an authorized database administrator.
CREATE TABLE fin_settlement_private.marketplace_historical_bank_scope (
 channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
 bank_id uuid NOT NULL REFERENCES public.financial_accounts(id),
 evidence text NOT NULL CHECK(length(btrim(evidence)) BETWEEN 1 AND 2000),
 recorded_by_db text NOT NULL DEFAULT session_user,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(channel_account_id,bank_id)
);
CREATE TABLE fin_settlement_private.historical_marketplace_settlements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 entry_id uuid NOT NULL REFERENCES public.financial_entries(id),
 order_id uuid NOT NULL REFERENCES public.orders(id),
 platform_id uuid NOT NULL REFERENCES public.digital_platforms(id),
 channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
 bank_id uuid NOT NULL REFERENCES public.financial_accounts(id),
 external_order_id text NOT NULL CHECK(length(btrim(external_order_id)) BETWEEN 1 AND 128),
 operation_id text NOT NULL CHECK(length(btrim(operation_id)) BETWEEN 1 AND 128),
 original_value numeric NOT NULL CHECK(original_value>0),
 original_due_date date NOT NULL,
 original_order_due_date date,
 original_order_payment_status text NOT NULL,
 principal numeric(20,2) NOT NULL CHECK(principal>0),
 gross numeric(20,2) NOT NULL CHECK(gross>=principal),
 release_date date NOT NULL,
 opening_date date NOT NULL CHECK(release_date<opening_date),
 evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object'),
 recorded_by uuid,
 recorded_by_db text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 reversed_at timestamptz,
 reversed_by uuid,
 reversed_by_db text,
 reversal_reason text,
 CHECK((reversed_at IS NULL AND reversed_by IS NULL AND reversed_by_db IS NULL AND reversal_reason IS NULL)
    OR (reversed_at IS NOT NULL AND reversed_by_db IS NOT NULL AND length(btrim(reversal_reason)) BETWEEN 1 AND 2000))
);
CREATE UNIQUE INDEX historical_mp_active_entry ON fin_settlement_private.historical_marketplace_settlements(entry_id) WHERE reversed_at IS NULL;
CREATE UNIQUE INDEX historical_mp_active_order ON fin_settlement_private.historical_marketplace_settlements(order_id) WHERE reversed_at IS NULL;
CREATE UNIQUE INDEX historical_mp_active_operation ON fin_settlement_private.historical_marketplace_settlements(platform_id,channel_account_id,operation_id) WHERE reversed_at IS NULL;
CREATE UNIQUE INDEX historical_mp_active_bank_operation ON fin_settlement_private.historical_marketplace_settlements(bank_id,operation_id) WHERE reversed_at IS NULL;
CREATE UNIQUE INDEX historical_mp_active_external_order ON fin_settlement_private.historical_marketplace_settlements(platform_id,channel_account_id,external_order_id) WHERE reversed_at IS NULL;
ALTER TABLE fin_settlement_private.marketplace_historical_bank_scope ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_settlement_private.historical_marketplace_settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_settlement_private.marketplace_historical_bank_scope,fin_settlement_private.historical_marketplace_settlements FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.guard_historical_purchase_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE expected numeric; source_locked boolean; marketplace_locked boolean;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.value_historical_settlement<>0 THEN RAISE EXCEPTION 'Use a regularização histórica oficial.'; END IF;
  RETURN NEW;
 END IF;
 SELECT coalesce(sum(principal),0) INTO expected FROM fin_settlement_private.historical_purchase_settlements WHERE entry_id=OLD.id AND reversed_at IS NULL;
 SELECT EXISTS(SELECT 1 FROM fin_settlement_private.historical_purchase_settlements WHERE source_entry_id=OLD.id AND reversed_at IS NULL) INTO source_locked;
 SELECT EXISTS(SELECT 1 FROM fin_settlement_private.historical_marketplace_settlements WHERE entry_id=OLD.id AND reversed_at IS NULL) INTO marketplace_locked;
 SELECT expected+coalesce(sum(principal),0) INTO expected FROM fin_settlement_private.historical_marketplace_settlements WHERE entry_id=OLD.id AND reversed_at IS NULL;
 IF TG_OP='DELETE' THEN
  IF expected>0 OR source_locked THEN RAISE EXCEPTION 'Regularização histórica vinculada: preserve o lançamento.'; END IF;
  RETURN OLD;
 END IF;
 IF NEW.value_historical_settlement IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Use a regularização histórica oficial.'; END IF;
 IF expected>0 OR OLD.value_historical_settlement>0 OR source_locked THEN
  IF ROW(NEW.value,NEW.value_paid,NEW.value_supplier_credit,NEW.type,NEW.lifecycle_status,NEW.account_id,NEW.contact_id,NEW.order_id,NEW.purchase_order_id,NEW.external_freight_purchase_order_id,NEW.purchase_installment_number,NEW.due_date,NEW.payment_date,NEW.is_conciliated)
     IS DISTINCT FROM ROW(OLD.value,OLD.value_paid,OLD.value_supplier_credit,OLD.type,OLD.lifecycle_status,OLD.account_id,OLD.contact_id,OLD.order_id,OLD.purchase_order_id,OLD.external_freight_purchase_order_id,OLD.purchase_installment_number,OLD.due_date,OLD.payment_date,OLD.is_conciliated)
     OR (source_locked AND NEW.category_id IS DISTINCT FROM OLD.category_id)
     OR ((marketplace_locked OR (OLD.type='receber' AND OLD.value_historical_settlement>0)) AND ROW(NEW.platform_id,NEW.channel_account_id,NEW.marketplace_account,NEW.sales_channel,NEW.category_id,NEW.import_external_id) IS DISTINCT FROM ROW(OLD.platform_id,OLD.channel_account_id,OLD.marketplace_account,OLD.sales_channel,OLD.category_id,OLD.import_external_id))
  THEN RAISE EXCEPTION 'Regularização histórica vinculada: reverta antes de alterar o fato financeiro.'; END IF;
 END IF;
 RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.guard_historical_purchase_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE ids uuid[];
BEGIN
 IF TG_OP='INSERT' THEN ids:=ARRAY[NEW.entry_id];
 ELSIF TG_OP='DELETE' THEN ids:=ARRAY[OLD.entry_id];
 ELSE
  IF ROW(NEW.entry_id,NEW.account_id,NEW.value,NEW.movement_date,NEW.import_external_id) IS NOT DISTINCT FROM ROW(OLD.entry_id,OLD.account_id,OLD.value,OLD.movement_date,OLD.import_external_id) THEN RETURN NEW; END IF;
  ids:=ARRAY[OLD.entry_id,NEW.entry_id];
 END IF;
 PERFORM 1 FROM public.financial_entries WHERE context_id=CASE WHEN TG_OP='DELETE' THEN OLD.context_id ELSE NEW.context_id END AND id=ANY(ids) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM fin_settlement_private.historical_purchase_settlements WHERE reversed_at IS NULL AND (entry_id=ANY(ids) OR source_entry_id=ANY(ids))) OR EXISTS(SELECT 1 FROM fin_settlement_private.historical_marketplace_settlements WHERE reversed_at IS NULL AND entry_id=ANY(ids)) THEN
  RAISE EXCEPTION 'Quitação histórica vinculada: não criar nem alterar movimento. Reverta a regularização primeiro.';
 END IF;
 IF TG_OP<>'DELETE' AND NEW.account_id IS NOT NULL AND NEW.import_external_id IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended(NEW.account_id::text||':'||NEW.import_external_id,0)); END IF;
 IF TG_OP<>'DELETE' AND NEW.import_external_id IS NOT NULL AND EXISTS(SELECT 1 FROM fin_settlement_private.historical_marketplace_settlements h WHERE h.reversed_at IS NULL AND h.bank_id=NEW.account_id AND h.operation_id=NEW.import_external_id) THEN RAISE EXCEPTION 'Operação de marketplace já reconhecida no histórico; não importar novamente.'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $function$;

-- The original purchase reversal cannot reverse marketplace recognition.
CREATE FUNCTION fin_settlement_private.register_marketplace_history(
 p_entry_id uuid,p_bank_id uuid,p_external_order_id text,p_operation_id text,
 p_expected_original numeric,p_principal numeric,p_gross numeric,p_release_date date,p_evidence jsonb,p_actor uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'pg_catalog','pg_temp' AS $fn$
DECLARE t public.financial_entries%ROWTYPE; o public.orders%ROWTYPE; b public.financial_accounts%ROWTYPE;
 s public.channel_accounts%ROWTYPE; h fin_settlement_private.historical_marketplace_settlements%ROWTYPE; new_id uuid;
 ctx constant uuid:='10000000-0000-4000-8000-000000000001';
BEGIN
 IF p_entry_id IS NULL OR p_bank_id IS NULL OR p_external_order_id IS NULL OR p_operation_id IS NULL
 OR length(btrim(p_external_order_id)) NOT BETWEEN 1 AND 128 OR length(btrim(p_operation_id)) NOT BETWEEN 1 AND 128
 OR p_external_order_id<>btrim(p_external_order_id) OR p_operation_id<>btrim(p_operation_id)
 OR p_expected_original IS NULL OR p_expected_original<=0 OR p_expected_original::text IN ('NaN','Infinity','-Infinity')
 OR p_principal IS NULL OR p_principal<=0 OR p_principal::text IN ('NaN','Infinity','-Infinity') OR p_principal<>round(p_principal,2)
 OR p_gross IS NULL OR p_gross<p_principal OR p_gross::text IN ('NaN','Infinity','-Infinity') OR p_gross<>round(p_gross,2)
 OR p_release_date IS NULL OR p_release_date>=(now() AT TIME ZONE 'America/Sao_Paulo')::date
 OR p_evidence IS NULL OR jsonb_typeof(p_evidence)<>'object' OR octet_length(p_evidence::text)>16000
 OR p_evidence->>'payment_status' IS DISTINCT FROM 'approved'
 OR p_evidence->>'payment_detail' IS DISTINCT FROM 'accredited'
 OR p_evidence->>'shipment_status' IS DISTINCT FROM 'delivered'
 OR p_evidence->'refunded_amount' IS DISTINCT FROM '0'::jsonb
 OR coalesce(p_evidence->>'sha256','') !~ '^[0-9a-f]{64}$'
 OR length(btrim(coalesce(p_evidence->>'authorization_ref',''))) NOT BETWEEN 1 AND 2000
 OR length(btrim(coalesce(p_evidence->>'match_method',''))) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'Evidência histórica de marketplace incompleta ou inválida.' USING ERRCODE='23514'; END IF;
 SELECT * INTO t FROM public.financial_entries WHERE id=p_entry_id AND context_id=ctx FOR UPDATE;
 IF t.id IS NULL THEN RAISE EXCEPTION 'Recebível empresarial inexistente.'; END IF;
 SELECT * INTO h FROM fin_settlement_private.historical_marketplace_settlements WHERE entry_id=t.id AND reversed_at IS NULL;
 IF FOUND THEN
  IF ROW(h.bank_id,h.external_order_id,h.operation_id,h.original_value,h.principal,h.gross,h.release_date,h.evidence)
   IS DISTINCT FROM ROW(p_bank_id,p_external_order_id,p_operation_id,p_expected_original,p_principal,p_gross,p_release_date,p_evidence)
   OR t.value_historical_settlement<>h.principal OR t.value<>h.principal
  THEN RAISE EXCEPTION 'Regularização histórica já existente; confira conflito.'; END IF;
  RETURN jsonb_build_object('id',h.id,'entry_id',t.id,'historical',h.principal,'remaining',0,'already_applied',true);
 END IF;
 IF t.type<>'receber' OR t.lifecycle_status<>'active' OR t.order_id IS NULL OR t.channel_account_id IS NULL OR t.platform_id IS NULL
 OR t.account_id IS NOT NULL OR t.purchase_order_id IS NOT NULL OR t.external_freight_purchase_order_id IS NOT NULL
 OR t.value IS DISTINCT FROM p_expected_original OR t.value_paid<>0 OR t.value_supplier_credit<>0 OR t.value_historical_settlement<>0
 OR t.is_conciliated OR t.payment_date IS NOT NULL OR t.due_date IS NULL
 OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=t.id)
 OR EXISTS(SELECT 1 FROM public.financial_order_links WHERE financial_entry_id=t.id)
 OR EXISTS(SELECT 1 FROM public.marketplace_settlement_orders WHERE order_id=t.order_id)
 OR EXISTS(SELECT 1 FROM public.economic_financial_attributions WHERE order_id=t.order_id OR financial_entry_id=t.id)
 OR EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.order_id=t.order_id AND x.id<>t.id AND x.type='receber' AND x.lifecycle_status='active')
 THEN RAISE EXCEPTION 'Recebível não elegível ou vínculo concorrente.'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=t.order_id FOR UPDATE;
 SELECT * INTO s FROM public.channel_accounts WHERE id=t.channel_account_id FOR SHARE;
 SELECT * INTO b FROM public.financial_accounts WHERE id=p_bank_id AND context_id=ctx FOR SHARE;
 IF o.id IS NULL OR o.deleted_at IS NOT NULL OR o.operational_status<>'finalized' OR o.payment_status IS DISTINCT FROM 'pendente'
 OR o.channel_account_id IS DISTINCT FROM t.channel_account_id OR o.marketplace_account IS DISTINCT FROM t.marketplace_account
 OR o.financial_account_id IS NOT NULL
 OR s.id IS NULL OR NOT s.is_active OR s.platform_id IS DISTINCT FROM t.platform_id OR t.marketplace_account IS DISTINCT FROM s.name
 OR b.id IS NULL OR NOT b.is_active OR b.type<>'banco' OR b.balance_opening_date IS NULL OR p_release_date>=b.balance_opening_date
 OR NOT EXISTS(SELECT 1 FROM fin_settlement_private.marketplace_historical_bank_scope WHERE channel_account_id=s.id AND bank_id=b.id FOR SHARE)
 THEN RAISE EXCEPTION 'Pedido, loja, banco ou corte histórico incompatível.'; END IF;
 -- Serialize with ordinary movement imports (the bank and the external operation must not already be recognized).
 PERFORM pg_advisory_xact_lock(hashtextextended(b.id::text||':'||p_operation_id,0));
 IF EXISTS(SELECT 1 FROM public.financial_movements WHERE account_id=b.id AND import_external_id=p_operation_id)
 OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_external_id=p_operation_id AND (account_id=b.id OR channel_account_id=s.id) AND lifecycle_status='active')
 OR EXISTS(SELECT 1 FROM public.orders x WHERE x.id<>o.id AND x.channel_account_id=s.id AND x.deleted_at IS NULL AND
    (x.marketplace_metadata->'fin_op_marketplace_v1'->>'mp_operation_id'=p_operation_id OR x.marketplace_metadata->'fin_op_marketplace_v1'->>'mp_report_order_id'=p_external_order_id))
 THEN RAISE EXCEPTION 'Operação externa já registrada; não duplicar recebimento.'; END IF;
 -- Correct principal before the recognition guard locks it. Never change commercial order total.
 UPDATE public.financial_entries SET value=p_principal,due_date=p_release_date,updated_at=now() WHERE id=t.id;
 UPDATE public.orders SET financial_due_date=p_release_date,payment_status='pago',updated_at=now() WHERE id=o.id;
 INSERT INTO fin_settlement_private.historical_marketplace_settlements(entry_id,order_id,platform_id,channel_account_id,bank_id,external_order_id,operation_id,original_value,original_due_date,original_order_due_date,original_order_payment_status,principal,gross,release_date,opening_date,evidence,recorded_by,recorded_by_db)
 VALUES(t.id,o.id,s.platform_id,s.id,b.id,p_external_order_id,p_operation_id,t.value,t.due_date,o.financial_due_date,o.payment_status,p_principal,p_gross,p_release_date,b.balance_opening_date,p_evidence,p_actor,session_user) RETURNING id INTO new_id;
 UPDATE public.financial_entries SET value_historical_settlement=p_principal,notes=concat_ws(E'\n',nullif(notes,''),format('FIN-OP: quitação histórica de marketplace %s, operação %s, liberação documental %s anterior ao corte %s. Sem movimento nem conciliação bancária.',new_id,p_operation_id,p_release_date,b.balance_opening_date)),updated_at=now() WHERE id=t.id;
 RETURN jsonb_build_object('id',new_id,'entry_id',t.id,'historical',p_principal,'remaining',0,'already_applied',false);
END $fn$;

CREATE FUNCTION fin_settlement_private.reverse_marketplace_history(p_entry_id uuid,p_reason text,p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'pg_catalog','pg_temp' AS $fn$
DECLARE h fin_settlement_private.historical_marketplace_settlements%ROWTYPE; t public.financial_entries%ROWTYPE; o public.orders%ROWTYPE;
BEGIN
 IF length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Informe o motivo da reversão.'; END IF;
 SELECT * INTO t FROM public.financial_entries WHERE id=p_entry_id AND context_id='10000000-0000-4000-8000-000000000001'::uuid FOR UPDATE;
 SELECT * INTO h FROM fin_settlement_private.historical_marketplace_settlements WHERE entry_id=p_entry_id AND reversed_at IS NULL FOR UPDATE;
 IF h.id IS NULL OR t.id IS NULL THEN RAISE EXCEPTION 'Nenhuma quitação histórica de marketplace ativa.'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=h.order_id FOR UPDATE;
 IF t.value_historical_settlement<>h.principal OR t.value<>h.principal OR t.value_paid<>0 OR t.value_supplier_credit<>0 OR t.is_conciliated OR t.payment_date IS NOT NULL OR t.order_id IS DISTINCT FROM h.order_id OR t.channel_account_id IS DISTINCT FROM h.channel_account_id OR o.id IS NULL OR o.deleted_at IS NOT NULL OR o.payment_status IS DISTINCT FROM 'pago' OR o.channel_account_id IS DISTINCT FROM h.channel_account_id OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=t.id)
 THEN RAISE EXCEPTION 'Regularização de marketplace divergente.'; END IF;
 UPDATE fin_settlement_private.historical_marketplace_settlements SET reversed_at=now(),reversed_by=p_actor,reversed_by_db=session_user,reversal_reason=btrim(p_reason) WHERE id=h.id;
 UPDATE public.financial_entries SET value_historical_settlement=0,notes=concat_ws(E'\n',nullif(notes,''),format('FIN-OP: quitação histórica marketplace %s revertida: %s. Principal líquido corrigido preservado; sem movimento.',h.id,btrim(p_reason))),updated_at=now() WHERE id=t.id;
 UPDATE public.orders SET payment_status=h.original_order_payment_status,updated_at=now() WHERE id=h.order_id;
 RETURN jsonb_build_object('id',h.id,'entry_id',t.id,'historical',0,'remaining',t.value);
END $fn$;
REVOKE ALL ON FUNCTION fin_settlement_private.register_marketplace_history(uuid,uuid,text,text,numeric,numeric,numeric,date,jsonb,uuid),fin_settlement_private.reverse_marketplace_history(uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Preserve references while a historical marketplace recognition is active.
CREATE FUNCTION fin_settlement_private.guard_marketplace_history_order() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $fn$
BEGIN
 IF EXISTS(SELECT 1 FROM fin_settlement_private.historical_marketplace_settlements WHERE order_id=OLD.id AND reversed_at IS NULL) THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Pedido com quitação histórica de marketplace; reverta primeiro.'; END IF;
  IF ROW(NEW.channel_account_id,NEW.marketplace_account,NEW.channel,NEW.financial_due_date,NEW.payment_status,NEW.financial_account_id,NEW.deleted_at)
   IS DISTINCT FROM ROW(OLD.channel_account_id,OLD.marketplace_account,OLD.channel,OLD.financial_due_date,OLD.payment_status,OLD.financial_account_id,OLD.deleted_at)
  THEN RAISE EXCEPTION 'Pedido com quitação histórica de marketplace; reverta primeiro.'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION fin_settlement_private.guard_marketplace_history_order() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_marketplace_history_order BEFORE UPDATE OR DELETE ON public.orders FOR EACH ROW EXECUTE FUNCTION fin_settlement_private.guard_marketplace_history_order();

-- Authenticated API with the same application administrator authority as the purchase RPC.
CREATE FUNCTION public.register_historical_marketplace_settlement(p_entry_id uuid,p_bank_id uuid,p_external_order_id text,p_operation_id text,p_expected_original numeric,p_principal numeric,p_gross numeric,p_release_date date,p_evidence jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $fn$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required' USING ERRCODE='42501'; END IF;
 RETURN fin_settlement_private.register_marketplace_history(p_entry_id,p_bank_id,p_external_order_id,p_operation_id,p_expected_original,p_principal,p_gross,p_release_date,p_evidence,actor);
END $fn$;
CREATE FUNCTION public.reverse_historical_marketplace_settlement(p_entry_id uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $fn$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required' USING ERRCODE='42501'; END IF;
 RETURN fin_settlement_private.reverse_marketplace_history(p_entry_id,p_reason,actor);
END $fn$;
REVOKE ALL ON FUNCTION public.register_historical_marketplace_settlement(uuid,uuid,text,text,numeric,numeric,numeric,date,jsonb),public.reverse_historical_marketplace_settlement(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.register_historical_marketplace_settlement(uuid,uuid,text,text,numeric,numeric,numeric,date,jsonb),public.reverse_historical_marketplace_settlement(uuid,text) TO authenticated;
