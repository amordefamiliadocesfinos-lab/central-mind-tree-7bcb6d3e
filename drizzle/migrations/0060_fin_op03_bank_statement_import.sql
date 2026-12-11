-- FIN-OP03 E04.3: adapt reviewed E3 bank candidates. No historical backfill or new authority.
-- Uses the existing protected finance owner capability and canonical statement identity.
ALTER TABLE public.financial_movements
 ADD COLUMN import_hash text,
 ADD COLUMN import_source text,
 ADD COLUMN import_external_id text,
 ADD COLUMN imported_at timestamptz,
 ADD COLUMN import_file_name text,
 ADD COLUMN import_file_type text,
 ADD COLUMN imported_by text;
-- A canonical hash includes the account identity. Reject the same hash even
-- if a mismatched account/source is supplied. Existing entry hash uniqueness
-- and writer-level cross-table checks remain necessary.
CREATE UNIQUE INDEX uq_financial_movements_import_hash
 ON public.financial_movements(import_hash) WHERE import_hash IS NOT NULL;
ALTER TABLE public.financial_movements ADD CONSTRAINT fin_e3_movement_import_identity
 CHECK (import_hash IS NULL OR (account_id IS NOT NULL AND import_source='extrato_arquivo'
 AND import_source IS NOT NULL AND import_hash ~ '^[a-f0-9]{64}$' AND imported_at IS NOT NULL));
