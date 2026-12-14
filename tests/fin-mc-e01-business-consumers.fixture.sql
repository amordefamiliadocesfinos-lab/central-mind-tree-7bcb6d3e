-- Disposable-only fixture, not a production authorization or credential.
-- Scope regression uses actual legacy function definitions; other dependencies
-- are minimal synthetic tables. G3 link internals are intentionally not invoked.
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA finance_agent_private;
CREATE FUNCTION finance_agent_private.lock_owner(p_actor uuid) RETURNS uuid
LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('role',true)<>'service_role' OR p_actor IS DISTINCT FROM '20000000-0000-4000-8000-000000000001'::uuid THEN RAISE EXCEPTION 'fixture denied' USING ERRCODE='42501'; END IF;
 RETURN p_actor;
END $$;
CREATE TABLE finance_agent_private.actions(id uuid DEFAULT gen_random_uuid(),actor_id uuid,action text,idempotency_key text,request_hash text,summary jsonb,affected_count int,receipt jsonb,UNIQUE(actor_id,idempotency_key));
CREATE TABLE public.purchase_orders(id uuid PRIMARY KEY,internal_purchase_number text);
ALTER TABLE public.financial_entries ADD COLUMN purchase_installment_number integer;
ALTER TABLE public.financial_entries ALTER COLUMN lifecycle_status SET DEFAULT 'active';
ALTER TABLE public.financial_accounts ADD COLUMN initial_balance numeric NOT NULL DEFAULT 0;
CREATE TABLE public.fin_bank_account_observations(id uuid,account_id uuid,observed_on date,source text,observed_balance numeric,cutoff_kind text,recorded_at timestamptz);
CREATE TABLE public.fin_credit_card_observations(id uuid,account_id uuid,observed_on date,source text,total_limit numeric,available_limit numeric,observed_invoice_amount numeric,invoice_state text,closing_date date,due_date date,recorded_at timestamptz);
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$SELECT current_setting('role',true)$$;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql AS $$SELECT CASE WHEN auth.uid()='20000000-0000-4000-8000-000000000001'::uuid THEN 'Administrador' END$$;
CREATE FUNCTION fin_e3_card_private.agent_prepare_owner_residual(uuid,uuid,uuid,text,text,jsonb) RETURNS void LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'G3 link internal not part of scope fixture'; END$$;
CREATE FUNCTION fin_e3_card_private.agent_apply_reviewed_residual(uuid,uuid) RETURNS jsonb LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'G3 link internal not part of scope fixture'; END$$;
CREATE OR REPLACE FUNCTION public.finance_agent_dispatch_v1(p_actor uuid, p_action text, p_payload jsonb, p_idempotency_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE cap uuid; req text; prior finance_agent_private.actions%ROWTYPE; result jsonb; affected int:=0;
 item record; e public.financial_entries%ROWTYPE; a public.financial_accounts%ROWTYPE;
 rows_json jsonb; rid uuid; tid uuid; n int; lim int; offst int;
BEGIN
 cap:=finance_agent_private.lock_owner(p_actor);
 IF p_action IS NULL OR p_action NOT IN ('list_reference_data','query_uncategorized','batch_update_categories','create_transaction','link_card_obligation')
 OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid action or payload'; END IF;
 IF p_idempotency_key IS NOT NULL AND (length(p_idempotency_key) NOT BETWEEN 8 AND 128 OR p_idempotency_key !~ '^[A-Za-z0-9_.:-]+$')
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid idempotency key'; END IF;
 IF p_action IN ('create_transaction','link_card_obligation') AND p_idempotency_key IS NULL
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='idempotency key required'; END IF;
 IF p_action IN ('batch_update_categories','create_transaction','link_card_obligation') THEN
  req:=encode(sha256(convert_to(jsonb_build_object('action',p_action,'payload',p_payload)::text,'UTF8')),'hex');
  IF p_idempotency_key IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text||p_idempotency_key,0));
   SELECT * INTO prior FROM finance_agent_private.actions WHERE actor_id=p_actor AND idempotency_key=p_idempotency_key;
   IF prior.id IS NOT NULL THEN
    IF prior.action<>p_action OR prior.request_hash<>req THEN RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='idempotency conflict'; END IF;
    RETURN prior.receipt||jsonb_build_object('replayed',true);
   END IF;
  END IF;
 END IF;
 lim:=coalesce((p_payload->>'limit')::int,100); offst:=coalesce((p_payload->>'offset')::int,0);
 IF lim NOT BETWEEN 1 AND 500 OR offst NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid pagination'; END IF;
 IF p_action='list_reference_data' THEN
  SELECT jsonb_build_object('accounts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'type',type,'owner_ready',type='cartao')),'[]') FROM public.financial_accounts WHERE is_active),
   'categories',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'type',type)),'[]') FROM public.financial_categories WHERE is_active),
   'open_obligations',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') FROM (
    SELECT f.id,f.description,f.value,f.due_date,f.account_id,f.category_id,f.purchase_order_id,f.purchase_installment_number,p.internal_purchase_number
    FROM public.financial_entries f LEFT JOIN public.purchase_orders p ON p.id=f.purchase_order_id
    WHERE f.lifecycle_status='active' AND f.type='pagar' AND f.value_paid=0 AND f.payment_date IS NULL AND NOT f.is_conciliated
     AND f.import_hash IS NULL AND NOT EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.entry_id=f.id)
    ORDER BY f.due_date,f.id LIMIT lim OFFSET offst) x),'limit',lim,'offset',offst) INTO result;
  RETURN result;
 ELSIF p_action='query_uncategorized' THEN
  IF p_payload->>'from_date' IS NOT NULL AND p_payload->>'to_date' IS NOT NULL AND (p_payload->>'from_date')::date>(p_payload->>'to_date')::date
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid date range'; END IF;
  SELECT jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(x)),'[]'),'limit',lim,'offset',offst) INTO result FROM (
   SELECT id,due_date,import_transaction_date,description,value,type,account_id FROM public.financial_entries
   WHERE category_id IS NULL AND lifecycle_status='active'
    AND (p_payload->>'from_date' IS NULL OR due_date>=(p_payload->>'from_date')::date)
    AND (p_payload->>'to_date' IS NULL OR due_date<=(p_payload->>'to_date')::date)
    AND (p_payload->>'account_id' IS NULL OR account_id=(p_payload->>'account_id')::uuid)
   ORDER BY due_date,id LIMIT lim OFFSET offst) x;
  RETURN result;
 ELSIF p_action='batch_update_categories' THEN
  IF jsonb_typeof(p_payload->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='items required'; END IF;
  n:=jsonb_array_length(p_payload->'items');
  IF n NOT BETWEEN 1 AND 300 OR (SELECT count(DISTINCT transaction_id) FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid))<>n
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid or duplicate batch'; END IF;
  -- Same ordering and lock mode as G3: excludes legacy writers and category deactivation.
  LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.financial_categories IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  FOR item IN SELECT * FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,category_id uuid,context text) ORDER BY transaction_id LOOP
   SELECT * INTO e FROM public.financial_entries WHERE id=item.transaction_id FOR UPDATE;
   IF e.id IS NULL OR e.lifecycle_status<>'active' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid transaction'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.financial_categories WHERE id=item.category_id AND is_active AND type IN(e.type,'ambos'))
   THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid category'; END IF;
   -- Categorization must not invalidate the G3 import identity or settled facts.
   IF e.import_source='extrato_cartao' OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
    OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id)
   THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='protected or settled transaction'; END IF;
  END LOOP;
  UPDATE public.financial_entries f SET category_id=x.category_id,updated_at=now()
   FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,category_id uuid) WHERE f.id=x.transaction_id;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>n THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='batch readback count mismatch'; END IF;
  result:=jsonb_build_object('affected_count',affected,'replayed',false);
 ELSIF p_action='create_transaction' THEN
  LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.financial_categories IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  SELECT * INTO a FROM public.financial_accounts WHERE id=(p_payload->>'account_id')::uuid;
  IF a.id IS NULL OR NOT a.is_active OR a.type='cartao' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='active non-card account required'; END IF;
  IF p_payload->>'type' IS NULL OR p_payload->>'type' NOT IN('pagar','receber') OR nullif(btrim(p_payload->>'description'),'') IS NULL
   OR length(p_payload->>'description')>1000 OR (p_payload->>'amount')::numeric IS NULL OR (p_payload->>'amount')::numeric<=0
   OR (p_payload->>'amount')::numeric>999999999.99 OR (p_payload->>'amount')::numeric<>round((p_payload->>'amount')::numeric,2)
   OR (p_payload->>'due_date')::date IS NULL
   OR NOT EXISTS(SELECT 1 FROM public.financial_categories WHERE id=(p_payload->>'category_id')::uuid AND is_active AND type IN(p_payload->>'type','ambos'))
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid transaction fields'; END IF;
  IF EXISTS(SELECT 1 FROM public.financial_entries WHERE lifecycle_status='active' AND account_id=a.id AND type=p_payload->>'type'
    AND value=(p_payload->>'amount')::numeric AND due_date=(p_payload->>'due_date')::date AND lower(btrim(description))=lower(btrim(p_payload->>'description')))
  THEN RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='possible duplicate transaction'; END IF;
  INSERT INTO public.financial_entries(type,description,value,value_paid,due_date,original_due_date,account_id,category_id)
   VALUES(p_payload->>'type',p_payload->>'description',(p_payload->>'amount')::numeric,0,(p_payload->>'due_date')::date,(p_payload->>'due_date')::date,a.id,(p_payload->>'category_id')::uuid) RETURNING id INTO tid;
  affected:=1; result:=jsonb_build_object('transaction_id',tid,'affected_count',1,'replayed',false);
 ELSE
  IF jsonb_typeof(p_payload->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='items required'; END IF;
  n:=jsonb_array_length(p_payload->'items');
  IF n NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid link batch'; END IF;
  LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.financial_categories IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  -- Only existing obligations, never mode=new/date, and no caller-controlled hashes.
  SELECT jsonb_agg(jsonb_build_object('mode','link','entry_id',x.transaction_id,'category_id',x.category_id,'source_date',x.source_date,
    'amount',x.amount,'description',x.description,'external_id',x.external_id,'due_date',x.due_date,
    'hash',fin_e3_card_private.statement_hash((p_payload->>'account_id')::uuid,x.source_date,x.amount,'pagar',x.description,x.external_id)))
   INTO rows_json FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,category_id uuid,source_date date,amount numeric,description text,external_id text,due_date date);
  -- Require caller's reviewed due date, positive cent amount and explicit target for every row.
  IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,due_date date,source_date date,amount numeric)
    WHERE transaction_id IS NULL OR due_date IS NULL OR source_date IS NULL OR amount IS NULL OR amount<=0 OR amount>999999999.99 OR amount<>round(amount,2))
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid obligation target'; END IF;
  rid:=gen_random_uuid();
  PERFORM fin_e3_card_private.agent_prepare_owner_residual(p_actor,rid,(p_payload->>'account_id')::uuid,p_payload->>'file_name',p_payload->>'file_digest',rows_json);
  result:=fin_e3_card_private.agent_apply_reviewed_residual(p_actor,rid);
  affected:=n; result:=result||jsonb_build_object('affected_count',n);
 END IF;
 -- Audit and idempotent receipt commit atomically with the mutation. No secrets or full descriptions.
 INSERT INTO finance_agent_private.actions(actor_id,action,idempotency_key,request_hash,summary,affected_count,receipt)
 VALUES(p_actor,p_action,p_idempotency_key,req,jsonb_build_object('item_count',affected,'account_id',p_payload->>'account_id'),affected,result);
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.list_fin_bank_account_management()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
  RAISE EXCEPTION 'bank_position_admin_required' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.name,b.id),'[]'::jsonb) INTO v_result
 FROM (
  SELECT a.id,a.name,a.current_balance::text AS current_balance,a.balance_opening_date,
   (CASE WHEN o.id IS NOT NULL THEN jsonb_build_object('id',o.id,'observed_on',o.observed_on,'source',o.source,'observed_balance',o.observed_balance::text,
      'cutoff_kind',o.cutoff_kind,'recorded_at',o.recorded_at) END) AS observation,
   CASE WHEN status.reason='comparable' THEN (a.initial_balance+m.net_at_date)::text END AS internal_at_date,
   CASE WHEN status.reason='comparable' THEN (o.observed_balance-a.initial_balance-m.net_at_date)::text END AS difference,
   status.reason AS comparison_status,
   h.total AS observation_count,h.recent AS history
  FROM public.financial_accounts a
  LEFT JOIN LATERAL (SELECT * FROM public.fin_bank_account_observations WHERE account_id=a.id ORDER BY observed_on DESC,recorded_at DESC,id DESC LIMIT 1) o ON true
  CROSS JOIN LATERAL (
   SELECT coalesce(sum(CASE WHEN e.type='receber' THEN m.value WHEN e.type='pagar' THEN -m.value END)
    FILTER(WHERE m.movement_date>=a.balance_opening_date),0) AS net_all,
    coalesce(sum(CASE WHEN e.type='receber' THEN m.value WHEN e.type='pagar' THEN -m.value END)
    FILTER(WHERE m.movement_date>=a.balance_opening_date AND m.movement_date<=o.observed_on),0) AS net_at_date,
    count(*) FILTER(WHERE (m.movement_date IS NULL OR m.movement_date>=a.balance_opening_date) AND
     (m.movement_date IS NULL OR e.type IS NULL OR e.type NOT IN ('receber','pagar') OR m.value IS NULL)) AS invalid
   FROM public.financial_movements m LEFT JOIN public.financial_entries e ON e.id=m.entry_id WHERE m.account_id=a.id
  ) m
  CROSS JOIN LATERAL (SELECT CASE
    WHEN o.id IS NULL THEN 'no_observation'
    WHEN o.cutoff_kind<>'end_of_day' THEN 'intraday'
    WHEN a.balance_opening_date IS NULL OR a.initial_balance IS NULL OR o.observed_on<a.balance_opening_date THEN 'no_baseline'
    WHEN m.invalid<>0 OR a.current_balance IS DISTINCT FROM a.initial_balance+m.net_all THEN 'ledger_drift'
    ELSE 'comparable' END AS reason) status
  CROSS JOIN LATERAL (
    SELECT (SELECT count(*) FROM public.fin_bank_account_observations WHERE account_id=a.id) AS total,
    coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.observed_on DESC,x.recorded_at DESC,x.id DESC),'[]'::jsonb) AS recent
    FROM (SELECT id,observed_on,source,observed_balance::text AS observed_balance,cutoff_kind,recorded_at
     FROM public.fin_bank_account_observations WHERE account_id=a.id ORDER BY observed_on DESC,recorded_at DESC,id DESC LIMIT 30) x
  ) h
  WHERE a.type='banco' AND a.is_active
 ) b;
 RETURN v_result;
