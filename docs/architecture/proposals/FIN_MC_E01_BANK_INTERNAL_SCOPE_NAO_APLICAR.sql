-- Candidate only. Exact live definitions + source hash guards.
-- Stage A required; B not authorized until all privileged consumers validated.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='bank_distinct_statement_entry' AND md5(pg_get_functiondef(p.oid))='c98b46046253e3f28c3f145033260929') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.bank_distinct_statement_entry'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.bank_distinct_statement_entry(p_entry uuid, p_account uuid, p_external text, p_file_type text, p_date date)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT p_file_type IN ('csv','ofx') AND nullif(btrim(p_external),'') IS NOT NULL AND EXISTS(
  SELECT 1 FROM public.financial_entries e JOIN public.financial_movements m ON m.entry_id=e.id AND m.context_id=e.context_id
  WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.id=p_entry AND e.lifecycle_status='active' AND e.account_id=p_account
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
    AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=e.context_id AND x.entry_id=e.id)=1
    AND NOT EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements x WHERE x.movement_id=m.id)
 );
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_associate_statement_evidence_v1' AND md5(pg_get_functiondef(p.oid))='15f4fd70912cb109d6a6499703e16f01') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_associate_statement_evidence_v1'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.fin_e3_associate_statement_evidence_v1(p_account uuid, p_file_name text, p_file_type text, p_groups jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE g jsonb; br jsonb; a public.financial_accounts%ROWTYPE; mid uuid; gid uuid; d date; n int; k int; bank_total numeric; ledger_total numeric; snapshot jsonb; bank_kind text; bank_value numeric; result jsonb:='[]'; ids uuid[]; hs text[]; existing_group uuid; matched int;
BEGIN
 IF fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'proprietário autorizado requerido' USING ERRCODE='42501'; END IF;
 IF p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR p_file_type IS NULL OR p_file_type NOT IN ('ofx','csv','xls','xlsx','txt','pdf') OR p_groups IS NULL OR jsonb_typeof(p_groups)<>'array' OR jsonb_array_length(p_groups) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid documentary batch'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO a FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'banco' OR a.balance_opening_date IS NULL THEN RAISE EXCEPTION 'invalid statement account'; END IF;
 FOR g IN SELECT value FROM jsonb_array_elements(p_groups) LOOP
  IF jsonb_typeof(g->'bank_rows') IS DISTINCT FROM 'array' OR jsonb_typeof(g->'movement_ids') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid evidence group'; END IF;
  n:=jsonb_array_length(g->'bank_rows'); k:=jsonb_array_length(g->'movement_ids');
  IF n NOT BETWEEN 1 AND 300 OR k NOT BETWEEN 1 AND 300 OR (n>1 AND n<>k) THEN RAISE EXCEPTION 'invalid group cardinality'; END IF;
  SELECT array_agg(v::uuid ORDER BY v::uuid) INTO ids FROM jsonb_array_elements_text(g->'movement_ids') t(v);
  IF cardinality(ids)<>(SELECT count(DISTINCT x) FROM unnest(ids) x) THEN RAISE EXCEPTION 'repeated movement in group'; END IF;
  d:=NULL;bank_total:=0;bank_kind:=NULL;bank_value:=NULL;hs:=ARRAY[]::text[];
  FOR br IN SELECT value FROM jsonb_array_elements(g->'bank_rows') LOOP
   IF br->>'hash' IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,(br->>'movement_date')::date,(br->>'value')::numeric,br->>'type',br->>'description',br->>'external_id') THEN RAISE EXCEPTION 'statement identity mismatch'; END IF;
   IF d IS NULL THEN d:=(br->>'movement_date')::date;bank_kind:=br->>'type';bank_value:=(br->>'value')::numeric; END IF;
   IF (br->>'movement_date')::date<>d OR d<a.balance_opening_date OR d>(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'invalid evidence date'; END IF;
   IF n>1 AND (br->>'type'<>bank_kind OR (br->>'value')::numeric<>bank_value OR nullif(br->>'external_id','') IS NULL) THEN RAISE EXCEPTION 'repeated group requires distinct documentary identities and equal direction/value'; END IF;
   hs:=array_append(hs,br->>'hash');
   bank_total:=bank_total+CASE WHEN br->>'type'='receber' THEN (br->>'value')::numeric ELSE -(br->>'value')::numeric END;
  END LOOP;
  IF cardinality(hs)<>(SELECT count(DISTINCT x) FROM unnest(hs) x) OR (n>1 AND n<>(SELECT count(DISTINCT x->>'external_id') FROM jsonb_array_elements(g->'bank_rows') x)) THEN RAISE EXCEPTION 'duplicate bank identity'; END IF;
  SELECT count(*),min(group_id::text)::uuid INTO matched,existing_group FROM public.fin_bank_statement_evidence_rows WHERE hash=ANY(hs);
  IF matched>0 THEN
   IF matched<>n OR (SELECT count(*) FROM public.fin_bank_statement_evidence_rows WHERE group_id=existing_group)<>n OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_rows WHERE hash=ANY(hs) AND group_id<>existing_group) OR NOT EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups WHERE id=existing_group AND account_id=p_account) OR (SELECT array_agg(movement_id ORDER BY movement_id) FROM public.fin_bank_statement_evidence_movements WHERE group_id=existing_group) IS DISTINCT FROM ids THEN RAISE EXCEPTION 'evidence replay conflict'; END IF;
   result:=result||jsonb_build_array(jsonb_build_object('group_id',existing_group,'hashes',to_jsonb(hs),'movement_ids',to_jsonb(ids),'replayed',true));CONTINUE;
  END IF;
  IF EXISTS(SELECT 1 FROM public.financial_movements WHERE import_hash=ANY(hs)) OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=ANY(hs)) OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements WHERE movement_id=ANY(ids)) THEN RAISE EXCEPTION 'evidence already linked'; END IF;
  SELECT count(*),coalesce(sum(CASE WHEN e.type='receber' THEN m.value ELSE -m.value END),0),
   jsonb_agg(jsonb_build_object('id',m.id,'entry_id',e.id,'date',m.movement_date,'type',e.type,'value',m.value,'description',e.description) ORDER BY m.id)
  INTO matched,ledger_total,snapshot
  FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id AND e.context_id=m.context_id
  WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.id=ANY(ids) AND m.account_id=p_account AND m.movement_date=d AND m.import_hash IS NULL AND e.lifecycle_status='active' AND e.type IN ('receber','pagar') AND m.value>0 AND m.value=round(m.value,2)
  AND (n=1 OR (e.type=bank_kind AND m.value=bank_value));
  IF matched<>k OR ledger_total<>bank_total THEN RAISE EXCEPTION 'incompatible movements or nonzero documentary difference'; END IF;
  INSERT INTO public.fin_bank_statement_evidence_groups(account_id,movement_date,file_name,file_type,created_by,bank_rows,movement_snapshot) VALUES(p_account,d,p_file_name,p_file_type,auth.uid(),g->'bank_rows',snapshot) RETURNING id INTO gid;
  INSERT INTO public.fin_bank_statement_evidence_rows(hash,group_id) SELECT x,gid FROM unnest(hs) x;
  INSERT INTO public.fin_bank_statement_evidence_movements(movement_id,group_id) SELECT x,gid FROM unnest(ids) x;
  -- Preserve the v1 metadata/reporting for one-to-one evidence only.
  IF n=1 AND k=1 THEN
   br:=g->'bank_rows'->0;
   UPDATE public.financial_movements SET import_hash=br->>'hash',import_source='extrato_arquivo',import_external_id=nullif(br->>'external_id',''),imported_at=now(),import_file_name=p_file_name,import_file_type=p_file_type,imported_by=auth.uid()::text WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=ids[1];
  END IF;
  result:=result||jsonb_build_array(jsonb_build_object('group_id',gid,'hashes',to_jsonb(hs),'movement_ids',to_jsonb(ids),'replayed',false));
 END LOOP;
 IF (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'evidence changed balance'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-evidence-v1','count',jsonb_array_length(result),'groups',result);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_bank_statement_batch_internal' AND md5(pg_get_functiondef(p.oid))='5f38b96825cd3563d0b67e16468a514f') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_bank_statement_batch_internal'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.fin_e3_bank_statement_batch_internal(p_account uuid, p_file_name text, p_file_type text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
  LEFT JOIN public.financial_movements m ON m.id=x.movement_id AND m.context_id='10000000-0000-4000-8000-000000000001'::uuid WHERE x.mode<>'new'
 ) q GROUP BY target HAVING target IS NULL OR count(*)>1) THEN RAISE EXCEPTION 'duplicate or missing statement target'; END IF;
 -- Take all hash locks in stable order before account lock; underlying
 -- candidate writers acquire the same locks. Mixed legacy writers are not certified.
 FOR r IN SELECT hash FROM jsonb_to_recordset(p_rows) x(hash text) ORDER BY hash LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||r.hash,0));
 END LOOP;
 SELECT * INTO a FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'banco' THEN RAISE EXCEPTION 'invalid statement account'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(mode text,type text,value numeric,movement_date date,hash text,description text,category_id uuid,contact_id uuid,external_id text,entry_id uuid,movement_id uuid,order_id uuid) ORDER BY hash LOOP
  IF a.type='cartao' AND (r.mode<>'new' OR r.type<>'pagar') THEN RAISE EXCEPTION 'invalid card statement row'; END IF;
  IF r.mode='new' THEN
   IF r.category_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN (r.type,'ambos')) THEN RAISE EXCEPTION 'invalid statement category'; END IF;
   item:=public.fin_e3_import_new_candidate(p_account,r.type,r.value,r.movement_date,r.hash,r.description,r.category_id,r.contact_id,r.external_id,p_file_name,p_file_type);
  ELSE
   item:=public.fin_e3_reconcile_candidate(r.mode,r.entry_id,r.movement_id,p_account,r.type,r.value,r.movement_date,r.hash,r.external_id,p_file_name,p_file_type);
  END IF;
  IF item->>'entry_id' IS NULL THEN RAISE EXCEPTION 'statement batch readback missing'; END IF;
  result:=result||jsonb_build_array(item||jsonb_build_object('hash',r.hash));
 END LOOP;
 RETURN jsonb_build_object('contract','fin-e3-statement-v1','count',n,'rows',result);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_import_new_candidate' AND md5(pg_get_functiondef(p.oid))='9d3b112ae14cc28b9bb264b0fb763a1e') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_import_new_candidate'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.fin_e3_import_new_candidate(p_account uuid, p_type text, p_value numeric, p_date date, p_hash text, p_description text, p_category uuid, p_contact uuid, p_external text, p_file_name text, p_file_type text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE; eid uuid; mid uuid; src text; ext text; cash boolean; n integer;
BEGIN
 IF p_account IS NULL OR p_type IS NULL OR p_type NOT IN ('pagar','receber') OR p_date IS NULL OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR p_description IS NULL OR btrim(p_description)='' OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) THEN RAISE EXCEPTION 'invalid import'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||p_hash,0));
 SELECT * INTO a FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'banco' THEN RAISE EXCEPTION 'invalid import account'; END IF;
 IF p_category IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_category AND is_active AND type IN(p_type,'ambos')) THEN RAISE EXCEPTION 'invalid statement category'; END IF;
 cash:=a.type<>'cartao';src:=CASE WHEN cash THEN 'extrato_arquivo' ELSE 'extrato_cartao' END;
 ext:=CASE WHEN nullif(p_external,'') IS NULL THEN NULL ELSE p_hash END;
 SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND import_hash=p_hash FOR UPDATE;
 IF e.id IS NOT NULL THEN
  IF e.account_id IS DISTINCT FROM p_account OR e.type<>p_type OR e.value<>p_value OR e.due_date<>p_date OR e.description<>p_description OR e.category_id IS DISTINCT FROM p_category OR e.contact_id IS DISTINCT FROM p_contact OR e.order_id IS NOT NULL OR e.import_source IS DISTINCT FROM src OR e.import_external_id IS DISTINCT FROM ext OR e.lifecycle_status<>'active' THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  SELECT count(*) INTO n FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id;
  IF cash THEN
   SELECT id INTO mid FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id AND account_id=p_account AND value=p_value AND movement_date=p_date AND import_hash=p_hash AND import_source=src AND import_external_id IS NOT DISTINCT FROM nullif(p_external,'');
   IF n<>1 OR mid IS NULL OR e.value_paid<>p_value OR e.payment_date IS DISTINCT FROM p_date THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  ELSIF n<>0 OR e.value_paid<>0 OR e.payment_date IS NOT NULL THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'movement_id',mid,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_movements WHERE import_hash=p_hash) THEN RAISE EXCEPTION 'import already observed on movement'; END IF;
 INSERT INTO public.financial_entries(context_id,type,description,value,due_date,original_due_date,account_id,category_id,contact_id,notes,import_source,import_file_name,import_file_type,imported_at,import_hash,import_external_id,imported_by,import_transaction_date)
 VALUES('10000000-0000-4000-8000-000000000001'::uuid,p_type,p_description,p_value,p_date,p_date,p_account,p_category,p_contact,CASE WHEN cash THEN 'Importado via extrato' ELSE 'Compra no cartão — importada via extrato' END,src,p_file_name,p_file_type,now(),p_hash,ext,auth.uid()::text,p_date) RETURNING id INTO eid;
 IF cash THEN
  INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,notes,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
  VALUES('10000000-0000-4000-8000-000000000001'::uuid,eid,p_account,p_value,p_date,'Importado via extrato',p_hash,src,nullif(p_external,''),now(),p_file_name,p_file_type,auth.uid()::text) RETURNING id INTO mid;
  UPDATE public.financial_entries SET payment_date=p_date,is_conciliated=true,conciliated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=eid;
  IF (SELECT value_paid FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=eid) IS DISTINCT FROM p_value OR (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM (a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END) THEN RAISE EXCEPTION 'import readback mismatch'; END IF;
 ELSE
  IF (SELECT value_paid FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=eid)<>0 OR (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'card import readback mismatch'; END IF;
 END IF;
 RETURN jsonb_build_object('entry_id',eid,'movement_id',mid,'replayed',false);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_import_statement_batch_legacy_v1' AND md5(pg_get_functiondef(p.oid))='8fc56ee27e7ba267a738129d1dc64423') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_import_statement_batch_legacy_v1'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.fin_e3_import_statement_batch_legacy_v1(p_account uuid, p_file_name text, p_file_type text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
 SELECT * INTO v_account FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account;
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
  EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.account_id=p_account AND m.import_external_id=x.external_id AND m.import_hash IS DISTINCT FROM x.hash)
  OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups g CROSS JOIN LATERAL jsonb_array_elements(g.bank_rows) br WHERE g.account_id=p_account AND br->>'external_id'=x.external_id)
 )) THEN RAISE EXCEPTION 'statement external identity already observed; review original'; END IF;
 -- Recheck the ledger on the server; a different format/description must not
 -- silently create another movement. Same-day equal-value facts may be legitimate,
 -- but require individual review. Never infer a duplicate or auto-link.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(mode text,type text,movement_date date,value numeric,hash text,entry_id uuid,movement_id uuid,external_id text) LOOP
  IF r.mode='new' AND NOT EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.import_hash=r.hash) THEN
   IF EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.lifecycle_status='active' AND e.type=r.type AND (e.account_id=p_account OR e.account_id IS NULL) AND e.due_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND (e.value=r.value OR e.value-e.value_paid=r.value)
     AND NOT fin_e3_card_private.bank_distinct_statement_entry(e.id,p_account,r.external_id,p_file_type,r.movement_date))
   OR EXISTS(SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id AND e.context_id=m.context_id WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.type=r.type AND (m.account_id=p_account OR m.account_id IS NULL) AND m.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND m.value=r.value
     AND NOT fin_e3_card_private.bank_distinct_statement_entry(e.id,p_account,r.external_id,p_file_type,r.movement_date))
   THEN RAISE EXCEPTION 'statement possible existing fact requires review'; END IF;
  ELSIF r.mode='entry' AND NOT EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.import_hash=r.hash) THEN
   IF EXISTS(SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id AND e.context_id=m.context_id WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.type=r.type AND (m.account_id=p_account OR m.account_id IS NULL) AND m.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND m.value=r.value)
   THEN RAISE EXCEPTION 'statement possible existing movement requires review'; END IF;
  END IF;
 END LOOP;
 RETURN public.fin_e3_bank_statement_batch_internal(p_account,p_file_name,p_file_type,p_rows);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_reconcile_candidate' AND md5(pg_get_functiondef(p.oid))='722a5e563192df46fad9f843e7b743ac') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_reconcile_candidate'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.fin_e3_reconcile_candidate(p_mode text, p_entry uuid, p_movement uuid, p_account uuid, p_type text, p_value numeric, p_date date, p_hash text, p_external text, p_file_name text, p_file_type text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE; m public.financial_movements%ROWTYPE; eid uuid; mid uuid; total numeric; v_expected numeric;
BEGIN
 IF p_mode IS NULL OR p_mode NOT IN ('entry','movement') OR p_type IS NULL OR p_type NOT IN('pagar','receber') OR p_date IS NULL OR p_account IS NULL OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2)
 OR (p_mode='entry' AND (p_entry IS NULL OR p_movement IS NOT NULL)) OR (p_mode='movement' AND (p_movement IS NULL OR p_entry IS NOT NULL)) THEN RAISE EXCEPTION 'invalid reconciliation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||p_hash,0));
 SELECT * INTO a FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'banco' THEN RAISE EXCEPTION 'invalid reconciliation account'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=p_hash) THEN RAISE EXCEPTION 'statement hash already on entry'; END IF;
 SELECT * INTO m FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND import_hash=p_hash;
 IF m.id IS NOT NULL THEN
  IF m.account_id IS DISTINCT FROM p_account OR m.import_source IS DISTINCT FROM 'extrato_arquivo' THEN RAISE EXCEPTION 'reconciliation replay conflict'; END IF;
  SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=m.entry_id;
  IF e.id IS NULL OR e.type<>p_type OR e.lifecycle_status<>'active' OR m.value<>p_value OR m.movement_date<>p_date OR m.import_external_id IS DISTINCT FROM nullif(p_external,'') OR (p_mode='entry' AND m.entry_id<>p_entry) OR (p_mode='movement' AND m.id<>p_movement) THEN RAISE EXCEPTION 'reconciliation replay conflict'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'movement_id',m.id,'replayed',true);
 END IF;
 IF p_mode='entry' THEN eid:=p_entry;
 ELSE SELECT entry_id INTO eid FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_movement; END IF;
 SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=eid FOR UPDATE;
 IF e.id IS NULL OR e.lifecycle_status<>'active' OR (p_mode='entry' AND e.is_conciliated) OR e.type<>p_type OR (e.account_id IS NOT NULL AND e.account_id<>p_account) OR e.value_supplier_credit<>0 OR e.order_id IS NOT NULL OR e.purchase_order_id IS NOT NULL OR e.external_freight_purchase_order_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.financial_order_links z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.production_salary_card_allocations z WHERE (z.source_entry_id=e.id OR z.target_entry_id=e.id) AND z.reversed_at IS NULL)
 OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR e.value_paid>e.value THEN RAISE EXCEPTION 'incompatible reconciliation entry'; END IF;
 SELECT coalesce(sum(value),0) INTO total FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id;
 IF total<>e.value_paid THEN RAISE EXCEPTION 'reconciliation source mismatch'; END IF;
 IF p_mode='entry' THEN
  IF p_value>e.value-e.value_paid THEN RAISE EXCEPTION 'reconciliation exceeds remaining'; END IF;
  INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,notes,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
  VALUES('10000000-0000-4000-8000-000000000001'::uuid,e.id,p_account,p_value,p_date,'Conciliado via importação de extrato',p_hash,'extrato_arquivo',nullif(p_external,''),now(),p_file_name,p_file_type,auth.uid()::text) RETURNING id INTO mid;
  v_expected:=e.value_paid+p_value;
  IF (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM (a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END) THEN RAISE EXCEPTION 'reconciliation balance mismatch'; END IF;
  IF v_expected=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id; END IF;
 ELSE
  SELECT * INTO m FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_movement FOR UPDATE;
  IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date<>p_date OR m.import_hash IS NOT NULL THEN RAISE EXCEPTION 'incompatible existing movement'; END IF;
  UPDATE public.financial_movements SET import_hash=p_hash,import_source='extrato_arquivo',import_external_id=nullif(p_external,''),imported_at=now(),import_file_name=p_file_name,import_file_type=p_file_type,imported_by=auth.uid()::text WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=m.id;
  mid:=m.id;v_expected:=e.value_paid;
  IF (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'existing movement changed balance'; END IF;
 END IF;
 IF (SELECT value_paid FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id) IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'reconciliation readback mismatch'; END IF;
 -- Full payment alone is not reconciliation. Every movement needs bank evidence.
 IF NOT e.is_conciliated AND v_expected=e.value AND NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id AND (import_hash IS NULL OR import_source IS DISTINCT FROM 'extrato_arquivo' OR account_id IS DISTINCT FROM p_account OR imported_at IS NULL OR value<=0 OR value<>round(value,2))) THEN
  UPDATE public.financial_entries SET is_conciliated=true,conciliated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
 END IF;
 RETURN jsonb_build_object('entry_id',e.id,'movement_id',mid,'replayed',false);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_statement_evidence_state_v1' AND md5(pg_get_functiondef(p.oid))='d7e986535cb77811b97c53e872b19a8d') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_statement_evidence_state_v1'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.fin_e3_statement_evidence_state_v1(p_account uuid, p_hashes text[], p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
 IF fin_e3_card_private.owner_capability_id() IS NULL THEN RAISE EXCEPTION 'proprietário autorizado requerido' USING ERRCODE='42501'; END IF;
 IF p_account IS NULL OR p_hashes IS NULL OR cardinality(p_hashes)>300 OR p_start IS NULL OR p_end IS NULL OR p_end<p_start OR p_end-p_start>366 THEN RAISE EXCEPTION 'invalid evidence scope'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_account AND context_id='10000000-0000-4000-8000-000000000001'::uuid) THEN RAISE EXCEPTION 'business account required' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-evidence-v1',
 'hashes',coalesce((SELECT jsonb_agg(r.hash) FROM public.fin_bank_statement_evidence_rows r JOIN public.fin_bank_statement_evidence_groups g ON g.id=r.group_id WHERE g.account_id=p_account AND r.hash=ANY(p_hashes)),'[]'::jsonb),
 'movement_ids',coalesce((SELECT jsonb_agg(m.movement_id) FROM public.fin_bank_statement_evidence_movements m JOIN public.fin_bank_statement_evidence_groups g ON g.id=m.group_id WHERE g.account_id=p_account AND g.movement_date BETWEEN p_start AND p_end),'[]'::jsonb));
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='recalculate_contact_payment_metrics' AND md5(pg_get_functiondef(p.oid))='b8f082f2986f6ff9a4d861ca1015bf6e') THEN RAISE EXCEPTION 'Legacy definition drift: public.recalculate_contact_payment_metrics'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.recalculate_contact_payment_metrics(p_contact_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_lifetime_value numeric(20,10) := 0;
  v_paid_orders_count integer := 0;
  v_last_payment_date date := NULL;
BEGIN
  IF p_contact_id IS NULL THEN RETURN; END IF;

  WITH paid_entries AS (
    SELECT fe.id, fe.order_id, fe.value, max(fm.movement_date) AS paid_at, sum(fm.value) AS total_paid
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id AND o.contact_id = p_contact_id
    JOIN public.financial_movements fm ON fm.entry_id = fe.id AND fm.context_id=fe.context_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.type = 'receber' AND fe.order_id IS NOT NULL
    GROUP BY fe.id, fe.order_id, fe.value
    HAVING sum(fm.value) >= fe.value
  ), paid_orders AS (
    SELECT order_id, sum(value) AS order_value, max(paid_at) AS paid_at
    FROM paid_entries
    GROUP BY order_id
  )
  SELECT COALESCE(sum(order_value), 0), count(*)::integer, max(paid_at)
  INTO v_lifetime_value, v_paid_orders_count, v_last_payment_date
  FROM paid_orders;

  UPDATE public.contacts
  SET lifetime_value = v_lifetime_value,
      paid_orders_count = v_paid_orders_count,
      last_payment_date = v_last_payment_date,
      client_classification = CASE WHEN v_paid_orders_count >= 5 THEN 'vip' ELSE client_classification END,
      updated_at = now()
  WHERE id = p_contact_id;
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='record_fin_bank_account_observation' AND md5(pg_get_functiondef(p.oid))='ddb523ca08926422357acbc5ad486568') THEN RAISE EXCEPTION 'Legacy definition drift: public.record_fin_bank_account_observation'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.record_fin_bank_account_observation(p_account_id uuid, p_observed_on date, p_source text, p_observed_balance numeric, p_cutoff_kind text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_id uuid; v_today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
  RAISE EXCEPTION 'bank_position_admin_required' USING ERRCODE='42501';
 END IF;
 IF p_observed_on IS NULL OR NOT isfinite(p_observed_on) OR p_observed_on>v_today
    OR (p_cutoff_kind='end_of_day' AND p_observed_on>=v_today) THEN
  RAISE EXCEPTION 'Informe a data real. Saldo final do dia exige um dia já encerrado.' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account_id AND type='banco' AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Conta bancária ativa não localizada.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.fin_bank_account_observations(account_id,observed_on,source,observed_balance,cutoff_kind,recorded_by)
 VALUES(p_account_id,p_observed_on,btrim(p_source),p_observed_balance,p_cutoff_kind,auth.uid()) RETURNING id INTO v_id;
 RETURN v_id;
END; $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='record_fin_credit_card_observation' AND md5(pg_get_functiondef(p.oid))='6bade615f723bb10a2fb7fc028082416') THEN RAISE EXCEPTION 'Legacy definition drift: public.record_fin_credit_card_observation'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.record_fin_credit_card_observation(p_account_id uuid, p_observed_on date, p_source text, p_total_limit numeric DEFAULT NULL::numeric, p_available_limit numeric DEFAULT NULL::numeric, p_observed_invoice_amount numeric DEFAULT NULL::numeric, p_invoice_state text DEFAULT 'unknown'::text, p_closing_date date DEFAULT NULL::date, p_due_date date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_id uuid;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
   RAISE EXCEPTION 'credit_card_admin_required' USING ERRCODE='42501';
 END IF;
 IF p_observed_on IS NULL OR NOT isfinite(p_observed_on) OR p_observed_on > (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
   RAISE EXCEPTION 'Informe a data real da observação, sem data futura.' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account_id AND type='cartao' AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Cartão ativo não localizado.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.fin_credit_card_observations(account_id,observed_on,source,total_limit,available_limit,observed_invoice_amount,invoice_state,closing_date,due_date,recorded_by)
 VALUES(p_account_id,p_observed_on,btrim(p_source),p_total_limit,p_available_limit,p_observed_invoice_amount,p_invoice_state,p_closing_date,p_due_date,auth.uid())
 RETURNING id INTO v_id;
 RETURN v_id;
END;
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='sync_contact_on_payment' AND md5(pg_get_functiondef(p.oid))='cb97b4f04f8a5517a4cc3899cabb8ca0') THEN RAISE EXCEPTION 'Legacy definition drift: public.sync_contact_on_payment'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.sync_contact_on_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_entry_id uuid;
  v_old_entry_id uuid;
  v_contact_id uuid;
  v_old_contact_id uuid;
BEGIN
  v_entry_id := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.entry_id END;
  v_old_entry_id := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.entry_id END;

  IF v_entry_id IS NOT NULL THEN
    SELECT o.contact_id INTO v_contact_id
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.id = v_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_contact_id);
  END IF;

  IF v_old_entry_id IS NOT NULL AND v_old_entry_id IS DISTINCT FROM v_entry_id THEN
    SELECT o.contact_id INTO v_old_contact_id
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.id = v_old_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_old_contact_id);
  ELSIF TG_OP = 'DELETE' AND v_old_entry_id IS NOT NULL THEN
    SELECT o.contact_id INTO v_old_contact_id
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.id = v_old_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_old_contact_id);
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
