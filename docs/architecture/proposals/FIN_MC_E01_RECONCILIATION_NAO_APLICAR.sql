-- Candidate only, after context foundation, import scope and new-facts writer.
-- Preserve the FIN-E3 distinction between creating a movement for an obligation
-- and attaching bank evidence to an existing movement. No G3 business access.
ALTER TABLE fin_mc_private.import_fact_receipts ADD COLUMN mode text NOT NULL DEFAULT 'new' CHECK(mode IN ('new','entry','movement'));
CREATE FUNCTION fin_mc_private.reconcile_bank_fact(
 p_context uuid,p_account uuid,p_mode text,p_target uuid,
 p_file_name text,p_file_type text,p_file_digest text,p_external text,
 p_type text,p_description text,p_value numeric,p_date date,p_agent uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 m public.financial_movements%ROWTYPE; receipt fin_mc_private.import_fact_receipts%ROWTYPE;
 h text; eid uuid; mid uuid; actor uuid; total numeric; expected_paid numeric; expected_balance numeric;
BEGIN
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 PERFORM fin_mc_private.import_scope(p_context,p_account,'bank',p_agent);
 actor:=CASE WHEN p_agent IS NULL THEN auth.uid() ELSE NULL END;
 IF p_mode IS NULL OR p_mode NOT IN ('entry','movement') OR p_target IS NULL OR
 p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR p_file_type IS NULL OR p_file_type NOT IN ('ofx','csv') OR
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
END $$;
REVOKE ALL ON FUNCTION fin_mc_private.reconcile_bank_fact(uuid,uuid,text,uuid,text,text,text,text,text,text,numeric,date,uuid) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.fin_mc_reconcile_bank_fact_v1(p_context uuid,p_account uuid,p_mode text,p_target uuid,p_file_name text,p_file_type text,p_file_digest text,p_external text,p_type text,p_description text,p_value numeric,p_date date)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT fin_mc_private.reconcile_bank_fact(p_context,p_account,p_mode,p_target,p_file_name,p_file_type,p_file_digest,p_external,p_type,p_description,p_value,p_date,NULL::uuid)
$$;
REVOKE ALL ON FUNCTION public.fin_mc_reconcile_bank_fact_v1(uuid,uuid,text,uuid,text,text,text,text,text,text,numeric,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fin_mc_reconcile_bank_fact_v1(uuid,uuid,text,uuid,text,text,text,text,text,text,numeric,date) TO authenticated;
-- Explicitly selected bank facts only. Card invoice settlements and composite
-- evidence require the existing financial contracts to be adapted separately.
