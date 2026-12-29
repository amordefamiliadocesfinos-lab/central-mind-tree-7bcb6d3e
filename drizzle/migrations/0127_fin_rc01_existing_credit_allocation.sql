-- FIN-RC01-D: operator-confirmed allocation of an already-posted bank credit.
-- Migration: owner-confirmed pilot. No automatic execution or service-role grant.
-- Does not assert provider-declared payout membership. A live, reviewed
-- wallet composition and escrow observation are required for this first use.
CREATE TABLE fin_mc_private.rc01_payout_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 context_id uuid NOT NULL, shop_id uuid NOT NULL, payout_ref text NOT NULL,
 source_entry_id uuid NOT NULL, source_movement_id uuid NOT NULL, bank_id uuid NOT NULL,
 source_external_id text, source_hash text, source_date date NOT NULL,
 source_amount numeric NOT NULL CHECK(source_amount>0 AND source_amount=round(source_amount,2)),
 residual numeric NOT NULL CHECK(residual>=0 AND residual<=source_amount),
 settlement_id uuid NOT NULL, original_entry jsonb NOT NULL, original_movement jsonb NOT NULL,
 composition jsonb NOT NULL, items jsonb NOT NULL, evidence jsonb NOT NULL,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 reversed_at timestamptz, reversed_by uuid
);
--> statement-breakpoint
ALTER TABLE fin_mc_private.rc01_payout_groups ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON fin_mc_private.rc01_payout_groups FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE UNIQUE INDEX rc01_active_source_movement ON fin_mc_private.rc01_payout_groups(source_movement_id) WHERE reversed_at IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX rc01_active_source_entry ON fin_mc_private.rc01_payout_groups(source_entry_id) WHERE reversed_at IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX rc01_active_payout ON fin_mc_private.rc01_payout_groups(shop_id,payout_ref) WHERE reversed_at IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX rc01_active_external ON fin_mc_private.rc01_payout_groups(bank_id,source_external_id) WHERE reversed_at IS NULL AND source_external_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX rc01_active_hash ON fin_mc_private.rc01_payout_groups(bank_id,source_hash) WHERE reversed_at IS NULL AND source_hash IS NOT NULL;
--> statement-breakpoint
CREATE INDEX rc01_active_items ON fin_mc_private.rc01_payout_groups USING gin(items) WHERE reversed_at IS NULL;
--> statement-breakpoint

-- Existing Core mechanisms remain canonical. Only allocated movements and
-- their underlying financial identities are protected, not unrelated orders.
CREATE FUNCTION fin_mc_private.rc01_guard_payout_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE eid uuid; mid uuid; a uuid; ext text; h text; v numeric; d date; src text;
BEGIN
 IF TG_OP='INSERT' THEN eid:=NEW.entry_id;mid:=NEW.id;ELSE eid:=OLD.entry_id;mid:=OLD.id;END IF;
 IF EXISTS(SELECT 1 FROM fin_mc_private.rc01_payout_groups g WHERE g.reversed_at IS NULL AND
 (g.source_entry_id=eid OR g.source_movement_id=mid OR g.items @> jsonb_build_array(jsonb_build_object('entry_id',eid)) OR g.items @> jsonb_build_array(jsonb_build_object('movement_id',mid))))
 THEN RAISE EXCEPTION 'rc01_allocation_requires_group_reversal' USING ERRCODE='23514'; END IF;
 IF TG_OP<>'DELETE' THEN
  a:=NEW.account_id;ext:=nullif(NEW.import_external_id,'');h:=NEW.import_hash;v:=NEW.value;d:=NEW.movement_date;src:=NEW.import_source;
  IF EXISTS(SELECT 1 FROM fin_mc_private.rc01_payout_groups g WHERE g.reversed_at IS NULL AND
   (g.source_entry_id=NEW.entry_id OR g.items @> jsonb_build_array(jsonb_build_object('entry_id',NEW.entry_id)) OR
   (g.bank_id=a AND ((ext IS NOT NULL AND ext=g.source_external_id) OR (h IS NOT NULL AND h=g.source_hash) OR
    (src='extrato_arquivo' AND ext IS NULL AND g.source_date=d AND g.source_amount=v)))))
  THEN RAISE EXCEPTION 'rc01_bank_credit_already_allocated' USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER rc01_guard_payout_movement BEFORE INSERT OR UPDATE OR DELETE ON public.financial_movements
FOR EACH ROW EXECUTE FUNCTION fin_mc_private.rc01_guard_payout_movement();
--> statement-breakpoint

