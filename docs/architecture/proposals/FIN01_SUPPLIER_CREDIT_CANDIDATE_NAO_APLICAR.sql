-- FIN-01.1 / FIN-R01: executable candidate for disposable tests only.
-- No production migration, API grant, automatic historical backfill or cash writer.
-- Extend the existing D1 private settlement concept without activating its cash writers.
CREATE SCHEMA IF NOT EXISTS fin_settlement_private;
REVOKE ALL ON SCHEMA fin_settlement_private FROM PUBLIC;
CREATE TABLE fin_settlement_private.supplier_credits (
  source_event_id uuid PRIMARY KEY REFERENCES public.p2_four_sealed_events(id) ON DELETE RESTRICT,
  entry_id uuid NOT NULL REFERENCES public.financial_entries(id) ON DELETE RESTRICT,
  principal numeric(20,2) NOT NULL CHECK (principal>0),
  effective_date date NOT NULL,
  evidence text NOT NULL CHECK (btrim(evidence)<>''),
  recorded_by text NOT NULL CHECK (btrim(recorded_by)<>''),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ON fin_settlement_private.supplier_credits(entry_id);
ALTER TABLE fin_settlement_private.supplier_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_settlement_private.supplier_credits FROM PUBLIC;
-- This comparison uses legacy paid amounts only for ordinary payments verified
-- against their movements. It is not the full D1 structured-principal projection.
CREATE VIEW fin_settlement_private.supplier_credit_comparison WITH (security_invoker=true) AS
 SELECT e.id entry_id,e.value original_value,e.value_paid cash_paid,
 coalesce(c.amount,0) credited_principal,
 greatest(e.value-e.value_paid-coalesce(c.amount,0),0) remaining_principal
 FROM public.financial_entries e
 LEFT JOIN LATERAL (SELECT sum(principal) amount FROM fin_settlement_private.supplier_credits WHERE entry_id=e.id) c ON true
 WHERE e.type='pagar' AND e.lifecycle_status='active';
REVOKE ALL ON fin_settlement_private.supplier_credit_comparison FROM PUBLIC;
CREATE FUNCTION fin_settlement_private.record_supplier_credit(
  p_event uuid,p_entry uuid,p_principal numeric,p_date date,p_evidence text,p_actor text
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE e public.financial_entries%ROWTYPE; ev public.p2_four_sealed_events%ROWTYPE;
 c fin_settlement_private.supplier_credits%ROWTYPE; applied numeric; actual_cash numeric;
BEGIN
 IF p_event IS NULL OR p_entry IS NULL OR p_principal IS NULL OR p_principal::text IN ('NaN','Infinity','-Infinity')
 OR p_principal<=0 OR p_principal<>round(p_principal,2) OR p_principal>=1000000000000000000
 OR p_date IS NULL OR nullif(btrim(p_evidence),'') IS NULL OR nullif(btrim(p_actor),'') IS NULL THEN
  RAISE EXCEPTION 'invalid credit';
 END IF;
 -- One confirmed return may only be allocated once in this initial contract.
 SELECT * INTO STRICT ev FROM public.p2_four_sealed_events WHERE id=p_event FOR UPDATE;
 SELECT * INTO c FROM fin_settlement_private.supplier_credits WHERE source_event_id=p_event;
 IF FOUND THEN
   IF ROW(c.entry_id,c.principal,c.effective_date,c.evidence,c.recorded_by) IS DISTINCT FROM
      ROW(p_entry,p_principal,p_date,p_evidence,p_actor) THEN RAISE EXCEPTION 'credit event already allocated'; END IF;
   RETURN c.source_event_id;
 END IF;
 SELECT * INTO STRICT e FROM public.financial_entries WHERE id=p_entry FOR UPDATE;
 IF e.type IS DISTINCT FROM 'pagar' OR e.lifecycle_status IS DISTINCT FROM 'active' OR e.purchase_order_id IS NULL
 OR ev.operation IS DISTINCT FROM 'dispatch' OR ev.reference_type IS DISTINCT FROM 'supplier_return'
 OR ev.reference_id IS DISTINCT FROM e.purchase_order_id OR ev.units IS NULL OR ev.units<=0
 OR ev.previous_balance-ev.new_balance IS DISTINCT FROM ev.units
 OR nullif(btrim(ev.physical_evidence_reference),'') IS NULL THEN
   RAISE EXCEPTION 'incompatible return or obligation';
 END IF;
 SELECT coalesce(sum(value),0) INTO actual_cash FROM public.financial_movements WHERE entry_id=e.id;
 IF e.value_paid IS DISTINCT FROM actual_cash OR actual_cash<0 OR e.value IS NULL OR e.value<=0 THEN
   RAISE EXCEPTION 'cash history inconsistent';
 END IF;
 SELECT coalesce(sum(principal),0) INTO applied FROM fin_settlement_private.supplier_credits WHERE entry_id=e.id;
 -- This case uses an evidenced, ordinary cash payment plus a separately confirmed credit.
 IF p_principal>e.value-actual_cash-applied THEN RAISE EXCEPTION 'credit exceeds remaining principal'; END IF;
 INSERT INTO fin_settlement_private.supplier_credits(source_event_id,entry_id,principal,effective_date,evidence,recorded_by)
 VALUES(p_event,p_entry,p_principal,p_date,p_evidence,p_actor);
 RETURN p_event;
END $$;
REVOKE ALL ON FUNCTION fin_settlement_private.record_supplier_credit(uuid,uuid,numeric,date,text,text) FROM PUBLIC;
-- Actor is fixture input, NOT authenticated identity. Before activation: bind official
-- identity, integrate remaining-principal readers and guard all live money writers
-- against cash overpayment; preserve reconciliation, restrict mutation/reversal.
-- Do not expose this candidate or run it against production.
