-- FIN-RC01-D: unattended, server-verified settlement of eligible existing credits.
-- Nothing runs at migration time. Owner-confirmed allocation/reversal stays available.
-- Configurations start disabled, activation is explicit after the private worker is deployed.
CREATE TABLE fin_mc_private.rc01_auto_shop_config (
 shop_id uuid PRIMARY KEY, bank_id uuid NOT NULL UNIQUE, enabled boolean NOT NULL DEFAULT false,
 enabled_from date, last_checked_at timestamptz, last_status text, last_summary jsonb,
 CHECK(NOT enabled OR enabled_from IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE fin_mc_private.rc01_auto_shop_config ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON fin_mc_private.rc01_auto_shop_config FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
INSERT INTO fin_mc_private.rc01_auto_shop_config(shop_id,bank_id) VALUES
 ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','5e7576dc-9e91-4de9-8d1d-23020a381353'),
 ('f81cb160-badf-4382-863e-b8fd78bdfe7a','9f9a8416-13bd-420e-a05f-83d56c24cd31');
--> statement-breakpoint
CREATE FUNCTION fin_mc_private.rc01_allocate_existing_payout(
 p_shop uuid,p_source uuid,p_payout text,p_created date,p_completed date,
 p_composition jsonb,p_items jsonb,p_evidence jsonb,p_actor uuid,p_method text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ctx constant uuid:='10000000-0000-4000-8000-000000000001';
 actor uuid:=p_actor; g fin_mc_private.rc01_payout_groups%ROWTYPE;
 m public.financial_movements%ROWTYPE; src public.financial_entries%ROWTYPE;
 bank public.financial_accounts%ROWTYPE; shop public.channel_accounts%ROWTYPE;
 e public.financial_entries%ROWTYPE; o public.orders%ROWTYPE;
 row_item record; parts jsonb:='[]'; normalized jsonb; comp jsonb; sid uuid; gid uuid; mid uuid;
 n int; total numeric; allocated numeric; residual numeric; prev_balance numeric;
BEGIN
 IF actor IS NULL OR p_method NOT IN ('owner_confirmed_live_wallet_escrow','server_verified_live_wallet_escrow') THEN RAISE EXCEPTION 'rc01_invalid_actor' USING ERRCODE='42501';END IF;
 IF p_shop IS NULL OR p_source IS NULL OR p_payout IS NULL OR p_payout !~ '^[0-9]{8,40}$' OR p_created IS NULL OR p_completed IS NULL OR p_created>p_completed
 OR jsonb_typeof(p_composition) IS DISTINCT FROM 'array' OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
 OR jsonb_typeof(p_evidence) IS DISTINCT FROM 'object' OR p_evidence->>'method' IS DISTINCT FROM p_method
 OR octet_length(p_evidence::text)>25000 THEN RAISE EXCEPTION 'invalid_payout_confirmation';END IF;
 IF jsonb_array_length(p_composition) NOT BETWEEN 1 AND 800 OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid_payout_count';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_composition) z(order_sn text,net_cents numeric)
 WHERE z.order_sn IS NULL OR z.order_sn !~ '^[A-Za-z0-9_-]{6,64}$' OR z.net_cents IS NULL OR z.net_cents<=0 OR z.net_cents<>trunc(z.net_cents) OR z.net_cents>9007199254740991)
 OR (SELECT count(DISTINCT order_sn) FROM jsonb_to_recordset(p_composition) z(order_sn text))<>jsonb_array_length(p_composition)
 THEN RAISE EXCEPTION 'invalid_composition';END IF;
 SELECT sum(net_cents)/100,jsonb_agg(jsonb_build_object('order_sn',order_sn,'net_cents',net_cents) ORDER BY order_sn)
 INTO total,comp FROM jsonb_to_recordset(p_composition) z(order_sn text,net_cents numeric);
 n:=jsonb_array_length(p_items);
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_items) z(entry_id uuid,order_sn text,forecast_cents numeric,net_cents numeric,escrow_cents numeric,gross_basis_cents numeric,escrow_observed_at timestamptz)
 WHERE z.entry_id IS NULL OR z.order_sn IS NULL OR z.forecast_cents IS NULL OR z.net_cents IS NULL OR z.net_cents<=0 OR z.forecast_cents<z.net_cents
 OR z.forecast_cents<>trunc(z.forecast_cents) OR z.net_cents<>trunc(z.net_cents) OR z.escrow_cents IS DISTINCT FROM z.net_cents OR z.gross_basis_cents IS DISTINCT FROM z.forecast_cents
 OR z.escrow_observed_at IS NULL
 OR NOT EXISTS(SELECT 1 FROM jsonb_to_recordset(comp) c(order_sn text,net_cents numeric) WHERE c.order_sn=z.order_sn AND c.net_cents=z.net_cents))
 OR (SELECT count(DISTINCT entry_id) FROM jsonb_to_recordset(p_items) z(entry_id uuid))<>n
 OR (SELECT count(DISTINCT order_sn) FROM jsonb_to_recordset(p_items) z(order_sn text))<>n
 THEN RAISE EXCEPTION 'invalid_order_allocation';END IF;
 SELECT sum(z.net_cents)/100,jsonb_agg(to_jsonb(z) ORDER BY z.entry_id)
 INTO allocated,normalized FROM jsonb_to_recordset(p_items) z(entry_id uuid,order_sn text,forecast_cents numeric,net_cents numeric,escrow_cents numeric,gross_basis_cents numeric,escrow_observed_at timestamptz);
 residual:=total-allocated;
 IF allocated<=0 OR residual<0 THEN RAISE EXCEPTION 'allocation_exceeds_credit';END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.marketplace_settlements,public.marketplace_settlement_orders,public.financial_order_links IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 -- The automatic path is intentionally narrower than the proven manual path:
 -- no partial or historical allocation, no automatic retry after owner reversal,
 -- and a second uniqueness check under the same ledger locks.
 IF p_method='server_verified_live_wallet_escrow' THEN
  IF p_actor<>'00000000-0000-4000-8000-000000000128'::uuid OR residual<>0 OR n<>jsonb_array_length(comp)
   OR p_created < (now() AT TIME ZONE 'America/Sao_Paulo')::date-14 OR p_completed>(now() AT TIME ZONE 'America/Sao_Paulo')::date
   OR (p_evidence->>'walletObservedAt')::timestamptz IS NULL
   OR (p_evidence->>'walletObservedAt')::timestamptz NOT BETWEEN now()-interval '10 minutes' AND now()+interval '1 minute'
   OR EXISTS(SELECT 1 FROM jsonb_to_recordset(normalized) z(escrow_observed_at timestamptz) WHERE z.escrow_observed_at NOT BETWEEN now()-interval '10 minutes' AND now()+interval '1 minute')
   OR NOT EXISTS(SELECT 1 FROM fin_mc_private.rc01_auto_shop_config c JOIN public.financial_movements fm ON fm.account_id=c.bank_id AND fm.id=p_source WHERE c.shop_id=p_shop AND c.enabled AND fm.movement_date>=c.enabled_from FOR SHARE OF c)
   OR EXISTS(SELECT 1 FROM fin_mc_private.rc01_payout_groups x WHERE (x.shop_id=p_shop AND x.payout_ref=p_payout) OR x.source_movement_id=p_source)
   OR (SELECT count(*) FROM public.financial_movements fm JOIN public.financial_entries fe ON fe.id=fm.entry_id JOIN public.financial_accounts fa ON fa.id=fm.account_id
       WHERE fm.context_id=ctx AND fe.context_id=ctx AND fe.channel_account_id=p_shop AND fe.order_id IS NULL AND fe.type='receber' AND fa.type='banco'
       AND fm.value=total AND fm.movement_date BETWEEN p_created AND p_completed)<>1
  THEN RAISE EXCEPTION 'rc01_auto_requires_review';END IF;
 END IF;
 SELECT * INTO g FROM fin_mc_private.rc01_payout_groups WHERE shop_id=p_shop AND payout_ref=p_payout AND reversed_at IS NULL FOR UPDATE;
 IF FOUND THEN
  IF g.source_movement_id IS DISTINCT FROM p_source OR g.composition IS DISTINCT FROM comp OR g.evidence->'request_items' IS DISTINCT FROM normalized THEN RAISE EXCEPTION 'rc01_payout_replay_conflict';END IF;
  RETURN jsonb_build_object('group_id',g.id,'settlement_id',g.settlement_id,'allocated',g.source_amount-g.residual,'residual',g.residual,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(normalized) z(escrow_observed_at timestamptz) WHERE z.escrow_observed_at>now()+interval '5 minutes' OR z.escrow_observed_at<now()-interval '1 day') THEN RAISE EXCEPTION 'stale_escrow_observation';END IF;
 SELECT * INTO m FROM public.financial_movements WHERE id=p_source AND context_id=ctx FOR UPDATE;
 IF NOT FOUND OR m.value IS DISTINCT FROM total OR m.movement_date NOT BETWEEN p_created AND p_completed
 OR m.import_source IS DISTINCT FROM 'extrato_arquivo' OR m.imported_at IS NULL OR (nullif(m.import_external_id,'') IS NULL AND m.import_hash IS NULL)
 OR (m.import_hash IS NOT NULL AND m.import_hash !~ '^[0-9a-f]{64}$')
 THEN RAISE EXCEPTION 'existing_bank_credit_required';END IF;
 SELECT * INTO src FROM public.financial_entries WHERE id=m.entry_id AND context_id=ctx FOR UPDATE;
 SELECT * INTO bank FROM public.financial_accounts WHERE id=m.account_id AND context_id=ctx FOR UPDATE;
 SELECT * INTO shop FROM public.channel_accounts WHERE id=p_shop AND is_active FOR SHARE;
 IF shop.id IS NULL OR NOT EXISTS(SELECT 1 FROM public.digital_platforms d WHERE d.id=shop.platform_id AND d.is_active AND d.group_type='marketplace' AND d.name ILIKE '%shopee%')
 OR bank.id IS NULL OR bank.type<>'banco' OR NOT bank.is_active OR m.movement_date<coalesce(bank.balance_opening_date,m.movement_date)
 OR src.id IS NULL OR src.type<>'receber' OR src.lifecycle_status<>'active' OR NOT src.is_conciliated OR src.order_id IS NOT NULL
 OR src.account_id IS DISTINCT FROM bank.id OR src.channel_account_id IS DISTINCT FROM p_shop OR src.platform_id IS DISTINCT FROM shop.platform_id OR src.sales_channel IS DISTINCT FROM 'shopee'
 OR src.value IS DISTINCT FROM total OR src.value_paid IS DISTINCT FROM total OR src.value_supplier_credit<>0 OR src.value_historical_settlement<>0
 OR src.parent_entry_id IS NOT NULL OR src.purchase_order_id IS NOT NULL OR src.external_freight_purchase_order_id IS NOT NULL
 OR (SELECT count(*) FROM public.financial_movements WHERE context_id=ctx AND entry_id=src.id)<>1
 OR (nullif(m.import_external_id,'') IS NOT NULL AND (SELECT count(*) FROM public.financial_movements WHERE context_id=ctx AND account_id=bank.id AND import_external_id=m.import_external_id)<>1)
 OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements WHERE movement_id=m.id)
 OR EXISTS(SELECT 1 FROM fin_mc_private.import_fact_receipts WHERE movement_id=m.id OR entry_id=src.id)
 OR EXISTS(SELECT 1 FROM public.financial_order_links WHERE financial_entry_id=src.id)
 OR EXISTS(SELECT 1 FROM public.financial_entries WHERE parent_entry_id=src.id)
 OR EXISTS(SELECT 1 FROM public.economic_financial_attributions WHERE financial_entry_id=src.id)
 OR EXISTS(SELECT 1 FROM public.economic_prediction_reconciliations WHERE financial_entry_id=src.id)
 OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries WHERE financial_entry_id=src.id)
 OR EXISTS(SELECT 1 FROM public.production_salary_card_allocations WHERE (source_entry_id=src.id OR target_entry_id=src.id) AND reversed_at IS NULL)
 THEN RAISE EXCEPTION 'bank_credit_not_reallocatable';END IF;
 IF p_method='server_verified_live_wallet_escrow' AND m.import_hash IS NOT NULL
 AND (SELECT count(*) FROM public.financial_movements fm WHERE fm.context_id=ctx AND fm.account_id=bank.id AND fm.import_hash=m.import_hash)<>1
 THEN RAISE EXCEPTION 'rc01_auto_duplicate_bank_hash';END IF;
 prev_balance:=bank.current_balance;
 FOR row_item IN SELECT * FROM jsonb_to_recordset(normalized) z(entry_id uuid,order_sn text,forecast_cents numeric,net_cents numeric,escrow_cents numeric,gross_basis_cents numeric,escrow_observed_at timestamptz) ORDER BY entry_id LOOP
  SELECT * INTO e FROM public.financial_entries WHERE id=row_item.entry_id AND context_id=ctx FOR UPDATE;
  SELECT * INTO o FROM public.orders WHERE id=e.order_id FOR UPDATE;
  IF e.id IS NULL OR e.type<>'receber' OR e.lifecycle_status<>'active' OR e.import_source IS DISTINCT FROM 'fin_rc01_c_shopee_new_order'
  OR e.channel_account_id IS DISTINCT FROM p_shop OR e.platform_id IS DISTINCT FROM shop.platform_id OR e.sales_channel IS DISTINCT FROM 'shopee'
  OR e.value*100 IS DISTINCT FROM row_item.forecast_cents OR e.value_paid<>0 OR e.value_supplier_credit<>0 OR e.value_historical_settlement<>0
  OR e.is_conciliated OR e.payment_date IS NOT NULL OR e.account_id IS NOT NULL
  OR o.id IS NULL OR o.deleted_at IS NOT NULL OR o.channel IS DISTINCT FROM 'shopee' OR o.channel_account_id IS DISTINCT FROM p_shop OR o.order_number IS DISTINCT FROM row_item.order_sn
  OR o.status IN('cancelado','cancelled','refunded','devolvido') OR o.operational_status='cancelled'
  OR o.payment_status IS DISTINCT FROM 'pendente'
  OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id)
  OR EXISTS(SELECT 1 FROM public.financial_order_links WHERE order_id=o.id OR financial_entry_id=e.id)
  OR EXISTS(SELECT 1 FROM public.marketplace_settlement_orders WHERE order_id=o.id)
  OR EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.id<>e.id AND x.order_id=o.id AND x.type='receber')
  OR EXISTS(SELECT 1 FROM public.economic_financial_attributions WHERE financial_entry_id=e.id OR order_id=o.id)
  OR EXISTS(SELECT 1 FROM public.economic_prediction_reconciliations WHERE financial_entry_id=e.id)
  OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries WHERE financial_entry_id=e.id)
  THEN RAISE EXCEPTION 'receipt_requires_review'; END IF;
  parts:=parts||jsonb_build_array(to_jsonb(row_item)||jsonb_build_object('order_id',o.id,'movement_id',gen_random_uuid(),'original_receipt',to_jsonb(e),'original_payment_status',o.payment_status));
 END LOOP;

 -- Reallocation only: delete and reinsert the original ID with residual so
 -- the existing account-balance and value-paid triggers perform both legs.
 DELETE FROM public.financial_movements WHERE id=m.id AND context_id=ctx;
 IF residual>0 THEN
  UPDATE public.financial_entries SET value=residual WHERE id=src.id AND context_id=ctx;
  INSERT INTO public.financial_movements SELECT (jsonb_populate_record(NULL::public.financial_movements,to_jsonb(m)||jsonb_build_object('value',residual))).*;
 ELSE
  UPDATE public.financial_entries SET lifecycle_status='cancelled',cancelled_at=now(),cancelled_reason='FIN-RC01: crédito integralmente rateado',payment_date=NULL,is_conciliated=false,conciliated_at=NULL WHERE id=src.id AND context_id=ctx;
 END IF;
 -- Settlement operates on corrected net receivables. The gross forecast and
 -- explicit official fields are retained in the private audit, not booked as fees.
 INSERT INTO public.marketplace_settlements(marketplace,marketplace_account,channel_account_id,platform_id,financial_account_id,settlement_date,gross_value,fee_value,net_value,status,notes)
 VALUES('Shopee',shop.name,shop.id,shop.platform_id,bank.id,m.movement_date,allocated,0,allocated,'conciliado','FIN-RC01: alocação de crédito existente; base líquida confirmada, previsão original preservada. Saque '||p_payout) RETURNING id INTO sid;
 FOR row_item IN SELECT * FROM jsonb_to_recordset(parts) z(entry_id uuid,order_id uuid,movement_id uuid,net_cents numeric) LOOP
  UPDATE public.financial_entries SET value=row_item.net_cents/100,account_id=bank.id,category_id=coalesce(category_id,src.category_id),payment_date=m.movement_date WHERE id=row_item.entry_id AND context_id=ctx;
  INSERT INTO public.financial_movements(id,context_id,entry_id,account_id,value,movement_date,notes,created_by,import_source)
  VALUES(row_item.movement_id,ctx,row_item.entry_id,bank.id,row_item.net_cents/100,m.movement_date,'Rateio de crédito existente, saque '||p_payout,CASE WHEN p_method='server_verified_live_wallet_escrow' THEN 'system:fin_rc01_auto' ELSE actor::text END,'fin_rc01_existing_payout_allocation');
  IF (SELECT value_paid FROM public.financial_entries WHERE id=row_item.entry_id AND context_id=ctx) IS DISTINCT FROM row_item.net_cents/100 THEN RAISE EXCEPTION 'receipt_readback_failed';END IF;
  UPDATE public.financial_entries SET is_conciliated=true,conciliated_at=now() WHERE id=row_item.entry_id AND context_id=ctx;
  UPDATE public.orders SET payment_status='pago',updated_at=now() WHERE id=row_item.order_id;
  INSERT INTO public.marketplace_settlement_orders(settlement_id,order_id,gross_value,fee_value,net_value) VALUES(sid,row_item.order_id,row_item.net_cents/100,0,row_item.net_cents/100);
 END LOOP;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=bank.id AND context_id=ctx) IS DISTINCT FROM prev_balance
 OR (SELECT value_paid FROM public.financial_entries WHERE id=src.id AND context_id=ctx) IS DISTINCT FROM residual
 OR (SELECT coalesce(sum(x.value),0) FROM public.financial_movements x WHERE x.id=m.id OR x.id IN(SELECT movement_id FROM jsonb_to_recordset(parts) z(movement_id uuid))) IS DISTINCT FROM total
 THEN RAISE EXCEPTION 'cash_invariant_failed';END IF;
 INSERT INTO fin_mc_private.rc01_payout_groups(context_id,shop_id,payout_ref,source_entry_id,source_movement_id,bank_id,source_external_id,source_hash,source_date,source_amount,residual,settlement_id,original_entry,original_movement,composition,items,evidence,created_by)
 VALUES(ctx,p_shop,p_payout,src.id,m.id,bank.id,nullif(m.import_external_id,''),m.import_hash,m.movement_date,total,residual,sid,to_jsonb(src),to_jsonb(m),comp,parts,p_evidence||jsonb_build_object('request_items',normalized),actor) RETURNING id INTO gid;
 RETURN jsonb_build_object('group_id',gid,'settlement_id',sid,'allocated',allocated,'residual',residual,'unchanged_bank_balance',prev_balance,'replayed',false);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.rc01_allocate_existing_payout(uuid,uuid,text,date,date,jsonb,jsonb,jsonb,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fin_rc01_confirm_existing_payout_candidate(
 p_shop uuid,p_source uuid,p_payout text,p_created date,p_completed date,p_composition jsonb,p_items jsonb,p_evidence jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'finance_owner_required' USING ERRCODE='42501';END IF;
 RETURN fin_mc_private.rc01_allocate_existing_payout(p_shop,p_source,p_payout,p_created,p_completed,p_composition,p_items,p_evidence,actor,'owner_confirmed_live_wallet_escrow');
END $$;
--> statement-breakpoint
CREATE FUNCTION public.fin_rc01_auto_apply_v1(
 p_shop uuid,p_source uuid,p_payout text,p_created date,p_completed date,p_composition jsonb,p_items jsonb,p_evidence jsonb
) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT fin_mc_private.rc01_allocate_existing_payout(p_shop,p_source,p_payout,p_created,p_completed,p_composition,p_items,p_evidence,'00000000-0000-4000-8000-000000000128'::uuid,'server_verified_live_wallet_escrow')
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_rc01_auto_apply_v1(uuid,uuid,text,date,date,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_rc01_auto_apply_v1(uuid,uuid,text,date,date,jsonb,jsonb,jsonb) TO service_role;
--> statement-breakpoint
CREATE FUNCTION public.fin_rc01_auto_scope_v1(p_shop uuid,p_from date,p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ctx constant uuid:='10000000-0000-4000-8000-000000000001'; cfg fin_mc_private.rc01_auto_shop_config%ROWTYPE; account public.channel_accounts%ROWTYPE; credits jsonb; receipts jsonb; previous jsonb;
BEGIN
 IF p_from IS NULL OR p_to IS NULL OR p_from>p_to OR p_to-p_from>14 OR p_to>(now() AT TIME ZONE 'America/Sao_Paulo')::date OR p_from<(now() AT TIME ZONE 'America/Sao_Paulo')::date-14 THEN RAISE EXCEPTION 'rc01_auto_scope_invalid';END IF;
 SELECT * INTO cfg FROM fin_mc_private.rc01_auto_shop_config WHERE shop_id=p_shop;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','bank_mapping_required');END IF;
 IF NOT cfg.enabled THEN RETURN jsonb_build_object('status','disabled');END IF;
 SELECT * INTO account FROM public.channel_accounts WHERE id=p_shop AND is_active;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.digital_platforms p WHERE p.id=account.platform_id AND p.is_active AND p.group_type='marketplace' AND p.name ILIKE '%shopee%')
 OR NOT EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=cfg.bank_id AND a.context_id=ctx AND a.type='banco' AND a.is_active) THEN RETURN jsonb_build_object('status','bank_mapping_required');END IF;
 -- Even ineligible competing credits remain in the comparison set.
 SELECT coalesce(jsonb_agg(to_jsonb(z)),'[]') INTO credits FROM (SELECT m.id,m.movement_date AS date,m.account_id AS bank_id,m.value*100 AS cents,
  (m.account_id=cfg.bank_id AND m.movement_date>=cfg.enabled_from AND e.lifecycle_status='active' AND e.is_conciliated AND e.value=m.value AND e.value_paid=m.value AND m.import_source='extrato_arquivo' AND m.imported_at IS NOT NULL AND (nullif(m.import_external_id,'') IS NOT NULL OR m.import_hash IS NOT NULL)) AS eligible
 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id JOIN public.financial_accounts b ON b.id=m.account_id
 WHERE m.context_id=ctx AND e.context_id=ctx AND e.channel_account_id=p_shop AND e.order_id IS NULL AND e.type='receber' AND b.type='banco'
 AND m.movement_date BETWEEN p_from AND p_to AND m.value>0 ORDER BY m.id LIMIT 501) z;
 SELECT coalesce(jsonb_agg(to_jsonb(z)),'[]') INTO receipts FROM (SELECT e.id AS entry_id,e.value*100 AS forecast_cents,o.id,o.order_number,o.channel,o.channel_account_id,o.total_value
 FROM public.financial_entries e JOIN public.orders o ON o.id=e.order_id
 WHERE e.context_id=ctx AND e.channel_account_id=p_shop AND e.type='receber' AND e.lifecycle_status='active'
 AND e.import_source='fin_rc01_c_shopee_new_order' AND e.value>0 AND e.value_paid=0 AND NOT e.is_conciliated AND e.account_id IS NULL
 AND o.channel='shopee' AND o.channel_account_id=p_shop AND o.deleted_at IS NULL AND o.payment_status='pendente'
 ORDER BY e.id LIMIT 1001) z;
 SELECT coalesce(jsonb_agg(jsonb_build_object('payout',g.payout_ref,'source',g.source_movement_id)),'[]') INTO previous FROM fin_mc_private.rc01_payout_groups g WHERE g.shop_id=p_shop AND g.source_date BETWEEN p_from AND p_to;
 IF jsonb_array_length(credits)>500 OR jsonb_array_length(receipts)>1000 OR jsonb_array_length(previous)>500 THEN RETURN jsonb_build_object('status','scope_limit');END IF;
 RETURN jsonb_build_object('status','ready','shop_id',p_shop,'external_identifier',account.external_identifier,'bank_id',cfg.bank_id,'credits',credits,'receipts',receipts,'previous',previous);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_rc01_auto_scope_v1(uuid,date,date) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_rc01_auto_scope_v1(uuid,date,date) TO service_role;
--> statement-breakpoint
CREATE FUNCTION public.fin_rc01_auto_report_v1(p_shop uuid,p_status text,p_summary jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF p_status NOT IN ('ok','requires_review','unavailable','idle') OR jsonb_typeof(p_summary) IS DISTINCT FROM 'object' OR octet_length(p_summary::text)>4000 THEN RAISE EXCEPTION 'invalid_auto_summary';END IF;
 UPDATE fin_mc_private.rc01_auto_shop_config SET last_checked_at=now(),last_status=p_status,last_summary=p_summary WHERE shop_id=p_shop AND enabled;
 RETURN FOUND;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_rc01_auto_report_v1(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_rc01_auto_report_v1(uuid,text,jsonb) TO service_role;
--> statement-breakpoint
CREATE FUNCTION public.fin_rc01_auto_status_v1(p_shop_ids uuid[]) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001',false) THEN RAISE EXCEPTION 'business_scope_required' USING ERRCODE='42501';END IF;
 IF p_shop_ids IS NULL OR cardinality(p_shop_ids)>100 THEN RAISE EXCEPTION 'invalid_scope';END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('shopId',shop_id,'enabled',enabled,'lastCheckedAt',last_checked_at,'status',last_status,'summary',last_summary)),'[]') FROM fin_mc_private.rc01_auto_shop_config WHERE shop_id=ANY(p_shop_ids));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_rc01_auto_status_v1(uuid[]) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_rc01_auto_status_v1(uuid[]) TO authenticated;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fin_rc01_payout_readback_v1(p_shop_ids uuid[],p_from date,p_to date,p_order_ids uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ctx constant uuid:='10000000-0000-4000-8000-000000000001';result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access(ctx,false) THEN RAISE EXCEPTION 'business_scope_required' USING ERRCODE='42501';END IF;
 IF p_shop_ids IS NULL OR cardinality(p_shop_ids) NOT BETWEEN 1 AND 100 OR (p_order_ids IS NOT NULL AND cardinality(p_order_ids)>500)
 OR (p_order_ids IS NULL AND (p_from IS NULL OR p_to IS NULL OR p_from>p_to OR p_to-p_from>90)) THEN RAISE EXCEPTION 'invalid_readback_scope';END IF;
 WITH gr AS (
 SELECT g.*,b.name AS account_name,
 (b.id IS NOT NULL AND b.type='banco' AND s.id IS NOT NULL AND s.status='conciliado' AND s.channel_account_id=g.shop_id AND s.financial_account_id=g.bank_id AND s.settlement_date=g.source_date
 AND s.net_value=g.source_amount-g.residual
 AND (SELECT count(*) FROM public.marketplace_settlement_orders so WHERE so.settlement_id=g.settlement_id)=jsonb_array_length(g.items)
 AND (SELECT value_paid FROM public.financial_entries se WHERE se.id=g.source_entry_id AND se.context_id=ctx)=g.residual
 AND (CASE WHEN g.residual=0 THEN NOT EXISTS(SELECT 1 FROM public.financial_movements sm WHERE sm.id=g.source_movement_id)
 ELSE EXISTS(SELECT 1 FROM public.financial_movements sm WHERE sm.id=g.source_movement_id AND sm.context_id=ctx AND sm.entry_id=g.source_entry_id AND sm.account_id=g.bank_id AND sm.movement_date=g.source_date AND sm.value=g.residual) END)
 AND NOT EXISTS(SELECT 1 FROM jsonb_to_recordset(g.items) z(entry_id uuid,order_id uuid,movement_id uuid,net_cents numeric)
 WHERE NOT EXISTS(SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id AND e.context_id=m.context_id
 JOIN public.marketplace_settlement_orders so ON so.settlement_id=g.settlement_id AND so.order_id=e.order_id
 WHERE m.id=z.movement_id AND m.context_id=ctx AND m.account_id=g.bank_id AND m.movement_date=g.source_date AND m.value=z.net_cents/100
 AND m.import_source='fin_rc01_existing_payout_allocation' AND e.id=z.entry_id AND e.order_id=z.order_id AND e.channel_account_id=g.shop_id
 AND e.value=m.value AND e.value_paid=m.value AND e.is_conciliated AND e.lifecycle_status='active' AND so.net_value=m.value))) AS valid
 FROM fin_mc_private.rc01_payout_groups g
 LEFT JOIN public.financial_accounts b ON b.id=g.bank_id AND b.context_id=ctx
 LEFT JOIN public.marketplace_settlements s ON s.id=g.settlement_id
 WHERE g.context_id=ctx AND g.reversed_at IS NULL AND g.shop_id=ANY(p_shop_ids)
 AND (CASE WHEN p_order_ids IS NULL THEN g.source_date BETWEEN p_from AND p_to ELSE EXISTS(SELECT 1 FROM jsonb_to_recordset(g.items) z(order_id uuid) WHERE z.order_id=ANY(p_order_ids)) END)
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('groupId',g.id,'shopId',g.shop_id,'payout',g.payout_ref,'sourceMovementId',g.source_movement_id,'bankDate',g.source_date,'account',g.account_name,'creditCents',g.source_amount*100,'residualCents',g.residual*100,'allocatedCents',(g.source_amount-g.residual)*100,'method',CASE WHEN g.evidence->>'method'='server_verified_live_wallet_escrow' THEN 'automatic' ELSE 'owner' END,'state',CASE WHEN g.valid THEN 'documented' ELSE 'review' END,
 'orders',(SELECT coalesce(jsonb_agg(jsonb_build_object('orderId',z.order_id,'receiptId',z.entry_id,'orderSn',z.order_sn,'forecastCents',z.forecast_cents,'netCents',z.net_cents,'movementId',z.movement_id)),'[]') FROM jsonb_to_recordset(g.items) z(order_id uuid,entry_id uuid,order_sn text,forecast_cents numeric,net_cents numeric,movement_id uuid))
 )),'[]') INTO result FROM gr g;
 RETURN result;
END $$;
