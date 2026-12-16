-- FIN-MC E02.5.4: native PDF provenance, restricted to manual personal operations.
-- Preserve existing import/reconcile/settlement engines and conservative duplicate rules.
CREATE OR REPLACE FUNCTION fin_mc_private.import_new_facts(p_context uuid, p_account uuid, p_kind text, p_file_name text, p_file_type text, p_file_digest text, p_rows jsonb, p_agent uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE r record; a public.financial_accounts%ROWTYPE; old fin_mc_private.import_fact_receipts%ROWTYPE;
 e public.financial_entries%ROWTYPE; m public.financial_movements%ROWTYPE;
 actor uuid; hash text; eid uuid; mid uuid; before_balance numeric;
 expected_balance numeric; result jsonb:='[]'::jsonb; n integer; created integer:=0;
BEGIN
 -- Acquire the same table lock order as the legacy bank import before row locks.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 PERFORM fin_mc_private.import_scope(p_context,p_account,p_kind,p_agent);
 actor:=CASE WHEN p_agent IS NULL THEN auth.uid() ELSE NULL END;
 IF p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR
  p_file_type IS NULL OR p_file_type NOT IN ('ofx','csv','pdf') OR
  (p_file_type='pdf' AND (p_agent IS NOT NULL OR p_file_name !~* '[.]pdf
  (p_kind='card' AND p_file_type NOT IN ('ofx','pdf')) OR
  p_file_digest IS NULL OR p_file_digest !~ '^[a-f0-9]{64}$' OR
  p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN
   RAISE EXCEPTION 'Documento ou lote inválido' USING ERRCODE='22023';
 END IF;
 n:=jsonb_array_length(p_rows);
 IF n NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'Lote inválido' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x WHERE jsonb_typeof(x)<>'object') THEN RAISE EXCEPTION 'Linha inválida' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x CROSS JOIN LATERAL jsonb_object_keys(x) k WHERE k NOT IN ('external_id','type','description','value','movement_date','due_date','category_id')) THEN
  RAISE EXCEPTION 'Campo fora do contrato de fato novo' USING ERRCODE='22023';
 END IF;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account AND context_id=p_context FOR UPDATE;
 before_balance:=a.current_balance;
 expected_balance:=before_balance;
 -- All rows are checked against the pre-existing ledger before inserting.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(external_id text,type text,description text,value numeric,movement_date date,due_date date,category_id uuid) ORDER BY external_id LOOP
  IF r.external_id IS NULL OR length(btrim(r.external_id)) NOT BETWEEN 1 AND 512 OR r.external_id<>btrim(r.external_id)
   OR (p_file_type='pdf' AND r.external_id !~ '^pdf:[a-f0-9]{64} OR r.type NOT IN ('pagar','receber') OR (p_kind='card' AND r.type<>'pagar')
   OR r.description IS NULL OR length(btrim(r.description)) NOT BETWEEN 1 AND 1000
   OR r.value IS NULL OR r.value::text IN ('NaN','Infinity','-Infinity') OR r.value<=0 OR r.value<>round(r.value,2)
   OR r.movement_date IS NULL OR NOT isfinite(r.movement_date) OR r.movement_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date
   OR r.due_date IS NULL OR NOT isfinite(r.due_date)
   OR (p_kind='bank' AND (a.balance_opening_date IS NULL OR r.movement_date<a.balance_opening_date OR r.due_date<>r.movement_date))
   OR (p_kind='card' AND (r.due_date<r.movement_date OR r.category_id IS NULL)) THEN
    RAISE EXCEPTION 'Fato de extrato inválido' USING ERRCODE='22023';
  END IF;
  IF r.category_id IS NOT NULL THEN
   PERFORM 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.context_id=p_context AND c.is_active AND c.type IN(r.type,'ambos') FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Categoria inválida para o contexto' USING ERRCODE='42501'; END IF;
  END IF;
  hash:=fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id);
  SELECT * INTO old FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_account AND x.external_id=r.external_id;
  IF FOUND THEN
   SELECT * INTO e FROM public.financial_entries x WHERE x.id=old.entry_id AND x.context_id=p_context;
   IF old.mode<>'new' OR old.canonical_hash IS DISTINCT FROM hash OR old.kind<>p_kind OR e.id IS NULL OR e.lifecycle_status<>'active' OR e.account_id IS DISTINCT FROM p_account OR e.type<>r.type OR e.value<>r.value OR e.due_date<>r.due_date OR e.import_hash IS DISTINCT FROM hash THEN
    RAISE EXCEPTION 'Identidade já registrada com fato diferente; conferir' USING ERRCODE='23505';
   END IF;
   IF p_kind='bank' THEN
    SELECT * INTO m FROM public.financial_movements x WHERE x.id=old.movement_id AND x.context_id=p_context;
    IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>r.value OR m.movement_date<>r.movement_date OR m.import_hash IS DISTINCT FROM hash OR m.import_external_id IS DISTINCT FROM r.external_id OR e.value_paid<>r.value THEN
     RAISE EXCEPTION 'Movimento anterior divergente; conferir' USING ERRCODE='23505';
    END IF;
   END IF;
  ELSE
   IF EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.import_hash=hash)
    OR EXISTS(SELECT 1 FROM public.financial_movements x WHERE x.import_hash=hash OR (x.context_id=p_context AND x.account_id=p_account AND x.import_external_id=r.external_id))
    OR EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.context_id=p_context AND x.lifecycle_status='active' AND x.type=r.type AND (x.account_id=p_account OR x.account_id IS NULL)
      AND coalesce(x.import_transaction_date,x.due_date) BETWEEN r.movement_date-7 AND r.movement_date+7 AND (x.value=r.value OR x.value-x.value_paid=r.value)
      AND NOT (p_kind='bank' AND fin_mc_private.distinct_standard_bank_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date)))
    OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id
       WHERE x.context_id=p_context AND (x.account_id=p_account OR x.account_id IS NULL) AND y.type=r.type AND x.value=r.value AND x.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7
       AND NOT (p_kind='bank' AND fin_mc_private.distinct_standard_bank_entry(p_context,y.id,p_account,r.external_id,p_file_type,r.movement_date)))
   THEN RAISE EXCEPTION 'Possível fato existente; revisão necessária' USING ERRCODE='23505'; END IF;
  END IF;
 END LOOP;
 IF (SELECT count(DISTINCT x.external_id) FROM jsonb_to_recordset(p_rows) x(external_id text))<>n THEN
  RAISE EXCEPTION 'Identidade repetida no lote' USING ERRCODE='23505';
 END IF;
 -- Bank: preserve the established conservative near-match rule for same-day
 -- equal values. Card OFX: distinct stable FITIDs in one file are allowed.
 IF (p_kind='bank' OR p_file_type='pdf') AND EXISTS(
  SELECT 1 FROM jsonb_array_elements(p_rows) WITH ORDINALITY x(item,n)
  JOIN jsonb_array_elements(p_rows) WITH ORDINALITY y(item,n) ON x.n<y.n
  WHERE x.item->>'type'=y.item->>'type' AND (x.item->>'value')::numeric=(y.item->>'value')::numeric
   AND (x.item->>'movement_date')::date=(y.item->>'movement_date')::date
 ) THEN RAISE EXCEPTION 'Fatos bancários semelhantes no lote; conferir' USING ERRCODE='23505'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(external_id text,type text,description text,value numeric,movement_date date,due_date date,category_id uuid) ORDER BY external_id LOOP
  hash:=fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id);
  SELECT * INTO old FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_account AND x.external_id=r.external_id;
  IF FOUND THEN
   result:=result||jsonb_build_array(jsonb_build_object('hash',hash,'entry_id',old.entry_id,'movement_id',old.movement_id,'replayed',true));
   CONTINUE;
  END IF;
  INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,
   lifecycle_status,is_conciliated,import_source,import_file_name,import_file_type,imported_at,import_hash,import_external_id,imported_by,import_transaction_date,competence_date)
  VALUES(p_context,r.type,r.description,r.value,0,r.due_date,r.due_date,p_account,r.category_id,'active',false,
   CASE WHEN p_kind='bank' THEN 'extrato_arquivo' ELSE 'extrato_cartao' END,p_file_name,p_file_type,now(),hash,hash,
   coalesce(actor::text,'agent:'||p_agent::text),r.movement_date,r.movement_date) RETURNING id INTO eid;
  mid:=NULL;
  IF p_kind='bank' THEN
   INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
   VALUES(p_context,eid,p_account,r.value,r.movement_date,hash,'extrato_arquivo',r.external_id,now(),p_file_name,p_file_type,coalesce(actor::text,'agent:'||p_agent::text)) RETURNING id INTO mid;
   UPDATE public.financial_entries SET payment_date=r.movement_date,is_conciliated=true,conciliated_at=now() WHERE context_id=p_context AND id=eid;
   expected_balance:=expected_balance+CASE WHEN r.type='receber' THEN r.value ELSE -r.value END;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.id=eid AND x.context_id=p_context AND x.value_paid=CASE WHEN p_kind='bank' THEN r.value ELSE 0 END
     AND x.is_conciliated=(p_kind='bank') AND x.import_hash=hash AND x.payment_date IS NOT DISTINCT FROM CASE WHEN p_kind='bank' THEN r.movement_date ELSE NULL::date END)
    OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account AND context_id=p_context) IS DISTINCT FROM expected_balance
  THEN RAISE EXCEPTION 'Contraprova financeira divergente'; END IF;
  INSERT INTO fin_mc_private.import_fact_receipts(context_id,account_id,external_id,kind,canonical_hash,file_digest,entry_id,movement_id,actor_id,agent_id)
  VALUES(p_context,p_account,r.external_id,p_kind,hash,p_file_digest,eid,mid,actor,p_agent);
  created:=created+1;
  result:=result||jsonb_build_array(jsonb_build_object('hash',hash,'entry_id',eid,'movement_id',mid,'replayed',false));
 END LOOP;
 RETURN jsonb_build_object('contract','fin-mc-new-facts-v1','context_id',p_context,'account_id',p_account,'kind',p_kind,'count',n,'new_count',created,'balance_before',before_balance,'balance_after',expected_balance,'rows',result);
