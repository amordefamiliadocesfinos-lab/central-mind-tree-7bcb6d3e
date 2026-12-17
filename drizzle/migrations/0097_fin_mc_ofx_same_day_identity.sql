-- FIN-PD E01.4: exact same-statement OFX FITID identity, without relaxing CSV/PDF, cross-file or manual reconciliation guards.
CREATE OR REPLACE FUNCTION fin_mc_private.distinct_same_statement_ofx_entry(p_context uuid, p_entry uuid, p_account uuid, p_external text, p_file_type text, p_date date, p_digest text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT p_file_type='ofx' AND p_external ~ '^ofx:[^[:space:]]+
  SELECT 1 FROM fin_mc_private.import_fact_receipts r
  JOIN public.financial_entries e ON e.context_id=r.context_id AND e.id=r.entry_id
  JOIN public.financial_movements m ON m.context_id=r.context_id AND m.id=r.movement_id AND m.entry_id=e.id
  WHERE r.context_id=p_context AND r.account_id=p_account AND r.entry_id=p_entry
  AND r.kind='bank' AND r.mode='new' AND r.file_digest=p_digest AND r.external_id ~ '^ofx:[^[:space:]]+ AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date=p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type='ofx' AND m.import_file_name ~* '[.]ofx
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$
 AND p_digest ~ '^[a-f0-9]{64}
  SELECT 1 FROM fin_mc_private.import_fact_receipts r
  JOIN public.financial_entries e ON e.context_id=r.context_id AND e.id=r.entry_id
  JOIN public.financial_movements m ON m.context_id=r.context_id AND m.id=r.movement_id AND m.entry_id=e.id
  WHERE r.context_id=p_context AND r.account_id=p_account AND r.entry_id=p_entry
  AND r.kind='bank' AND r.mode='new' AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$
 AND EXISTS(
  SELECT 1 FROM fin_mc_private.import_fact_receipts r
  JOIN public.financial_entries e ON e.context_id=r.context_id AND e.id=r.entry_id
  JOIN public.financial_movements m ON m.context_id=r.context_id AND m.id=r.movement_id AND m.entry_id=e.id
  WHERE r.context_id=p_context AND r.account_id=p_account AND r.entry_id=p_entry
  AND r.kind='bank' AND r.mode='new' AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$
 AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$
 AND p_digest ~ '^[a-f0-9]{64}
  SELECT 1 FROM fin_mc_private.import_fact_receipts r
  JOIN public.financial_entries e ON e.context_id=r.context_id AND e.id=r.entry_id
  JOIN public.financial_movements m ON m.context_id=r.context_id AND m.id=r.movement_id AND m.entry_id=e.id
  WHERE r.context_id=p_context AND r.account_id=p_account AND r.entry_id=p_entry
  AND r.kind='bank' AND r.mode='new' AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$
 AND EXISTS(
  SELECT 1 FROM fin_mc_private.import_fact_receipts r
  JOIN public.financial_entries e ON e.context_id=r.context_id AND e.id=r.entry_id
  JOIN public.financial_movements m ON m.context_id=r.context_id AND m.id=r.movement_id AND m.entry_id=e.id
  WHERE r.context_id=p_context AND r.account_id=p_account AND r.entry_id=p_entry
  AND r.kind='bank' AND r.mode='new' AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$

  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$
 AND p_digest ~ '^[a-f0-9]{64}
  SELECT 1 FROM fin_mc_private.import_fact_receipts r
  JOIN public.financial_entries e ON e.context_id=r.context_id AND e.id=r.entry_id
  JOIN public.financial_movements m ON m.context_id=r.context_id AND m.id=r.movement_id AND m.entry_id=e.id
  WHERE r.context_id=p_context AND r.account_id=p_account AND r.entry_id=p_entry
  AND r.kind='bank' AND r.mode='new' AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$
 AND EXISTS(
  SELECT 1 FROM fin_mc_private.import_fact_receipts r
  JOIN public.financial_entries e ON e.context_id=r.context_id AND e.id=r.entry_id
  JOIN public.financial_movements m ON m.context_id=r.context_id AND m.id=r.movement_id AND m.entry_id=e.id
  WHERE r.context_id=p_context AND r.account_id=p_account AND r.entry_id=p_entry
  AND r.kind='bank' AND r.mode='new' AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$
 AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$
 AND p_digest ~ '^[a-f0-9]{64}
  SELECT 1 FROM fin_mc_private.import_fact_receipts r
  JOIN public.financial_entries e ON e.context_id=r.context_id AND e.id=r.entry_id
  JOIN public.financial_movements m ON m.context_id=r.context_id AND m.id=r.movement_id AND m.entry_id=e.id
  WHERE r.context_id=p_context AND r.account_id=p_account AND r.entry_id=p_entry
  AND r.kind='bank' AND r.mode='new' AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$
 AND EXISTS(
  SELECT 1 FROM fin_mc_private.import_fact_receipts r
  JOIN public.financial_entries e ON e.context_id=r.context_id AND e.id=r.entry_id
  JOIN public.financial_movements m ON m.context_id=r.context_id AND m.id=r.movement_id AND m.entry_id=e.id
  WHERE r.context_id=p_context AND r.account_id=p_account AND r.entry_id=p_entry
  AND r.kind='bank' AND r.mode='new' AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.distinct_same_statement_ofx_entry(uuid,uuid,uuid,text,text,date,text) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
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
  (p_file_type='pdf' AND (p_agent IS NOT NULL OR p_file_name !~* '[.]pdf$' OR NOT EXISTS(SELECT 1 FROM public.financial_contexts WHERE id=p_context AND model='personal' AND policy='standard' AND active))) OR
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
   OR (p_file_type='pdf' AND r.external_id !~ '^pdf:[a-f0-9]{64}$')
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
      AND NOT (p_kind='bank' AND (fin_mc_private.distinct_standard_bank_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date) OR (p_file_name ~* '[.]ofx))
    OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id
       WHERE x.context_id=p_context AND (x.account_id=p_account OR x.account_id IS NULL) AND y.type=r.type AND x.value=r.value AND x.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7
       AND NOT (p_kind='bank' AND (fin_mc_private.distinct_standard_bank_entry(p_context,y.id,p_account,r.external_id,p_file_type,r.movement_date) OR (p_file_name ~* '[.]ofx))
   THEN RAISE EXCEPTION 'Possível fato existente; revisão necessária' USING ERRCODE='23505'; END IF;
  END IF;
 END LOOP;
 IF (SELECT count(DISTINCT x.external_id) FROM jsonb_to_recordset(p_rows) x(external_id text))<>n THEN
  RAISE EXCEPTION 'Identidade repetida no lote' USING ERRCODE='23505';
 END IF;
 -- Same-source OFX bank rows with distinct native FITIDs are independent facts.
 -- CSV/PDF and non-native OFX identifiers retain conservative review.
 IF (p_kind='bank' OR p_file_type='pdf') AND EXISTS(
  SELECT 1 FROM jsonb_array_elements(p_rows) WITH ORDINALITY x(item,n)
  JOIN jsonb_array_elements(p_rows) WITH ORDINALITY y(item,n) ON x.n<y.n
  WHERE x.item->>'type'=y.item->>'type' AND (x.item->>'value')::numeric=(y.item->>'value')::numeric
   AND (x.item->>'movement_date')::date=(y.item->>'movement_date')::date
   AND NOT (p_kind='bank' AND p_file_type='ofx' AND p_file_name ~* '[.]ofx RAISE EXCEPTION 'Fatos bancários semelhantes no lote; conferir' USING ERRCODE='23505'; END IF;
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,y.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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

    AND x.item->>'external_id' ~ '^ofx:[^[:space:]]+ RAISE EXCEPTION 'Fatos bancários semelhantes no lote; conferir' USING ERRCODE='23505'; END IF;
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,y.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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

    AND y.item->>'external_id' ~ '^ofx:[^[:space:]]+ RAISE EXCEPTION 'Fatos bancários semelhantes no lote; conferir' USING ERRCODE='23505'; END IF;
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,y.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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

    AND x.item->>'external_id'<>y.item->>'external_id')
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,y.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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
 AND fin_mc_private.distinct_same_statement_ofx_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date,p_file_digest)))))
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
END $function$;
