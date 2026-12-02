-- E3.9 / D1: private append-only reversal event candidate. NEVER APPLY to official Cloud.
-- Owner-only disposable contract; explicit actor/evidence are fixture inputs, not authentication.
-- No mutation of the original movement, payment date, legacy paid or account balance.
BEGIN;
CREATE TABLE fin_settlement_private.reversals(
 request_id uuid PRIMARY KEY,
 movement_id uuid NOT NULL REFERENCES fin_settlement_private.settlements(movement_id) ON DELETE RESTRICT,
 entry_id uuid NOT NULL REFERENCES public.financial_entries(id) ON DELETE RESTRICT,
 account_id uuid NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('settlement_reversal','commercial_refund')),
 original_direction text NOT NULL CHECK(original_direction IN ('pagar','receber')),
 cash numeric(20,2) NOT NULL CHECK(cash>0),
 reopened_principal numeric(20,2) NOT NULL CHECK(reopened_principal>=0),
 movement_date date NOT NULL, actor_id uuid NOT NULL,
 reason text NOT NULL CHECK(btrim(reason)<>''),
 evidence_ref text NOT NULL CHECK(btrim(evidence_ref)<>''),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(reopened_principal=CASE WHEN kind='settlement_reversal' THEN cash ELSE 0 END)
);
CREATE INDEX ON fin_settlement_private.reversals(movement_id);
ALTER TABLE fin_settlement_private.reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_settlement_private.reversals FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION fin_settlement_private.record_reversal(k uuid,mid uuid,p_kind text,p_cash numeric,p_date date,p_actor uuid,p_reason text,p_evidence text,p_scope_confirmed boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $reversal$
DECLARE prior fin_settlement_private.reversals%ROWTYPE; s fin_settlement_private.settlements%ROWTYPE; m public.financial_movements%ROWTYPE; e public.financial_entries%ROWTYPE; used numeric; unknown_count bigint;
BEGIN
 IF k IS NULL OR mid IS NULL OR p_kind IS NULL OR p_kind NOT IN ('settlement_reversal','commercial_refund') OR p_cash IS NULL OR p_cash::text IN ('NaN','Infinity','-Infinity') OR p_cash<=0 OR p_cash<>round(p_cash,2) OR p_cash>=1000000000000000000 OR p_date IS NULL OR p_actor IS NULL OR nullif(btrim(p_reason),'') IS NULL OR nullif(btrim(p_evidence),'') IS NULL OR p_scope_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'invalid reversal payload'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(k::text,0));
 SELECT * INTO prior FROM fin_settlement_private.reversals WHERE request_id=k;
 IF FOUND THEN
  IF ROW(prior.movement_id,prior.kind,prior.cash,prior.movement_date,prior.actor_id,prior.reason,prior.evidence_ref) IS DISTINCT FROM ROW(mid,p_kind,p_cash,p_date,p_actor,p_reason,p_evidence) THEN RAISE EXCEPTION 'request collision'; END IF;
  RETURN prior.request_id;
 END IF;
 IF EXISTS(SELECT 1 FROM fin_settlement_private.settlements WHERE request_id=k) OR EXISTS(SELECT 1 FROM fin_settlement_private.rectifications WHERE request_id=k) THEN RAISE EXCEPTION 'request collision'; END IF;
 SELECT * INTO STRICT s FROM fin_settlement_private.settlements WHERE movement_id=mid;
 SELECT * INTO STRICT e FROM public.financial_entries WHERE id=s.entry_id FOR UPDATE;
 SELECT * INTO STRICT m FROM public.financial_movements WHERE id=mid FOR UPDATE;
 PERFORM 1 FROM public.financial_accounts WHERE id=s.account_id AND is_active FOR UPDATE;
 IF NOT FOUND OR e.lifecycle_status IS DISTINCT FROM 'active' OR e.is_conciliated IS DISTINCT FROM false OR e.type IS DISTINCT FROM s.direction OR m.entry_id IS DISTINCT FROM s.entry_id OR m.account_id IS DISTINCT FROM s.account_id OR m.value IS DISTINCT FROM s.cash OR m.movement_date IS DISTINCT FROM s.movement_date OR p_date<s.movement_date THEN RAISE EXCEPTION 'protected reversal origin'; END IF;
 SELECT unmapped_movements INTO STRICT unknown_count FROM fin_settlement_private.obligation_comparison WHERE entry_id=e.id;
 IF unknown_count<>0 OR s.principal<>s.cash OR s.interest<>0 OR s.penalty<>0 OR s.discount<>0 OR s.fee<>0 OR s.marketplace_fee<>0 OR EXISTS(SELECT 1 FROM fin_settlement_private.rectifications WHERE movement_id=mid) THEN RAISE EXCEPTION 'reversal requires explicit allocation'; END IF;
 SELECT coalesce(sum(cash),0) INTO used FROM fin_settlement_private.reversals WHERE movement_id=mid;
 IF used+p_cash>s.cash THEN RAISE EXCEPTION 'reversal exceeds original cash'; END IF;
 INSERT INTO fin_settlement_private.reversals(request_id,movement_id,entry_id,account_id,kind,original_direction,cash,reopened_principal,movement_date,actor_id,reason,evidence_ref)
 VALUES(k,mid,s.entry_id,s.account_id,p_kind,s.direction,p_cash,CASE WHEN p_kind='settlement_reversal' THEN p_cash ELSE 0 END,p_date,p_actor,p_reason,p_evidence);
 RETURN k;