END $function$
 OR NOT EXISTS(SELECT 1 FROM public.financial_contexts WHERE id=p_context AND model='personal' AND policy='standard' AND active))) OR
  (p_kind='card' AND p_file_type<>'ofx') OR
  p_file_digest IS NULL OR p_file_digest !~ '^[a-f0-9]{64}$' OR
  p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN
   RAISE EXCEPTION 'Documento ou lote inválido' USING ERRCODE='22023';
 END IF;
 n:=jsonb_array_length(p_rows);
 IF n NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'Lote inválido' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x WHERE jsonb_typeof(x)<>'object') THEN RAISE EXCEPTION 'Linha inválida' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x CROSS JOIN LATERAL jsonb_object_keys(x) k WHERE k NOT IN ('external_id','type','description','value','movement_date','due_date','category_id')) THEN
  RAISE EXCEPTION 'Campo fora do contrato de fato novo' USING ERRCODE='22023';
 END IF;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account AND context_id=p_context FOR UPDATE;
 before_balance:=a.current_balance;
 expected_balance:=before_balance;
 -- All rows are checked against the pre-existing ledger before inserting.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(external_id text,type text,description text,value numeric,movement_date date,due_date date,category_id uuid) ORDER BY external_id LOOP
  IF r.external_id IS NULL OR length(btrim(r.external_id)) NOT BETWEEN 1 AND 512 OR r.external_id<>btrim(r.external_id)
   OR r.type IS NULL OR r.type NOT IN ('pagar','receber') OR (p_kind='card' AND r.type<>'pagar')
   OR r.description IS NULL OR length(btrim(r.description)) NOT BETWEEN 1 AND 1000
   OR r.value IS NULL OR r.value::text IN ('NaN','Infinity','-Infinity') OR r.value<=0 OR r.value<>round(r.value,2)
   OR r.movement_date IS NULL OR NOT isfinite(r.movement_date) OR r.movement_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date
   OR r.due_date IS NULL OR NOT isfinite(r.due_date)
   OR (p_kind='bank' AND (a.balance_opening_date IS NULL OR r.movement_date<a.balance_opening_date OR r.due_date<>r.movement_date))
   OR (p_kind='card' AND (r.due_date<r.movement_date OR r.category_id IS NULL)) THEN
    RAISE EXCEPTION 'Fato de extrato inválido' USING ERRCODE='22023';
  END IF;
  IF r.category_id IS NOT NULL THEN
   PERFORM 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.context_id=p_context AND c.is_active AND c.type IN(r.type,'ambos') FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Categoria inválida para o contexto' USING ERRCODE='42501'; END IF;
  END IF;
  hash:=fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id);
  SELECT * INTO old FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_account AND x.external_id=r.external_id;
  IF FOUND THEN
   SELECT * INTO e FROM public.financial_entries x WHERE x.id=old.entry_id AND x.context_id=p_context;
   IF old.mode<>'new' OR old.canonical_hash IS DISTINCT FROM hash OR old.kind<>p_kind OR e.id IS NULL OR e.lifecycle_status<>'active' OR e.account_id IS DISTINCT FROM p_account OR e.type<>r.type OR e.value<>r.value OR e.due_date<>r.due_date OR e.import_hash IS DISTINCT FROM hash THEN
    RAISE EXCEPTION 'Identidade já registrada com fato diferente; conferir' USING ERRCODE='23505';
   END IF;
   IF p_kind='bank' THEN
    SELECT * INTO m FROM public.financial_movements x WHERE x.id=old.movement_id AND x.context_id=p_context;
    IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>r.value OR m.movement_date<>r.movement_date OR m.import_hash IS DISTINCT FROM hash OR m.import_external_id IS DISTINCT FROM r.external_id OR e.value_paid<>r.value THEN
     RAISE EXCEPTION 'Movimento anterior divergente; conferir' USING ERRCODE='23505';
    END IF;
   END IF;
  ELSE
   IF EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.import_hash=hash)
    OR EXISTS(SELECT 1 FROM public.financial_movements x WHERE x.import_hash=hash OR (x.context_id=p_context AND x.account_id=p_account AND x.import_external_id=r.external_id))
    OR EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.context_id=p_context AND x.lifecycle_status='active' AND x.type=r.type AND (x.account_id=p_account OR x.account_id IS NULL)
      AND coalesce(x.import_transaction_date,x.due_date) BETWEEN r.movement_date-7 AND r.movement_date+7 AND (x.value=r.value OR x.value-x.value_paid=r.value)
      AND NOT (p_kind='bank' AND fin_mc_private.distinct_standard_bank_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date)))
    OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id
       WHERE x.context_id=p_context AND (x.account_id=p_account OR x.account_id IS NULL) AND y.type=r.type AND x.value=r.value AND x.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7
       AND NOT (p_kind='bank' AND fin_mc_private.distinct_standard_bank_entry(p_context,y.id,p_account,r.external_id,p_file_type,r.movement_date)))
   THEN RAISE EXCEPTION 'Possível fato existente; revisão necessária' USING ERRCODE='23505'; END IF;
  END IF;
 END LOOP;
 IF (SELECT count(DISTINCT x.external_id) FROM jsonb_to_recordset(p_rows) x(external_id text))<>n THEN
  RAISE EXCEPTION 'Identidade repetida no lote' USING ERRCODE='23505';
 END IF;
 -- Bank: preserve the established conservative near-match rule for same-day
 -- equal values. Card OFX: distinct stable FITIDs in one file are allowed.
 IF p_kind='bank' AND EXISTS(
  SELECT 1 FROM jsonb_array_elements(p_rows) WITH ORDINALITY x(item,n)
  JOIN jsonb_array_elements(p_rows) WITH ORDINALITY y(item,n) ON x.n<y.n
  WHERE x.item->>'type'=y.item->>'type' AND (x.item->>'value')::numeric=(y.item->>'value')::numeric
   AND (x.item->>'movement_date')::date=(y.item->>'movement_date')::date
 ) THEN RAISE EXCEPTION 'Fatos bancários semelhantes no lote; conferir' USING ERRCODE='23505'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(external_id text,type text,description text,value numeric,movement_date date,due_date date,category_id uuid) ORDER BY external_id LOOP
  hash:=fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id);
  SELECT * INTO old FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_account AND x.external_id=r.external_id;
  IF FOUND THEN
   result:=result||jsonb_build_array(jsonb_build_object('hash',hash,'entry_id',old.entry_id,'movement_id',old.movement_id,'replayed',true));
   CONTINUE;
  END IF;
  INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,
   lifecycle_status,is_conciliated,import_source,import_file_name,import_file_type,imported_at,import_hash,import_external_id,imported_by,import_transaction_date,competence_date)
  VALUES(p_context,r.type,r.description,r.value,0,r.due_date,r.due_date,p_account,r.category_id,'active',false,
   CASE WHEN p_kind='bank' THEN 'extrato_arquivo' ELSE 'extrato_cartao' END,p_file_name,p_file_type,now(),hash,hash,
   coalesce(actor::text,'agent:'||p_agent::text),r.movement_date,r.movement_date) RETURNING id INTO eid;
  mid:=NULL;
  IF p_kind='bank' THEN
   INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
   VALUES(p_context,eid,p_account,r.value,r.movement_date,hash,'extrato_arquivo',r.external_id,now(),p_file_name,p_file_type,coalesce(actor::text,'agent:'||p_agent::text)) RETURNING id INTO mid;
   UPDATE public.financial_entries SET payment_date=r.movement_date,is_conciliated=true,conciliated_at=now() WHERE context_id=p_context AND id=eid;
   expected_balance:=expected_balance+CASE WHEN r.type='receber' THEN r.value ELSE -r.value END;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.id=eid AND x.context_id=p_context AND x.value_paid=CASE WHEN p_kind='bank' THEN r.value ELSE 0 END
     AND x.is_conciliated=(p_kind='bank') AND x.import_hash=hash AND x.payment_date IS NOT DISTINCT FROM CASE WHEN p_kind='bank' THEN r.movement_date ELSE NULL::date END)
    OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account AND context_id=p_context) IS DISTINCT FROM expected_balance
  THEN RAISE EXCEPTION 'Contraprova financeira divergente'; END IF;
  INSERT INTO fin_mc_private.import_fact_receipts(context_id,account_id,external_id,kind,canonical_hash,file_digest,entry_id,movement_id,actor_id,agent_id)
  VALUES(p_context,p_account,r.external_id,p_kind,hash,p_file_digest,eid,mid,actor,p_agent);
  created:=created+1;
  result:=result||jsonb_build_array(jsonb_build_object('hash',hash,'entry_id',eid,'movement_id',mid,'replayed',false));
 END LOOP;
 RETURN jsonb_build_object('contract','fin-mc-new-facts-v1','context_id',p_context,'account_id',p_account,'kind',p_kind,'count',n,'new_count',created,'balance_before',before_balance,'balance_after',expected_balance,'rows',result);
