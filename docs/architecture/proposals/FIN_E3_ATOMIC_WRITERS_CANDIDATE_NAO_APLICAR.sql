-- FIN E3.5/E3.8: engineering candidates only. NEVER apply to official Cloud.
-- Prerequisite for import: migration 20260812210000 (absent on inspected Cloud).
-- Owner-only INVOKER laboratory; no API grant, UID, or production authorization.
BEGIN;
CREATE FUNCTION public.fin_e3_transfer_candidate(p_request uuid,p_from uuid,p_to uuid,p_value numeric,p_date date,p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE debit uuid; credit uuid; source public.financial_accounts%ROWTYPE; target public.financial_accounts%ROWTYPE;
 d public.financial_entries%ROWTYPE; c public.financial_entries%ROWTYPE; marker text; n integer;
BEGIN
 IF p_request IS NULL OR p_from IS NULL OR p_to IS NULL OR p_from=p_to OR p_date IS NULL OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) THEN RAISE EXCEPTION 'invalid transfer'; END IF;
 debit:=md5('FIN-E3:transfer:debit:'||p_request::text)::uuid;
 credit:=md5('FIN-E3:transfer:credit:'||p_request::text)::uuid;
 marker:='FIN-E3:transfer:'||p_request::text||' · '||coalesce(p_note,'');
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:transfer:'||p_request::text,0));
 PERFORM id FROM public.financial_accounts WHERE id IN (p_from,p_to) ORDER BY id FOR UPDATE;
 SELECT * INTO source FROM public.financial_accounts WHERE id=p_from;
 SELECT * INTO target FROM public.financial_accounts WHERE id=p_to;
 IF source.id IS NULL OR target.id IS NULL OR NOT source.is_active OR NOT target.is_active OR source.type NOT IN ('caixa','banco') OR target.type NOT IN ('caixa','banco') THEN RAISE EXCEPTION 'invalid transfer accounts'; END IF;
 SELECT * INTO d FROM public.financial_entries WHERE id=debit;
 SELECT * INTO c FROM public.financial_entries WHERE id=credit;
 IF d.id IS NOT NULL OR c.id IS NOT NULL THEN
  IF d.id IS NULL OR c.id IS NULL OR d.type<>'pagar' OR c.type<>'receber' OR d.account_id IS DISTINCT FROM p_from OR c.account_id IS DISTINCT FROM p_to OR d.value<>p_value OR c.value<>p_value OR d.due_date<>p_date OR c.due_date<>p_date OR d.notes IS DISTINCT FROM marker OR c.notes IS DISTINCT FROM marker OR d.lifecycle_status<>'active' OR c.lifecycle_status<>'active' OR d.value_paid<>p_value OR c.value_paid<>p_value OR d.payment_date IS DISTINCT FROM p_date OR c.payment_date IS DISTINCT FROM p_date THEN RAISE EXCEPTION 'transfer replay conflict'; END IF;
  SELECT count(*) INTO n FROM public.financial_movements WHERE entry_id IN(debit,credit);
  IF n<>2 OR NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=debit AND account_id=p_from AND value=p_value AND movement_date=p_date AND notes=marker) OR NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=credit AND account_id=p_to AND value=p_value AND movement_date=p_date AND notes=marker) THEN RAISE EXCEPTION 'transfer replay conflict'; END IF;
  RETURN jsonb_build_object('debit',debit,'credit',credit,'replayed',true);
 END IF;
 INSERT INTO public.financial_entries(id,type,description,value,due_date,account_id,notes) VALUES
 (debit,'pagar','Transferência para '||target.name,p_value,p_date,p_from,marker),
 (credit,'receber','Transferência de '||source.name,p_value,p_date,p_to,marker);
 INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date,notes) VALUES
 (debit,p_from,p_value,p_date,marker),(credit,p_to,p_value,p_date,marker);
 UPDATE public.financial_entries SET payment_date=p_date WHERE id IN(debit,credit);
 IF (SELECT count(*) FROM public.financial_entries WHERE id IN(debit,credit) AND value_paid=p_value AND payment_date=p_date)<>2
 OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_from) IS DISTINCT FROM source.current_balance-p_value
 OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_to) IS DISTINCT FROM target.current_balance+p_value THEN RAISE EXCEPTION 'transfer readback mismatch'; END IF;
 RETURN jsonb_build_object('debit',debit,'credit',credit,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_transfer_candidate(uuid,uuid,uuid,numeric,date,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.fin_e3_import_new_candidate(p_account uuid,p_type text,p_value numeric,p_date date,p_hash text,p_description text,p_category uuid,p_contact uuid,p_external text,p_file_name text,p_file_type text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE; eid uuid; mid uuid; src text; ext text; cash boolean; n integer;
BEGIN
 IF p_account IS NULL OR p_type IS NULL OR p_type NOT IN ('pagar','receber') OR p_date IS NULL OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR p_description IS NULL OR btrim(p_description)='' OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) THEN RAISE EXCEPTION 'invalid import'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||p_hash,0));
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type NOT IN ('caixa','banco','cartao') OR (a.type='cartao' AND p_type<>'pagar') THEN RAISE EXCEPTION 'invalid import account'; END IF;
 cash:=a.type<>'cartao';src:=CASE WHEN cash THEN 'extrato_arquivo' ELSE 'extrato_cartao' END;
 ext:=CASE WHEN nullif(p_external,'') IS NULL THEN NULL ELSE p_hash END;
 SELECT * INTO e FROM public.financial_entries WHERE import_hash=p_hash FOR UPDATE;
 IF e.id IS NOT NULL THEN
  IF e.account_id IS DISTINCT FROM p_account OR e.type<>p_type OR e.value<>p_value OR e.due_date<>p_date OR e.description<>p_description OR e.category_id IS DISTINCT FROM p_category OR e.contact_id IS DISTINCT FROM p_contact OR e.order_id IS NOT NULL OR e.import_source IS DISTINCT FROM src OR e.import_external_id IS DISTINCT FROM ext OR e.lifecycle_status<>'active' THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  SELECT count(*) INTO n FROM public.financial_movements WHERE entry_id=e.id;
  IF cash THEN
   SELECT id INTO mid FROM public.financial_movements WHERE entry_id=e.id AND account_id=p_account AND value=p_value AND movement_date=p_date AND import_hash=p_hash AND import_source=src AND import_external_id IS NOT DISTINCT FROM nullif(p_external,'');
   IF n<>1 OR mid IS NULL OR e.value_paid<>p_value OR e.payment_date IS DISTINCT FROM p_date THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  ELSIF n<>0 OR e.value_paid<>0 OR e.payment_date IS NOT NULL THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'movement_id',mid,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_movements WHERE account_id=p_account AND import_source=src AND import_hash=p_hash) THEN RAISE EXCEPTION 'import already observed on movement'; END IF;
 INSERT INTO public.financial_entries(type,description,value,due_date,original_due_date,account_id,category_id,contact_id,notes,import_source,import_file_name,import_file_type,imported_at,import_hash,import_external_id)
 VALUES(p_type,p_description,p_value,p_date,p_date,p_account,p_category,p_contact,CASE WHEN cash THEN 'Importado via extrato' ELSE 'Compra no cartão — importada via extrato' END,src,p_file_name,p_file_type,now(),p_hash,ext) RETURNING id INTO eid;
 IF cash THEN
  INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date,notes,import_hash,import_source,import_external_id,imported_at)
  VALUES(eid,p_account,p_value,p_date,'Importado via extrato',p_hash,src,nullif(p_external,''),now()) RETURNING id INTO mid;
  UPDATE public.financial_entries SET payment_date=p_date WHERE id=eid;
  IF (SELECT value_paid FROM public.financial_entries WHERE id=eid) IS DISTINCT FROM p_value OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM (a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END) THEN RAISE EXCEPTION 'import readback mismatch'; END IF;
 ELSE
  IF (SELECT value_paid FROM public.financial_entries WHERE id=eid)<>0 OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'card import readback mismatch'; END IF;
 END IF;
 RETURN jsonb_build_object('entry_id',eid,'movement_id',mid,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_import_new_candidate(uuid,text,numeric,date,text,text,uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;

-- Existing obligation/movement reconciliation. Keep exact facts; never create a
-- second movement when attaching statement evidence to an existing one.
CREATE FUNCTION public.fin_e3_reconcile_candidate(p_mode text,p_entry uuid,p_movement uuid,p_account uuid,p_type text,p_value numeric,p_date date,p_hash text,p_external text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE; m public.financial_movements%ROWTYPE; eid uuid; mid uuid; total numeric; v_expected numeric;
BEGIN
 IF p_mode IS NULL OR p_mode NOT IN ('entry','movement') OR p_type IS NULL OR p_type NOT IN('pagar','receber') OR p_date IS NULL OR p_account IS NULL OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2)
 OR (p_mode='entry' AND (p_entry IS NULL OR p_movement IS NOT NULL)) OR (p_mode='movement' AND (p_movement IS NULL OR p_entry IS NOT NULL)) THEN RAISE EXCEPTION 'invalid reconciliation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||p_hash,0));
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type NOT IN ('caixa','banco') THEN RAISE EXCEPTION 'invalid reconciliation account'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=p_hash) THEN RAISE EXCEPTION 'statement hash already on entry'; END IF;
 SELECT * INTO m FROM public.financial_movements WHERE account_id=p_account AND import_source='extrato_arquivo' AND import_hash=p_hash;
 IF m.id IS NOT NULL THEN
  SELECT * INTO e FROM public.financial_entries WHERE id=m.entry_id;
  IF e.id IS NULL OR e.type<>p_type OR e.lifecycle_status<>'active' OR m.value<>p_value OR m.movement_date<>p_date OR m.import_external_id IS DISTINCT FROM nullif(p_external,'') OR (p_mode='entry' AND m.entry_id<>p_entry) OR (p_mode='movement' AND m.id<>p_movement) THEN RAISE EXCEPTION 'reconciliation replay conflict'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'movement_id',m.id,'replayed',true);
 END IF;
 IF p_mode='entry' THEN eid:=p_entry;
 ELSE SELECT entry_id INTO eid FROM public.financial_movements WHERE id=p_movement; END IF;
 SELECT * INTO e FROM public.financial_entries WHERE id=eid FOR UPDATE;
 IF e.id IS NULL OR e.lifecycle_status<>'active' OR e.is_conciliated OR e.type<>p_type OR (e.account_id IS NOT NULL AND e.account_id<>p_account) OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR e.value_paid>e.value THEN RAISE EXCEPTION 'incompatible reconciliation entry'; END IF;
 SELECT coalesce(sum(value),0) INTO total FROM public.financial_movements WHERE entry_id=e.id;
 IF total<>e.value_paid THEN RAISE EXCEPTION 'reconciliation source mismatch'; END IF;
 IF p_mode='entry' THEN
  IF p_value>e.value-e.value_paid THEN RAISE EXCEPTION 'reconciliation exceeds remaining'; END IF;
  INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date,notes,import_hash,import_source,import_external_id,imported_at)
  VALUES(e.id,p_account,p_value,p_date,'Conciliado via importação de extrato',p_hash,'extrato_arquivo',nullif(p_external,''),now()) RETURNING id INTO mid;
  v_expected:=e.value_paid+p_value;
  IF (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM (a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END) THEN RAISE EXCEPTION 'reconciliation balance mismatch'; END IF;
  IF v_expected=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE id=e.id; END IF;
 ELSE
  SELECT * INTO m FROM public.financial_movements WHERE id=p_movement FOR UPDATE;
  IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date<>p_date OR m.import_hash IS NOT NULL THEN RAISE EXCEPTION 'incompatible existing movement'; END IF;
  UPDATE public.financial_movements SET import_hash=p_hash,import_source='extrato_arquivo',import_external_id=nullif(p_external,''),imported_at=now() WHERE id=m.id;
  mid:=m.id;v_expected:=e.value_paid;
  IF (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'existing movement changed balance'; END IF;
 END IF;
 IF (SELECT value_paid FROM public.financial_entries WHERE id=e.id) IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'reconciliation readback mismatch'; END IF;
 -- Full payment alone is not reconciliation. Every movement needs bank evidence.
 IF v_expected=e.value AND NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id AND (import_hash IS NULL OR import_source IS DISTINCT FROM 'extrato_arquivo')) THEN
  UPDATE public.financial_entries SET is_conciliated=true,conciliated_at=now() WHERE id=e.id;
 END IF;
 RETURN jsonb_build_object('entry_id',e.id,'movement_id',mid,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_reconcile_candidate(text,uuid,uuid,uuid,text,numeric,date,text,text) FROM PUBLIC,anon,authenticated,service_role;

-- Payment of selected card obligations: one bank movement per obligation and
-- payment dates in the same transaction, preserving card liability semantics.
CREATE FUNCTION public.fin_e3_invoice_candidate(p_request uuid,p_card uuid,p_bank uuid,p_date date,p_start date,p_end date,p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE card public.financial_accounts%ROWTYPE; bank public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 item record; ids uuid[]; mid uuid; n integer; total numeric:=0; replay_count integer:=0; marker text; amt numeric;
BEGIN
 IF p_request IS NULL OR p_card IS NULL OR p_bank IS NULL OR p_card=p_bank OR p_date IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start>p_end OR p_items IS NULL OR jsonb_typeof(p_items)<>'array' THEN RAISE EXCEPTION 'invalid invoice'; END IF;
 IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid invoice items'; END IF;
 SELECT array_agg(id ORDER BY id),count(*) INTO ids,n FROM jsonb_to_recordset(p_items) AS x(id uuid,value numeric,paid numeric,due_date date);
 IF n<>(SELECT count(DISTINCT id) FROM unnest(ids) AS u(id)) THEN RAISE EXCEPTION 'duplicate invoice items'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:invoice:'||p_request::text,0));
 PERFORM id FROM public.financial_accounts WHERE id IN(p_card,p_bank) ORDER BY id FOR UPDATE;
 SELECT * INTO card FROM public.financial_accounts WHERE id=p_card; SELECT * INTO bank FROM public.financial_accounts WHERE id=p_bank;
 IF card.id IS NULL OR bank.id IS NULL OR NOT card.is_active OR NOT bank.is_active OR card.type<>'cartao' OR bank.type NOT IN('caixa','banco') THEN RAISE EXCEPTION 'invalid invoice accounts'; END IF;
 PERFORM id FROM public.financial_entries WHERE id=ANY(ids) ORDER BY id FOR UPDATE;
 marker:='FIN-E3:invoice:'||p_request::text||' · '||p_card::text||' · '||p_start::text||' a '||p_end::text;
 FOR item IN SELECT * FROM jsonb_to_recordset(p_items) AS x(id uuid,value numeric,paid numeric,due_date date) ORDER BY id LOOP
  SELECT * INTO e FROM public.financial_entries WHERE id=item.id;
  IF e.id IS NULL OR e.account_id IS DISTINCT FROM p_card OR e.type<>'pagar' OR e.lifecycle_status<>'active' OR item.value IS NULL OR item.paid IS NULL OR item.value::text IN('NaN','Infinity','-Infinity') OR item.paid::text IN('NaN','Infinity','-Infinity') OR item.value<>round(item.value,2) OR item.paid<>round(item.paid,2) OR item.paid<0 OR item.paid>=item.value OR item.due_date IS NULL OR item.due_date<p_start OR item.due_date>p_end OR e.due_date<>item.due_date OR e.value<>item.value THEN RAISE EXCEPTION 'invoice item incompatible'; END IF;
  amt:=item.value-item.paid;mid:=md5('FIN-E3:invoice:'||p_request::text||':'||item.id::text)::uuid;
  IF EXISTS(SELECT 1 FROM public.financial_movements WHERE id=mid) THEN
   IF NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE id=mid AND entry_id=e.id AND account_id=p_bank AND value=amt AND movement_date=p_date AND notes=marker) OR e.value_paid<>e.value OR e.payment_date IS DISTINCT FROM p_date THEN RAISE EXCEPTION 'invoice replay conflict'; END IF;
   replay_count:=replay_count+1;
  ELSE
   IF e.is_conciliated OR e.value_paid<>item.paid OR e.value_paid<>(SELECT coalesce(sum(value),0) FROM public.financial_movements WHERE entry_id=e.id) THEN RAISE EXCEPTION 'invoice item changed'; END IF;
   total:=total+amt;
  END IF;
 END LOOP;
 IF replay_count>0 THEN
  IF replay_count<>n OR (SELECT count(*) FROM public.financial_movements WHERE notes LIKE 'FIN-E3:invoice:'||p_request::text||' · %')<>n THEN RAISE EXCEPTION 'invoice replay conflict'; END IF;
  RETURN jsonb_build_object('count',n,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_movements WHERE notes LIKE 'FIN-E3:invoice:'||p_request::text||' · %') THEN RAISE EXCEPTION 'invoice replay conflict'; END IF;
 FOR item IN SELECT * FROM jsonb_to_recordset(p_items) AS x(id uuid,value numeric,paid numeric,due_date date) ORDER BY id LOOP
  mid:=md5('FIN-E3:invoice:'||p_request::text||':'||item.id::text)::uuid;
  INSERT INTO public.financial_movements(id,entry_id,account_id,value,movement_date,notes) VALUES(mid,item.id,p_bank,item.value-item.paid,p_date,marker);
  UPDATE public.financial_entries SET payment_date=p_date WHERE id=item.id;
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries WHERE id=ANY(ids) AND value_paid=value AND payment_date=p_date)<>n OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_bank) IS DISTINCT FROM bank.current_balance-total OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_card) IS DISTINCT FROM card.current_balance THEN RAISE EXCEPTION 'invoice readback mismatch'; END IF;
 RETURN jsonb_build_object('count',n,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_invoice_candidate(uuid,uuid,uuid,date,date,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- No linked-order import, mixed legacy concurrency, final role policy or migration activation.
COMMIT;
 OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2)
 OR (p_mode='entry' AND (p_entry IS NULL OR p_movement IS NOT NULL)) OR (p_mode='movement' AND (p_movement IS NULL OR p_entry IS NOT NULL)) THEN RAISE EXCEPTION 'invalid reconciliation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||p_hash,0));
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type NOT IN ('caixa','banco') THEN RAISE EXCEPTION 'invalid reconciliation account'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=p_hash) THEN RAISE EXCEPTION 'statement hash already on entry'; END IF;
 SELECT * INTO m FROM public.financial_movements WHERE account_id=p_account AND import_source='extrato_arquivo' AND import_hash=p_hash;
 IF m.id IS NOT NULL THEN
  SELECT * INTO e FROM public.financial_entries WHERE id=m.entry_id;
  IF e.id IS NULL OR e.type<>p_type OR e.lifecycle_status<>'active' OR m.value<>p_value OR m.movement_date<>p_date OR m.import_external_id IS DISTINCT FROM nullif(p_external,'') OR (p_mode='entry' AND m.entry_id<>p_entry) OR (p_mode='movement' AND m.id<>p_movement) THEN RAISE EXCEPTION 'reconciliation replay conflict'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'movement_id',m.id,'replayed',true);
 END IF;
 IF p_mode='entry' THEN eid:=p_entry;
 ELSE SELECT entry_id INTO eid FROM public.financial_movements WHERE id=p_movement; END IF;
 SELECT * INTO e FROM public.financial_entries WHERE id=eid FOR UPDATE;
 IF e.id IS NULL OR e.lifecycle_status<>'active' OR e.is_conciliated OR e.type<>p_type OR (e.account_id IS NOT NULL AND e.account_id<>p_account) OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR e.value_paid>e.value THEN RAISE EXCEPTION 'incompatible reconciliation entry'; END IF;
 SELECT coalesce(sum(value),0) INTO total FROM public.financial_movements WHERE entry_id=e.id;
 IF total<>e.value_paid THEN RAISE EXCEPTION 'reconciliation source mismatch'; END IF;
 IF p_mode='entry' THEN
  IF p_value>e.value-e.value_paid THEN RAISE EXCEPTION 'reconciliation exceeds remaining'; END IF;
  INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date,notes,import_hash,import_source,import_external_id,imported_at)
  VALUES(e.id,p_account,p_value,p_date,'Conciliado via importação de extrato',p_hash,'extrato_arquivo',nullif(p_external,''),now()) RETURNING id INTO mid;
  v_expected:=e.value_paid+p_value;
  IF (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM (a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END) THEN RAISE EXCEPTION 'reconciliation balance mismatch'; END IF;
  IF v_expected=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE id=e.id; END IF;
 ELSE
  SELECT * INTO m FROM public.financial_movements WHERE id=p_movement FOR UPDATE;
  IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date<>p_date OR m.import_hash IS NOT NULL THEN RAISE EXCEPTION 'incompatible existing movement'; END IF;
  UPDATE public.financial_movements SET import_hash=p_hash,import_source='extrato_arquivo',import_external_id=nullif(p_external,''),imported_at=now() WHERE id=m.id;
  mid:=m.id;v_expected:=e.value_paid;
  IF (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'existing movement changed balance'; END IF;
 END IF;
 IF (SELECT value_paid FROM public.financial_entries WHERE id=e.id) IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'reconciliation readback mismatch'; END IF;
 -- Full payment alone is not reconciliation. Every movement needs bank evidence.
 IF v_expected=e.value AND NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id AND (import_hash IS NULL OR import_source IS DISTINCT FROM 'extrato_arquivo')) THEN
  UPDATE public.financial_entries SET is_conciliated=true,conciliated_at=now() WHERE id=e.id;
 END IF;
 RETURN jsonb_build_object('entry_id',e.id,'movement_id',mid,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_reconcile_candidate(text,uuid,uuid,uuid,text,numeric,date,text,text) FROM PUBLIC,anon,authenticated,service_role;

-- Payment of selected card obligations: one bank movement per obligation and
-- payment dates in the same transaction, preserving card liability semantics.
CREATE FUNCTION public.fin_e3_invoice_candidate(p_request uuid,p_card uuid,p_bank uuid,p_date date,p_start date,p_end date,p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE card public.financial_accounts%ROWTYPE; bank public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 item record; ids uuid[]; mid uuid; n integer; total numeric:=0; replay_count integer:=0; marker text; amt numeric;
BEGIN
 IF p_request IS NULL OR p_card IS NULL OR p_bank IS NULL OR p_card=p_bank OR p_date IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start>p_end OR p_items IS NULL OR jsonb_typeof(p_items)<>'array' THEN RAISE EXCEPTION 'invalid invoice'; END IF;
 IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid invoice items'; END IF;
 SELECT array_agg(id ORDER BY id),count(*) INTO ids,n FROM jsonb_to_recordset(p_items) AS x(id uuid,value numeric,paid numeric,due_date date);
 IF n<>(SELECT count(DISTINCT id) FROM unnest(ids) AS u(id)) THEN RAISE EXCEPTION 'duplicate invoice items'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:invoice:'||p_request::text,0));
 PERFORM id FROM public.financial_accounts WHERE id IN(p_card,p_bank) ORDER BY id FOR UPDATE;
 SELECT * INTO card FROM public.financial_accounts WHERE id=p_card; SELECT * INTO bank FROM public.financial_accounts WHERE id=p_bank;
 IF card.id IS NULL OR bank.id IS NULL OR NOT card.is_active OR NOT bank.is_active OR card.type<>'cartao' OR bank.type NOT IN('caixa','banco') THEN RAISE EXCEPTION 'invalid invoice accounts'; END IF;
 PERFORM id FROM public.financial_entries WHERE id=ANY(ids) ORDER BY id FOR UPDATE;
 marker:='FIN-E3:invoice:'||p_request::text||' · '||p_card::text||' · '||p_start::text||' a '||p_end::text;
 FOR item IN SELECT * FROM jsonb_to_recordset(p_items) AS x(id uuid,value numeric,paid numeric,due_date date) ORDER BY id LOOP
  SELECT * INTO e FROM public.financial_entries WHERE id=item.id;
  IF e.id IS NULL OR e.account_id IS DISTINCT FROM p_card OR e.type<>'pagar' OR e.lifecycle_status<>'active' OR item.value IS NULL OR item.paid IS NULL OR item.value::text IN('NaN','Infinity','-Infinity') OR item.paid::text IN('NaN','Infinity','-Infinity') OR item.value<>round(item.value,2) OR item.paid<>round(item.paid,2) OR item.paid<0 OR item.paid>=item.value OR item.due_date IS NULL OR item.due_date<p_start OR item.due_date>p_end OR e.due_date<>item.due_date OR e.value<>item.value THEN RAISE EXCEPTION 'invoice item incompatible'; END IF;
  amt:=item.value-item.paid;mid:=md5('FIN-E3:invoice:'||p_request::text||':'||item.id::text)::uuid;
  IF EXISTS(SELECT 1 FROM public.financial_movements WHERE id=mid) THEN
   IF NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE id=mid AND entry_id=e.id AND account_id=p_bank AND value=amt AND movement_date=p_date AND notes=marker) OR e.value_paid<>e.value OR e.payment_date IS DISTINCT FROM p_date THEN RAISE EXCEPTION 'invoice replay conflict'; END IF;
   replay_count:=replay_count+1;
  ELSE
   IF e.is_conciliated OR e.value_paid<>item.paid OR e.value_paid<>(SELECT coalesce(sum(value),0) FROM public.financial_movements WHERE entry_id=e.id) THEN RAISE EXCEPTION 'invoice item changed'; END IF;
   total:=total+amt;
  END IF;
 END LOOP;
 IF replay_count>0 THEN
  IF replay_count<>n OR (SELECT count(*) FROM public.financial_movements WHERE notes=marker)<>n THEN RAISE EXCEPTION 'invoice replay conflict'; END IF;
  RETURN jsonb_build_object('count',n,'replayed',true);
 END IF;
 FOR item IN SELECT * FROM jsonb_to_recordset(p_items) AS x(id uuid,value numeric,paid numeric,due_date date) ORDER BY id LOOP
  mid:=md5('FIN-E3:invoice:'||p_request::text||':'||item.id::text)::uuid;
  INSERT INTO public.financial_movements(id,entry_id,account_id,value,movement_date,notes) VALUES(mid,item.id,p_bank,item.value-item.paid,p_date,marker);
  UPDATE public.financial_entries SET payment_date=p_date WHERE id=item.id;
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries WHERE id=ANY(ids) AND value_paid=value AND payment_date=p_date)<>n OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_bank) IS DISTINCT FROM bank.current_balance-total OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_card) IS DISTINCT FROM card.current_balance THEN RAISE EXCEPTION 'invoice readback mismatch'; END IF;
 RETURN jsonb_build_object('count',n,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_invoice_candidate(uuid,uuid,uuid,date,date,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- No linked-order import, mixed legacy concurrency, final role policy or migration activation.
COMMIT;
