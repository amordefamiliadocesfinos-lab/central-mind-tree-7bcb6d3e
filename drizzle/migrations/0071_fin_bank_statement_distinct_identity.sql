-- FIN E04.5.4: a daily bank fact with a distinct original identity is not
-- a duplicate of an already reconciled, single-movement fact on another day.
-- Same-day, mixed-format, unproven legacy, linked obligations and ambiguous
-- evidence retain the existing conservative behavior. No change to authority.
CREATE FUNCTION fin_e3_card_private.bank_distinct_statement_entry(p_entry uuid,p_account uuid,p_external text,p_file_type text,p_date date)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $distinct$
 SELECT p_file_type IN ('csv','ofx') AND nullif(btrim(p_external),'') IS NOT NULL AND EXISTS(
  SELECT 1 FROM public.financial_entries e JOIN public.financial_movements m ON m.entry_id=e.id
  WHERE e.id=p_entry AND e.lifecycle_status='active' AND e.account_id=p_account
    AND e.is_conciliated AND e.import_source='extrato_arquivo'
    AND e.value>0 AND e.value_paid=e.value AND e.value_supplier_credit=0
    AND e.order_id IS NULL AND e.purchase_order_id IS NULL AND e.external_freight_purchase_order_id IS NULL
    AND NOT EXISTS(SELECT 1 FROM public.production_closing_financial_entries z WHERE z.financial_entry_id=e.id)
    AND NOT EXISTS(SELECT 1 FROM public.financial_order_links z WHERE z.financial_entry_id=e.id)
    AND NOT EXISTS(SELECT 1 FROM public.production_salary_card_allocations z WHERE (z.source_entry_id=e.id OR z.target_entry_id=e.id) AND z.reversed_at IS NULL)
    AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
    AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
    AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
    AND m.import_hash ~ '^[a-f0-9]{64}$' AND m.imported_at IS NOT NULL
    AND nullif(btrim(m.import_external_id),'') IS NOT NULL AND m.import_external_id<>p_external
    AND (SELECT count(*) FROM public.financial_movements x WHERE x.entry_id=e.id)=1
    AND NOT EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements x WHERE x.movement_id=m.id)
 );
$distinct$;
REVOKE ALL ON FUNCTION fin_e3_card_private.bank_distinct_statement_entry(uuid,uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fin_e3_import_statement_batch_legacy_v1(p_account uuid,p_file_name text,p_file_type text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $batch$
DECLARE r record; v_account public.financial_accounts%ROWTYPE;
BEGIN
 IF fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'Importação bancária: proprietário autorizado requerido.' USING ERRCODE='42501'; END IF;
 IF p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR p_file_type IS NULL OR p_file_type NOT IN ('ofx','csv','xls','xlsx','txt','pdf') THEN RAISE EXCEPTION 'Arquivo de extrato inválido.'; END IF;
 IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'invalid statement batch'; END IF;
 IF jsonb_array_length(p_rows) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid statement batch size'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(movement_date date,value numeric,type text,description text,external_id text,hash text) LOOP
  IF r.hash IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id) THEN RAISE EXCEPTION 'statement identity mismatch'; END IF;
 END LOOP;
 -- A bounded, conservative laboratory cut: do not wait behind old writers.
 -- These locks prevent concurrent DML through paths that do not take our hash locks.
 -- They do not prevent a later legacy writer from posting a duplicate after commit.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO v_account FROM public.financial_accounts WHERE id=p_account;
 IF v_account.id IS NULL OR NOT v_account.is_active OR v_account.type<>'banco' OR v_account.balance_opening_date IS NULL THEN RAISE EXCEPTION 'Selecione conta bancária ativa com abertura definida.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(movement_date date) WHERE x.movement_date<v_account.balance_opening_date OR x.movement_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date) THEN RAISE EXCEPTION 'Confira data do extrato: fora do período de movimentação da conta.'; END IF;
 IF EXISTS(
  SELECT 1 FROM jsonb_array_elements(p_rows) WITH ORDINALITY a(item,n)
  JOIN jsonb_array_elements(p_rows) WITH ORDINALITY b(item,n) ON a.n<b.n
  WHERE (a.item->>'mode' IN ('new','entry') OR b.item->>'mode' IN ('new','entry'))
    AND a.item->>'type'=b.item->>'type' AND (a.item->>'value')::numeric=(b.item->>'value')::numeric
    AND abs((a.item->>'movement_date')::date-(b.item->>'movement_date')::date)<=7
    AND NOT (a.item->>'mode'='new' AND b.item->>'mode'='new' AND p_file_type IN ('csv','ofx')
      AND nullif(btrim(a.item->>'external_id'),'') IS NOT NULL AND nullif(btrim(b.item->>'external_id'),'') IS NOT NULL
      AND a.item->>'external_id'<>b.item->>'external_id' AND a.item->>'movement_date'<>b.item->>'movement_date')
 ) THEN RAISE EXCEPTION 'statement possible repeated batch fact requires review'; END IF;
 -- Original external identity is account-scoped, independent of hash changes.
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(external_id text) WHERE nullif(btrim(external_id),'') IS NOT NULL GROUP BY external_id HAVING count(*)>1) THEN RAISE EXCEPTION 'statement repeated external identity'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(external_id text,hash text) WHERE nullif(btrim(x.external_id),'') IS NOT NULL AND (
  EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.account_id=p_account AND m.import_external_id=x.external_id AND m.import_hash IS DISTINCT FROM x.hash)
  OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups g CROSS JOIN LATERAL jsonb_array_elements(g.bank_rows) br WHERE g.account_id=p_account AND br->>'external_id'=x.external_id)
 )) THEN RAISE EXCEPTION 'statement external identity already observed; review original'; END IF;
 -- Recheck the ledger on the server; a different format/description must not
 -- silently create another movement. Same-day equal-value facts may be legitimate,
 -- but require individual review. Never infer a duplicate or auto-link.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(mode text,type text,movement_date date,value numeric,hash text,entry_id uuid,movement_id uuid,external_id text) LOOP
  IF r.mode='new' AND NOT EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.import_hash=r.hash) THEN
   IF EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.lifecycle_status='active' AND e.type=r.type AND (e.account_id=p_account OR e.account_id IS NULL) AND e.due_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND (e.value=r.value OR e.value-e.value_paid=r.value)
     AND NOT fin_e3_card_private.bank_distinct_statement_entry(e.id,p_account,r.external_id,p_file_type,r.movement_date))
   OR EXISTS(SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id WHERE e.type=r.type AND (m.account_id=p_account OR m.account_id IS NULL) AND m.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND m.value=r.value
     AND NOT fin_e3_card_private.bank_distinct_statement_entry(e.id,p_account,r.external_id,p_file_type,r.movement_date))
   THEN RAISE EXCEPTION 'statement possible existing fact requires review'; END IF;
  ELSIF r.mode='entry' AND NOT EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.import_hash=r.hash) THEN
   IF EXISTS(SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id WHERE e.type=r.type AND (m.account_id=p_account OR m.account_id IS NULL) AND m.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND m.value=r.value)
   THEN RAISE EXCEPTION 'statement possible existing movement requires review'; END IF;
  END IF;
 END LOOP;
 RETURN public.fin_e3_bank_statement_batch_internal(p_account,p_file_name,p_file_type,p_rows);
END $batch$;
REVOKE ALL ON FUNCTION public.fin_e3_import_statement_batch_legacy_v1(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