END $function$
)
   OR r.type IS NULL OR r.type NOT IN ('pagar','receber') OR (p_kind='card' AND r.type<>'pagar')
   OR r.description IS NULL OR length(btrim(r.description)) NOT BETWEEN 1 AND 1000
   OR r.value IS NULL OR r.value::text IN ('NaN','Infinity','-Infinity') OR r.value<=0 OR r.value<>round(r.value,2)
   OR r.movement_date IS NULL OR NOT isfinite(r.movement_date) OR r.movement_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date
   OR r.due_date IS NULL OR NOT isfinite(r.due_date)
   OR (p_kind='bank' AND (a.balance_opening_date IS NULL OR r.movement_date<a.balance_opening_date OR r.due_date<>r.movement_date))
   OR (p_kind='card' AND (r.due_date<r.movement_date OR r.category_id IS NULL)) THEN
    RAISE EXCEPTION 'Fato de extrato inválido' USING ERRCODE='22023';
  END IF;
  IF r.category_id IS NOT NULL THEN
   PERFORM 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.context_id=p_context AND c.is_active AND c.type IN(r.type,'ambos') FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Categoria inválida para o contexto' USING ERRCODE='42501'; END IF;
  END IF;
  hash:=fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id);
  SELECT * INTO old FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_account AND x.external_id=r.external_id;
  IF FOUND THEN
   SELECT * INTO e FROM public.financial_entries x WHERE x.id=old.entry_id AND x.context_id=p_context;
   IF old.mode<>'new' OR old.canonical_hash IS DISTINCT FROM hash OR old.kind<>p_kind OR e.id IS NULL OR e.lifecycle_status<>'active' OR e.account_id IS DISTINCT FROM p_account OR e.type<>r.type OR e.value<>r.value OR e.due_date<>r.due_date OR e.import_hash IS DISTINCT FROM hash THEN
    RAISE EXCEPTION 'Identidade já registrada com fato diferente; conferir' USING ERRCODE='23505';
   END IF;
   IF p_kind='bank' THEN
    SELECT * INTO m FROM public.financial_movements x WHERE x.id=old.movement_id AND x.context_id=p_context;
    IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>r.value OR m.movement_date<>r.movement_date OR m.import_hash IS DISTINCT FROM hash OR m.import_external_id IS DISTINCT FROM r.external_id OR e.value_paid<>r.value THEN
     RAISE EXCEPTION 'Movimento anterior divergente; conferir' USING ERRCODE='23505';
    END IF;
   END IF;
  ELSE
   IF EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.import_hash=hash)
    OR EXISTS(SELECT 1 FROM public.financial_movements x WHERE x.import_hash=hash OR (x.context_id=p_context AND x.account_id=p_account AND x.import_external_id=r.external_id))
    OR EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.context_id=p_context AND x.lifecycle_status='active' AND x.type=r.type AND (x.account_id=p_account OR x.account_id IS NULL)
      AND coalesce(x.import_transaction_date,x.due_date) BETWEEN r.movement_date-7 AND r.movement_date+7 AND (x.value=r.value OR x.value-x.value_paid=r.value)
      AND NOT (p_kind='bank' AND fin_mc_private.distinct_standard_bank_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date)))
    OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id
       WHERE x.context_id=p_context AND (x.account_id=p_account OR x.account_id IS NULL) AND y.type=r.type AND x.value=r.value AND x.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7
       AND NOT (p_kind='bank' AND fin_mc_private.distinct_standard_bank_entry(p_context,y.id,p_account,r.external_id,p_file_type,r.movement_date)))
   THEN RAISE EXCEPTION 'Possível fato existente; revisão necessária' USING ERRCODE='23505'; END IF;
  END IF;
 END LOOP;
 IF (SELECT count(DISTINCT x.external_id) FROM jsonb_to_recordset(p_rows) x(external_id text))<>n THEN
  RAISE EXCEPTION 'Identidade repetida no lote' USING ERRCODE='23505';
 END IF;
 -- Bank: preserve the established conservative near-match rule for same-day
 -- equal values. Card OFX: distinct stable FITIDs in one file are allowed.
 IF p_kind='bank' AND EXISTS(
  SELECT 1 FROM jsonb_array_elements(p_rows) WITH ORDINALITY x(item,n)
  JOIN jsonb_array_elements(p_rows) WITH ORDINALITY y(item,n) ON x.n<y.n
  WHERE x.item->>'type'=y.item->>'type' AND (x.item->>'value')::numeric=(y.item->>'value')::numeric
   AND (x.item->>'movement_date')::date=(y.item->>'movement_date')::date
 ) THEN RAISE EXCEPTION 'Fatos bancários semelhantes no lote; conferir' USING ERRCODE='23505'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(external_id text,type text,description text,value numeric,movement_date date,due_date date,category_id uuid) ORDER BY external_id LOOP
  hash:=fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id);
  SELECT * INTO old FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_account AND x.external_id=r.external_id;
  IF FOUND THEN
   result:=result||jsonb_build_array(jsonb_build_object('hash',hash,'entry_id',old.entry_id,'movement_id',old.movement_id,'replayed',true));
   CONTINUE;
  END IF;
  INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,
   lifecycle_status,is_conciliated,import_source,import_file_name,import_file_type,imported_at,import_hash,import_external_id,imported_by,import_transaction_date,competence_date)
  VALUES(p_context,r.type,r.description,r.value,0,r.due_date,r.due_date,p_account,r.category_id,'active',false,
   CASE WHEN p_kind='bank' THEN 'extrato_arquivo' ELSE 'extrato_cartao' END,p_file_name,p_file_type,now(),hash,hash,
   coalesce(actor::text,'agent:'||p_agent::text),r.movement_date,r.movement_date) RETURNING id INTO eid;
  mid:=NULL;
  IF p_kind='bank' THEN
   INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
   VALUES(p_context,eid,p_account,r.value,r.movement_date,hash,'extrato_arquivo',r.external_id,now(),p_file_name,p_file_type,coalesce(actor::text,'agent:'||p_agent::text)) RETURNING id INTO mid;
   UPDATE public.financial_entries SET payment_date=r.movement_date,is_conciliated=true,conciliated_at=now() WHERE context_id=p_context AND id=eid;
   expected_balance:=expected_balance+CASE WHEN r.type='receber' THEN r.value ELSE -r.value END;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.id=eid AND x.context_id=p_context AND x.value_paid=CASE WHEN p_kind='bank' THEN r.value ELSE 0 END
     AND x.is_conciliated=(p_kind='bank') AND x.import_hash=hash AND x.payment_date IS NOT DISTINCT FROM CASE WHEN p_kind='bank' THEN r.movement_date ELSE NULL::date END)
    OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account AND context_id=p_context) IS DISTINCT FROM expected_balance
  THEN RAISE EXCEPTION 'Contraprova financeira divergente'; END IF;
  INSERT INTO fin_mc_private.import_fact_receipts(context_id,account_id,external_id,kind,canonical_hash,file_digest,entry_id,movement_id,actor_id,agent_id)
  VALUES(p_context,p_account,r.external_id,p_kind,hash,p_file_digest,eid,mid,actor,p_agent);
  created:=created+1;
  result:=result||jsonb_build_array(jsonb_build_object('hash',hash,'entry_id',eid,'movement_id',mid,'replayed',false));
 END LOOP;
 RETURN jsonb_build_object('contract','fin-mc-new-facts-v1','context_id',p_context,'account_id',p_account,'kind',p_kind,'count',n,'new_count',created,'balance_before',before_balance,'balance_after',expected_balance,'rows',result);
