-- FIN-OP03 E04.3.3: documentary associations only. Existing cash and origin records remain unchanged.
CREATE TABLE public.fin_bank_statement_evidence_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.financial_accounts(id),
 movement_date date NOT NULL,
 file_name text NOT NULL,
 file_type text NOT NULL,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 bank_rows jsonb NOT NULL,
 movement_snapshot jsonb NOT NULL
);
ALTER TABLE public.fin_bank_statement_evidence_groups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_bank_statement_evidence_groups FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE public.fin_bank_statement_evidence_rows (
 hash text PRIMARY KEY CHECK(hash ~ '^[a-f0-9]{64}$'),
 group_id uuid NOT NULL REFERENCES public.fin_bank_statement_evidence_groups(id)
);
ALTER TABLE public.fin_bank_statement_evidence_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_bank_statement_evidence_rows FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE public.fin_bank_statement_evidence_movements (
 movement_id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES public.fin_bank_statement_evidence_groups(id)
);
ALTER TABLE public.fin_bank_statement_evidence_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_bank_statement_evidence_movements FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.fin_e3_statement_evidence_state_v1(p_account uuid,p_hashes text[],p_start date,p_end date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF fin_e3_card_private.owner_capability_id() IS NULL THEN RAISE EXCEPTION 'proprietário autorizado requerido' USING ERRCODE='42501'; END IF;
 IF p_account IS NULL OR p_hashes IS NULL OR cardinality(p_hashes)>300 OR p_start IS NULL OR p_end IS NULL OR p_end<p_start OR p_end-p_start>366 THEN RAISE EXCEPTION 'invalid evidence scope'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-evidence-v1',
 'hashes',coalesce((SELECT jsonb_agg(r.hash) FROM public.fin_bank_statement_evidence_rows r JOIN public.fin_bank_statement_evidence_groups g ON g.id=r.group_id WHERE g.account_id=p_account AND r.hash=ANY(p_hashes)),'[]'::jsonb),
 'movement_ids',coalesce((SELECT jsonb_agg(m.movement_id) FROM public.fin_bank_statement_evidence_movements m JOIN public.fin_bank_statement_evidence_groups g ON g.id=m.group_id WHERE g.account_id=p_account AND g.movement_date BETWEEN p_start AND p_end),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_statement_evidence_state_v1(uuid,text[],date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_e3_statement_evidence_state_v1(uuid,text[],date,date) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.fin_e3_associate_statement_evidence_v1(p_account uuid,p_file_name text,p_file_type text,p_groups jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE g jsonb; br jsonb; a public.financial_accounts%ROWTYPE; mid uuid; gid uuid; d date; n int; k int; bank_total numeric; ledger_total numeric; snapshot jsonb; bank_kind text; bank_value numeric; result jsonb:='[]'; ids uuid[]; hs text[]; existing_group uuid; matched int;
BEGIN
 IF fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'proprietário autorizado requerido' USING ERRCODE='42501'; END IF;
 IF p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR p_file_type IS NULL OR p_file_type NOT IN ('ofx','csv','xls','xlsx','txt','pdf') OR p_groups IS NULL OR jsonb_typeof(p_groups)<>'array' OR jsonb_array_length(p_groups) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid documentary batch'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account FOR UPDATE;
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
  FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id
  WHERE m.id=ANY(ids) AND m.account_id=p_account AND m.movement_date=d AND m.import_hash IS NULL AND e.lifecycle_status='active' AND e.type IN ('receber','pagar') AND m.value>0 AND m.value=round(m.value,2)
  AND (n=1 OR (e.type=bank_kind AND m.value=bank_value));
  IF matched<>k OR ledger_total<>bank_total THEN RAISE EXCEPTION 'incompatible movements or nonzero documentary difference'; END IF;
  INSERT INTO public.fin_bank_statement_evidence_groups(account_id,movement_date,file_name,file_type,created_by,bank_rows,movement_snapshot) VALUES(p_account,d,p_file_name,p_file_type,auth.uid(),g->'bank_rows',snapshot) RETURNING id INTO gid;
  INSERT INTO public.fin_bank_statement_evidence_rows(hash,group_id) SELECT x,gid FROM unnest(hs) x;
  INSERT INTO public.fin_bank_statement_evidence_movements(movement_id,group_id) SELECT x,gid FROM unnest(ids) x;
  -- Preserve the v1 metadata/reporting for one-to-one evidence only.
  IF n=1 AND k=1 THEN
   br:=g->'bank_rows'->0;
   UPDATE public.financial_movements SET import_hash=br->>'hash',import_source='extrato_arquivo',import_external_id=nullif(br->>'external_id',''),imported_at=now(),import_file_name=p_file_name,import_file_type=p_file_type,imported_by=auth.uid()::text WHERE id=ids[1];
  END IF;
  result:=result||jsonb_build_array(jsonb_build_object('group_id',gid,'hashes',to_jsonb(hs),'movement_ids',to_jsonb(ids),'replayed',false));
 END LOOP;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'evidence changed balance'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-evidence-v1','count',jsonb_array_length(result),'groups',result);
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_associate_statement_evidence_v1(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_e3_associate_statement_evidence_v1(uuid,text,text,jsonb) TO authenticated;
--> statement-breakpoint
-- Preserve v1 for new movements/settlement, but protect evidence from duplicate use.
ALTER FUNCTION public.fin_e3_import_statement_batch_v1(uuid,text,text,jsonb) RENAME TO fin_e3_import_statement_batch_legacy_v1;
REVOKE ALL ON FUNCTION public.fin_e3_import_statement_batch_legacy_v1(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.fin_e3_import_statement_batch_v1(p_account uuid,p_file_name text,p_file_type text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'proprietário autorizado requerido' USING ERRCODE='42501'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) r(hash text,movement_id uuid) WHERE EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_rows e WHERE e.hash=r.hash) OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements e WHERE e.movement_id=r.movement_id)) THEN RAISE EXCEPTION 'movimento ou documento já associado; releia o extrato'; END IF;
 RETURN public.fin_e3_import_statement_batch_legacy_v1(p_account,p_file_name,p_file_type,p_rows);
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_import_statement_batch_v1(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_e3_import_statement_batch_v1(uuid,text,text,jsonb) TO authenticated;
