-- Coordinated E3 cut candidate. Staged by default. Install only with reviewed
-- owner authorization package; never separately on the official Core.
BEGIN;
CREATE TABLE fin_e3_operations_private.cut_state(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 mode text NOT NULL CHECK(mode IN('staged','active','paused')),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO fin_e3_operations_private.cut_state(mode) VALUES('staged');
ALTER TABLE fin_e3_operations_private.cut_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_operations_private.cut_state FROM PUBLIC,anon,authenticated,service_role;
-- Private, transaction-local-in-effect permit: no user-settable GUC or client role
-- flag. It is inserted and removed inside the approved writer's transaction.
CREATE TABLE fin_e3_operations_private.cut_permits(
 xid xid8 PRIMARY KEY, request_id uuid NOT NULL REFERENCES fin_e3_operations_private.requests(id)
);
ALTER TABLE fin_e3_operations_private.cut_permits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_operations_private.cut_permits FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION fin_e3_operations_private.cut_mode()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $mode$
 SELECT coalesce((SELECT mode FROM fin_e3_operations_private.cut_state WHERE singleton),'paused')
$mode$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.cut_mode() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION fin_e3_operations_private.cut_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $status$
BEGIN
 IF auth.uid() IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
 OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.is_anonymous IS FALSE)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.user_id=auth.uid() AND s.id::text=auth.jwt()->>'session_id' AND (s.not_after IS NULL OR s.not_after>now())) THEN RAISE EXCEPTION 'live authenticated session required'; END IF;
 RETURN jsonb_build_object('contract','fin-gr01-cut-v1','mode',fin_e3_operations_private.cut_mode());
END $status$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.cut_status() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fin_e3_operations_private.cut_status() TO authenticated;
CREATE FUNCTION public.fin_gr01_cut_status_v1()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $api$ SELECT fin_e3_operations_private.cut_status() $api$;
REVOKE ALL ON FUNCTION public.fin_gr01_cut_status_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_gr01_cut_status_v1() TO authenticated;