END $function$
 OR NOT EXISTS(SELECT 1 FROM public.financial_contexts WHERE id=p_context AND model='personal' AND policy='standard' AND active))) OR
  (p_kind='card' AND p_file_type<>'ofx') OR
  p_file_digest IS NULL OR p_file_digest !~ '^[a-f0-9]{64}$' OR
  p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN
   RAISE EXCEPTION 'Documento ou lote inválido' USING ERRCODE='22023';
 END IF;
 n:=jsonb_array_length(p_rows);
 IF n NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'Lote inválido' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x WHERE jsonb_typeof(x)<>'object') THEN RAISE EXCEPTION 'Linha inválida' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x CROSS JOIN LATERAL jsonb_object_keys(x) k WHERE k NOT IN ('external_id','type','description','value','movement_date','due_date','category_id')) THEN
  RAISE EXCEPTION 'Campo fora do contrato de fato novo' USING ERRCODE='22023';
 END IF;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account AND context_id=p_context FOR UPDATE;
 before_balance:=a.current_balance;
 expected_balance:=before_balance;
 -- All rows are checked against the pre-existing ledger before inserting.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(external_id text,type text,description text,value numeric,movement_date date,due_date date,category_id uuid) ORDER BY external_id LOOP
  IF r.external_id IS NULL OR length(btrim(r.external_id)) NOT BETWEEN 1 AND 512 OR r.external_id<>btrim(r.external_id)
   OR r.type IS NULL OR r.type NOT IN ('pagar','receber') OR (p_kind='card' AND r.type<>'pagar')
   OR r.description IS NULL OR length(btrim(r.description)) NOT BETWEEN 1 AND 1000
   OR r.value IS NULL OR r.value::text IN ('NaN','Infinity','-Infinity') OR r.value<=0 OR r.value<>round(r.value,2)
   OR r.movement_date IS NULL OR NOT isfinite(r.movement_date) OR r.movement_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date
   OR r.due_date IS NULL OR NOT isfinite(r.due_date)
   OR (p_kind='bank' AND (a.balance_opening_date IS NULL OR r.movement_date<a.balance_opening_date OR r.due_date<>r.movement_date))
   OR (p_kind='card' AND (r.due_date<r.movement_date OR r.category_id IS NULL)) THEN
    RAISE EXCEPTION 'Fato de extrato inválido' USING ERRCODE='22023';
  END IF;
  IF r.category_id IS NOT NULL THEN
   PERFORM 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.context_id=p_context AND c.is_active AND c.type IN(r.type,'ambos') FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Categoria inválida para o contexto' USING ERRCODE='42501'; END IF;
  END IF;
  hash:=fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id);
  SELECT * INTO old FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_account AND x.external_id=r.external_id;
  IF FOUND THEN
   SELECT * INTO e FROM public.financial_entries x WHERE x.id=old.entry_id AND x.context_id=p_context;
   IF old.mode<>'new' OR old.canonical_hash IS DISTINCT FROM hash OR old.kind<>p_kind OR e.id IS NULL OR e.lifecycle_status<>'active' OR e.account_id IS DISTINCT FROM p_account OR e.type<>r.type OR e.value<>r.value OR e.due_date<>r.due_date OR e.import_hash IS DISTINCT FROM hash THEN
    RAISE EXCEPTION 'Identidade já registrada com fato diferente; conferir' USING ERRCODE='23505';
   END IF;
   IF p_kind='bank' THEN
    SELECT * INTO m FROM public.financial_movements x WHERE x.id=old.movement_id AND x.context_id=p_context;
    IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>r.value OR m.movement_date<>r.movement_date OR m.import_hash IS DISTINCT FROM hash OR m.import_external_id IS DISTINCT FROM r.external_id OR e.value_paid<>r.value THEN
     RAISE EXCEPTION 'Movimento anterior divergente; conferir' USING ERRCODE='23505';
    END IF;
   END IF;
  ELSE
   IF EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.import_hash=hash)
    OR EXISTS(SELECT 1 FROM public.financial_movements x WHERE x.import_hash=hash OR (x.context_id=p_context AND x.account_id=p_account AND x.import_external_id=r.external_id))
    OR EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.context_id=p_context AND x.lifecycle_status='active' AND x.type=r.type AND (x.account_id=p_account OR x.account_id IS NULL)
      AND coalesce(x.import_transaction_date,x.due_date) BETWEEN r.movement_date-7 AND r.movement_date+7 AND (x.value=r.value OR x.value-x.value_paid=r.value)
      AND NOT (p_kind='bank' AND fin_mc_private.distinct_standard_bank_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date)))
    OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id
       WHERE x.context_id=p_context AND (x.account_id=p_account OR x.account_id IS NULL) AND y.type=r.type AND x.value=r.value AND x.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7
       AND NOT (p_kind='bank' AND fin_mc_private.distinct_standard_bank_entry(p_context,y.id,p_account,r.external_id,p_file_type,r.movement_date)))
   THEN RAISE EXCEPTION 'Possível fato existente; revisão necessária' USING ERRCODE='23505'; END IF;
  END IF;
 END LOOP;
 IF (SELECT count(DISTINCT x.external_id) FROM jsonb_to_recordset(p_rows) x(external_id text))<>n THEN
  RAISE EXCEPTION 'Identidade repetida no lote' USING ERRCODE='23505';
 END IF;
 -- Bank: preserve the established conservative near-match rule for same-day
 -- equal values. Card OFX: distinct stable FITIDs in one file are allowed.
 IF p_kind='bank' AND EXISTS(
  SELECT 1 FROM jsonb_array_elements(p_rows) WITH ORDINALITY x(item,n)
  JOIN jsonb_array_elements(p_rows) WITH ORDINALITY y(item,n) ON x.n<y.n
  WHERE x.item->>'type'=y.item->>'type' AND (x.item->>'value')::numeric=(y.item->>'value')::numeric
   AND (x.item->>'movement_date')::date=(y.item->>'movement_date')::date
 ) THEN RAISE EXCEPTION 'Fatos bancários semelhantes no lote; conferir' USING ERRCODE='23505'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(external_id text,type text,description text,value numeric,movement_date date,due_date date,category_id uuid) ORDER BY external_id LOOP
  hash:=fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id);
  SELECT * INTO old FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_account AND x.external_id=r.external_id;
  IF FOUND THEN
   result:=result||jsonb_build_array(jsonb_build_object('hash',hash,'entry_id',old.entry_id,'movement_id',old.movement_id,'replayed',true));
   CONTINUE;
  END IF;
  INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,
   lifecycle_status,is_conciliated,import_source,import_file_name,import_file_type,imported_at,import_hash,import_external_id,imported_by,import_transaction_date,competence_date)
  VALUES(p_context,r.type,r.description,r.value,0,r.due_date,r.due_date,p_account,r.category_id,'active',false,
   CASE WHEN p_kind='bank' THEN 'extrato_arquivo' ELSE 'extrato_cartao' END,p_file_name,p_file_type,now(),hash,hash,
   coalesce(actor::text,'agent:'||p_agent::text),r.movement_date,r.movement_date) RETURNING id INTO eid;
  mid:=NULL;
  IF p_kind='bank' THEN
   INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
   VALUES(p_context,eid,p_account,r.value,r.movement_date,hash,'extrato_arquivo',r.external_id,now(),p_file_name,p_file_type,coalesce(actor::text,'agent:'||p_agent::text)) RETURNING id INTO mid;
   UPDATE public.financial_entries SET payment_date=r.movement_date,is_conciliated=true,conciliated_at=now() WHERE context_id=p_context AND id=eid;
   expected_balance:=expected_balance+CASE WHEN r.type='receber' THEN r.value ELSE -r.value END;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.id=eid AND x.context_id=p_context AND x.value_paid=CASE WHEN p_kind='bank' THEN r.value ELSE 0 END
     AND x.is_conciliated=(p_kind='bank') AND x.import_hash=hash AND x.payment_date IS NOT DISTINCT FROM CASE WHEN p_kind='bank' THEN r.movement_date ELSE NULL::date END)
    OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account AND context_id=p_context) IS DISTINCT FROM expected_balance
  THEN RAISE EXCEPTION 'Contraprova financeira divergente'; END IF;
  INSERT INTO fin_mc_private.import_fact_receipts(context_id,account_id,external_id,kind,canonical_hash,file_digest,entry_id,movement_id,actor_id,agent_id)
  VALUES(p_context,p_account,r.external_id,p_kind,hash,p_file_digest,eid,mid,actor,p_agent);
  created:=created+1;
  result:=result||jsonb_build_array(jsonb_build_object('hash',hash,'entry_id',eid,'movement_id',mid,'replayed',false));
 END LOOP;
 RETURN jsonb_build_object('contract','fin-mc-new-facts-v1','context_id',p_context,'account_id',p_account,'kind',p_kind,'count',n,'new_count',created,'balance_before',before_balance,'balance_after',expected_balance,'rows',result);
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_mc_private.reconcile_bank_fact(p_context uuid, p_account uuid, p_mode text, p_target uuid, p_file_name text, p_file_type text, p_file_digest text, p_external text, p_type text, p_description text, p_value numeric, p_date date, p_agent uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 m public.financial_movements%ROWTYPE; receipt fin_mc_private.import_fact_receipts%ROWTYPE;
 h text; eid uuid; mid uuid; actor uuid; total numeric; expected_paid numeric; expected_balance numeric;
BEGIN
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 PERFORM fin_mc_private.import_scope(p_context,p_account,'bank',p_agent);
 actor:=CASE WHEN p_agent IS NULL THEN auth.uid() ELSE NULL END;
 IF p_mode IS NULL OR p_mode NOT IN ('entry','movement') OR p_target IS NULL OR
 p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR p_file_type IS NULL OR p_file_type NOT IN ('ofx','csv','pdf') OR
 (p_file_type='pdf' AND (p_agent IS NOT NULL OR p_file_name !~* '[.]pdf
 p_file_digest IS NULL OR p_file_digest !~ '^[a-f0-9]{64}$' OR
 p_external IS NULL OR length(btrim(p_external)) NOT BETWEEN 1 AND 512 OR p_external<>btrim(p_external) OR
 p_type IS NULL OR p_type NOT IN ('pagar','receber') OR
 p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 1000 OR
 p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) OR
 p_date IS NULL OR NOT isfinite(p_date) OR p_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date
 THEN RAISE EXCEPTION 'Fato de conciliação inválido' USING ERRCODE='22023'; END IF;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account AND context_id=p_context FOR UPDATE;
 IF a.balance_opening_date IS NULL OR p_date<a.balance_opening_date THEN RAISE EXCEPTION 'Data anterior à abertura' USING ERRCODE='22023'; END IF;
 h:=fin_e3_card_private.statement_hash(p_account,p_date,p_value,p_type,p_description,p_external);
 SELECT * INTO receipt FROM fin_mc_private.import_fact_receipts WHERE context_id=p_context AND account_id=p_account AND external_id=p_external;
 IF FOUND THEN
  SELECT * INTO e FROM public.financial_entries WHERE id=receipt.entry_id AND context_id=p_context;
  SELECT * INTO m FROM public.financial_movements WHERE id=receipt.movement_id AND context_id=p_context;
  IF receipt.mode<>p_mode OR receipt.kind<>'bank' OR receipt.canonical_hash<>h OR e.id IS NULL OR m.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>p_type
   OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date IS DISTINCT FROM p_date
   OR m.import_hash IS DISTINCT FROM h OR m.import_external_id IS DISTINCT FROM p_external
   OR (p_mode='entry' AND e.id<>p_target) OR (p_mode='movement' AND m.id<>p_target)
  THEN RAISE EXCEPTION 'Conciliação anterior divergente' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('contract','fin-mc-reconcile-v1','entry_id',e.id,'movement_id',m.id,'replayed',true,'balance_after',a.current_balance);
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=h) OR
 EXISTS(SELECT 1 FROM public.financial_movements WHERE import_hash=h OR (context_id=p_context AND account_id=p_account AND import_external_id=p_external)) OR
 EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups g CROSS JOIN LATERAL jsonb_array_elements(g.bank_rows) br WHERE g.account_id=p_account AND br->>'external_id'=p_external)
 THEN RAISE EXCEPTION 'Identidade bancária já observada' USING ERRCODE='23505'; END IF;
 IF p_mode='entry' THEN eid:=p_target;
 ELSE SELECT entry_id INTO eid FROM public.financial_movements WHERE id=p_target AND context_id=p_context; END IF;
 SELECT * INTO e FROM public.financial_entries WHERE id=eid AND context_id=p_context FOR UPDATE;
 IF e.id IS NULL THEN RAISE EXCEPTION 'Obrigação fora do contexto' USING ERRCODE='42501'; END IF;
 IF e.lifecycle_status<>'active' OR e.type<>p_type OR (e.account_id IS NOT NULL AND e.account_id<>p_account)
 OR e.import_source='extrato_cartao' OR (p_mode='entry' AND e.is_conciliated)
 OR e.value_supplier_credit<>0 OR e.value_historical_settlement<>0
 OR e.order_id IS NOT NULL OR e.purchase_order_id IS NOT NULL OR e.external_freight_purchase_order_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.financial_order_links z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.production_salary_card_allocations z WHERE (z.source_entry_id=e.id OR z.target_entry_id=e.id) AND z.reversed_at IS NULL)
 OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR e.value_paid>e.value
 THEN RAISE EXCEPTION 'Obrigação incompatível com conciliação direta' USING ERRCODE='22023'; END IF;
 SELECT coalesce(sum(value),0) INTO total FROM public.financial_movements WHERE context_id=p_context AND entry_id=e.id;
 IF total<>e.value_paid THEN RAISE EXCEPTION 'Histórico da baixa divergente' USING ERRCODE='22023'; END IF;
 expected_paid:=e.value_paid; expected_balance:=a.current_balance;
 IF p_mode='entry' THEN
  IF p_value>e.value-e.value_paid OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id
   WHERE x.context_id=p_context AND (x.account_id=p_account OR x.account_id IS NULL) AND y.type=p_type AND x.value=p_value AND x.movement_date BETWEEN p_date-7 AND p_date+7)
  THEN RAISE EXCEPTION 'Baixa excedente ou movimento semelhante; conferir' USING ERRCODE='23505'; END IF;
  INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
  VALUES(p_context,e.id,p_account,p_value,p_date,h,'extrato_arquivo',p_external,now(),p_file_name,p_file_type,coalesce(actor::text,'agent:'||p_agent::text)) RETURNING id INTO mid;
  expected_paid:=e.value_paid+p_value;
  expected_balance:=a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END;
  IF expected_paid=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE id=e.id AND context_id=p_context; END IF;
 ELSE
  SELECT * INTO m FROM public.financial_movements WHERE id=p_target AND context_id=p_context FOR UPDATE;
  IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date IS DISTINCT FROM p_date OR m.import_hash IS NOT NULL
    OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements z WHERE z.movement_id=m.id)
  THEN RAISE EXCEPTION 'Movimento existente incompatível' USING ERRCODE='22023'; END IF;
  UPDATE public.financial_movements SET import_hash=h,import_source='extrato_arquivo',import_external_id=p_external,imported_at=now(),import_file_name=p_file_name,import_file_type=p_file_type,imported_by=coalesce(actor::text,'agent:'||p_agent::text) WHERE id=m.id AND context_id=p_context;
  mid:=m.id;
 END IF;
 IF (SELECT value_paid FROM public.financial_entries WHERE id=e.id AND context_id=p_context) IS DISTINCT FROM expected_paid OR
 (SELECT current_balance FROM public.financial_accounts WHERE id=p_account AND context_id=p_context) IS DISTINCT FROM expected_balance
 THEN RAISE EXCEPTION 'Contraprova de conciliação divergente'; END IF;
 IF NOT e.is_conciliated AND expected_paid=e.value AND NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id=p_context AND entry_id=e.id
 AND (import_hash IS NULL OR import_source IS DISTINCT FROM 'extrato_arquivo' OR account_id IS DISTINCT FROM p_account OR imported_at IS NULL OR value<=0 OR value<>round(value,2)))
 THEN UPDATE public.financial_entries SET is_conciliated=true,conciliated_at=now() WHERE id=e.id AND context_id=p_context; END IF;
 INSERT INTO fin_mc_private.import_fact_receipts(context_id,account_id,external_id,kind,canonical_hash,file_digest,entry_id,movement_id,actor_id,agent_id,mode)
 VALUES(p_context,p_account,p_external,'bank',h,p_file_digest,e.id,mid,actor,p_agent,p_mode);
 RETURN jsonb_build_object('contract','fin-mc-reconcile-v1','entry_id',e.id,'movement_id',mid,'replayed',false,'balance_before',a.current_balance,'balance_after',expected_balance);
