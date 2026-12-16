-- FIN-MC E02.5.3.2 tracked migration 0088. Deployment requires predecessor 0087 and approved gates.
-- Reuse the standard context authority, canonical receipts and existing ledger triggers.
-- Public wrappers use versioned contracts; private implementation names are preserved.
-- Apply transactionally through the official Drizzle deployment procedure.
CREATE TABLE fin_mc_private.card_payment_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), context_id uuid NOT NULL, bank_id uuid NOT NULL, card_id uuid NOT NULL,
 external_id text NOT NULL, canonical_hash text NOT NULL UNIQUE, file_digest text NOT NULL, file_name text NOT NULL, file_type text NOT NULL,
 movement_date date NOT NULL, amount numeric NOT NULL CHECK(amount>0), actor_id uuid NOT NULL REFERENCES auth.users(id),
 allocation jsonb NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(context_id,bank_id,external_id),UNIQUE(context_id,id),
 FOREIGN KEY(context_id,bank_id) REFERENCES public.financial_accounts(context_id,id),
 FOREIGN KEY(context_id,card_id) REFERENCES public.financial_accounts(context_id,id)
);
--> statement-breakpoint
CREATE TABLE fin_mc_private.card_payment_parts (
 group_id uuid NOT NULL,
 context_id uuid NOT NULL, entry_id uuid NOT NULL, movement_id uuid NOT NULL UNIQUE, amount numeric NOT NULL CHECK(amount>0),
 PRIMARY KEY(group_id,entry_id),
 FOREIGN KEY(context_id,group_id) REFERENCES fin_mc_private.card_payment_groups(context_id,id),
 FOREIGN KEY(context_id,entry_id) REFERENCES public.financial_entries(context_id,id),
 FOREIGN KEY(context_id,movement_id) REFERENCES public.financial_movements(context_id,id)
);
--> statement-breakpoint
CREATE TABLE fin_mc_private.own_transfer_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), context_id uuid NOT NULL, from_id uuid NOT NULL,to_id uuid NOT NULL,
 debit_external text NOT NULL,credit_external text NOT NULL,amount numeric NOT NULL CHECK(amount>0), movement_date date NOT NULL,
 debit_entry uuid NOT NULL UNIQUE,credit_entry uuid NOT NULL UNIQUE,actor_id uuid NOT NULL REFERENCES auth.users(id),
 UNIQUE(context_id,from_id,debit_external),UNIQUE(context_id,to_id,credit_external),CHECK(from_id<>to_id),
 FOREIGN KEY(context_id,from_id) REFERENCES public.financial_accounts(context_id,id),
 FOREIGN KEY(context_id,to_id) REFERENCES public.financial_accounts(context_id,id),
 FOREIGN KEY(context_id,debit_entry) REFERENCES public.financial_entries(context_id,id),
 FOREIGN KEY(context_id,credit_entry) REFERENCES public.financial_entries(context_id,id)
);
--> statement-breakpoint
CREATE TABLE fin_mc_private.composite_reversals (
 kind text NOT NULL CHECK(kind IN ('card','transfer')), group_id uuid NOT NULL, context_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 actor_id uuid NOT NULL REFERENCES auth.users(id), reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 original_snapshot jsonb NOT NULL, reversed_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, PRIMARY KEY(kind,group_id)
);
--> statement-breakpoint
ALTER TABLE fin_mc_private.composite_reversals ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON fin_mc_private.composite_reversals FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
ALTER TABLE fin_mc_private.card_payment_groups ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE fin_mc_private.card_payment_parts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE fin_mc_private.own_transfer_groups ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON fin_mc_private.card_payment_groups,fin_mc_private.card_payment_parts,fin_mc_private.own_transfer_groups FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

