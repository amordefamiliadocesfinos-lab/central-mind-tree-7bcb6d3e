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
  IF (SELECT value_paid FROM public.financial_entries WHERE id=eid) IS DISTINCT FROM p_value OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END THEN RAISE EXCEPTION 'import readback mismatch'; END IF;
 ELSE
  IF (SELECT value_paid FROM public.financial_entries WHERE id=eid)<>0 OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'card import readback mismatch'; END IF;
 END IF;
 RETURN jsonb_build_object('entry_id',eid,'movement_id',mid,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.fin_e3_import_new_candidate(uuid,text,numeric,date,text,text,uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
-- No linked-order import, existing entry/movement reconciliation, mixed legacy concurrency,
-- final role policy or migration activation included. Those remain independent gates.
COMMIT;