CREATE FUNCTION fin_mc_private.rc01_guard_payout_entry() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM fin_mc_private.rc01_payout_groups g WHERE g.reversed_at IS NULL AND
 (g.source_entry_id=OLD.id OR g.items @> jsonb_build_array(jsonb_build_object('entry_id',OLD.id)))) THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'rc01_entry_requires_group_reversal' USING ERRCODE='23514';END IF;
  IF ROW(NEW.id,NEW.context_id,NEW.account_id,NEW.type,NEW.order_id,NEW.channel_account_id,NEW.sales_channel,NEW.platform_id,NEW.category_id,NEW.value,NEW.value_paid,NEW.value_supplier_credit,NEW.value_historical_settlement,NEW.payment_date,NEW.due_date,NEW.original_due_date,NEW.is_conciliated,NEW.conciliated_at,NEW.lifecycle_status,NEW.import_hash,NEW.import_source,NEW.import_external_id)
   IS DISTINCT FROM ROW(OLD.id,OLD.context_id,OLD.account_id,OLD.type,OLD.order_id,OLD.channel_account_id,OLD.sales_channel,OLD.platform_id,OLD.category_id,OLD.value,OLD.value_paid,OLD.value_supplier_credit,OLD.value_historical_settlement,OLD.payment_date,OLD.due_date,OLD.original_due_date,OLD.is_conciliated,OLD.conciliated_at,OLD.lifecycle_status,OLD.import_hash,OLD.import_source,OLD.import_external_id)
  THEN RAISE EXCEPTION 'rc01_entry_requires_group_reversal' USING ERRCODE='23514';END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER rc01_guard_payout_entry BEFORE UPDATE OR DELETE ON public.financial_entries
FOR EACH ROW EXECUTE FUNCTION fin_mc_private.rc01_guard_payout_entry();
--> statement-breakpoint

CREATE FUNCTION fin_mc_private.rc01_guard_settlement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE sid uuid;
BEGIN
 IF TG_TABLE_NAME='marketplace_settlements' THEN sid:=OLD.id;ELSE
  IF TG_OP='INSERT' THEN sid:=NEW.settlement_id;ELSE sid:=OLD.settlement_id;END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM fin_mc_private.rc01_payout_groups WHERE settlement_id=sid AND reversed_at IS NULL)

 THEN RAISE EXCEPTION 'rc01_settlement_requires_group_reversal' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='marketplace_settlement_orders' AND TG_OP='UPDATE' THEN IF EXISTS(SELECT 1 FROM fin_mc_private.rc01_payout_groups WHERE settlement_id=NEW.settlement_id AND reversed_at IS NULL) THEN RAISE EXCEPTION 'rc01_settlement_requires_group_reversal';END IF;END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER rc01_guard_settlement BEFORE UPDATE OR DELETE ON public.marketplace_settlements
FOR EACH ROW EXECUTE FUNCTION fin_mc_private.rc01_guard_settlement();
--> statement-breakpoint
CREATE TRIGGER rc01_guard_settlement_order BEFORE INSERT OR UPDATE OR DELETE ON public.marketplace_settlement_orders
FOR EACH ROW EXECUTE FUNCTION fin_mc_private.rc01_guard_settlement();
--> statement-breakpoint