-- A single bank fact may cover several card purchases. Keep its identity in the
-- composite evidence group, not a fabricated one-to-one movement hash.
CREATE FUNCTION fin_mc_private.reject_composite_receipt() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM fin_mc_private.card_payment_groups g WHERE g.context_id=NEW.context_id AND g.bank_id=NEW.account_id AND (g.external_id=NEW.external_id OR g.canonical_hash=NEW.canonical_hash))
 OR EXISTS(SELECT 1 FROM fin_mc_private.own_transfer_groups g JOIN fin_mc_private.composite_reversals z ON z.kind='transfer' AND z.group_id=g.id AND z.context_id=g.context_id WHERE g.context_id=NEW.context_id AND ((g.from_id=NEW.account_id AND g.debit_external=NEW.external_id) OR (g.to_id=NEW.account_id AND g.credit_external=NEW.external_id)))
 OR EXISTS(SELECT 1 FROM fin_mc_private.card_payment_parts p WHERE p.movement_id=NEW.movement_id)
 OR EXISTS(SELECT 1 FROM fin_mc_private.card_payment_groups g JOIN public.financial_movements m ON m.id=NEW.movement_id AND m.context_id=NEW.context_id JOIN public.financial_entries e ON e.id=m.entry_id AND e.context_id=m.context_id WHERE g.context_id=NEW.context_id AND g.bank_id=NEW.account_id AND e.type='pagar' AND g.amount=m.value AND g.movement_date BETWEEN m.movement_date-7 AND m.movement_date+7)
 THEN RAISE EXCEPTION 'Fato já vinculado a quitação composta' USING ERRCODE='23505'; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.reject_composite_receipt() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE TRIGGER fin_mc_no_duplicate_composite_receipt BEFORE INSERT OR UPDATE ON fin_mc_private.import_fact_receipts FOR EACH ROW EXECUTE FUNCTION fin_mc_private.reject_composite_receipt();
--> statement-breakpoint

