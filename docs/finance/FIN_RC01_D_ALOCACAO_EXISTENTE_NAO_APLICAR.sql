-- FIN-RC01-D candidate only. No deployment, no client grant.
-- Proof-bound reallocation of one imported bank credit to new Shopee receivables.
-- Deliberately excludes gross/net adjustments until official fee attribution is validated.
-- Original bank identity is retained in the existing evidence group; total cash is invariant.
ALTER TABLE public.marketplace_settlements
 ADD COLUMN rc01_payout_ref text,
 ADD COLUMN rc01_bank_hash text,
 ADD COLUMN rc01_source_entry_id uuid REFERENCES public.financial_entries(id),
 ADD COLUMN rc01_evidence_group_id uuid REFERENCES public.fin_bank_statement_evidence_groups(id);
CREATE UNIQUE INDEX rc01_payout_unique ON public.marketplace_settlements(channel_account_id,rc01_payout_ref) WHERE rc01_payout_ref IS NOT NULL;
CREATE UNIQUE INDEX rc01_bank_hash_unique ON public.marketplace_settlements(rc01_bank_hash) WHERE rc01_bank_hash IS NOT NULL;

CREATE FUNCTION public.fin_rc01_d_allocate_existing_credit_candidate(
 p_shop uuid, p_movement uuid, p_payout text, p_items jsonb, p_evidence jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ctx constant uuid:='10000000-0000-4000-8000-000000000001';
 s public.channel_accounts%ROWTYPE; b public.financial_accounts%ROWTYPE;
 src public.financial_entries%ROWTYPE; m public.financial_movements%ROWTYPE;
 e public.financial_entries%ROWTYPE; o public.orders%ROWTYPE;
 prior public.marketplace_settlements%ROWTYPE;
 r record; count_items integer; gross numeric; normalized jsonb; gid uuid; sid uuid; mid uuid;
 snapshot jsonb; bank_row jsonb; parts jsonb:='[]'::jsonb; used_original boolean:=false;
BEGIN
 IF auth.uid() IS NULL OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' OR NOT public.fin_mc_can_access(ctx,true)
 THEN RAISE EXCEPTION 'financial_admin_required' USING ERRCODE='42501'; END IF;
 IF p_shop IS NULL OR p_movement IS NULL OR p_payout IS NULL OR p_payout !~ '^[0-9]{8,40}$'
 OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_typeof(p_evidence) IS DISTINCT FROM 'object'
 OR octet_length(p_evidence::text)>8000
 OR p_evidence->>'method' IS DISTINCT FROM 'official_document_operator_confirmed'
 OR length(btrim(coalesce(p_evidence->>'membership_ref',''))) NOT BETWEEN 1 AND 300
 OR length(btrim(coalesce(p_evidence->>'bank_transfer_ref',''))) NOT BETWEEN 1 AND 300
 OR length(btrim(coalesce(p_evidence->>'destination_ref',''))) NOT BETWEEN 1 AND 300
 THEN RAISE EXCEPTION 'documentary_evidence_required'; END IF;
 count_items:=jsonb_array_length(p_items);
 IF count_items NOT BETWEEN 1 AND 100
 OR EXISTS(SELECT 1 FROM jsonb_to_recordset(p_items) z(entry_id uuid,order_sn text,amount numeric)
 WHERE z.entry_id IS NULL OR z.order_sn IS NULL OR z.order_sn !~ '^[A-Za-z0-9_-]{6,64}$'
 OR z.amount IS NULL OR z.amount::text IN ('NaN','Infinity','-Infinity') OR z.amount<=0 OR z.amount<>round(z.amount,2))
 THEN RAISE EXCEPTION 'invalid_allocation'; END IF;
 SELECT sum(z.amount),jsonb_agg(jsonb_build_object('entry_id',z.entry_id,'order_sn',z.order_sn,'amount',z.amount) ORDER BY z.entry_id)
 INTO gross,normalized FROM jsonb_to_recordset(p_items) z(entry_id uuid,order_sn text,amount numeric);
 IF (SELECT count(DISTINCT z.entry_id) FROM jsonb_to_recordset(p_items) z(entry_id uuid))<>count_items
 OR (SELECT count(DISTINCT z.order_sn) FROM jsonb_to_recordset(p_items) z(order_sn text))<>count_items
 THEN RAISE EXCEPTION 'duplicate_allocation'; END IF;

 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.marketplace_settlements IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO prior FROM public.marketplace_settlements WHERE channel_account_id=p_shop AND rc01_payout_ref=p_payout FOR UPDATE;
 IF FOUND THEN
  IF prior.status IS DISTINCT FROM 'conciliado' OR NOT EXISTS(
    SELECT 1 FROM public.fin_bank_statement_evidence_groups g WHERE g.id=prior.rc01_evidence_group_id
    AND g.bank_rows->0->>'original_movement_id'=p_movement::text
    AND g.bank_rows->0->'allocation'=normalized AND g.bank_rows->0->'settlement_evidence'=p_evidence)
  THEN RAISE EXCEPTION 'payout_replay_conflict'; END IF;
  RETURN jsonb_build_object('settlement_id',prior.id,'replayed',true);
 END IF;
 SELECT * INTO s FROM public.channel_accounts WHERE id=p_shop AND is_active FOR SHARE;
 IF s.id IS NULL OR NOT EXISTS(SELECT 1 FROM public.digital_platforms d WHERE d.id=s.platform_id AND d.is_active AND d.group_type='marketplace' AND d.name ILIKE '%shopee%')
 THEN RAISE EXCEPTION 'invalid_shop'; END IF;
 SELECT * INTO m FROM public.financial_movements WHERE id=p_movement AND context_id=ctx FOR UPDATE;
 IF m.id IS NULL OR m.import_source IS DISTINCT FROM 'extrato_arquivo' OR m.import_hash IS NULL OR m.import_hash !~ '^[0-9a-f]{64}$'
 OR m.imported_at IS NULL OR m.import_file_name IS NULL OR m.import_file_type IS NULL OR m.value IS DISTINCT FROM gross
 THEN RAISE EXCEPTION 'imported_credit_required'; END IF;
 SELECT * INTO src FROM public.financial_entries WHERE id=m.entry_id AND context_id=ctx FOR UPDATE;
 SELECT * INTO b FROM public.financial_accounts WHERE id=m.account_id AND context_id=ctx FOR UPDATE;
 IF b.id IS NULL OR b.type IS DISTINCT FROM 'banco' OR NOT b.is_active OR b.balance_opening_date IS NULL OR m.movement_date<b.balance_opening_date
 OR src.id IS NULL OR src.type IS DISTINCT FROM 'receber' OR src.lifecycle_status IS DISTINCT FROM 'active' OR NOT src.is_conciliated
 OR src.account_id IS DISTINCT FROM b.id OR src.order_id IS NOT NULL OR src.purchase_order_id IS NOT NULL OR src.external_freight_purchase_order_id IS NOT NULL
 OR (src.channel_account_id IS NOT NULL AND src.channel_account_id<>s.id)
 OR src.import_source IS DISTINCT FROM 'extrato_arquivo' OR src.import_hash IS DISTINCT FROM m.import_hash
 OR src.value IS DISTINCT FROM gross OR src.value_paid IS DISTINCT FROM gross OR src.value_supplier_credit<>0 OR src.value_historical_settlement<>0
 OR m.import_hash IS DISTINCT FROM fin_e3_card_private.statement_hash(b.id,m.movement_date,m.value,src.type,src.description,m.import_external_id)
 OR (SELECT count(*) FROM public.financial_movements WHERE entry_id=src.id)<>1
 OR EXISTS(SELECT 1 FROM public.financial_order_links WHERE financial_entry_id=src.id)
 OR EXISTS(SELECT 1 FROM public.financial_entries WHERE parent_entry_id=src.id)
 OR EXISTS(SELECT 1 FROM public.economic_financial_attributions WHERE financial_entry_id=src.id)
 OR EXISTS(SELECT 1 FROM public.economic_prediction_reconciliations WHERE financial_entry_id=src.id)
 OR EXISTS(SELECT 1 FROM fin_mc_private.import_fact_receipts WHERE movement_id=m.id OR entry_id=src.id)
 OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_rows WHERE hash=m.import_hash)
 OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements WHERE movement_id=m.id)
 OR EXISTS(SELECT 1 FROM public.marketplace_settlements WHERE rc01_bank_hash=m.import_hash)
 THEN RAISE EXCEPTION 'bank_credit_not_reallocatable'; END IF;

 FOR r IN SELECT * FROM jsonb_to_recordset(normalized) z(entry_id uuid,order_sn text,amount numeric) ORDER BY entry_id LOOP
  SELECT * INTO e FROM public.financial_entries WHERE id=r.entry_id AND context_id=ctx FOR UPDATE;
  SELECT * INTO o FROM public.orders WHERE id=e.order_id FOR UPDATE;
  IF e.id IS NULL OR e.import_source IS DISTINCT FROM 'fin_rc01_c_shopee_new_order' OR e.type IS DISTINCT FROM 'receber'
  OR e.lifecycle_status IS DISTINCT FROM 'active' OR e.channel_account_id IS DISTINCT FROM s.id OR e.platform_id IS DISTINCT FROM s.platform_id
  OR e.value IS DISTINCT FROM r.amount OR e.value_paid<>0 OR e.value_supplier_credit<>0 OR e.value_historical_settlement<>0
  OR e.is_conciliated OR e.payment_date IS NOT NULL OR e.account_id IS NOT NULL
  OR o.id IS NULL OR o.deleted_at IS NOT NULL OR o.channel IS DISTINCT FROM 'shopee' OR o.channel_account_id IS DISTINCT FROM s.id
  OR o.order_number IS DISTINCT FROM r.order_sn OR o.payment_status IS DISTINCT FROM 'pendente' OR o.operational_status IS DISTINCT FROM 'finalized'
  OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id)
  OR EXISTS(SELECT 1 FROM public.financial_order_links WHERE financial_entry_id=e.id OR order_id=o.id)
  OR EXISTS(SELECT 1 FROM public.marketplace_settlement_orders WHERE order_id=o.id)
  OR EXISTS(SELECT 1 FROM public.economic_financial_attributions WHERE financial_entry_id=e.id OR order_id=o.id)
  OR EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.order_id=o.id AND x.id<>e.id AND x.type='receber' AND x.lifecycle_status='active')
  THEN RAISE EXCEPTION 'order_or_amount_requires_review'; END IF;
 END LOOP;

 -- Store original source evidence in the existing private documentary group before reallocation.
 bank_row:=jsonb_build_object('hash',m.import_hash,'external_id',m.import_external_id,'movement_date',m.movement_date,
  'value',m.value,'type',src.type,'description',src.description,'original_movement_id',m.id,
  'original_entry',to_jsonb(src),'original_movement',to_jsonb(m),'allocation',normalized,'settlement_evidence',p_evidence);
 INSERT INTO public.fin_bank_statement_evidence_groups(account_id,movement_date,file_name,file_type,created_by,bank_rows,movement_snapshot)
 VALUES(b.id,m.movement_date,m.import_file_name,m.import_file_type,auth.uid(),jsonb_build_array(bank_row),'[]'::jsonb) RETURNING id INTO gid;
 INSERT INTO public.fin_bank_statement_evidence_rows(hash,group_id) VALUES(m.import_hash,gid);
 INSERT INTO public.marketplace_settlements(marketplace,marketplace_account,channel_account_id,platform_id,financial_account_id,settlement_date,gross_value,fee_value,net_value,status,rc01_payout_ref,rc01_bank_hash,rc01_source_entry_id,rc01_evidence_group_id)
 VALUES('Shopee',s.name,s.id,s.platform_id,b.id,m.movement_date,gross,0,gross,'conciliado',p_payout,m.import_hash,src.id,gid) RETURNING id INTO sid;
 DELETE FROM public.financial_movements WHERE id=m.id AND context_id=ctx;
 IF (SELECT value_paid FROM public.financial_entries WHERE id=src.id) IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'source_readback_failed'; END IF;
 UPDATE public.financial_entries SET lifecycle_status='cancelled',cancelled_at=now(),cancelled_reason='FIN-RC01-D: crédito redistribuído pelo repasse '||sid::text,
 payment_date=NULL,is_conciliated=false,conciliated_at=NULL WHERE id=src.id;

 FOR r IN SELECT * FROM jsonb_to_recordset(normalized) z(entry_id uuid,order_sn text,amount numeric) ORDER BY entry_id LOOP
  SELECT * INTO e FROM public.financial_entries WHERE id=r.entry_id;
  IF used_original THEN mid:=gen_random_uuid(); ELSE mid:=m.id; used_original:=true; END IF;
  INSERT INTO public.financial_movements(id,context_id,entry_id,account_id,value,movement_date,notes,created_by)
  VALUES(mid,ctx,e.id,b.id,r.amount,m.movement_date,'FIN-RC01-D: alocação do crédito existente '||sid::text,auth.uid()::text);
  INSERT INTO public.fin_bank_statement_evidence_movements(movement_id,group_id) VALUES(mid,gid);
  INSERT INTO public.marketplace_settlement_orders(settlement_id,order_id,gross_value,fee_value,net_value)
  VALUES(sid,e.order_id,r.amount,0,r.amount);
  IF (SELECT value_paid FROM public.financial_entries WHERE id=e.id) IS DISTINCT FROM r.amount THEN RAISE EXCEPTION 'receivable_readback_failed'; END IF;
  UPDATE public.financial_entries SET payment_date=m.movement_date,is_conciliated=true,conciliated_at=now() WHERE id=e.id;
  UPDATE public.orders SET payment_status='pago',updated_at=now() WHERE id=e.order_id;
  parts:=parts||jsonb_build_array(jsonb_build_object('id',mid,'entry_id',e.id,'date',m.movement_date,'type','receber','value',r.amount));
 END LOOP;
 UPDATE public.fin_bank_statement_evidence_groups SET movement_snapshot=parts WHERE id=gid;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=b.id) IS DISTINCT FROM b.current_balance
 OR (SELECT sum(x.value) FROM public.financial_movements x JOIN public.fin_bank_statement_evidence_movements z ON z.movement_id=x.id WHERE z.group_id=gid) IS DISTINCT FROM gross
 THEN RAISE EXCEPTION 'cash_invariance_failed'; END IF;
 RETURN jsonb_build_object('settlement_id',sid,'group_id',gid,'replayed',false,'unchanged_balance',b.current_balance,'allocated',gross);
END $$;
REVOKE ALL ON FUNCTION public.fin_rc01_d_allocate_existing_credit_candidate(uuid,uuid,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