CREATE FUNCTION public.fin_rc01_confirm_existing_payout_candidate(
 p_shop uuid,p_source uuid,p_payout text,p_created date,p_completed date,
 p_composition jsonb,p_items jsonb,p_evidence jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ctx constant uuid:='10000000-0000-4000-8000-000000000001';
 actor uuid:=auth.uid(); g fin_mc_private.rc01_payout_groups%ROWTYPE;
 m public.financial_movements%ROWTYPE; src public.financial_entries%ROWTYPE;
 bank public.financial_accounts%ROWTYPE; shop public.channel_accounts%ROWTYPE;
 e public.financial_entries%ROWTYPE; o public.orders%ROWTYPE;
 row_item record; parts jsonb:='[]'; normalized jsonb; comp jsonb; sid uuid; gid uuid; mid uuid;
 n int; total numeric; allocated numeric; residual numeric; prev_balance numeric;
BEGIN
 IF actor IS NULL OR fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'finance_owner_required' USING ERRCODE='42501';END IF;
 IF p_shop IS NULL OR p_source IS NULL OR p_payout IS NULL OR p_payout !~ '^[0-9]{8,40}$' OR p_created IS NULL OR p_completed IS NULL OR p_created>p_completed
 OR jsonb_typeof(p_composition) IS DISTINCT FROM 'array' OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
 OR jsonb_typeof(p_evidence) IS DISTINCT FROM 'object' OR p_evidence->>'method' IS DISTINCT FROM 'owner_confirmed_live_wallet_escrow'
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
  VALUES(row_item.movement_id,ctx,row_item.entry_id,bank.id,row_item.net_cents/100,m.movement_date,'Rateio de crédito existente, saque '||p_payout,actor::text,'fin_rc01_existing_payout_allocation');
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
REVOKE ALL ON FUNCTION public.fin_rc01_confirm_existing_payout_candidate(uuid,uuid,text,date,date,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint

-- Correction is group reversal, not another manual payment. Restore exactly
-- the original financial source and receipt values, preserving nonfinancial status.
CREATE FUNCTION public.fin_rc01_reverse_existing_payout_candidate(p_group uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid();g fin_mc_private.rc01_payout_groups%ROWTYPE;
 bank public.financial_accounts%ROWTYPE;orig public.financial_entries%ROWTYPE;orig_m public.financial_movements%ROWTYPE;e public.financial_entries%ROWTYPE;part record; prev_balance numeric;
BEGIN
 IF actor IS NULL OR fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'finance_owner_required' USING ERRCODE='42501';END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.marketplace_settlements,public.marketplace_settlement_orders,public.financial_order_links IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO g FROM fin_mc_private.rc01_payout_groups WHERE id=p_group FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'rc01_group_not_found';END IF;
 IF g.reversed_at IS NOT NULL THEN RETURN jsonb_build_object('group_id',g.id,'replayed',true);END IF;
 SELECT * INTO bank FROM public.financial_accounts WHERE id=g.bank_id AND context_id=g.context_id FOR UPDATE;
 IF NOT FOUND OR g.source_date<coalesce(bank.balance_opening_date,g.source_date) THEN RAISE EXCEPTION 'rc01_bank_requires_review';END IF;
 prev_balance:=bank.current_balance;
 IF (SELECT value_paid FROM public.financial_entries WHERE id=g.source_entry_id AND context_id=g.context_id) IS DISTINCT FROM g.residual
 OR (g.residual>0 AND NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE id=g.source_movement_id AND entry_id=g.source_entry_id AND account_id=g.bank_id AND movement_date=g.source_date AND value=g.residual))
 THEN RAISE EXCEPTION 'rc01_source_changed';END IF;
 FOR part IN SELECT * FROM jsonb_to_recordset(g.items) z(entry_id uuid,order_id uuid,movement_id uuid,net_cents numeric,original_receipt jsonb,original_payment_status text) LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=part.entry_id AND context_id=g.context_id AND value=part.net_cents/100 AND value_paid=value AND is_conciliated)
  OR NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE id=part.movement_id AND entry_id=part.entry_id AND value=part.net_cents/100 AND account_id=g.bank_id AND movement_date=g.source_date)
  OR NOT EXISTS(SELECT 1 FROM public.orders WHERE id=part.order_id AND payment_status='pago')
  THEN RAISE EXCEPTION 'rc01_allocated_receipt_changed';END IF;
 END LOOP;
 -- The audit remains; lift group guard only inside this locked transaction.
 UPDATE fin_mc_private.rc01_payout_groups SET reversed_at=now(),reversed_by=actor WHERE id=g.id;
 FOR part IN SELECT * FROM jsonb_to_recordset(g.items) z(entry_id uuid,order_id uuid,movement_id uuid,net_cents numeric,original_receipt jsonb,original_payment_status text) LOOP
  SELECT * INTO e FROM jsonb_populate_record(NULL::public.financial_entries,part.original_receipt);
  DELETE FROM public.financial_movements WHERE id=part.movement_id AND context_id=g.context_id;
  UPDATE public.financial_entries SET value=e.value,account_id=e.account_id,category_id=e.category_id,payment_date=e.payment_date,is_conciliated=e.is_conciliated,conciliated_at=e.conciliated_at WHERE id=part.entry_id AND context_id=g.context_id;
  UPDATE public.orders SET payment_status=part.original_payment_status,updated_at=now() WHERE id=part.order_id;
 END LOOP;
 SELECT * INTO orig FROM jsonb_populate_record(NULL::public.financial_entries,g.original_entry);
 SELECT * INTO orig_m FROM jsonb_populate_record(NULL::public.financial_movements,g.original_movement);
 DELETE FROM public.financial_movements WHERE id=g.source_movement_id AND context_id=g.context_id;
 UPDATE public.financial_entries SET value=orig.value,lifecycle_status=orig.lifecycle_status,cancelled_at=orig.cancelled_at,cancelled_reason=orig.cancelled_reason,payment_date=orig.payment_date,is_conciliated=orig.is_conciliated,conciliated_at=orig.conciliated_at WHERE id=g.source_entry_id AND context_id=g.context_id;
 INSERT INTO public.financial_movements SELECT orig_m.*;
 DELETE FROM public.marketplace_settlement_orders WHERE settlement_id=g.settlement_id;
 DELETE FROM public.marketplace_settlements WHERE id=g.settlement_id;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=g.bank_id AND context_id=g.context_id) IS DISTINCT FROM prev_balance
 OR (SELECT value_paid FROM public.financial_entries WHERE id=g.source_entry_id AND context_id=g.context_id) IS DISTINCT FROM g.source_amount
 THEN RAISE EXCEPTION 'rc01_reverse_cash_invariant_failed';END IF;
 RETURN jsonb_build_object('group_id',g.id,'restored_credit',g.source_amount,'unchanged_bank_balance',prev_balance,'replayed',false);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_rc01_reverse_existing_payout_candidate(uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint

-- Sanitary readback: no raw statement metadata or previous private snapshots are exposed.
CREATE FUNCTION public.fin_rc01_payout_readback_v1(p_shop_ids uuid[],p_from date,p_to date,p_order_ids uuid[] DEFAULT NULL)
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
 SELECT coalesce(jsonb_agg(jsonb_build_object('groupId',g.id,'shopId',g.shop_id,'payout',g.payout_ref,'sourceMovementId',g.source_movement_id,'bankDate',g.source_date,'account',g.account_name,'creditCents',g.source_amount*100,'residualCents',g.residual*100,'allocatedCents',(g.source_amount-g.residual)*100,'state',CASE WHEN g.valid THEN 'documented' ELSE 'review' END,
 'orders',(SELECT coalesce(jsonb_agg(jsonb_build_object('orderId',z.order_id,'receiptId',z.entry_id,'orderSn',z.order_sn,'forecastCents',z.forecast_cents,'netCents',z.net_cents,'movementId',z.movement_id)),'[]') FROM jsonb_to_recordset(g.items) z(order_id uuid,entry_id uuid,order_sn text,forecast_cents numeric,net_cents numeric,movement_id uuid))
 )),'[]') INTO result FROM gr g;
 RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_rc01_payout_readback_v1(uuid[],date,date,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Owner-confirmed execution is intentionally separate from automatic provider
-- verification. No background job, no automatic write on page load.
GRANT EXECUTE ON FUNCTION public.fin_rc01_confirm_existing_payout_candidate(uuid,uuid,text,date,date,jsonb,jsonb,jsonb) TO authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_rc01_reverse_existing_payout_candidate(uuid) TO authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_rc01_payout_readback_v1(uuid[],date,date,uuid[]) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION public.fin_rc01_owner_can_confirm_v1() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT auth.uid() IS NOT NULL AND fin_e3_card_private.owner_capability_id() IS NOT NULL
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_rc01_owner_can_confirm_v1() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_rc01_owner_can_confirm_v1() TO authenticated;
--> statement-breakpoint

CREATE FUNCTION fin_mc_private.rc01_guard_order_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE eid uuid; oid uuid;
BEGIN
 IF TG_OP='INSERT' THEN eid:=NEW.financial_entry_id;oid:=NEW.order_id;ELSE eid:=OLD.financial_entry_id;oid:=OLD.order_id;END IF;
 IF EXISTS(SELECT 1 FROM fin_mc_private.rc01_payout_groups g WHERE g.reversed_at IS NULL AND
 (g.source_entry_id=eid OR g.items @> jsonb_build_array(jsonb_build_object('entry_id',eid)) OR g.items @> jsonb_build_array(jsonb_build_object('order_id',oid))))
 THEN RAISE EXCEPTION 'rc01_order_link_requires_group_reversal' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
  IF EXISTS(SELECT 1 FROM fin_mc_private.rc01_payout_groups g WHERE g.reversed_at IS NULL AND
  (g.source_entry_id=NEW.financial_entry_id OR g.items @> jsonb_build_array(jsonb_build_object('entry_id',NEW.financial_entry_id)) OR g.items @> jsonb_build_array(jsonb_build_object('order_id',NEW.order_id))))
  THEN RAISE EXCEPTION 'rc01_order_link_requires_group_reversal' USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER rc01_guard_order_link BEFORE INSERT OR UPDATE OR DELETE ON public.financial_order_links
FOR EACH ROW EXECUTE FUNCTION fin_mc_private.rc01_guard_order_link();