END $function$
 OR p_external !~ '^pdf:[a-f0-9]{64}
 p_file_digest IS NULL OR p_file_digest !~ '^[a-f0-9]{64}$' OR
 p_external IS NULL OR length(btrim(p_external)) NOT BETWEEN 1 AND 512 OR p_external<>btrim(p_external) OR
 p_type IS NULL OR p_type NOT IN ('pagar','receber') OR
 p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 1000 OR
 p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) OR
 p_date IS NULL OR NOT isfinite(p_date) OR p_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date
 THEN RAISE EXCEPTION 'Fato de conciliação inválido' USING ERRCODE='22023'; END IF;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account AND context_id=p_context FOR UPDATE;
 IF a.balance_opening_date IS NULL OR p_date<a.balance_opening_date THEN RAISE EXCEPTION 'Data anterior à abertura' USING ERRCODE='22023'; END IF;
 h:=fin_e3_card_private.statement_hash(p_account,p_date,p_value,p_type,p_description,p_external);
 SELECT * INTO receipt FROM fin_mc_private.import_fact_receipts WHERE context_id=p_context AND account_id=p_account AND external_id=p_external;
 IF FOUND THEN
  SELECT * INTO e FROM public.financial_entries WHERE id=receipt.entry_id AND context_id=p_context;
  SELECT * INTO m FROM public.financial_movements WHERE id=receipt.movement_id AND context_id=p_context;
  IF receipt.mode<>p_mode OR receipt.kind<>'bank' OR receipt.canonical_hash<>h OR e.id IS NULL OR m.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>p_type
   OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date IS DISTINCT FROM p_date
   OR m.import_hash IS DISTINCT FROM h OR m.import_external_id IS DISTINCT FROM p_external
   OR (p_mode='entry' AND e.id<>p_target) OR (p_mode='movement' AND m.id<>p_target)
  THEN RAISE EXCEPTION 'Conciliação anterior divergente' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('contract','fin-mc-reconcile-v1','entry_id',e.id,'movement_id',m.id,'replayed',true,'balance_after',a.current_balance);
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=h) OR
 EXISTS(SELECT 1 FROM public.financial_movements WHERE import_hash=h OR (context_id=p_context AND account_id=p_account AND import_external_id=p_external)) OR
 EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups g CROSS JOIN LATERAL jsonb_array_elements(g.bank_rows) br WHERE g.account_id=p_account AND br->>'external_id'=p_external)
 THEN RAISE EXCEPTION 'Identidade bancária já observada' USING ERRCODE='23505'; END IF;
 IF p_mode='entry' THEN eid:=p_target;
 ELSE SELECT entry_id INTO eid FROM public.financial_movements WHERE id=p_target AND context_id=p_context; END IF;
 SELECT * INTO e FROM public.financial_entries WHERE id=eid AND context_id=p_context FOR UPDATE;
 IF e.id IS NULL THEN RAISE EXCEPTION 'Obrigação fora do contexto' USING ERRCODE='42501'; END IF;
 IF e.lifecycle_status<>'active' OR e.type<>p_type OR (e.account_id IS NOT NULL AND e.account_id<>p_account)
 OR e.import_source='extrato_cartao' OR (p_mode='entry' AND e.is_conciliated)
 OR e.value_supplier_credit<>0 OR e.value_historical_settlement<>0
 OR e.order_id IS NOT NULL OR e.purchase_order_id IS NOT NULL OR e.external_freight_purchase_order_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.financial_order_links z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.production_salary_card_allocations z WHERE (z.source_entry_id=e.id OR z.target_entry_id=e.id) AND z.reversed_at IS NULL)
 OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR e.value_paid>e.value
 THEN RAISE EXCEPTION 'Obrigação incompatível com conciliação direta' USING ERRCODE='22023'; END IF;
 SELECT coalesce(sum(value),0) INTO total FROM public.financial_movements WHERE context_id=p_context AND entry_id=e.id;
 IF total<>e.value_paid THEN RAISE EXCEPTION 'Histórico da baixa divergente' USING ERRCODE='22023'; END IF;
 expected_paid:=e.value_paid; expected_balance:=a.current_balance;
 IF p_mode='entry' THEN
  IF p_value>e.value-e.value_paid OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id
   WHERE x.context_id=p_context AND (x.account_id=p_account OR x.account_id IS NULL) AND y.type=p_type AND x.value=p_value AND x.movement_date BETWEEN p_date-7 AND p_date+7)
  THEN RAISE EXCEPTION 'Baixa excedente ou movimento semelhante; conferir' USING ERRCODE='23505'; END IF;
  INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
  VALUES(p_context,e.id,p_account,p_value,p_date,h,'extrato_arquivo',p_external,now(),p_file_name,p_file_type,coalesce(actor::text,'agent:'||p_agent::text)) RETURNING id INTO mid;
  expected_paid:=e.value_paid+p_value;
  expected_balance:=a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END;
  IF expected_paid=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE id=e.id AND context_id=p_context; END IF;
 ELSE
  SELECT * INTO m FROM public.financial_movements WHERE id=p_target AND context_id=p_context FOR UPDATE;
  IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date IS DISTINCT FROM p_date OR m.import_hash IS NOT NULL
    OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements z WHERE z.movement_id=m.id)
  THEN RAISE EXCEPTION 'Movimento existente incompatível' USING ERRCODE='22023'; END IF;
  UPDATE public.financial_movements SET import_hash=h,import_source='extrato_arquivo',import_external_id=p_external,imported_at=now(),import_file_name=p_file_name,import_file_type=p_file_type,imported_by=coalesce(actor::text,'agent:'||p_agent::text) WHERE id=m.id AND context_id=p_context;
  mid:=m.id;
 END IF;
 IF (SELECT value_paid FROM public.financial_entries WHERE id=e.id AND context_id=p_context) IS DISTINCT FROM expected_paid OR
 (SELECT current_balance FROM public.financial_accounts WHERE id=p_account AND context_id=p_context) IS DISTINCT FROM expected_balance
 THEN RAISE EXCEPTION 'Contraprova de conciliação divergente'; END IF;
 IF NOT e.is_conciliated AND expected_paid=e.value AND NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id=p_context AND entry_id=e.id
 AND (import_hash IS NULL OR import_source IS DISTINCT FROM 'extrato_arquivo' OR account_id IS DISTINCT FROM p_account OR imported_at IS NULL OR value<=0 OR value<>round(value,2)))
 THEN UPDATE public.financial_entries SET is_conciliated=true,conciliated_at=now() WHERE id=e.id AND context_id=p_context; END IF;
 INSERT INTO fin_mc_private.import_fact_receipts(context_id,account_id,external_id,kind,canonical_hash,file_digest,entry_id,movement_id,actor_id,agent_id,mode)
 VALUES(p_context,p_account,p_external,'bank',h,p_file_digest,e.id,mid,actor,p_agent,p_mode);
 RETURN jsonb_build_object('contract','fin-mc-reconcile-v1','entry_id',e.id,'movement_id',mid,'replayed',false,'balance_before',a.current_balance,'balance_after',expected_balance);
