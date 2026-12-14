-- FIN-OP03 E04.5.3: full historical settlement of an existing purchase obligation.
-- Preserve original principal, actual cash, account balances and import identities.
ALTER TABLE public.financial_entries ADD COLUMN value_historical_settlement numeric(20,2) NOT NULL DEFAULT 0 CHECK (value_historical_settlement>=0);
CREATE TABLE fin_settlement_private.historical_purchase_settlements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 entry_id uuid NOT NULL REFERENCES public.financial_entries(id) ON DELETE RESTRICT,
 source_entry_id uuid REFERENCES public.financial_entries(id) ON DELETE RESTRICT,
 principal numeric(20,2) NOT NULL CHECK(principal>0),
 source_paid numeric(20,2),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 2000),
 recorded_by uuid NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 reversed_at timestamptz,
 reversed_by uuid,
 reversal_reason text,
 CHECK(entry_id IS DISTINCT FROM source_entry_id),
 CHECK((source_entry_id IS NULL AND source_paid IS NULL) OR (source_entry_id IS NOT NULL AND source_paid>=principal AND source_paid-principal<=0.02))
);
CREATE UNIQUE INDEX historical_purchase_active_target ON fin_settlement_private.historical_purchase_settlements(entry_id) WHERE reversed_at IS NULL;
CREATE UNIQUE INDEX historical_purchase_active_source ON fin_settlement_private.historical_purchase_settlements(source_entry_id) WHERE reversed_at IS NULL AND source_entry_id IS NOT NULL;
ALTER TABLE fin_settlement_private.historical_purchase_settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_settlement_private.historical_purchase_settlements FROM PUBLIC,anon,authenticated,service_role;
COMMENT ON COLUMN public.financial_entries.value_historical_settlement IS 'Principal recognized as historically settled, not new cash or bank reconciliation. Separate from value_paid and supplier credit.';

CREATE FUNCTION public.guard_historical_purchase_entry() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE expected numeric; source_locked boolean;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.value_historical_settlement<>0 THEN RAISE EXCEPTION 'Use a regularização histórica oficial.'; END IF;
  RETURN NEW;
 END IF;
 SELECT coalesce(sum(principal),0) INTO expected FROM fin_settlement_private.historical_purchase_settlements WHERE entry_id=OLD.id AND reversed_at IS NULL;
 SELECT EXISTS(SELECT 1 FROM fin_settlement_private.historical_purchase_settlements WHERE source_entry_id=OLD.id AND reversed_at IS NULL) INTO source_locked;
 IF TG_OP='DELETE' THEN
  IF expected>0 OR source_locked THEN RAISE EXCEPTION 'Regularização histórica vinculada: preserve o lançamento.'; END IF;
  RETURN OLD;
 END IF;
 IF NEW.value_historical_settlement IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Use a regularização histórica oficial.'; END IF;
 IF expected>0 OR OLD.value_historical_settlement>0 OR source_locked THEN
  IF ROW(NEW.value,NEW.value_paid,NEW.value_supplier_credit,NEW.type,NEW.lifecycle_status,NEW.account_id,NEW.contact_id,NEW.order_id,NEW.purchase_order_id,NEW.external_freight_purchase_order_id,NEW.purchase_installment_number,NEW.due_date,NEW.payment_date,NEW.is_conciliated)
     IS DISTINCT FROM ROW(OLD.value,OLD.value_paid,OLD.value_supplier_credit,OLD.type,OLD.lifecycle_status,OLD.account_id,OLD.contact_id,OLD.order_id,OLD.purchase_order_id,OLD.external_freight_purchase_order_id,OLD.purchase_installment_number,OLD.due_date,OLD.payment_date,OLD.is_conciliated)
     OR (source_locked AND NEW.category_id IS DISTINCT FROM OLD.category_id)
  THEN RAISE EXCEPTION 'Regularização histórica vinculada: reverta antes de alterar o fato financeiro.'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_historical_purchase_entry() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_historical_purchase_entry BEFORE INSERT OR UPDATE OR DELETE ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION public.guard_historical_purchase_entry();