--> statement-breakpoint
CREATE FUNCTION public.fin_e3_import_new_candidate(p_account uuid,p_type text,p_value numeric,p_date date,p_hash text,p_description text,p_category uuid,p_contact uuid,p_external text,p_file_name text,p_file_type text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE; eid uuid; mid uuid; src text; ext text; cash boolean; n integer;
BEGIN
 IF p_account IS NULL OR p_type IS NULL OR p_type NOT IN ('pagar','receber') OR p_date IS NULL OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR p_description IS NULL OR btrim(p_description)='' OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) THEN RAISE EXCEPTION 'invalid import'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||p_hash,0));
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'banco' THEN RAISE EXCEPTION 'invalid import account'; END IF;
 cash:=a.type<>'cartao';src:=CASE WHEN cash THEN 'extrato_arquivo' ELSE 'extrato_cartao' END;
 ext:=CASE WHEN nullif(p_external,'') IS NULL THEN NULL ELSE p_hash END;
 SELECT * INTO e FROM public.financial_entries WHERE import_hash=p_hash FOR UPDATE;
 IF e.id IS NOT NULL THEN
  IF e.account_id IS DISTINCT FROM p_account OR e.type<>p_type OR e.value<>p_value OR e.due_date<>p_date OR e.description<>p_description OR e.category_id IS DISTINCT FROM p_category OR e.contact_id IS DISTINCT FROM p_contact OR e.order_id IS NOT NULL OR e.import_source IS DISTINCT FROM src OR e.import_external_id IS DISTINCT FROM ext OR e.lifecycle_status<>'active' THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  SELECT count(*) INTO n FROM public.financial_movements WHERE entry_id=e.id;
  IF cash THEN
   SELECT id INTO mid FROM public.financial_movements WHERE entry_id=e.id AND account_id=p_account AND value=p_value AND movement_date=p_date AND import_hash=p_hash AND import_source=src AND import_external_id IS NOT DISTINCT FROM nullif(p_external,'');
   IF n<>1 OR mid IS NULL OR e.value_paid<>p_value OR e.payment_date IS DISTINCT FROM p_date THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  ELSIF n<>0 OR e.value_paid<>0 OR e.payment_date IS NOT NULL THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'movement_id',mid,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_movements WHERE import_hash=p_hash) THEN RAISE EXCEPTION 'import already observed on movement'; END IF;
 INSERT INTO public.financial_entries(type,description,value,due_date,original_due_date,account_id,category_id,contact_id,notes,import_source,import_file_name,import_file_type,imported_at,import_hash,import_external_id,imported_by,import_transaction_date)
 VALUES(p_type,p_description,p_value,p_date,p_date,p_account,p_category,p_contact,CASE WHEN cash THEN 'Importado via extrato' ELSE 'Compra no cartão — importada via extrato' END,src,p_file_name,p_file_type,now(),p_hash,ext,auth.uid()::text,p_date) RETURNING id INTO eid;
 IF cash THEN
  INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date,notes,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
  VALUES(eid,p_account,p_value,p_date,'Importado via extrato',p_hash,src,nullif(p_external,''),now(),p_file_name,p_file_type,auth.uid()::text) RETURNING id INTO mid;
  UPDATE public.financial_entries SET payment_date=p_date,is_conciliated=true,conciliated_at=now() WHERE id=eid;
  IF (SELECT value_paid FROM public.financial_entries WHERE id=eid) IS DISTINCT FROM p_value OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM (a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END) THEN RAISE EXCEPTION 'import readback mismatch'; END IF;
 ELSE
  IF (SELECT value_paid FROM public.financial_entries WHERE id=eid)<>0 OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'card import readback mismatch'; END IF;
 END IF;
 RETURN jsonb_build_object('entry_id',eid,'movement_id',mid,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_import_new_candidate(uuid,text,numeric,date,text,text,uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.fin_e3_reconcile_candidate(p_mode text,p_entry uuid,p_movement uuid,p_account uuid,p_type text,p_value numeric,p_date date,p_hash text,p_external text,p_file_name text,p_file_type text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE; m public.financial_movements%ROWTYPE; eid uuid; mid uuid; total numeric; v_expected numeric;
BEGIN
 IF p_mode IS NULL OR p_mode NOT IN ('entry','movement') OR p_type IS NULL OR p_type NOT IN('pagar','receber') OR p_date IS NULL OR p_account IS NULL OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2)
 OR (p_mode='entry' AND (p_entry IS NULL OR p_movement IS NOT NULL)) OR (p_mode='movement' AND (p_movement IS NULL OR p_entry IS NOT NULL)) THEN RAISE EXCEPTION 'invalid reconciliation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||p_hash,0));
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'banco' THEN RAISE EXCEPTION 'invalid reconciliation account'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=p_hash) THEN RAISE EXCEPTION 'statement hash already on entry'; END IF;
 SELECT * INTO m FROM public.financial_movements WHERE import_hash=p_hash;
 IF m.id IS NOT NULL THEN
  IF m.account_id IS DISTINCT FROM p_account OR m.import_source IS DISTINCT FROM 'extrato_arquivo' THEN RAISE EXCEPTION 'reconciliation replay conflict'; END IF;
  SELECT * INTO e FROM public.financial_entries WHERE id=m.entry_id;
  IF e.id IS NULL OR e.type<>p_type OR e.lifecycle_status<>'active' OR m.value<>p_value OR m.movement_date<>p_date OR m.import_external_id IS DISTINCT FROM nullif(p_external,'') OR (p_mode='entry' AND m.entry_id<>p_entry) OR (p_mode='movement' AND m.id<>p_movement) THEN RAISE EXCEPTION 'reconciliation replay conflict'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'movement_id',m.id,'replayed',true);
 END IF;
 IF p_mode='entry' THEN eid:=p_entry;
 ELSE SELECT entry_id INTO eid FROM public.financial_movements WHERE id=p_movement; END IF;
 SELECT * INTO e FROM public.financial_entries WHERE id=eid FOR UPDATE;
 IF e.id IS NULL OR e.lifecycle_status<>'active' OR (p_mode='entry' AND e.is_conciliated) OR e.type<>p_type OR (e.account_id IS NOT NULL AND e.account_id<>p_account) OR e.value_supplier_credit<>0 OR e.order_id IS NOT NULL OR e.purchase_order_id IS NOT NULL OR e.external_freight_purchase_order_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.financial_order_links z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.production_salary_card_allocations z WHERE (z.source_entry_id=e.id OR z.target_entry_id=e.id) AND z.reversed_at IS NULL)
 OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR e.value_paid>e.value THEN RAISE EXCEPTION 'incompatible reconciliation entry'; END IF;
 SELECT coalesce(sum(value),0) INTO total FROM public.financial_movements WHERE entry_id=e.id;
 IF total<>e.value_paid THEN RAISE EXCEPTION 'reconciliation source mismatch'; END IF;
 IF p_mode='entry' THEN
  IF p_value>e.value-e.value_paid THEN RAISE EXCEPTION 'reconciliation exceeds remaining'; END IF;
  INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date,notes,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
  VALUES(e.id,p_account,p_value,p_date,'Conciliado via importação de extrato',p_hash,'extrato_arquivo',nullif(p_external,''),now(),p_file_name,p_file_type,auth.uid()::text) RETURNING id INTO mid;
  v_expected:=e.value_paid+p_value;
  IF (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM (a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END) THEN RAISE EXCEPTION 'reconciliation balance mismatch'; END IF;
  IF v_expected=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE id=e.id; END IF;
 ELSE
  SELECT * INTO m FROM public.financial_movements WHERE id=p_movement FOR UPDATE;
  IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date<>p_date OR m.import_hash IS NOT NULL THEN RAISE EXCEPTION 'incompatible existing movement'; END IF;
  UPDATE public.financial_movements SET import_hash=p_hash,import_source='extrato_arquivo',import_external_id=nullif(p_external,''),imported_at=now(),import_file_name=p_file_name,import_file_type=p_file_type,imported_by=auth.uid()::text WHERE id=m.id;
  mid:=m.id;v_expected:=e.value_paid;
  IF (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'existing movement changed balance'; END IF;
 END IF;
 IF (SELECT value_paid FROM public.financial_entries WHERE id=e.id) IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'reconciliation readback mismatch'; END IF;
 -- Full payment alone is not reconciliation. Every movement needs bank evidence.
 IF NOT e.is_conciliated AND v_expected=e.value AND NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id AND (import_hash IS NULL OR import_source IS DISTINCT FROM 'extrato_arquivo' OR account_id IS DISTINCT FROM p_account OR imported_at IS NULL OR value<=0 OR value<>round(value,2))) THEN
  UPDATE public.financial_entries SET is_conciliated=true,conciliated_at=now() WHERE id=e.id;
 END IF;
 RETURN jsonb_build_object('entry_id',e.id,'movement_id',mid,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_reconcile_candidate(text,uuid,uuid,uuid,text,numeric,date,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.fin_e3_bank_statement_batch_internal(p_account uuid,p_file_name text,p_file_type text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $batch$
DECLARE r record; a public.financial_accounts%ROWTYPE; n integer; result jsonb:='[]'::jsonb; item jsonb;
BEGIN
 IF p_account IS NULL OR p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'invalid statement batch'; END IF;
 n:=jsonb_array_length(p_rows);
 IF n NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid statement batch size'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x WHERE jsonb_typeof(x)<>'object') THEN RAISE EXCEPTION 'invalid statement row'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(mode text, type text, value numeric, movement_date date, hash text, description text, category_id uuid, contact_id uuid, external_id text, entry_id uuid, movement_id uuid, order_id uuid)
 WHERE mode IS NULL OR mode NOT IN ('new','entry','movement') OR type IS NULL OR type NOT IN ('pagar','receber') OR value IS NULL OR value::text IN ('NaN','Infinity','-Infinity') OR value<=0 OR value<>round(value,2) OR movement_date IS NULL OR hash IS NULL OR hash !~ '^[a-f0-9]{64}$' OR order_id IS NOT NULL
 OR (mode='new' AND (entry_id IS NOT NULL OR movement_id IS NOT NULL OR description IS NULL OR btrim(description)=''))
 OR (mode='entry' AND (entry_id IS NULL OR movement_id IS NOT NULL))
 OR (mode='movement' AND (entry_id IS NOT NULL OR movement_id IS NULL))) THEN RAISE EXCEPTION 'invalid statement row'; END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_rows) x(hash text))<>n THEN RAISE EXCEPTION 'duplicate statement hash'; END IF;
 -- Reject multiple selected rows touching the same existing obligation, even
 -- when one row selects a movement and another selects the parent entry.
 IF EXISTS(SELECT 1 FROM (
  SELECT CASE WHEN x.mode='entry' THEN x.entry_id ELSE m.entry_id END AS target
  FROM jsonb_to_recordset(p_rows) x(mode text,entry_id uuid,movement_id uuid)
  LEFT JOIN public.financial_movements m ON m.id=x.movement_id WHERE x.mode<>'new'
 ) q GROUP BY target HAVING target IS NULL OR count(*)>1) THEN RAISE EXCEPTION 'duplicate or missing statement target'; END IF;
 -- Take all hash locks in stable order before account lock; underlying
 -- candidate writers acquire the same locks. Mixed legacy writers are not certified.
 FOR r IN SELECT hash FROM jsonb_to_recordset(p_rows) x(hash text) ORDER BY hash LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||r.hash,0));
 END LOOP;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'banco' THEN RAISE EXCEPTION 'invalid statement account'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(mode text,type text,value numeric,movement_date date,hash text,description text,category_id uuid,contact_id uuid,external_id text,entry_id uuid,movement_id uuid,order_id uuid) ORDER BY hash LOOP
  IF a.type='cartao' AND (r.mode<>'new' OR r.type<>'pagar') THEN RAISE EXCEPTION 'invalid card statement row'; END IF;
  IF r.mode='new' THEN
   IF r.category_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.is_active AND c.type IN (r.type,'ambos')) THEN RAISE EXCEPTION 'invalid statement category'; END IF;
   item:=public.fin_e3_import_new_candidate(p_account,r.type,r.value,r.movement_date,r.hash,r.description,r.category_id,r.contact_id,r.external_id,p_file_name,p_file_type);
  ELSE
   item:=public.fin_e3_reconcile_candidate(r.mode,r.entry_id,r.movement_id,p_account,r.type,r.value,r.movement_date,r.hash,r.external_id,p_file_name,p_file_type);
  END IF;
  IF item->>'entry_id' IS NULL THEN RAISE EXCEPTION 'statement batch readback missing'; END IF;
  result:=result||jsonb_build_array(item||jsonb_build_object('hash',r.hash));
 END LOOP;
 RETURN jsonb_build_object('contract','fin-e3-statement-v1','count',n,'rows',result);