END $function$
 OR NOT EXISTS(SELECT 1 FROM public.financial_contexts WHERE id=p_context AND model='personal' AND policy='standard' AND active))) OR
 p_file_digest IS NULL OR p_file_digest !~ '^[a-f0-9]{64}$' OR
 p_external IS NULL OR length(btrim(p_external)) NOT BETWEEN 1 AND 512 OR p_external<>btrim(p_external) OR
 p_type IS NULL OR p_type NOT IN ('pagar','receber') OR
 p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 1000 OR
 p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) OR
 p_date IS NULL OR NOT isfinite(p_date) OR p_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date
 THEN RAISE EXCEPTION 'Fato de conciliação inválido' USING ERRCODE='22023'; END IF;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account AND context_id=p_context FOR UPDATE;
 IF a.balance_opening_date IS NULL OR p_date<a.balance_opening_date THEN RAISE EXCEPTION 'Data anterior à abertura' USING ERRCODE='22023'; END IF;
 h:=fin_e3_card_private.statement_hash(p_account,p_date,p_value,p_type,p_description,p_external);
 SELECT * INTO receipt FROM fin_mc_private.import_fact_receipts WHERE context_id=p_context AND account_id=p_account AND external_id=p_external;
 IF FOUND THEN
  SELECT * INTO e FROM public.financial_entries WHERE id=receipt.entry_id AND context_id=p_context;
  SELECT * INTO m FROM public.financial_movements WHERE id=receipt.movement_id AND context_id=p_context;
  IF receipt.mode<>p_mode OR receipt.kind<>'bank' OR receipt.canonical_hash<>h OR e.id IS NULL OR m.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>p_type
   OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date IS DISTINCT FROM p_date
   OR m.import_hash IS DISTINCT FROM h OR m.import_external_id IS DISTINCT FROM p_external
   OR (p_mode='entry' AND e.id<>p_target) OR (p_mode='movement' AND m.id<>p_target)
  THEN RAISE EXCEPTION 'Conciliação anterior divergente' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('contract','fin-mc-reconcile-v1','entry_id',e.id,'movement_id',m.id,'replayed',true,'balance_after',a.current_balance);
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=h) OR
 EXISTS(SELECT 1 FROM public.financial_movements WHERE import_hash=h OR (context_id=p_context AND account_id=p_account AND import_external_id=p_external)) OR
 EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups g CROSS JOIN LATERAL jsonb_array_elements(g.bank_rows) br WHERE g.account_id=p_account AND br->>'external_id'=p_external)
 THEN RAISE EXCEPTION 'Identidade bancária já observada' USING ERRCODE='23505'; END IF;
 IF p_mode='entry' THEN eid:=p_target;
 ELSE SELECT entry_id INTO eid FROM public.financial_movements WHERE id=p_target AND context_id=p_context; END IF;
 SELECT * INTO e FROM public.financial_entries WHERE id=eid AND context_id=p_context FOR UPDATE;
 IF e.id IS NULL THEN RAISE EXCEPTION 'Obrigação fora do contexto' USING ERRCODE='42501'; END IF;
 IF e.lifecycle_status<>'active' OR e.type<>p_type OR (e.account_id IS NOT NULL AND e.account_id<>p_account)
 OR e.import_source='extrato_cartao' OR (p_mode='entry' AND e.is_conciliated)
 OR e.value_supplier_credit<>0 OR e.value_historical_settlement<>0
 OR e.order_id IS NOT NULL OR e.purchase_order_id IS NOT NULL OR e.external_freight_purchase_order_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.financial_order_links z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.production_salary_card_allocations z WHERE (z.source_entry_id=e.id OR z.target_entry_id=e.id) AND z.reversed_at IS NULL)
 OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR e.value_paid>e.value
 THEN RAISE EXCEPTION 'Obrigação incompatível com conciliação direta' USING ERRCODE='22023'; END IF;
 SELECT coalesce(sum(value),0) INTO total FROM public.financial_movements WHERE context_id=p_context AND entry_id=e.id;
 IF total<>e.value_paid THEN RAISE EXCEPTION 'Histórico da baixa divergente' USING ERRCODE='22023'; END IF;
 expected_paid:=e.value_paid; expected_balance:=a.current_balance;
 IF p_mode='entry' THEN
  IF p_value>e.value-e.value_paid OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id
   WHERE x.context_id=p_context AND (x.account_id=p_account OR x.account_id IS NULL) AND y.type=p_type AND x.value=p_value AND x.movement_date BETWEEN p_date-7 AND p_date+7)
  THEN RAISE EXCEPTION 'Baixa excedente ou movimento semelhante; conferir' USING ERRCODE='23505'; END IF;
  INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
  VALUES(p_context,e.id,p_account,p_value,p_date,h,'extrato_arquivo',p_external,now(),p_file_name,p_file_type,coalesce(actor::text,'agent:'||p_agent::text)) RETURNING id INTO mid;
  expected_paid:=e.value_paid+p_value;
  expected_balance:=a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END;
  IF expected_paid=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE id=e.id AND context_id=p_context; END IF;
 ELSE
  SELECT * INTO m FROM public.financial_movements WHERE id=p_target AND context_id=p_context FOR UPDATE;
  IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date IS DISTINCT FROM p_date OR m.import_hash IS NOT NULL
    OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements z WHERE z.movement_id=m.id)
  THEN RAISE EXCEPTION 'Movimento existente incompatível' USING ERRCODE='22023'; END IF;
  UPDATE public.financial_movements SET import_hash=h,import_source='extrato_arquivo',import_external_id=p_external,imported_at=now(),import_file_name=p_file_name,import_file_type=p_file_type,imported_by=coalesce(actor::text,'agent:'||p_agent::text) WHERE id=m.id AND context_id=p_context;
  mid:=m.id;
 END IF;
 IF (SELECT value_paid FROM public.financial_entries WHERE id=e.id AND context_id=p_context) IS DISTINCT FROM expected_paid OR
 (SELECT current_balance FROM public.financial_accounts WHERE id=p_account AND context_id=p_context) IS DISTINCT FROM expected_balance
 THEN RAISE EXCEPTION 'Contraprova de conciliação divergente'; END IF;
 IF NOT e.is_conciliated AND expected_paid=e.value AND NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id=p_context AND entry_id=e.id
 AND (import_hash IS NULL OR import_source IS DISTINCT FROM 'extrato_arquivo' OR account_id IS DISTINCT FROM p_account OR imported_at IS NULL OR value<=0 OR value<>round(value,2)))
 THEN UPDATE public.financial_entries SET is_conciliated=true,conciliated_at=now() WHERE id=e.id AND context_id=p_context; END IF;
 INSERT INTO fin_mc_private.import_fact_receipts(context_id,account_id,external_id,kind,canonical_hash,file_digest,entry_id,movement_id,actor_id,agent_id,mode)
 VALUES(p_context,p_account,p_external,'bank',h,p_file_digest,e.id,mid,actor,p_agent,p_mode);
 RETURN jsonb_build_object('contract','fin-mc-reconcile-v1','entry_id',e.id,'movement_id',mid,'replayed',false,'balance_before',a.current_balance,'balance_after',expected_balance);
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_mc_private.settle_card_invoice_candidate(p_context uuid, p_bank uuid, p_card uuid, p_file_name text, p_file_type text, p_digest text, p_external text, p_description text, p_amount numeric, p_date date, p_allocations jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b public.financial_accounts%ROWTYPE; c public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 old fin_mc_private.card_payment_groups%ROWTYPE; r record; normalized jsonb; h text; gid uuid; mid uuid; total numeric; n integer;
BEGIN
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 PERFORM fin_mc_private.import_scope(p_context,p_bank,'bank',NULL);
 PERFORM fin_mc_private.import_scope(p_context,p_card,'card',NULL);
 IF NOT EXISTS(SELECT 1 FROM public.financial_contexts WHERE id=p_context AND model='personal' AND policy='standard' AND active) THEN RAISE EXCEPTION 'Contexto pessoal necessário' USING ERRCODE='42501'; END IF;
 IF p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR p_file_type IS NULL OR p_file_type NOT IN('csv','ofx','pdf')
 OR (p_file_type='pdf' AND (p_file_name !~* '[.]pdf
 OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' OR p_external IS NULL OR length(btrim(p_external)) NOT BETWEEN 1 AND 512 OR p_external<>btrim(p_external)
 OR p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 1000 OR p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount<=0 OR p_amount<>round(p_amount,2)
 OR p_date IS NULL OR NOT isfinite(p_date) OR p_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date OR p_allocations IS NULL OR jsonb_typeof(p_allocations)<>'array'
 THEN RAISE EXCEPTION 'Quitação inválida' USING ERRCODE='22023'; END IF;
 n:=jsonb_array_length(p_allocations);
 IF n NOT BETWEEN 1 AND 300 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_allocations) x WHERE jsonb_typeof(x)<>'object') THEN RAISE EXCEPTION 'Alocação inválida' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_allocations) x CROSS JOIN LATERAL jsonb_object_keys(x) k WHERE k NOT IN ('entry_id','amount')) THEN RAISE EXCEPTION 'Campo de alocação inválido' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_allocations) x(entry_id uuid,amount numeric) WHERE entry_id IS NULL OR amount IS NULL OR amount::text IN ('NaN','Infinity','-Infinity') OR amount<=0 OR amount<>round(amount,2)) THEN RAISE EXCEPTION 'Parcela inválida' USING ERRCODE='22023'; END IF;
 SELECT sum(amount),jsonb_agg(jsonb_build_object('entry_id',entry_id,'amount',amount) ORDER BY entry_id) INTO total,normalized FROM jsonb_to_recordset(p_allocations) x(entry_id uuid,amount numeric);
 IF total<>p_amount OR (SELECT count(DISTINCT entry_id) FROM jsonb_to_recordset(p_allocations) x(entry_id uuid))<>n THEN RAISE EXCEPTION 'Total de alocação divergente' USING ERRCODE='22023'; END IF;
 SELECT * INTO b FROM public.financial_accounts WHERE context_id=p_context AND id=p_bank FOR UPDATE;
 SELECT * INTO c FROM public.financial_accounts WHERE context_id=p_context AND id=p_card FOR UPDATE;
 IF b.balance_opening_date IS NULL OR p_date<b.balance_opening_date THEN RAISE EXCEPTION 'Data anterior à abertura' USING ERRCODE='22023'; END IF;
 h:=fin_e3_card_private.statement_hash(p_bank,p_date,p_amount,'pagar',p_description,p_external);
 SELECT * INTO old FROM fin_mc_private.card_payment_groups WHERE context_id=p_context AND bank_id=p_bank AND external_id=p_external;
 IF FOUND THEN
  IF EXISTS(SELECT 1 FROM fin_mc_private.composite_reversals z WHERE z.kind='card' AND z.group_id=old.id AND z.context_id=p_context) THEN RAISE EXCEPTION 'Quitação revertida; identidade reservada para revisão' USING ERRCODE='23505'; END IF;
  IF old.canonical_hash<>h OR old.card_id<>p_card OR old.allocation<>normalized OR (SELECT count(*) FROM fin_mc_private.card_payment_parts x JOIN public.financial_movements m ON m.id=x.movement_id AND m.context_id=x.context_id JOIN public.financial_entries z ON z.id=x.entry_id AND z.context_id=x.context_id WHERE x.group_id=old.id AND m.entry_id=x.entry_id AND m.account_id=p_bank AND m.value=x.amount AND m.movement_date=p_date AND z.account_id=p_card AND z.lifecycle_status='active')<>n THEN RAISE EXCEPTION 'Quitação anterior divergente' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('group_id',old.id,'replayed',true,'balance_after',b.current_balance);
 END IF;
 IF EXISTS(SELECT 1 FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_bank AND x.external_id=p_external)
 OR EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.import_hash=h)
 OR EXISTS(SELECT 1 FROM public.financial_movements x WHERE x.import_hash=h OR (x.context_id=p_context AND x.account_id=p_bank AND x.import_external_id=p_external))
 OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups g CROSS JOIN LATERAL jsonb_array_elements(g.bank_rows) br WHERE g.account_id=p_bank AND br->>'external_id'=p_external)
 OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id WHERE x.context_id=p_context AND x.account_id=p_bank AND y.type='pagar' AND x.value=p_amount AND x.movement_date BETWEEN p_date-7 AND p_date+7)
 OR EXISTS(SELECT 1 FROM fin_mc_private.card_payment_groups x WHERE x.context_id=p_context AND x.bank_id=p_bank AND x.amount=p_amount AND x.movement_date BETWEEN p_date-7 AND p_date+7)
 THEN RAISE EXCEPTION 'Possível pagamento existente; conferir' USING ERRCODE='23505'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(normalized) x(entry_id uuid,amount numeric) ORDER BY entry_id LOOP
  SELECT * INTO e FROM public.financial_entries WHERE context_id=p_context AND id=r.entry_id FOR UPDATE;
  IF e.id IS NULL OR e.account_id IS DISTINCT FROM p_card OR e.type<>'pagar' OR e.lifecycle_status<>'active' OR e.import_source IS DISTINCT FROM 'extrato_cartao' OR e.is_conciliated
   OR e.value_supplier_credit<>0 OR e.value_historical_settlement<>0 OR e.order_id IS NOT NULL OR e.purchase_order_id IS NOT NULL OR e.external_freight_purchase_order_id IS NOT NULL
   OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR r.amount>e.value-e.value_paid OR e.import_transaction_date IS NULL OR e.import_transaction_date>p_date
   OR (SELECT coalesce(sum(value),0) FROM public.financial_movements WHERE context_id=p_context AND entry_id=e.id)<>e.value_paid
  THEN RAISE EXCEPTION 'Compra incompatível com quitação' USING ERRCODE='22023'; END IF;
 END LOOP;
 INSERT INTO fin_mc_private.card_payment_groups(context_id,bank_id,card_id,external_id,canonical_hash,file_digest,file_name,file_type,movement_date,amount,actor_id,allocation)
 VALUES(p_context,p_bank,p_card,p_external,h,p_digest,p_file_name,p_file_type,p_date,p_amount,auth.uid(),normalized) RETURNING id INTO gid;
 FOR r IN SELECT * FROM jsonb_to_recordset(normalized) x(entry_id uuid,amount numeric) ORDER BY entry_id LOOP
  SELECT * INTO e FROM public.financial_entries WHERE id=r.entry_id AND context_id=p_context;
  INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,notes,created_by)
  VALUES(p_context,e.id,p_bank,r.amount,p_date,'FIN-MC:card-payment:'||gid::text,auth.uid()::text) RETURNING id INTO mid;
  INSERT INTO fin_mc_private.card_payment_parts(group_id,context_id,entry_id,movement_id,amount) VALUES(gid,p_context,e.id,mid,r.amount);
  IF (SELECT value_paid FROM public.financial_entries WHERE id=e.id AND context_id=p_context) IS DISTINCT FROM e.value_paid+r.amount THEN RAISE EXCEPTION 'Contraprova da baixa divergente'; END IF;
  IF e.value_paid+r.amount=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE id=e.id AND context_id=p_context; END IF;
 END LOOP;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=p_bank AND context_id=p_context) IS DISTINCT FROM b.current_balance-p_amount OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_card AND context_id=p_context) IS DISTINCT FROM c.current_balance THEN RAISE EXCEPTION 'Contraprova do saldo divergente'; END IF;
 RETURN jsonb_build_object('group_id',gid,'replayed',false,'balance_before',b.current_balance,'balance_after',b.current_balance-p_amount);