CREATE FUNCTION public.guard_historical_purchase_movement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ids uuid[];
BEGIN
 IF TG_OP='INSERT' THEN ids:=ARRAY[NEW.entry_id];
 ELSIF TG_OP='DELETE' THEN ids:=ARRAY[OLD.entry_id];
 ELSE
  IF ROW(NEW.entry_id,NEW.account_id,NEW.value,NEW.movement_date) IS NOT DISTINCT FROM ROW(OLD.entry_id,OLD.account_id,OLD.value,OLD.movement_date) THEN RETURN NEW; END IF;
  ids:=ARRAY[OLD.entry_id,NEW.entry_id];
 END IF;
 PERFORM 1 FROM public.financial_entries WHERE id=ANY(ids) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM fin_settlement_private.historical_purchase_settlements WHERE reversed_at IS NULL AND (entry_id=ANY(ids) OR source_entry_id=ANY(ids))) THEN
  RAISE EXCEPTION 'Quitação histórica vinculada: não criar nem alterar movimento. Reverta a regularização primeiro.';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_historical_purchase_movement() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_historical_purchase_movement BEFORE INSERT OR UPDATE OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.guard_historical_purchase_movement();

CREATE FUNCTION public.register_historical_purchase_settlement(p_entry_id uuid,p_source_entry_id uuid,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); t public.financial_entries%ROWTYPE; s public.financial_entries%ROWTYPE; old fin_settlement_private.historical_purchase_settlements%ROWTYPE; result_id uuid; actual numeric;
BEGIN
 IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required' USING ERRCODE='42501'; END IF;
 IF p_entry_id IS NULL OR p_entry_id=p_source_entry_id OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Informe a obrigação e a evidência da quitação.'; END IF;
 PERFORM 1 FROM public.financial_entries WHERE id IN(p_entry_id,p_source_entry_id) ORDER BY id FOR UPDATE;
 SELECT * INTO t FROM public.financial_entries WHERE id=p_entry_id;
 SELECT * INTO old FROM fin_settlement_private.historical_purchase_settlements WHERE entry_id=p_entry_id AND reversed_at IS NULL;
 IF FOUND THEN
  IF old.source_entry_id IS DISTINCT FROM p_source_entry_id OR old.reason IS DISTINCT FROM btrim(p_reason) OR t.value_historical_settlement IS DISTINCT FROM old.principal THEN RAISE EXCEPTION 'Regularização já existente; confira antes de repetir.'; END IF;
  RETURN jsonb_build_object('id',old.id,'entry_id',t.id,'historical',old.principal,'remaining',0,'already_applied',true);
 END IF;
 IF t.id IS NULL OR t.type<>'pagar' OR t.lifecycle_status<>'active' OR t.purchase_order_id IS NULL OR t.account_id IS NOT NULL OR t.order_id IS NOT NULL
 OR t.value<=0 OR t.value<>round(t.value,2) OR t.value_paid<>0 OR t.value_supplier_credit<>0 OR t.value_historical_settlement<>0 OR t.is_conciliated OR t.payment_date IS NOT NULL
 OR t.due_date IS NULL OR t.due_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=t.id)
 THEN RAISE EXCEPTION 'Somente parcelas de compras vencidas ou com vencimento hoje, sem conta vinculada, baixa ou crédito, podem ser regularizadas.'; END IF;
 IF p_source_entry_id IS NOT NULL THEN
  SELECT * INTO s FROM public.financial_entries WHERE id=p_source_entry_id;
  SELECT coalesce(sum(value),0) INTO actual FROM public.financial_movements WHERE entry_id=p_source_entry_id;
  IF s.id IS NULL OR s.type<>'pagar' OR s.lifecycle_status<>'active' OR s.purchase_order_id IS NOT NULL OR s.order_id IS NOT NULL OR s.external_freight_purchase_order_id IS NOT NULL
   OR t.contact_id IS NULL OR s.contact_id IS DISTINCT FROM t.contact_id OR s.value_paid<>s.value OR s.value_supplier_credit<>0 OR s.value_historical_settlement<>0 OR actual<>s.value_paid
   OR s.value_paid<t.value OR s.value_paid-t.value>0.02 OR s.value_paid<>round(s.value_paid,2)
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=s.id AND (movement_date IS NULL OR movement_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date))
   OR EXISTS(SELECT 1 FROM public.financial_order_links WHERE financial_entry_id=s.id)
   OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries WHERE financial_entry_id=s.id)
   OR EXISTS(SELECT 1 FROM public.production_salary_card_allocations WHERE (source_entry_id=s.id OR target_entry_id=s.id) AND reversed_at IS NULL)
   OR EXISTS(SELECT 1 FROM public.financial_categories WHERE id=s.category_id AND lower(btrim(name))='salários')
   OR EXISTS(SELECT 1 FROM fin_settlement_private.historical_purchase_settlements WHERE source_entry_id=s.id AND reversed_at IS NULL)
  THEN RAISE EXCEPTION 'Pagamento existente incompatível ou já utilizado. Confirme fornecedor, valor e vínculo.'; END IF;
 END IF;
 INSERT INTO fin_settlement_private.historical_purchase_settlements(entry_id,source_entry_id,principal,source_paid,reason,recorded_by)
 VALUES(t.id,p_source_entry_id,t.value,CASE WHEN p_source_entry_id IS NOT NULL THEN s.value_paid ELSE NULL END,btrim(p_reason),actor) RETURNING id INTO result_id;
 UPDATE public.financial_entries SET value_historical_settlement=t.value,notes=concat_ws(E'\n',nullif(notes,''),format('FIN — Quitação histórica %s: %s. %s. Sem nova movimentação nem conciliação bancária.',result_id,btrim(p_reason),CASE WHEN p_source_entry_id IS NULL THEN 'Declaração do proprietário; pagamento individual não identificado' ELSE format('Pagamento existente %s; valor %s; diferença documental %s',s.id,s.value_paid,s.value_paid-t.value) END)),updated_at=now() WHERE id=t.id;
 RETURN jsonb_build_object('id',result_id,'entry_id',t.id,'historical',t.value,'remaining',0,'already_applied',false);