END; $function$;

CREATE OR REPLACE FUNCTION public.list_fin_credit_card_management()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
   RAISE EXCEPTION 'credit_card_admin_required' USING ERRCODE='42501';
 END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(card) ORDER BY card.name,card.id),'[]'::jsonb) INTO v_result
 FROM (
   SELECT a.id,a.name,
     (SELECT jsonb_build_object(
       'id',o.id,'observed_on',o.observed_on,'source',o.source,'total_limit',o.total_limit::text,
       'available_limit',o.available_limit::text,'observed_invoice_amount',o.observed_invoice_amount::text,
       'invoice_state',o.invoice_state,'closing_date',o.closing_date,'due_date',o.due_date,'recorded_at',o.recorded_at
     ) FROM public.fin_credit_card_observations o WHERE o.account_id=a.id
     ORDER BY o.observed_on DESC,o.recorded_at DESC,o.id DESC LIMIT 1) AS observation,
     COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.due_date)
     FROM (SELECT e.due_date,count(*) AS entries,sum(e.value)::text AS principal,
       sum(coalesce(e.value_paid,0))::text AS paid,
       sum(coalesce(e.value_supplier_credit,0))::text AS credit,
       sum(e.value-coalesce(e.value_paid,0)-coalesce(e.value_supplier_credit,0))::text AS remaining
       FROM public.financial_entries e
       WHERE e.account_id=a.id AND e.type='pagar' AND e.lifecycle_status='active'
       GROUP BY e.due_date
       HAVING sum(e.value-coalesce(e.value_paid,0)-coalesce(e.value_supplier_credit,0))<>0
       OR e.due_date >= ((now() AT TIME ZONE 'America/Sao_Paulo')::date - 90)
     ) c),'[]'::jsonb) AS cycles
   FROM public.financial_accounts a WHERE a.type='cartao' AND a.is_active
 ) card;
 RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.finance_agent_dispatch_v1(uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finance_agent_dispatch_v1(uuid,text,jsonb,text) TO service_role;
\ir ../docs/architecture/proposals/FIN_MC_E01_BUSINESS_RPC_SCOPE_NAO_APLICAR.sql
-- Synthetic business UI (explicit context, as in the adapted useFinancial).
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000001',true);
SELECT set_config('fixture.jwt','{}',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000001'; acc uuid:='30000000-0000-4000-8000-000000000001'; entry_id uuid; bank jsonb; cards jsonb;
BEGIN
 INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,account_id,lifecycle_status,is_conciliated) VALUES(ctx,'pagar','business UI fixture',8,0,'2025-12-25',acc,'active',false) RETURNING id INTO entry_id;
 INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date) VALUES(ctx,entry_id,acc,8,'2025-12-25');
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=acc)<>92 OR (SELECT value_paid FROM public.financial_entries WHERE id=entry_id)<>8 THEN RAISE EXCEPTION 'business UI regression'; END IF;
 bank:=public.list_fin_bank_account_management();cards:=public.list_fin_credit_card_management();
 IF jsonb_array_length(bank)<>1 OR bank#>>'{0,id}'<>acc::text OR jsonb_array_length(cards)<>0 THEN RAISE EXCEPTION 'business account management leaked other context'; END IF;
 BEGIN
  INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,account_id,lifecycle_status,is_conciliated)
  VALUES(ctx,'pagar','cross',1,0,'2025-12-25','30000000-0000-4000-8000-000000000002','active',false);
  RAISE EXCEPTION 'cross-context account accepted'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$
