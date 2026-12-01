-- Laboratory only. No public endpoint, permission grant, identity creation or production activation.
-- Protect the authorization from mutable app_users role labels. One account, one real movement,
-- one canonical statement hash and one explicit decision. The first proposed pilot adds evidence only.
BEGIN;
CREATE SCHEMA fin_e3_pilot_private;
REVOKE ALL ON SCHEMA fin_e3_pilot_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE fin_e3_pilot_private.authorizations (
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 account_id uuid NOT NULL REFERENCES public.financial_accounts(id),
 movement_id uuid NOT NULL REFERENCES public.financial_movements(id),
 statement_hash text NOT NULL CHECK(statement_hash ~ '^[a-f0-9]{64}$'),
 decision_ref text NOT NULL CHECK(btrim(decision_ref)<>''),
 expires_at timestamptz NOT NULL,
 enabled boolean NOT NULL DEFAULT false,
 PRIMARY KEY(actor_id,account_id,movement_id,statement_hash)
);
ALTER TABLE fin_e3_pilot_private.authorizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_pilot_private.authorizations FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION fin_e3_pilot_private.attach_approved_evidence_candidate(p_account uuid,p_file_name text,p_file_type text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $pilot$
DECLARE x record; a fin_e3_pilot_private.authorizations%ROWTYPE; m public.financial_movements%ROWTYPE; e public.financial_entries%ROWTYPE;
 n_before bigint; balance_before numeric; result jsonb;
BEGIN
 IF public.fin_e3_statement_admin_candidate() IS DISTINCT FROM true THEN RAISE EXCEPTION 'statement administrator required'; END IF;
 IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'pilot expects one existing movement'; END IF;
 IF jsonb_array_length(p_rows)<>1 THEN RAISE EXCEPTION 'pilot expects one existing movement'; END IF;
 SELECT * INTO x FROM jsonb_to_recordset(p_rows) r(mode text,movement_id uuid,entry_id uuid,order_id uuid,hash text,type text,value numeric,movement_date date);
 IF x.mode IS DISTINCT FROM 'movement' OR x.movement_id IS NULL OR x.entry_id IS NOT NULL OR x.order_id IS NOT NULL THEN RAISE EXCEPTION 'pilot expects one existing movement'; END IF;
 SELECT * INTO a FROM fin_e3_pilot_private.authorizations WHERE actor_id=auth.uid() AND account_id=p_account AND movement_id=x.movement_id AND statement_hash=x.hash AND enabled AND expires_at>clock_timestamp() FOR SHARE;
 IF a.actor_id IS NULL THEN RAISE EXCEPTION 'protected pilot authorization required'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO m FROM public.financial_movements WHERE id=x.movement_id;
 SELECT * INTO e FROM public.financial_entries WHERE id=m.entry_id;
 -- Unlinked manual movement only; do not attach evidence to purchases, production,
 -- orders or legacy imported entries in this deliberately narrow first pilot.
 IF m.id IS NULL OR m.account_id IS DISTINCT FROM p_account OR e.id IS NULL
 OR e.lifecycle_status IS DISTINCT FROM 'active' OR e.order_id IS NOT NULL OR e.purchase_order_id IS NOT NULL
 OR e.import_hash IS NOT NULL OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries l WHERE l.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.financial_order_links l WHERE l.financial_entry_id=e.id)
 OR e.value_paid IS DISTINCT FROM e.value OR e.value<>round(e.value,2) OR e.payment_date IS NULL
 OR m.value IS DISTINCT FROM e.value OR m.value IS DISTINCT FROM x.value OR m.movement_date IS DISTINCT FROM x.movement_date
 OR (e.is_conciliated AND m.import_hash IS DISTINCT FROM x.hash)
 OR (SELECT count(*) FROM public.financial_movements WHERE entry_id=e.id)<>1
 THEN RAISE EXCEPTION 'pilot movement outside safe recorte'; END IF;
 SELECT current_balance INTO balance_before FROM public.financial_accounts WHERE id=p_account;
 SELECT count(*) INTO n_before FROM public.financial_movements;
 result:=public.fin_e3_statement_authorized_batch_candidate(p_account,p_file_name,p_file_type,p_rows);
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM balance_before
 OR (SELECT count(*) FROM public.financial_movements)<>n_before
 OR NOT EXISTS(SELECT 1 FROM public.financial_movements z WHERE z.id=m.id AND z.entry_id=m.entry_id AND z.value=m.value AND z.movement_date=m.movement_date AND z.account_id=m.account_id AND z.import_hash=x.hash)
 OR NOT EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.id=e.id AND z.value=e.value AND z.value_paid=e.value_paid AND z.payment_date IS NOT DISTINCT FROM e.payment_date AND z.is_conciliated)
 THEN RAISE EXCEPTION 'pilot changed economic fact'; END IF;
 RETURN result;
END $pilot$;
REVOKE ALL ON FUNCTION fin_e3_pilot_private.attach_approved_evidence_candidate(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
-- Registry is empty, writer owner-only. A dedicated endpoint/role must be reviewed before
-- any productive grant. No permission may derive solely from editable app_users fields.