END $$;
REVOKE ALL ON FUNCTION public.register_historical_purchase_settlement(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.register_historical_purchase_settlement(uuid,uuid,text) TO authenticated;

CREATE FUNCTION public.reverse_historical_purchase_settlement(p_entry_id uuid,p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); h fin_settlement_private.historical_purchase_settlements%ROWTYPE; t public.financial_entries%ROWTYPE;
BEGIN
 IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required' USING ERRCODE='42501'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Informe o motivo da reversão.'; END IF;
 SELECT * INTO h FROM fin_settlement_private.historical_purchase_settlements WHERE entry_id=p_entry_id AND reversed_at IS NULL;
 IF h.id IS NULL THEN RAISE EXCEPTION 'Nenhuma regularização histórica ativa.'; END IF;
 PERFORM 1 FROM public.financial_entries WHERE id IN(h.entry_id,h.source_entry_id) ORDER BY id FOR UPDATE;
 SELECT * INTO h FROM fin_settlement_private.historical_purchase_settlements WHERE id=h.id AND reversed_at IS NULL FOR UPDATE;
 IF h.id IS NULL THEN RAISE EXCEPTION 'Regularização alterada; atualize a consulta.'; END IF;
 SELECT * INTO t FROM public.financial_entries WHERE id=h.entry_id;
 IF t.value_historical_settlement IS DISTINCT FROM h.principal OR t.value_paid<>0 OR t.value_supplier_credit<>0 OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=t.id) THEN RAISE EXCEPTION 'Regularização divergente.'; END IF;
 UPDATE fin_settlement_private.historical_purchase_settlements SET reversed_at=now(),reversed_by=actor,reversal_reason=btrim(p_reason) WHERE id=h.id;
 UPDATE public.financial_entries SET value_historical_settlement=0,notes=concat_ws(E'\n',nullif(notes,''),format('FIN — Regularização histórica %s revertida: %s. Sem movimentação de caixa.',h.id,btrim(p_reason))),updated_at=now() WHERE id=t.id;
 RETURN jsonb_build_object('id',h.id,'entry_id',t.id,'historical',0,'remaining',t.value);
END $$;
REVOKE ALL ON FUNCTION public.reverse_historical_purchase_settlement(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.reverse_historical_purchase_settlement(uuid,text) TO authenticated;
