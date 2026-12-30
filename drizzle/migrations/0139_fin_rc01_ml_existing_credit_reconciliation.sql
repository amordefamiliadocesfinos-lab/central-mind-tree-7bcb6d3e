-- FIN-RC01: match actual, already registered Mercado Pago credits to open ML receipts.
-- Reuse the original movement (ID, bank, value, date, hash); no INSERT/DELETE of cash.
-- The commercial order total, original due date and previous forecast stay intact.
CREATE OR REPLACE FUNCTION public.fin_rc01_ml_existing_credit_v1(p_shop uuid DEFAULT NULL,p_bank uuid DEFAULT NULL,p_tokens jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,fin_mc_private AS $$
DECLARE
 ctx constant uuid:='10000000-0000-4000-8000-000000000001';
 ml constant uuid:='d4c36799-b1cd-43e5-b9fa-0ab310e45b41';
 actor uuid:=auth.uid(); x record; o public.orders%ROWTYPE; e public.financial_entries%ROWTYPE;
 src public.financial_entries%ROWTYPE; m public.financial_movements%ROWTYPE; b public.financial_accounts%ROWTYPE;
 banks uuid[]; mids uuid[]; doc jsonb; f jsonb; op text; sale text; net numeric; before_balance numeric; token text;
 row_result jsonb; result jsonb:='[]'::jsonb; applied integer:=0;
BEGIN
 IF actor IS NULL OR public.fin_mc_can_access(ctx,false) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'business_scope_required' USING ERRCODE='42501';END IF;
 IF (p_shop IS NULL AND p_bank IS NULL) OR (p_tokens IS NOT NULL AND jsonb_typeof(p_tokens) IS DISTINCT FROM 'object')
 OR (p_shop IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.channel_accounts WHERE id=p_shop AND platform_id=ml AND is_active))
 OR (p_bank IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_bank AND context_id=ctx AND type='banco' AND is_active))
 THEN RAISE EXCEPTION 'invalid_ml_credit_scope';END IF;
 IF p_tokens IS NOT NULL THEN
  IF fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'finance_owner_required' USING ERRCODE='42501';END IF;
  -- Same short, non-waiting finance writer lock as the existing statement importer.
  LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 END IF;
 FOR x IN SELECT e0.id AS entry_id,o0.id AS order_id FROM public.financial_entries e0
 JOIN public.orders o0 ON o0.id=e0.order_id JOIN public.channel_accounts c ON c.id=o0.channel_account_id
 WHERE e0.context_id=ctx AND e0.type='receber' AND e0.lifecycle_status='active' AND e0.value>e0.value_paid+e0.value_supplier_credit+e0.value_historical_settlement
 AND o0.channel='mercado_livre' AND o0.deleted_at IS NULL AND c.platform_id=ml AND c.is_active
 AND (p_shop IS NULL OR c.id=p_shop)
 AND (p_bank IS NULL OR EXISTS(SELECT 1 FROM public.financial_movements m0 WHERE m0.context_id=ctx AND m0.account_id=p_bank AND m0.import_external_id=o0.marketplace_metadata->'fin_op_marketplace_v1'->>'mp_operation_id'))
 ORDER BY e0.id
 LOOP
  SELECT * INTO o FROM public.orders WHERE id=x.order_id FOR UPDATE;
  SELECT * INTO e FROM public.financial_entries WHERE id=x.entry_id FOR UPDATE;
  IF o.channel IS DISTINCT FROM 'mercado_livre' OR (p_shop IS NOT NULL AND o.channel_account_id IS DISTINCT FROM p_shop) THEN CONTINUE;END IF;
  doc:=coalesce(o.marketplace_metadata->'fin_op_marketplace_v1','{}'::jsonb);f:=coalesce(doc->'financial','{}'::jsonb);
  op:=coalesce(doc->>'mp_operation_id','');sale:=coalesce(doc->>'mp_report_order_id','');
  row_result:=jsonb_build_object('entry_id',e.id,'order_number',coalesce(o.internal_order_number,o.order_number),'operation_id',op,'net_cents',e.value*100,'forecast_date',e.due_date);
  IF jsonb_typeof(doc) IS DISTINCT FROM 'object' OR coalesce(doc->>'schema','') NOT LIKE 'fin_op_marketplace_%'
   OR op!~'^[0-9]{6,30}$' OR sale!~'^[0-9]{6,30}$' OR coalesce(f->>'mp_report_net','')!~'^[0-9]+(\.[0-9]+)?$'
   OR f->>'release_state' IS DISTINCT FROM 'forecast_not_bank_confirmed'
   OR f->>'payment_status' IS DISTINCT FROM 'approved' OR f->>'payment_detail' IS DISTINCT FROM 'accredited'
   OR coalesce(f->>'refund_amount','0')!~'^0(\.0+)?$'
   OR NOT (coalesce(doc->>'collection_report_sha256','')~'^[0-9a-f]{64}$' OR coalesce(doc->>'source_payments_sha256','')~'^[0-9a-f]{64}$' OR coalesce(doc->>'release_update_report_sha256','')~'^[0-9a-f]{64}$')
  THEN result:=result||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','official_net_missing'));CONTINUE;END IF;
  net:=(f->>'mp_report_net')::numeric;
  IF net<=0 OR net<>round(net,2) OR e.value IS DISTINCT FROM net
   OR e.context_id IS DISTINCT FROM ctx OR e.order_id IS DISTINCT FROM o.id OR e.platform_id IS DISTINCT FROM ml OR e.sales_channel IS DISTINCT FROM 'mercado_livre'
   OR e.channel_account_id IS DISTINCT FROM o.channel_account_id OR o.deleted_at IS NOT NULL OR o.status IN ('cancelado','cancelled','devolvido','refunded') OR o.operational_status='cancelled'
   OR e.lifecycle_status IS DISTINCT FROM 'active' OR e.type IS DISTINCT FROM 'receber' OR e.parent_entry_id IS NOT NULL OR e.purchase_order_id IS NOT NULL OR e.external_freight_purchase_order_id IS NOT NULL
   OR e.value_paid IS DISTINCT FROM 0 OR e.value_supplier_credit IS DISTINCT FROM 0 OR e.value_historical_settlement IS DISTINCT FROM 0 OR e.payment_date IS NOT NULL OR e.is_conciliated IS DISTINCT FROM false
   OR (nullif(e.import_external_id,'') IS NOT NULL AND e.import_external_id<>op)
   OR e.import_hash IS NOT NULL
   OR EXISTS(SELECT 1 FROM public.orders z WHERE z.id<>o.id AND (z.marketplace_metadata->'fin_op_marketplace_v1'->>'mp_operation_id'=op OR z.marketplace_metadata->'fin_op_marketplace_v1'->>'mp_report_order_id'=sale))
   OR EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.id<>e.id AND ((z.order_id=o.id AND z.type='receber' AND z.lifecycle_status='active') OR z.parent_entry_id=e.id))
   OR EXISTS(SELECT 1 FROM public.financial_movements mm WHERE mm.entry_id=e.id)
   OR EXISTS(SELECT 1 FROM public.marketplace_settlement_orders z WHERE z.order_id=o.id)
   OR EXISTS(SELECT 1 FROM public.financial_order_links z WHERE z.order_id=o.id OR z.financial_entry_id=e.id)
   OR EXISTS(SELECT 1 FROM public.economic_financial_attributions z WHERE z.financial_entry_id=e.id)
  THEN result:=result||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','receipt_protected'));CONTINUE;END IF;
  SELECT array_agg(mm.id ORDER BY mm.id) INTO mids FROM public.financial_movements mm WHERE mm.context_id=ctx AND mm.import_external_id=op;
  IF coalesce(cardinality(mids),0)=0 THEN result:=result||jsonb_build_array(row_result||jsonb_build_object('status','awaiting','reason','no_credit'));CONTINUE;END IF;
  IF cardinality(mids)<>1 THEN result:=result||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','ambiguous_credit'));CONTINUE;END IF;
  SELECT * INTO m FROM public.financial_movements WHERE id=mids[1] FOR UPDATE;
  IF p_bank IS NOT NULL AND m.account_id IS DISTINCT FROM p_bank THEN CONTINUE;END IF;
  SELECT * INTO src FROM public.financial_entries WHERE id=m.entry_id FOR UPDATE;
  SELECT * INTO b FROM public.financial_accounts WHERE id=m.account_id FOR UPDATE;
  -- Existing approved scope plus canonical registration/per-receivable bank identity.
  -- Never infer a bank/marketplace relationship from account names or amounts.
  SELECT array_agg(DISTINCT ids.bank_id) INTO banks FROM (
    SELECT s.bank_id FROM fin_settlement_private.marketplace_historical_bank_scope s WHERE s.channel_account_id=o.channel_account_id
    UNION SELECT a.id FROM public.channel_accounts c JOIN public.financial_accounts a ON a.id::text=c.metadata->>'financial_account_id'
      WHERE c.id=o.channel_account_id AND c.metadata->>'bank_account_not_identified'='false' AND c.metadata->>'bank_statement_pending'='false'
    UNION SELECT e.account_id WHERE e.account_id IS NOT NULL
  ) ids;
  row_result:=row_result||jsonb_build_object('bank',b.name,'credit_date',m.movement_date,'credit_cents',m.value*100);
  IF coalesce(cardinality(banks),0)<>1 OR m.account_id IS DISTINCT FROM banks[1] OR b.context_id IS DISTINCT FROM ctx OR b.type IS DISTINCT FROM 'banco' OR b.is_active IS DISTINCT FROM true
  THEN result:=result||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','bank_not_confirmed'));CONTINUE;END IF;
  IF m.entry_id IS NULL OR src.id IS NULL OR m.entry_id=e.id OR m.context_id IS DISTINCT FROM ctx OR m.import_source IS DISTINCT FROM 'extrato_arquivo'
   OR m.import_external_id IS DISTINCT FROM op OR coalesce(m.import_hash,'')!~'^[0-9a-f]{64}$'
   OR m.value IS DISTINCT FROM net OR m.movement_date IS NULL OR m.movement_date>current_date OR (b.balance_opening_date IS NOT NULL AND m.movement_date<b.balance_opening_date)
   OR src.context_id IS DISTINCT FROM ctx OR src.account_id IS DISTINCT FROM b.id OR src.order_id IS NOT NULL OR src.parent_entry_id IS NOT NULL OR src.purchase_order_id IS NOT NULL OR src.external_freight_purchase_order_id IS NOT NULL
   OR src.type IS DISTINCT FROM 'receber' OR src.lifecycle_status IS DISTINCT FROM 'active' OR src.is_conciliated IS DISTINCT FROM true
   OR src.value IS DISTINCT FROM net OR src.value_paid IS DISTINCT FROM net OR src.value_supplier_credit IS DISTINCT FROM 0 OR src.value_historical_settlement IS DISTINCT FROM 0
   OR src.payment_date IS DISTINCT FROM m.movement_date OR (src.contact_id IS NOT NULL AND src.contact_id IS DISTINCT FROM e.contact_id)
   OR (src.channel_account_id IS NOT NULL AND src.channel_account_id IS DISTINCT FROM o.channel_account_id)
   OR (src.platform_id IS NOT NULL AND src.platform_id IS DISTINCT FROM ml)
   OR (nullif(src.sales_channel,'') IS NOT NULL AND src.sales_channel<>'mercado_livre')
   OR (src.import_hash IS NOT NULL AND src.import_hash IS DISTINCT FROM m.import_hash)
   OR (nullif(src.import_external_id,'') IS NOT NULL AND src.import_external_id<>op)
   OR (SELECT count(*) FROM public.financial_movements mm WHERE mm.entry_id=src.id)<>1
   OR EXISTS(SELECT 1 FROM public.financial_movements mm WHERE mm.id<>m.id AND mm.context_id=ctx AND (mm.import_hash=m.import_hash OR mm.import_external_id=op))
   OR EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.id NOT IN (e.id,src.id) AND (z.import_external_id=op OR z.import_hash=m.import_hash OR z.parent_entry_id=src.id))
   OR EXISTS(SELECT 1 FROM public.financial_order_links z WHERE z.financial_entry_id=src.id)
   OR EXISTS(SELECT 1 FROM public.economic_financial_attributions z WHERE z.financial_entry_id=src.id)
   OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements z WHERE z.movement_id=m.id)
  THEN result:=result||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','credit_protected'));CONTINUE;END IF;
  token:=md5(jsonb_build_array(o.id,o.updated_at,doc,e.id,e.updated_at,e.value,e.due_date,e.account_id,src.id,src.updated_at,src.value,src.payment_date,m.id,m.account_id,m.value,m.movement_date,m.import_hash,m.import_external_id)::text);
  IF p_tokens IS NULL THEN result:=result||jsonb_build_array(row_result||jsonb_build_object('status','eligible','reason','exact_bank_credit','token',token));CONTINUE;END IF;
  IF p_tokens->>e.id::text IS DISTINCT FROM token THEN result:=result||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','changed_since_preview'));CONTINUE;END IF;
  BEGIN
   before_balance:=b.current_balance;
   -- Reassign the SAME movement. The balance trigger only reacts to INSERT/DELETE.
   UPDATE public.financial_entries SET account_id=b.id,payment_date=m.movement_date,
    category_id=coalesce(category_id,src.category_id),notes=concat_ws(E'\n',nullif(notes,''),format('FIN-RC01 ML: movimento existente %s (origem %s), operação %s. Data efetiva %s, R$%s; nenhum caixa novo.',m.id,src.id,op,m.movement_date,net)),updated_at=now()
    WHERE id=e.id AND context_id=ctx;
   UPDATE public.financial_movements SET entry_id=e.id WHERE id=m.id AND context_id=ctx AND entry_id=src.id;
   -- The existing UPDATE trigger recomputes only the new entry; clear the old
   -- paid projection and cancel its standalone duplicate, retaining audit data.
   UPDATE public.financial_entries SET value_paid=0,is_conciliated=false,payment_date=NULL,conciliated_at=NULL,
    lifecycle_status='cancelled',cancelled_at=now(),cancelled_reason='FIN-RC01 ML: crédito existente vinculado ao pedido',
    notes=concat_ws(E'\n',nullif(notes,''),format('FIN-RC01 ML: movimento %s preservado e vinculado ao recebível %s, pedido %s, operação %s; valor anterior pago %s e data %s, conciliação anterior %s.',m.id,e.id,o.id,op,src.value_paid,src.payment_date,src.conciliated_at)),updated_at=now()
    WHERE id=src.id AND context_id=ctx;
   UPDATE public.financial_entries SET is_conciliated=true,conciliated_at=now(),updated_at=now() WHERE id=e.id AND context_id=ctx;
   UPDATE public.orders SET marketplace_metadata=jsonb_set(marketplace_metadata,'{fin_op_marketplace_v1,financial}',f||jsonb_build_object(
    'release_state','bank_confirmed','actual_bank_account',b.name,'actual_bank_account_id',b.id,'actual_credit_amount',net,'actual_reference_id',op,'actual_release_date',m.movement_date,
    'existing_movement_id',m.id,'existing_receipt_id',e.id,'source_credit_entry_id',src.id,'bank_confirmed_by',actor,'bank_confirmation_method','exact_existing_credit'),true),updated_at=now() WHERE id=o.id;
   IF (SELECT current_balance FROM public.financial_accounts WHERE id=b.id AND context_id=ctx) IS DISTINCT FROM before_balance
    OR NOT EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.id=e.id AND z.context_id=ctx AND z.account_id=b.id AND z.value=net AND z.value_paid=net AND z.payment_date=m.movement_date AND z.is_conciliated AND z.lifecycle_status='active')
    OR NOT EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.id=src.id AND z.context_id=ctx AND z.value_paid=0 AND z.lifecycle_status='cancelled')
    OR EXISTS(SELECT 1 FROM public.financial_movements mm WHERE mm.entry_id=src.id)
    OR (SELECT count(*) FROM public.financial_movements mm WHERE mm.entry_id=e.id)<>1
    OR NOT EXISTS(SELECT 1 FROM public.financial_movements mm WHERE mm.id=m.id AND mm.entry_id=e.id AND mm.account_id=b.id AND mm.value=net AND mm.movement_date=m.movement_date AND mm.import_hash=m.import_hash AND mm.import_external_id=op)
    OR NOT EXISTS(SELECT 1 FROM public.orders zz WHERE zz.id=o.id AND zz.total_value IS NOT DISTINCT FROM o.total_value AND zz.marketplace_metadata->'fin_op_marketplace_v1'->'financial'->>'release_state'='bank_confirmed')
   THEN RAISE EXCEPTION 'ml_credit_readback_failed';END IF;
   applied:=applied+1;result:=result||jsonb_build_array(row_result||jsonb_build_object('status','applied','reason','exact_bank_credit'));
  EXCEPTION WHEN OTHERS THEN result:=result||jsonb_build_array(row_result||jsonb_build_object('status','review','reason','protected_conflict'));END;
 END LOOP;
 RETURN jsonb_build_object('contract','fin-rc01-ml-existing-credit-v1','applied',applied,'rows',result);
END;
$$;
REVOKE ALL ON FUNCTION public.fin_rc01_ml_existing_credit_v1(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_rc01_ml_existing_credit_v1(uuid,uuid,jsonb) TO authenticated;
