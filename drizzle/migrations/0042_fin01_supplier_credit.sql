-- FIN-01.1: full remaining supplier-return credit; no cash posting or stock writer.
CREATE SCHEMA IF NOT EXISTS fin_settlement_private;
REVOKE ALL ON SCHEMA fin_settlement_private FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.financial_entries ADD COLUMN value_supplier_credit numeric(20,2) NOT NULL DEFAULT 0 CHECK(value_supplier_credit>=0);
CREATE TABLE fin_settlement_private.supplier_credits (
 source_event_id uuid PRIMARY KEY REFERENCES public.p2_four_sealed_events(id) ON DELETE RESTRICT,
 entry_id uuid NOT NULL UNIQUE REFERENCES public.financial_entries(id) ON DELETE RESTRICT,
 principal numeric(20,2) NOT NULL CHECK(principal>0),
 effective_date date NOT NULL,
 evidence text NOT NULL CHECK(btrim(evidence)<>''),
 recorded_by uuid NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE fin_settlement_private.supplier_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_settlement_private.supplier_credits FROM PUBLIC,anon,authenticated,service_role;
COMMENT ON COLUMN public.financial_entries.value_supplier_credit IS 'Noncash supplier return credit applied to principal. Cash remains value_paid; never include credit in cash movements.';
--> statement-breakpoint
CREATE FUNCTION public.guard_supplier_credit_entry() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE applied numeric;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.value_supplier_credit<>0 THEN RAISE EXCEPTION 'Use a rotina de compensação de fornecedor.'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.value_supplier_credit=0 AND NEW.value_supplier_credit=0 THEN RETURN NEW; END IF;
 SELECT coalesce(sum(principal),0) INTO applied FROM fin_settlement_private.supplier_credits WHERE entry_id=OLD.id;
 IF NEW.value_supplier_credit IS DISTINCT FROM applied OR NEW.value_supplier_credit<=0
 OR NEW.value IS DISTINCT FROM OLD.value OR NEW.value_paid IS DISTINCT FROM OLD.value_paid
 OR NEW.type IS DISTINCT FROM 'pagar' OR NEW.lifecycle_status IS DISTINCT FROM 'active'
 OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
 OR NEW.account_id IS DISTINCT FROM OLD.account_id OR NEW.payment_date IS DISTINCT FROM OLD.payment_date
 OR NEW.value_paid+NEW.value_supplier_credit IS DISTINCT FROM NEW.value THEN
  RAISE EXCEPTION 'Obrigação compensada: preserve crédito, principal e histórico de caixa; requer regularização específica.';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_supplier_credit_entry() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_supplier_credit_entry BEFORE INSERT OR UPDATE ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION public.guard_supplier_credit_entry();
--> statement-breakpoint
CREATE FUNCTION public.guard_supplier_credit_movement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE old_id uuid; new_id uuid; e record;
BEGIN
 IF TG_OP<>'INSERT' THEN old_id:=OLD.entry_id; END IF;
 IF TG_OP<>'DELETE' THEN new_id:=NEW.entry_id; END IF;
 -- Serialize against credit registration, including a movement already starting.
 FOR e IN SELECT id,value_supplier_credit FROM public.financial_entries
  WHERE id IN(old_id,new_id) AND purchase_order_id IS NOT NULL ORDER BY id FOR UPDATE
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
END $$;
REVOKE ALL ON FUNCTION public.guard_supplier_credit_movement() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_supplier_credit_movement BEFORE INSERT OR UPDATE OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.guard_supplier_credit_movement();
--> statement-breakpoint
CREATE FUNCTION public.register_supplier_credit(p_entry_id uuid,p_source_event_id uuid,p_value numeric,p_effective_date date,p_evidence text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); e public.financial_entries%ROWTYPE; ev public.p2_four_sealed_events%ROWTYPE;
 c fin_settlement_private.supplier_credits%ROWTYPE; actual_cash numeric;
BEGIN
 IF actor IS NULL OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required'; END IF;
 IF p_entry_id IS NULL OR p_source_event_id IS NULL OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity')
 OR p_value<=0 OR p_value<>round(p_value,2) OR p_value>=1000000000000000000
 OR p_effective_date IS NULL OR p_effective_date>current_date OR nullif(btrim(p_evidence),'') IS NULL THEN
  RAISE EXCEPTION 'Informe crédito, data e evidência válidos.';
 END IF;
 SELECT * INTO STRICT ev FROM public.p2_four_sealed_events WHERE id=p_source_event_id FOR UPDATE;
 SELECT * INTO STRICT e FROM public.financial_entries WHERE id=p_entry_id FOR UPDATE;
 SELECT * INTO c FROM fin_settlement_private.supplier_credits WHERE source_event_id=p_source_event_id;
 IF FOUND THEN
  IF ROW(c.entry_id,c.principal,c.effective_date,c.evidence) IS DISTINCT FROM ROW(p_entry_id,p_value,p_effective_date,btrim(p_evidence)) THEN
   RAISE EXCEPTION 'Crédito da devolução já utilizado.';
  END IF;
  IF e.value_supplier_credit IS DISTINCT FROM c.principal THEN RAISE EXCEPTION 'Projeção de crédito divergente.'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'source_event_id',c.source_event_id,'cash_paid',e.value_paid,'credit',c.principal,'remaining',0,'already_applied',true);
 END IF;
 IF e.type IS DISTINCT FROM 'pagar' OR e.lifecycle_status IS DISTINCT FROM 'active' OR e.purchase_order_id IS NULL
 OR e.value_supplier_credit<>0 OR ev.operation IS DISTINCT FROM 'dispatch' OR ev.reference_type IS DISTINCT FROM 'supplier_return'
 OR ev.reference_id IS DISTINCT FROM e.purchase_order_id OR ev.units IS NULL OR ev.units<=0
 OR ev.previous_balance-ev.new_balance IS DISTINCT FROM ev.units
 OR nullif(btrim(ev.physical_evidence_reference),'') IS NULL THEN RAISE EXCEPTION 'Devolução incompatível com a obrigação.'; END IF;
 SELECT coalesce(sum(value),0) INTO actual_cash FROM public.financial_movements WHERE entry_id=e.id;
 IF e.value_paid IS DISTINCT FROM actual_cash OR actual_cash<0 OR e.value IS NULL OR e.value<>round(e.value,2)
 OR actual_cash<>round(actual_cash,2) OR p_value IS DISTINCT FROM e.value-actual_cash THEN
  RAISE EXCEPTION 'O crédito confirmado deve liquidar exatamente o saldo restante, sem arredondamento.';
 END IF;
 INSERT INTO fin_settlement_private.supplier_credits(source_event_id,entry_id,principal,effective_date,evidence,recorded_by)
 VALUES(p_source_event_id,p_entry_id,p_value,p_effective_date,btrim(p_evidence),actor);
 UPDATE public.financial_entries SET value_supplier_credit=p_value,updated_at=now() WHERE id=e.id;
 RETURN jsonb_build_object('entry_id',e.id,'source_event_id',p_source_event_id,'cash_paid',actual_cash,'credit',p_value,'remaining',0,'already_applied',false);
END $$;
REVOKE ALL ON FUNCTION public.register_supplier_credit(uuid,uuid,numeric,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.register_supplier_credit(uuid,uuid,numeric,date,text) TO authenticated;