END $batch$;
REVOKE ALL ON FUNCTION public.fin_e3_bank_statement_batch_internal(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.fin_e3_import_statement_batch_v1(p_account uuid,p_file_name text,p_file_type text,p_rows jsonb)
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
 ) THEN RAISE EXCEPTION 'statement possible repeated batch fact requires review'; END IF;
 -- Recheck the ledger on the server; a different format/description must not
 -- silently create another movement. Same-day equal-value facts may be legitimate,
 -- but require individual review. Never infer a duplicate or auto-link.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(mode text,type text,movement_date date,value numeric,hash text,entry_id uuid,movement_id uuid) LOOP
  IF r.mode='new' AND NOT EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.import_hash=r.hash) THEN
   IF EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.lifecycle_status='active' AND e.type=r.type AND (e.account_id=p_account OR e.account_id IS NULL) AND e.due_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND (e.value=r.value OR e.value-e.value_paid=r.value))
   OR EXISTS(SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id WHERE e.type=r.type AND (m.account_id=p_account OR m.account_id IS NULL) AND m.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND m.value=r.value)
   THEN RAISE EXCEPTION 'statement possible existing fact requires review'; END IF;
  ELSIF r.mode='entry' AND NOT EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.import_hash=r.hash) THEN
   IF EXISTS(SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id WHERE e.type=r.type AND (m.account_id=p_account OR m.account_id IS NULL) AND m.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND m.value=r.value)
   THEN RAISE EXCEPTION 'statement possible existing movement requires review'; END IF;
  END IF;
 END LOOP;
 RETURN public.fin_e3_bank_statement_batch_internal(p_account,p_file_name,p_file_type,p_rows);
END $batch$;
REVOKE ALL ON FUNCTION public.fin_e3_import_statement_batch_v1(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.fin_e3_statement_writer_status_v1()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp
AS $$ SELECT jsonb_build_object('contract','fin-e3-statement-v1','ready',fin_e3_card_private.owner_capability_id() IS NOT NULL) $$;
REVOKE ALL ON FUNCTION public.fin_e3_statement_writer_status_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_e3_statement_writer_status_v1(),public.fin_e3_import_statement_batch_v1(uuid,text,text,jsonb) TO authenticated;