CREATE FUNCTION fin_mc_private.settle_card_invoice_candidate(p_context uuid,p_bank uuid,p_card uuid,p_file_name text,p_file_type text,p_digest text,p_external text,p_description text,p_amount numeric,p_date date,p_allocations jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE b public.financial_accounts%ROWTYPE; c public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 old fin_mc_private.card_payment_groups%ROWTYPE; r record; normalized jsonb; h text; gid uuid; mid uuid; total numeric; n integer;
BEGIN
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 PERFORM fin_mc_private.import_scope(p_context,p_bank,'bank',NULL);
 PERFORM fin_mc_private.import_scope(p_context,p_card,'card',NULL);
 IF NOT EXISTS(SELECT 1 FROM public.financial_contexts WHERE id=p_context AND model='personal' AND policy='standard' AND active) THEN RAISE EXCEPTION 'Contexto pessoal necessário' USING ERRCODE='42501'; END IF;
 IF p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR p_file_type IS NULL OR p_file_type NOT IN('csv','ofx')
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
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.settle_card_invoice_candidate(uuid,uuid,uuid,text,text,text,text,text,numeric,date,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

-- Pair both statement facts in one transaction. Existing writer validates both
-- scopes, receipts, duplicate rules, opening dates and trigger readback.
-- These paid technical entries must be excluded from economic reports by their
-- group membership before any public transfer writer is enabled.
CREATE FUNCTION fin_mc_private.own_transfer_candidate(p_context uuid,p_from uuid,p_to uuid,p_out_name text,p_out_type text,p_out_digest text,p_in_name text,p_in_type text,p_in_digest text,p_out jsonb,p_in jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a jsonb; b jsonb; old fin_mc_private.own_transfer_groups%ROWTYPE; debit uuid; credit uuid; gid uuid; amount numeric; d date;
BEGIN
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 PERFORM fin_mc_private.import_scope(p_context,p_from,'bank',NULL);
 PERFORM fin_mc_private.import_scope(p_context,p_to,'bank',NULL);
 IF NOT EXISTS(SELECT 1 FROM public.financial_contexts WHERE id=p_context AND model='personal' AND policy='standard' AND active) THEN RAISE EXCEPTION 'Contexto pessoal necessário' USING ERRCODE='42501'; END IF;
 IF p_from=p_to OR p_out IS NULL OR p_in IS NULL OR jsonb_typeof(p_out)<>'object' OR jsonb_typeof(p_in)<>'object'
 OR p_out->>'type' IS DISTINCT FROM 'pagar' OR p_in->>'type' IS DISTINCT FROM 'receber'
 OR p_out->>'value' IS NULL OR p_in->>'value' IS NULL OR (p_out->>'value')::numeric IS DISTINCT FROM (p_in->>'value')::numeric
 OR p_out->>'movement_date' IS NULL OR p_out->>'movement_date' IS DISTINCT FROM p_in->>'movement_date'
 OR p_out->>'category_id' IS NOT NULL OR p_in->>'category_id' IS NOT NULL
 THEN RAISE EXCEPTION 'Par de transferência inválido' USING ERRCODE='22023'; END IF;
 amount:=(p_out->>'value')::numeric;d:=(p_out->>'movement_date')::date;
 SELECT * INTO old FROM fin_mc_private.own_transfer_groups WHERE context_id=p_context AND from_id=p_from AND debit_external=p_out->>'external_id';
 IF old.id IS NOT NULL AND EXISTS(SELECT 1 FROM fin_mc_private.composite_reversals z WHERE z.kind='transfer' AND z.group_id=old.id AND z.context_id=p_context) THEN RAISE EXCEPTION 'Transferência revertida; identidade reservada para revisão' USING ERRCODE='23505'; END IF;
 IF old.id IS NOT NULL AND (old.to_id<>p_to OR old.credit_external IS DISTINCT FROM p_in->>'external_id' OR old.amount<>amount OR old.movement_date<>d) THEN RAISE EXCEPTION 'Par anterior divergente' USING ERRCODE='23505'; END IF;
 a:=fin_mc_private.import_new_facts(p_context,p_from,'bank',p_out_name,p_out_type,p_out_digest,jsonb_build_array(p_out),NULL);
 b:=fin_mc_private.import_new_facts(p_context,p_to,'bank',p_in_name,p_in_type,p_in_digest,jsonb_build_array(p_in),NULL);
 debit:=(a#>>'{rows,0,entry_id}')::uuid;credit:=(b#>>'{rows,0,entry_id}')::uuid;
 IF old.id IS NOT NULL THEN
  IF (a->>'new_count')::int<>0 OR (b->>'new_count')::int<>0 OR old.debit_entry<>debit OR old.credit_entry<>credit THEN RAISE EXCEPTION 'Contraprova do par anterior divergente' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('group_id',old.id,'replayed',true,'from_balance',a->'balance_after','to_balance',b->'balance_after');
 END IF;
 IF (a->>'new_count')::int<>1 OR (b->>'new_count')::int<>1 THEN RAISE EXCEPTION 'Uma das pernas já registrada; revisão necessária' USING ERRCODE='23505'; END IF;
 IF (a->>'balance_after')::numeric-(a->>'balance_before')::numeric<>-amount OR (b->>'balance_after')::numeric-(b->>'balance_before')::numeric<>amount THEN RAISE EXCEPTION 'Contraprova de transferência divergente'; END IF;
 INSERT INTO fin_mc_private.own_transfer_groups(context_id,from_id,to_id,debit_external,credit_external,amount,movement_date,debit_entry,credit_entry,actor_id)
 VALUES(p_context,p_from,p_to,p_out->>'external_id',p_in->>'external_id',amount,d,debit,credit,auth.uid()) RETURNING id INTO gid;
 UPDATE public.financial_entries SET notes='FIN-MC:own-transfer:'||gid::text WHERE context_id=p_context AND id IN(debit,credit);
 RETURN jsonb_build_object('group_id',gid,'replayed',false,'from_balance',a->'balance_after','to_balance',b->'balance_after');
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.own_transfer_candidate(uuid,uuid,uuid,text,text,text,text,text,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

-- Do not allow individual deletion, relinking or re-evidencing of grouped
-- movements. Corrections must use the explicit group reversal contract below.
CREATE FUNCTION fin_mc_private.guard_composite_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ctx uuid; eid uuid; mid uuid;
BEGIN
 IF TG_OP='INSERT' THEN ctx:=NEW.context_id; eid:=NEW.entry_id; mid:=NEW.id;
 ELSE ctx:=OLD.context_id; eid:=OLD.entry_id; mid:=OLD.id; END IF;
 IF EXISTS(SELECT 1 FROM fin_mc_private.own_transfer_groups g WHERE g.context_id=ctx AND eid IN(g.debit_entry,g.credit_entry) AND NOT EXISTS(SELECT 1 FROM fin_mc_private.composite_reversals z WHERE z.kind='transfer' AND z.group_id=g.id AND z.context_id=g.context_id AND z.completed_at IS NULL))
 OR EXISTS(SELECT 1 FROM fin_mc_private.card_payment_parts p WHERE p.context_id=ctx AND p.movement_id=mid)
 OR (TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM fin_mc_private.own_transfer_groups g WHERE g.context_id=NEW.context_id AND NEW.entry_id IN(g.debit_entry,g.credit_entry) AND NOT EXISTS(SELECT 1 FROM fin_mc_private.composite_reversals z WHERE z.kind='transfer' AND z.group_id=g.id AND z.context_id=g.context_id AND z.completed_at IS NULL)))
 THEN RAISE EXCEPTION 'Movimento composto: correção exige reversão do grupo' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.guard_composite_movement() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE TRIGGER fin_mc_guard_composite_movement BEFORE INSERT OR UPDATE OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION fin_mc_private.guard_composite_movement();
--> statement-breakpoint

CREATE FUNCTION fin_mc_private.guard_composite_entry() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE paired boolean; allocated boolean;
BEGIN
 SELECT EXISTS(SELECT 1 FROM fin_mc_private.own_transfer_groups g WHERE g.context_id=OLD.context_id AND OLD.id IN(g.debit_entry,g.credit_entry) AND NOT EXISTS(SELECT 1 FROM fin_mc_private.composite_reversals z WHERE z.kind='transfer' AND z.group_id=g.id AND z.context_id=g.context_id AND z.completed_at IS NULL)) INTO paired;
 SELECT EXISTS(SELECT 1 FROM fin_mc_private.card_payment_parts p WHERE p.context_id=OLD.context_id AND p.entry_id=OLD.id) INTO allocated;
 IF NOT paired AND NOT allocated THEN IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END IF;
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Lançamento composto: reversão do grupo necessária' USING ERRCODE='23514'; END IF;
 IF ROW(NEW.id,NEW.context_id,NEW.account_id,NEW.type,NEW.value,NEW.lifecycle_status,NEW.import_hash,NEW.import_source,NEW.import_external_id,NEW.import_transaction_date,NEW.category_id,NEW.due_date,NEW.competence_date,NEW.value_supplier_credit,NEW.value_historical_settlement)
 IS DISTINCT FROM ROW(OLD.id,OLD.context_id,OLD.account_id,OLD.type,OLD.value,OLD.lifecycle_status,OLD.import_hash,OLD.import_source,OLD.import_external_id,OLD.import_transaction_date,OLD.category_id,OLD.due_date,OLD.competence_date,OLD.value_supplier_credit,OLD.value_historical_settlement)
 OR (paired AND NEW.value_paid IS DISTINCT FROM OLD.value_paid)
 OR (allocated AND NEW.value_paid IS DISTINCT FROM OLD.value_paid AND NEW.value_paid IS DISTINCT FROM (SELECT coalesce(sum(m.value),0) FROM public.financial_movements m WHERE m.context_id=OLD.context_id AND m.entry_id=OLD.id))
 THEN RAISE EXCEPTION 'Lançamento composto: alteração incompatível' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.guard_composite_entry() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE TRIGGER fin_mc_guard_composite_entry BEFORE UPDATE OR DELETE ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION fin_mc_private.guard_composite_entry();
--> statement-breakpoint

-- The economic reader excludes the two technical legs by immutable group
-- membership, never by a user-editable description or category. Existing
-- cash balances still reflect the movements, and card purchases count once.
CREATE FUNCTION public.fin_mc_personal_economic_totals_v1(p_context uuid,p_from date,p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE income numeric; expense numeric; n bigint;
BEGIN
 IF auth.uid() IS NULL OR nullif(auth.jwt()->>'client_id','') IS NOT NULL OR NOT public.fin_mc_can_access(p_context,false)
 OR NOT EXISTS(SELECT 1 FROM public.financial_contexts c WHERE c.id=p_context AND c.active AND c.model='personal' AND c.policy='standard')
 THEN RAISE EXCEPTION 'Contexto econômico não autorizado' USING ERRCODE='42501'; END IF;
 IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_to<p_from OR p_to-p_from>366
 THEN RAISE EXCEPTION 'Período inválido' USING ERRCODE='22023'; END IF;
 SELECT coalesce(sum(e.value) FILTER(WHERE e.type='receber'),0),coalesce(sum(e.value) FILTER(WHERE e.type='pagar'),0),count(*)
 INTO income,expense,n FROM public.financial_entries e
 WHERE e.context_id=p_context AND e.lifecycle_status='active' AND coalesce(e.competence_date,e.import_transaction_date,e.due_date) BETWEEN p_from AND p_to
 AND NOT EXISTS(SELECT 1 FROM fin_mc_private.own_transfer_groups g WHERE g.context_id=e.context_id AND e.id IN(g.debit_entry,g.credit_entry));
 RETURN jsonb_build_object('contract','fin-mc-economic-competence-v1','context_id',p_context,'from',p_from,'to',p_to,'income',income::text,'expense',expense::text,'count',n);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_personal_economic_totals_v1(uuid,date,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_personal_economic_totals_v1(uuid,date,date) TO authenticated;
--> statement-breakpoint

-- Candidate wrappers only. Existing import_scope revalidates both account
-- authorities and rejects OAuth/G3 before any ledger mutation.
CREATE FUNCTION public.fin_mc_settle_card_invoice_v1(p_context uuid,p_bank uuid,p_card uuid,p_file_name text,p_file_type text,p_digest text,p_external text,p_description text,p_amount numeric,p_date date,p_allocations jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT fin_mc_private.settle_card_invoice_candidate(p_context,p_bank,p_card,p_file_name,p_file_type,p_digest,p_external,p_description,p_amount,p_date,p_allocations)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_settle_card_invoice_v1(uuid,uuid,uuid,text,text,text,text,text,numeric,date,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_settle_card_invoice_v1(uuid,uuid,uuid,text,text,text,text,text,numeric,date,jsonb) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_own_transfer_v1(p_context uuid,p_from uuid,p_to uuid,p_out_name text,p_out_type text,p_out_digest text,p_in_name text,p_in_type text,p_in_digest text,p_out jsonb,p_in jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT fin_mc_private.own_transfer_candidate(p_context,p_from,p_to,p_out_name,p_out_type,p_out_digest,p_in_name,p_in_type,p_in_digest,p_out,p_in)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_own_transfer_v1(uuid,uuid,uuid,text,text,text,text,text,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_own_transfer_v1(uuid,uuid,uuid,text,text,text,text,text,text,jsonb,jsonb) TO authenticated;
--> statement-breakpoint

-- Correction of bookkeeping only: no external bank transaction is initiated.
-- Keep an immutable tombstone and original evidence; reject reuse of its identity.
CREATE FUNCTION fin_mc_private.reverse_composite_candidate(p_context uuid,p_kind text,p_group uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE g fin_mc_private.card_payment_groups%ROWTYPE; t fin_mc_private.own_transfer_groups%ROWTYPE;
 a public.financial_accounts%ROWTYPE; b public.financial_accounts%ROWTYPE; r record;
 snapshot jsonb; n integer; total numeric; ids uuid[]; affected integer;
BEGIN
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF p_kind IS NULL OR p_kind NOT IN ('card','transfer') OR p_group IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Reversão inválida' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_contexts WHERE id=p_context AND model='personal' AND policy='standard' AND active) THEN RAISE EXCEPTION 'Contexto pessoal necessário' USING ERRCODE='42501'; END IF;
 IF p_kind='card' THEN
  SELECT * INTO g FROM fin_mc_private.card_payment_groups WHERE id=p_group AND context_id=p_context FOR UPDATE;
  IF g.id IS NULL THEN RAISE EXCEPTION 'Grupo indisponível' USING ERRCODE='42501'; END IF;
  PERFORM fin_mc_private.import_scope(p_context,g.bank_id,'bank',NULL);
  PERFORM fin_mc_private.import_scope(p_context,g.card_id,'card',NULL);
  IF EXISTS(SELECT 1 FROM fin_mc_private.composite_reversals WHERE kind=p_kind AND group_id=p_group AND context_id=p_context) THEN RETURN jsonb_build_object('group_id',p_group,'replayed',true,'reversed',true); END IF;
  SELECT * INTO a FROM public.financial_accounts WHERE id=g.bank_id AND context_id=p_context FOR UPDATE;
  SELECT * INTO b FROM public.financial_accounts WHERE id=g.card_id AND context_id=p_context FOR UPDATE;
  IF a.balance_opening_date IS NULL OR g.movement_date<a.balance_opening_date THEN RAISE EXCEPTION 'Reversão anterior à abertura' USING ERRCODE='22023'; END IF;
  SELECT count(*),coalesce(sum(p.amount),0),array_agg(p.movement_id),jsonb_agg(jsonb_build_object('part',to_jsonb(p),'movement',to_jsonb(m),'entry',to_jsonb(e)) ORDER BY p.entry_id)
  INTO n,total,ids,snapshot FROM fin_mc_private.card_payment_parts p JOIN public.financial_movements m ON m.id=p.movement_id AND m.context_id=p.context_id JOIN public.financial_entries e ON e.id=p.entry_id AND e.context_id=p.context_id
  WHERE p.group_id=g.id AND p.context_id=p_context AND m.entry_id=p.entry_id AND m.account_id=g.bank_id AND m.value=p.amount AND m.movement_date=g.movement_date
  AND e.account_id=g.card_id AND e.type='pagar' AND e.lifecycle_status='active' AND e.import_source='extrato_cartao'
  AND e.value_paid=p.amount AND e.value_supplier_credit=0 AND e.value_historical_settlement=0
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1;
  IF n<>jsonb_array_length(g.allocation) OR total<>g.amount OR n=0 THEN RAISE EXCEPTION 'Grupo alterado ou com outras baixas; revisão necessária' USING ERRCODE='23514'; END IF;
  INSERT INTO fin_mc_private.composite_reversals(kind,group_id,context_id,actor_id,reason,original_snapshot) VALUES(p_kind,p_group,p_context,auth.uid(),btrim(p_reason),jsonb_build_object('group',to_jsonb(g),'parts',snapshot));
  DELETE FROM fin_mc_private.card_payment_parts WHERE group_id=g.id AND context_id=p_context;
  DELETE FROM public.financial_movements WHERE context_id=p_context AND id=ANY(ids);
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>n THEN RAISE EXCEPTION 'Quantidade de movimentos divergente'; END IF;
  FOR r IN SELECT * FROM jsonb_to_recordset(g.allocation) x(entry_id uuid,amount numeric) LOOP
   IF (SELECT value_paid FROM public.financial_entries WHERE context_id=p_context AND id=r.entry_id) IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'Contraprova da reabertura divergente'; END IF;
   UPDATE public.financial_entries SET payment_date=NULL,is_conciliated=false WHERE context_id=p_context AND id=r.entry_id;
  END LOOP;
  IF (SELECT current_balance FROM public.financial_accounts WHERE context_id=p_context AND id=g.bank_id) IS DISTINCT FROM a.current_balance+g.amount OR (SELECT current_balance FROM public.financial_accounts WHERE context_id=p_context AND id=g.card_id) IS DISTINCT FROM b.current_balance THEN RAISE EXCEPTION 'Contraprova da reversão divergente'; END IF;
  UPDATE fin_mc_private.composite_reversals SET completed_at=now() WHERE kind=p_kind AND group_id=p_group AND context_id=p_context;
  RETURN jsonb_build_object('group_id',p_group,'replayed',false,'reversed',true,'bank_balance',a.current_balance+g.amount);
 ELSE
  SELECT * INTO t FROM fin_mc_private.own_transfer_groups WHERE id=p_group AND context_id=p_context FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Grupo indisponível' USING ERRCODE='42501'; END IF;
  PERFORM fin_mc_private.import_scope(p_context,t.from_id,'bank',NULL);
  PERFORM fin_mc_private.import_scope(p_context,t.to_id,'bank',NULL);
  IF EXISTS(SELECT 1 FROM fin_mc_private.composite_reversals WHERE kind=p_kind AND group_id=p_group AND context_id=p_context) THEN RETURN jsonb_build_object('group_id',p_group,'replayed',true,'reversed',true); END IF;
  SELECT * INTO a FROM public.financial_accounts WHERE id=t.from_id AND context_id=p_context FOR UPDATE;
  SELECT * INTO b FROM public.financial_accounts WHERE id=t.to_id AND context_id=p_context FOR UPDATE;
  IF a.balance_opening_date IS NULL OR b.balance_opening_date IS NULL OR t.movement_date<a.balance_opening_date OR t.movement_date<b.balance_opening_date THEN RAISE EXCEPTION 'Reversão anterior à abertura' USING ERRCODE='22023'; END IF;
  SELECT count(*),array_agg(m.id),jsonb_agg(jsonb_build_object('receipt',to_jsonb(f),'movement',to_jsonb(m),'entry',to_jsonb(e)) ORDER BY e.id)
  INTO n,ids,snapshot FROM fin_mc_private.import_fact_receipts f JOIN public.financial_movements m ON m.id=f.movement_id AND m.context_id=f.context_id JOIN public.financial_entries e ON e.id=f.entry_id AND e.context_id=f.context_id
  WHERE f.context_id=p_context AND f.kind='bank' AND f.mode='new' AND m.entry_id=e.id AND m.account_id=f.account_id AND m.value=t.amount AND m.movement_date=t.movement_date
  AND e.account_id=f.account_id AND e.lifecycle_status='active' AND e.value=t.amount AND e.value_paid=t.amount AND e.value_supplier_credit=0 AND e.value_historical_settlement=0
  AND ((f.entry_id=t.debit_entry AND f.account_id=t.from_id AND f.external_id=t.debit_external AND e.type='pagar') OR (f.entry_id=t.credit_entry AND f.account_id=t.to_id AND f.external_id=t.credit_external AND e.type='receber'))
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1;
  IF n<>2 OR cardinality(ids)<>2 OR ids[1]=ids[2] THEN RAISE EXCEPTION 'Grupo divergente; revisão necessária' USING ERRCODE='23514'; END IF;
  INSERT INTO fin_mc_private.composite_reversals(kind,group_id,context_id,actor_id,reason,original_snapshot) VALUES(p_kind,p_group,p_context,auth.uid(),btrim(p_reason),jsonb_build_object('group',to_jsonb(t),'legs',snapshot));
  DELETE FROM fin_mc_private.import_fact_receipts WHERE context_id=p_context AND movement_id=ANY(ids);
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>2 THEN RAISE EXCEPTION 'Recibos divergentes'; END IF;
  DELETE FROM public.financial_movements WHERE context_id=p_context AND id=ANY(ids);
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>2 THEN RAISE EXCEPTION 'Movimentos divergentes'; END IF;
  IF EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id=p_context AND id IN(t.debit_entry,t.credit_entry) AND value_paid<>0) THEN RAISE EXCEPTION 'Contraprova de baixa divergente'; END IF;
  UPDATE public.financial_entries SET lifecycle_status='cancelled',cancelled_at=now(),cancelled_reason='Reversão FIN-MC: '||btrim(p_reason),payment_date=NULL,is_conciliated=false WHERE context_id=p_context AND id IN(t.debit_entry,t.credit_entry);
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>2 THEN RAISE EXCEPTION 'Lançamentos divergentes'; END IF;
  IF (SELECT current_balance FROM public.financial_accounts WHERE context_id=p_context AND id=t.from_id) IS DISTINCT FROM a.current_balance+t.amount OR (SELECT current_balance FROM public.financial_accounts WHERE context_id=p_context AND id=t.to_id) IS DISTINCT FROM b.current_balance-t.amount THEN RAISE EXCEPTION 'Contraprova de saldo divergente'; END IF;
  UPDATE fin_mc_private.composite_reversals SET completed_at=now() WHERE kind=p_kind AND group_id=p_group AND context_id=p_context;
  RETURN jsonb_build_object('group_id',p_group,'replayed',false,'reversed',true,'from_balance',a.current_balance+t.amount,'to_balance',b.current_balance-t.amount);
 END IF;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.reverse_composite_candidate(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_reverse_composite_v1(p_context uuid,p_kind text,p_group uuid,p_reason text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT fin_mc_private.reverse_composite_candidate(p_context,p_kind,p_group,p_reason)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_reverse_composite_v1(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_reverse_composite_v1(uuid,text,uuid,text) TO authenticated;
--> statement-breakpoint

-- Read-only capability and evidence for the authorized personal UI.
CREATE FUNCTION public.fin_mc_composite_status_v1(p_context uuid,p_group uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE evidence jsonb;
BEGIN
 IF auth.uid() IS NULL OR nullif(auth.jwt()->>'client_id','') IS NOT NULL OR NOT public.fin_mc_can_access(p_context,true)
 OR NOT EXISTS(SELECT 1 FROM public.financial_contexts WHERE id=p_context AND active AND model='personal' AND policy='standard')
 THEN RAISE EXCEPTION 'Contexto não autorizado' USING ERRCODE='42501'; END IF;
 IF p_group IS NULL THEN RETURN jsonb_build_object('contract','fin-mc-composite-v1','context_id',p_context,'enabled',true); END IF;
 SELECT jsonb_build_object('kind','card','group_id',g.id,'bank_id',g.bank_id,'card_id',g.card_id,'external_id',g.external_id,'amount',g.amount::text,'date',g.movement_date,'allocation',g.allocation,'reversed',EXISTS(SELECT 1 FROM fin_mc_private.composite_reversals z WHERE z.kind='card' AND z.group_id=g.id AND z.context_id=g.context_id AND z.completed_at IS NOT NULL))
 INTO evidence FROM fin_mc_private.card_payment_groups g WHERE g.context_id=p_context AND g.id=p_group;
 IF evidence IS NULL THEN
 SELECT jsonb_build_object('kind','transfer','group_id',g.id,'from_id',g.from_id,'to_id',g.to_id,'debit_external',g.debit_external,'credit_external',g.credit_external,'amount',g.amount::text,'date',g.movement_date,'reversed',EXISTS(SELECT 1 FROM fin_mc_private.composite_reversals z WHERE z.kind='transfer' AND z.group_id=g.id AND z.context_id=g.context_id AND z.completed_at IS NOT NULL))
 INTO evidence FROM fin_mc_private.own_transfer_groups g WHERE g.context_id=p_context AND g.id=p_group;
 END IF;
 IF evidence IS NULL THEN RAISE EXCEPTION 'Grupo indisponível' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('contract','fin-mc-composite-v1','context_id',p_context,'enabled',true,'evidence',evidence);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_composite_status_v1(uuid,uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_composite_status_v1(uuid,uuid) TO authenticated;
--> statement-breakpoint

-- History uses the same scoped authorization as the evidence reader.
CREATE FUNCTION public.fin_mc_composite_history_v1(p_context uuid,p_limit integer DEFAULT 50,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE rows jsonb; total bigint;
BEGIN
 PERFORM public.fin_mc_composite_status_v1(p_context);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR p_offset IS NULL OR p_offset<0 THEN RAISE EXCEPTION 'Paginação inválida' USING ERRCODE='22023'; END IF;
 SELECT (SELECT count(*) FROM fin_mc_private.card_payment_groups WHERE context_id=p_context)+(SELECT count(*) FROM fin_mc_private.own_transfer_groups WHERE context_id=p_context) INTO total;
 SELECT coalesce(jsonb_agg(q.evidence ORDER BY q.d DESC,q.id DESC),'[]'::jsonb) INTO rows
 FROM (
 SELECT g.id,g.d,public.fin_mc_composite_status_v1(p_context,g.id)->'evidence' AS evidence
 FROM (
 SELECT id,movement_date AS d FROM fin_mc_private.card_payment_groups WHERE context_id=p_context
 UNION ALL SELECT id,movement_date AS d FROM fin_mc_private.own_transfer_groups WHERE context_id=p_context
 ) g ORDER BY g.d DESC,g.id DESC LIMIT p_limit OFFSET p_offset
 ) q;
 RETURN jsonb_build_object('contract','fin-mc-composite-v1','context_id',p_context,'enabled',true,'total',total,'offset',p_offset,'rows',rows);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_composite_history_v1(uuid,integer,integer) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_composite_history_v1(uuid,integer,integer) TO authenticated;