DECLARE actor uuid:='20000000-0000-4000-8000-000000000001'; res jsonb; req jsonb;
BEGIN
 res:=public.finance_agent_dispatch_v1(actor,'list_reference_data','{}',NULL);
 IF jsonb_array_length(res->'accounts')<>1 OR jsonb_array_length(res->'categories')<>1 OR res#>>'{accounts,0,id}'<>'30000000-0000-4000-8000-000000000001' THEN RAISE EXCEPTION 'gateway leaked another context'; END IF;
 res:=public.finance_agent_dispatch_v1(actor,'query_uncategorized','{}',NULL);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(res->'rows') x WHERE x->>'account_id' IN ('30000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003')) THEN RAISE EXCEPTION 'gateway uncategorized scope invalid'; END IF;
 req:='{"account_id":"30000000-0000-4000-8000-000000000001","category_id":"40000000-0000-4000-8000-000000000001","type":"pagar","description":"Gateway fixture","amount":"11.00","due_date":"2025-12-26"}';
 res:=public.finance_agent_dispatch_v1(actor,'create_transaction',req,'fixture-001');
 IF res->>'affected_count'<>'1' THEN RAISE EXCEPTION 'gateway create failed'; END IF;
 BEGIN
  PERFORM public.finance_agent_dispatch_v1(actor,'create_transaction',req||'{"account_id":"30000000-0000-4000-8000-000000000002"}','fixture-002');
  RAISE EXCEPTION 'gateway accepted family account'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  PERFORM public.finance_agent_dispatch_v1(actor,'batch_update_categories','{"items":[{"transaction_id":"50000000-0000-4000-8000-000000000004","category_id":"40000000-0000-4000-8000-000000000001"}]}','fixture-003');
  RAISE EXCEPTION 'gateway changed family entry'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE description='Gateway fixture' AND context_id='10000000-0000-4000-8000-000000000001' AND value=11 AND value_paid=0)
 OR (SELECT current_balance FROM public.financial_accounts WHERE id='30000000-0000-4000-8000-000000000002')<>252.66 THEN RAISE EXCEPTION 'business gateway readback failed'; END IF;
 IF has_function_privilege('authenticated','public.finance_agent_dispatch_v1(uuid,text,jsonb,text)','EXECUTE') THEN RAISE EXCEPTION 'gateway ACL changed'; END IF;