END $reversal$;
REVOKE ALL ON FUNCTION fin_settlement_private.record_reversal(uuid,uuid,text,numeric,date,uuid,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
-- Prevent inconsistent follow-up while old consumers do not yet understand reversals.
CREATE FUNCTION fin_settlement_private.guard_reversal_followup() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM fin_settlement_private.reversals WHERE request_id=NEW.request_id) THEN RAISE EXCEPTION 'request collision'; END IF;
 IF TG_TABLE_NAME='rectifications' THEN
  IF EXISTS(SELECT 1 FROM fin_settlement_private.reversals WHERE movement_id=NEW.movement_id) THEN RAISE EXCEPTION 'reversed movement requires coordinated review'; END IF;
 ELSIF EXISTS(SELECT 1 FROM fin_settlement_private.reversals WHERE entry_id=NEW.entry_id) THEN RAISE EXCEPTION 'reversed obligation requires coordinated consumer'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION fin_settlement_private.guard_reversal_followup() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER reversal_guard_rectification BEFORE INSERT ON fin_settlement_private.rectifications FOR EACH ROW EXECUTE FUNCTION fin_settlement_private.guard_reversal_followup();
CREATE TRIGGER reversal_guard_settlement BEFORE INSERT ON fin_settlement_private.settlements FOR EACH ROW EXECUTE FUNCTION fin_settlement_private.guard_reversal_followup();
CREATE VIEW fin_settlement_private.reversal_obligation_comparison WITH (security_invoker=true) AS
 SELECT o.*,coalesce(r.reopened,0) reopened_principal,
 CASE WHEN o.explicit_remaining_principal IS NOT NULL THEN o.explicit_remaining_principal+coalesce(r.reopened,0) ELSE NULL END remaining_after_reversal
 FROM fin_settlement_private.obligation_comparison o LEFT JOIN
 (SELECT entry_id,sum(reopened_principal) reopened FROM fin_settlement_private.reversals GROUP BY entry_id) r USING(entry_id);
CREATE VIEW fin_settlement_private.reversal_cash_period WITH (security_invoker=true) AS
 SELECT account_id,movement_date,CASE WHEN original_direction='pagar' THEN 'receber' ELSE 'pagar' END direction,
 sum(cash) cash, sum(CASE WHEN original_direction='pagar' THEN cash ELSE -cash END) signed_cash_delta
 FROM fin_settlement_private.reversals GROUP BY account_id,movement_date,original_direction;
REVOKE ALL ON fin_settlement_private.reversal_obligation_comparison,fin_settlement_private.reversal_cash_period FROM PUBLIC,anon,authenticated,service_role;
-- Explicit scope confirmation is not an independent proof of allocation/evidence.
-- No public movement, live balance, API grant, session approval or coordinated projection cut.
COMMIT;