END $function$
 OR p_external !~ '^pdf:[a-f0-9]{64}
 OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' OR p_external IS NULL OR length(btrim(p_external)) NOT BETWEEN 1 AND 512 OR p_external<>btrim(p_external)
 OR p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 1000 OR p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount<=0 OR p_amount<>round(p_amount,2)
 OR p_date IS NULL OR NOT isfinite(p_date) OR p_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date OR p_allocations IS NULL OR jsonb_typeof(p_allocations)<>'array'
 THEN RAISE EXCEPTION 'Quitação inválida' USING ERRCODE='22023'; END IF;
 n:=jsonb_array_length(p_allocations);
 IF n NOT BETWEEN 1 AND 300 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_allocations) x WHERE jsonb_typeof(x)<>'object') THEN RAISE EXCEPTION 'Alocação inválida' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_allocations) x CROSS JOIN LATERAL jsonb_object_keys(x) k WHERE k NOT IN ('entry_id','amount')) THEN RAISE EXCEPTION 'Campo de alocação inválido' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_allocations) x(entry_id uuid,amount numeric) WHERE entry_id IS NULL OR amount IS NULL OR amount::text IN ('NaN','Infinity','-Infinity') OR amount<=0 OR amount<>round(amount,2)) THEN RAISE EXCEPTION 'Parcela inválida' USING ERRCODE='22023'; END IF;
 SELECT sum(amount),jsonb_agg(jsonb_build_object('entry_id',entry_id,'amount',amount) ORDER BY entry_id) INTO total,normalized FROM jsonb_to_recordset(p_allocations) x(entry_id uuid,amount numeric);
 IF total<>p_amount OR (SELECT count(DISTINCT entry_id) FROM jsonb_to_recordset(p_allocations) x(entry_id uuid))<>n THEN RAISE EXCEPTION 'Total de alocação divergente' USING ERRCODE='22023'; END IF;
 SELECT * INTO b FROM public.financial_accounts WHERE context_id=p_context AND id=p_bank FOR UPDATE;
 SELECT * INTO c FROM public.financial_accounts WHERE context_id=p_context AND id=p_card FOR UPDATE;
 IF b.balance_opening_date IS NULL OR p_date<b.balance_opening_date THEN RAISE EXCEPTION 'Data anterior à abertura' USING ERRCODE='22023'; END IF;
 h:=fin_e3_card_private.statement_hash(p_bank,p_date,p_amount,'pagar',p_description,p_external);
 SELECT * INTO old FROM fin_mc_private.card_payment_groups WHERE context_id=p_context AND bank_id=p_bank AND external_id=p_external;
 IF FOUND THEN
  IF EXISTS(SELECT 1 FROM fin_mc_private.composite_reversals z WHERE z.kind='card' AND z.group_id=old.id AND z.context_id=p_context) THEN RAISE EXCEPTION 'Quitação revertida; identidade reservada para revisão' USING ERRCODE='23505'; END IF;
  IF old.canonical_hash<>h OR old.card_id<>p_card OR old.allocation<>normalized OR (SELECT count(*) FROM fin_mc_private.card_payment_parts x JOIN public.financial_movements m ON m.id=x.movement_id AND m.context_id=x.context_id JOIN public.financial_entries z ON z.id=x.entry_id AND z.context_id=x.context_id WHERE x.group_id=old.id AND m.entry_id=x.entry_id AND m.account_id=p_bank AND m.value=x.amount AND m.movement_date=p_date AND z.account_id=p_card AND z.lifecycle_status='active')<>n THEN RAISE EXCEPTION 'Quitação anterior divergente' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('group_id',old.id,'replayed',true,'balance_after',b.current_balance);
 END IF;
 IF EXISTS(SELECT 1 FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_bank AND x.external_id=p_external)
 OR EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.import_hash=h)
 OR EXISTS(SELECT 1 FROM public.financial_movements x WHERE x.import_hash=h OR (x.context_id=p_context AND x.account_id=p_bank AND x.import_external_id=p_external))
 OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups g CROSS JOIN LATERAL jsonb_array_elements(g.bank_rows) br WHERE g.account_id=p_bank AND br->>'external_id'=p_external)
 OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id WHERE x.context_id=p_context AND x.account_id=p_bank AND y.type='pagar' AND x.value=p_amount AND x.movement_date BETWEEN p_date-7 AND p_date+7)
 OR EXISTS(SELECT 1 FROM fin_mc_private.card_payment_groups x WHERE x.context_id=p_context AND x.bank_id=p_bank AND x.amount=p_amount AND x.movement_date BETWEEN p_date-7 AND p_date+7)
 THEN RAISE EXCEPTION 'Possível pagamento existente; conferir' USING ERRCODE='23505'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(normalized) x(entry_id uuid,amount numeric) ORDER BY entry_id LOOP
  SELECT * INTO e FROM public.financial_entries WHERE context_id=p_context AND id=r.entry_id FOR UPDATE;
  IF e.id IS NULL OR e.account_id IS DISTINCT FROM p_card OR e.type<>'pagar' OR e.lifecycle_status<>'active' OR e.import_source IS DISTINCT FROM 'extrato_cartao' OR e.is_conciliated
   OR e.value_supplier_credit<>0 OR e.value_historical_settlement<>0 OR e.order_id IS NOT NULL OR e.purchase_order_id IS NOT NULL OR e.external_freight_purchase_order_id IS NOT NULL
   OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR r.amount>e.value-e.value_paid OR e.import_transaction_date IS NULL OR e.import_transaction_date>p_date
   OR (SELECT coalesce(sum(value),0) FROM public.financial_movements WHERE context_id=p_context AND entry_id=e.id)<>e.value_paid
  THEN RAISE EXCEPTION 'Compra incompatível com quitação' USING ERRCODE='22023'; END IF;
 END LOOP;
 INSERT INTO fin_mc_private.card_payment_groups(context_id,bank_id,card_id,external_id,canonical_hash,file_digest,file_name,file_type,movement_date,amount,actor_id,allocation)
 VALUES(p_context,p_bank,p_card,p_external,h,p_digest,p_file_name,p_file_type,p_date,p_amount,auth.uid(),normalized) RETURNING id INTO gid;
 FOR r IN SELECT * FROM jsonb_to_recordset(normalized) x(entry_id uuid,amount numeric) ORDER BY entry_id LOOP
  SELECT * INTO e FROM public.financial_entries WHERE id=r.entry_id AND context_id=p_context;
  INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,notes,created_by)
  VALUES(p_context,e.id,p_bank,r.amount,p_date,'FIN-MC:card-payment:'||gid::text,auth.uid()::text) RETURNING id INTO mid;
  INSERT INTO fin_mc_private.card_payment_parts(group_id,context_id,entry_id,movement_id,amount) VALUES(gid,p_context,e.id,mid,r.amount);
  IF (SELECT value_paid FROM public.financial_entries WHERE id=e.id AND context_id=p_context) IS DISTINCT FROM e.value_paid+r.amount THEN RAISE EXCEPTION 'Contraprova da baixa divergente'; END IF;
  IF e.value_paid+r.amount=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE id=e.id AND context_id=p_context; END IF;
 END LOOP;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=p_bank AND context_id=p_context) IS DISTINCT FROM b.current_balance-p_amount OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_card AND context_id=p_context) IS DISTINCT FROM c.current_balance THEN RAISE EXCEPTION 'Contraprova do saldo divergente'; END IF;
 RETURN jsonb_build_object('group_id',gid,'replayed',false,'balance_before',b.current_balance,'balance_after',b.current_balance-p_amount);