-- No claim is inferred from a marker alone. Protected scope = deterministic
-- transfer entry IDs or specific invoice obligations; permits are private.
CREATE FUNCTION fin_e3_operations_private.permitted_entry(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $permit$
 SELECT EXISTS(SELECT 1 FROM fin_e3_operations_private.cut_permits p
 JOIN fin_e3_operations_private.requests q ON q.id=p.request_id
 WHERE p.xid=pg_current_xact_id_if_assigned()
 AND ((q.kind='transfer' AND p_id IN(md5('FIN-E3:transfer:debit:'||q.id::text)::uuid,md5('FIN-E3:transfer:credit:'||q.id::text)::uuid))
 OR (q.kind='invoice' AND EXISTS(SELECT 1 FROM jsonb_array_elements(q.payload->'items') v WHERE (v->>'id')::uuid=p_id))))
$permit$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.permitted_entry(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION fin_e3_operations_private.reserved_entry(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $reserved$
 SELECT EXISTS(SELECT 1 FROM fin_e3_operations_private.operation_claims c JOIN fin_e3_operations_private.requests q ON q.id=c.request_id
 WHERE q.closed_at IS NULL AND (c.claim_key='invoice-entry:'||p_id::text OR (q.kind='transfer' AND p_id IN(md5('FIN-E3:transfer:debit:'||q.id::text)::uuid,md5('FIN-E3:transfer:credit:'||q.id::text)::uuid))))
$reserved$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.reserved_entry(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION fin_e3_operations_private.transfer_label(p_note text,p_description text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $label$
 SELECT coalesce(p_note LIKE 'FIN-E3:transfer:%',false) OR coalesce(p_description ILIKE 'Transferência para %' OR p_description ILIKE 'Transferência de %',false)
$label$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.transfer_label(text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION fin_e3_operations_private.guard_entry()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $entry$
DECLARE old_scope boolean:=false; new_scope boolean:=false; old_card boolean:=false; new_card boolean:=false; sensitive boolean:=true;
BEGIN
 IF fin_e3_operations_private.cut_mode()='staged' THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 IF TG_OP<>'INSERT' THEN
  old_scope:=fin_e3_operations_private.reserved_entry(OLD.id) OR fin_e3_operations_private.transfer_label(OLD.notes,OLD.description);
  old_card:=EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=OLD.account_id AND a.type='cartao');
 END IF;
 IF TG_OP<>'DELETE' THEN
  new_scope:=fin_e3_operations_private.reserved_entry(NEW.id) OR fin_e3_operations_private.transfer_label(NEW.notes,NEW.description);
  new_card:=EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=NEW.account_id AND a.type='cartao');
 END IF;
 IF TG_OP='UPDATE' THEN
  sensitive:=ROW(OLD.id,OLD.account_id,OLD.type,OLD.value,OLD.value_paid,OLD.payment_date,OLD.due_date,OLD.lifecycle_status,OLD.order_id,OLD.purchase_order_id,OLD.notes,OLD.description)
    IS DISTINCT FROM ROW(NEW.id,NEW.account_id,NEW.type,NEW.value,NEW.value_paid,NEW.payment_date,NEW.due_date,NEW.lifecycle_status,NEW.order_id,NEW.purchase_order_id,NEW.notes,NEW.description);
  -- Unreserved card purchases remain editable/insertable, but no direct paid
  -- principal/date mutation or reclassification out of a card obligation.
  IF (old_card OR new_card) AND (OLD.account_id IS DISTINCT FROM NEW.account_id OR OLD.type IS DISTINCT FROM NEW.type OR OLD.value_paid IS DISTINCT FROM NEW.value_paid OR OLD.payment_date IS DISTINCT FROM NEW.payment_date) THEN old_scope:=true;new_scope:=true;END IF;
 ELSIF TG_OP='INSERT' AND new_card AND (coalesce(NEW.value_paid,0)<>0 OR NEW.payment_date IS NOT NULL) THEN new_scope:=true;
 END IF;
 IF sensitive AND ((old_scope AND NOT fin_e3_operations_private.permitted_entry(OLD.id)) OR (new_scope AND NOT fin_e3_operations_private.permitted_entry(NEW.id))) THEN RAISE EXCEPTION 'GR01 protected entry requires coordinated operation'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $entry$;
CREATE FUNCTION fin_e3_operations_private.guard_movement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $movement$
DECLARE old_scope boolean:=false; new_scope boolean:=false; sensitive boolean:=true;
BEGIN
 IF fin_e3_operations_private.cut_mode()='staged' THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 IF TG_OP<>'INSERT' THEN
  old_scope:=fin_e3_operations_private.reserved_entry(OLD.entry_id) OR coalesce(OLD.notes LIKE 'FIN-E3:transfer:%' OR OLD.notes LIKE 'FIN-E3:invoice%:%',false)
   OR EXISTS(SELECT 1 FROM public.financial_entries e JOIN public.financial_accounts a ON a.id=e.account_id WHERE e.id=OLD.entry_id AND a.type='cartao' AND e.type='pagar');
 END IF;
 IF TG_OP<>'DELETE' THEN
  new_scope:=fin_e3_operations_private.reserved_entry(NEW.entry_id) OR coalesce(NEW.notes LIKE 'FIN-E3:transfer:%' OR NEW.notes LIKE 'FIN-E3:invoice%:%',false)
   OR EXISTS(SELECT 1 FROM public.financial_entries e JOIN public.financial_accounts a ON a.id=e.account_id WHERE e.id=NEW.entry_id AND a.type='cartao' AND e.type='pagar');
 END IF;
 IF TG_OP='UPDATE' THEN sensitive:=ROW(OLD.id,OLD.entry_id,OLD.account_id,OLD.value,OLD.movement_date,OLD.notes) IS DISTINCT FROM ROW(NEW.id,NEW.entry_id,NEW.account_id,NEW.value,NEW.movement_date,NEW.notes);END IF;
 IF sensitive AND ((old_scope AND NOT fin_e3_operations_private.permitted_entry(OLD.entry_id)) OR (new_scope AND NOT fin_e3_operations_private.permitted_entry(NEW.entry_id))) THEN RAISE EXCEPTION 'GR01 protected movement requires coordinated operation'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $movement$;
CREATE FUNCTION fin_e3_operations_private.guard_account()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $account$
BEGIN
 IF fin_e3_operations_private.cut_mode()<>'staged' AND OLD.type IS DISTINCT FROM NEW.type AND (OLD.type='cartao' OR NEW.type='cartao') THEN RAISE EXCEPTION 'GR01 card identity requires review';END IF;
 RETURN NEW;
END $account$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.guard_entry(),fin_e3_operations_private.guard_movement(),fin_e3_operations_private.guard_account() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER fin_gr01_guard_entry BEFORE INSERT OR UPDATE OR DELETE ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION fin_e3_operations_private.guard_entry();
CREATE TRIGGER fin_gr01_guard_movement BEFORE INSERT OR UPDATE OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION fin_e3_operations_private.guard_movement();
CREATE TRIGGER fin_gr01_guard_account BEFORE UPDATE OF type ON public.financial_accounts FOR EACH ROW EXECUTE FUNCTION fin_e3_operations_private.guard_account();
-- Activation and rollback are controlled administrative migration deltas, not an
-- RPC. Active -> paused preserves guard enforcement and history; no return to
-- staged after any productive request. Never remove guards to recover a payment.
COMMIT;