END $$;

-- Corporate relation guards: minimal structures corresponding to live columns.
ALTER TABLE public.financial_entries ADD COLUMN contact_id uuid, ADD COLUMN platform_id uuid,
 ADD COLUMN channel_account_id uuid, ADD COLUMN sales_channel text, ADD COLUMN marketplace_account text;
CREATE TABLE public.orders(financial_account_id uuid);
CREATE TABLE public.marketplace_settlements(financial_account_id uuid);
CREATE TABLE public.economic_financial_attributions(financial_entry_id uuid);
CREATE TABLE public.economic_prediction_reconciliations(financial_entry_id uuid);
\ir ../docs/architecture/proposals/FIN_MC_E01_COMMERCIAL_RELATIONS_NAO_APLICAR.sql
DO $$
BEGIN
 INSERT INTO public.orders(financial_account_id) VALUES ('30000000-0000-4000-8000-000000000001');
 INSERT INTO public.production_closing_financial_entries(financial_entry_id) VALUES ('50000000-0000-4000-8000-000000000001');
 BEGIN
  INSERT INTO public.orders(financial_account_id) VALUES ('30000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'cross-context order accepted'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.production_closing_financial_entries(financial_entry_id) VALUES ('50000000-0000-4000-8000-000000000004');
  RAISE EXCEPTION 'cross-context production accepted'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  UPDATE public.financial_entries SET purchase_order_id=gen_random_uuid() WHERE id='50000000-0000-4000-8000-000000000004';
  RAISE EXCEPTION 'family entry linked to commercial purchase'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