END $function$
))
 OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' OR p_external IS NULL OR length(btrim(p_external)) NOT BETWEEN 1 AND 512 OR p_external<>btrim(p_external)
 OR p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 1000 OR p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount<=0 OR p_amount<>round(p_amount,2)
 OR p_date IS NULL OR NOT isfinite(p_date) OR p_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date OR p_allocations IS NULL OR jsonb_typeof(p_allocations)<>'array'
 THEN RAISE EXCEPTION 'Quitação inválida' USING ERRCODE='22023'; END IF;
 n:=jsonb_array_length(p_allocations);
 IF n NOT BETWEEN 1 AND 300 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_allocations) x WHERE jsonb_typeof(x)<>'object') THEN RAISE EXCEPTION 'Alocação inválida' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_allocations) x CROSS JOIN LATERAL jsonb_object_keys(x) k WHERE k NOT IN ('entry_id','amount')) THEN RAISE EXCEPTION 'Campo de alocação inválido' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_allocations) x(entry_id uuid,amount numeric) WHERE entry_id IS NULL OR amount IS NULL OR amount::text IN ('NaN','Infinity','-Infinity') OR amount<=0 OR amount<>round(amount,2)) THEN RAISE EXCEPTION 'Parcela inválida' USING ERRCODE='22023'; END IF;
 SELECT sum(amount),jsonb_agg(jsonb_build_object('entry_id',entry_id,'amount',amount) ORDER BY entry_id) INTO total,normalized FROM jsonb_to_recordset(p_allocations) x(entry_id uuid,amount numeric);
 IF total<>p_amount OR (SELECT count(DISTINCT entry_id) FROM jsonb_to_recordset(p_allocations) x(entry_id uuid))<>n THEN RAISE EXCEPTION 'Total de alocação divergente' USING ERRCODE='22023'; END IF;
 SELECT * INTO b FROM public.financial_accounts WHERE context_id=p_context AND id=p_bank FOR UPDATE;
 SELECT * INTO c FROM public.financial_accounts WHERE context_id=p_context AND id=p_card FOR UPDATE;
 IF b.balance_opening_date IS NULL OR p_date<b.balance_opening_date THEN RAISE EXCEPTION 'Data anterior à abertura' USING ERRCODE='22023'; END IF;
 h:=fin_e3_card_private.statement_hash(p_bank,p_date,p_amount,'pagar',p_description,p_external);
 SELECT * INTO old FROM fin_mc_private.card_payment_groups WHERE context_id=p_context AND bank_id=p_bank AND external_id=p_external;
 IF FOUND THEN
  IF EXISTS(SELECT 1 FROM fin_mc_private.composite_reversals z WHERE z.kind='card' AND z.group_id=old.id AND z.context_id=p_context) THEN RAISE EXCEPTION 'Quitação revertida; identidade reservada para revisão' USING ERRCODE='23505'; END IF;
  IF old.canonical_hash<>h OR old.card_id<>p_card OR old.allocation<>normalized OR (SELECT count(*) FROM fin_mc_private.card_payment_parts x JOIN public.financial_movements m ON m.id=x.movement_id AND m.context_id=x.context_id JOIN public.financial_entries z ON z.id=x.entry_id AND z.context_id=x.context_id WHERE x.group_id=old.id AND m.entry_id=x.entry_id AND m.account_id=p_bank AND m.value=x.amount AND m.movement_date=p_date AND z.account_id=p_card AND z.lifecycle_status='active')<>n THEN RAISE EXCEPTION 'Quitação anterior divergente' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('group_id',old.id,'replayed',true,'balance_after',b.current_balance);
 END IF;
 IF EXISTS(SELECT 1 FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_bank AND x.external_id=p_external)
 OR EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.import_hash=h)
 OR EXISTS(SELECT 1 FROM public.financial_movements x WHERE x.import_hash=h OR (x.context_id=p_context AND x.account_id=p_bank AND x.import_external_id=p_external))
 OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups g CROSS JOIN LATERAL jsonb_array_elements(g.bank_rows) br WHERE g.account_id=p_bank AND br->>'external_id'=p_external)
 OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id WHERE x.context_id=p_context AND x.account_id=p_bank AND y.type='pagar' AND x.value=p_amount AND x.movement_date BETWEEN p_date-7 AND p_date+7)
 OR EXISTS(SELECT 1 FROM fin_mc_private.card_payment_groups x WHERE x.context_id=p_context AND x.bank_id=p_bank AND x.amount=p_amount AND x.movement_date BETWEEN p_date-7 AND p_date+7)
 THEN RAISE EXCEPTION 'Possível pagamento existente; conferir' USING ERRCODE='23505'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(normalized) x(entry_id uuid,amount numeric) ORDER BY entry_id LOOP
  SELECT * INTO e FROM public.financial_entries WHERE context_id=p_context AND id=r.entry_id FOR UPDATE;
  IF e.id IS NULL OR e.account_id IS DISTINCT FROM p_card OR e.type<>'pagar' OR e.lifecycle_status<>'active' OR e.import_source IS DISTINCT FROM 'extrato_cartao' OR e.is_conciliated
   OR e.value_supplier_credit<>0 OR e.value_historical_settlement<>0 OR e.order_id IS NOT NULL OR e.purchase_order_id IS NOT NULL OR e.external_freight_purchase_order_id IS NOT NULL
   OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR r.amount>e.value-e.value_paid OR e.import_transaction_date IS NULL OR e.import_transaction_date>p_date
   OR (SELECT coalesce(sum(value),0) FROM public.financial_movements WHERE context_id=p_context AND entry_id=e.id)<>e.value_paid
  THEN RAISE EXCEPTION 'Compra incompatível com quitação' USING ERRCODE='22023'; END IF;
 END LOOP;
 INSERT INTO fin_mc_private.card_payment_groups(context_id,bank_id,card_id,external_id,canonical_hash,file_digest,file_name,file_type,movement_date,amount,actor_id,allocation)
 VALUES(p_context,p_bank,p_card,p_external,h,p_digest,p_file_name,p_file_type,p_date,p_amount,auth.uid(),normalized) RETURNING id INTO gid;
 FOR r IN SELECT * FROM jsonb_to_recordset(normalized) x(entry_id uuid,amount numeric) ORDER BY entry_id LOOP
  SELECT * INTO e FROM public.financial_entries WHERE id=r.entry_id AND context_id=p_context;
  INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,notes,created_by)
  VALUES(p_context,e.id,p_bank,r.amount,p_date,'FIN-MC:card-payment:'||gid::text,auth.uid()::text) RETURNING id INTO mid;
  INSERT INTO fin_mc_private.card_payment_parts(group_id,context_id,entry_id,movement_id,amount) VALUES(gid,p_context,e.id,mid,r.amount);
  IF (SELECT value_paid FROM public.financial_entries WHERE id=e.id AND context_id=p_context) IS DISTINCT FROM e.value_paid+r.amount THEN RAISE EXCEPTION 'Contraprova da baixa divergente'; END IF;
  IF e.value_paid+r.amount=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE id=e.id AND context_id=p_context; END IF;
 END LOOP;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=p_bank AND context_id=p_context) IS DISTINCT FROM b.current_balance-p_amount OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_card AND context_id=p_context) IS DISTINCT FROM c.current_balance THEN RAISE EXCEPTION 'Contraprova do saldo divergente'; END IF;
 RETURN jsonb_build_object('group_id',gid,'replayed',false,'balance_before',b.current_balance,'balance_after',b.current_balance-p_amount);
END $function$;
