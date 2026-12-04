-- Disposable CI only. The original prepare function is NOT changed.
DO $$ BEGIN IF current_database()<>'fin_e3_disposable' THEN RAISE EXCEPTION 'G3_LAB_ONLY'; END IF; END $$;
CREATE FUNCTION fin_e3_card_private.g3_lab_prepare_exact(p_id uuid,p_authorization uuid,p_file_name text,p_file_digest text,p_payload jsonb,p_expected_snapshot_hash text,p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $prepare$
DECLARE a fin_e3_card_private.authorization_requests%ROWTYPE; prior fin_e3_card_private.reviewed_residuals%ROWTYPE; snap jsonb; r record; e public.financial_entries%ROWTYPE;
BEGIN
 IF fin_e3_card_private.g3_lab_preparation_allowed(p_id,p_authorization,p_file_name,p_file_digest,p_payload,p_expected_snapshot_hash) IS DISTINCT FROM true THEN RAISE EXCEPTION 'G3_INDEPENDENT_REVIEW_REQUIRED'; END IF;
 IF p_id IS NULL OR p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx'
 OR p_file_digest IS NULL OR p_file_digest !~ '^[0-9a-f]{64}$' OR p_decision IS NULL OR length(btrim(p_decision))<12 OR length(p_decision)>500
 OR p_expected_snapshot_hash IS NULL OR p_expected_snapshot_hash !~ '^[0-9a-f]{64}$'
 OR jsonb_typeof(p_payload) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid reviewed residual request'; END IF;
 IF jsonb_array_length(p_payload) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid residual batch size'; END IF;
 SELECT * INTO a FROM fin_e3_card_private.authorization_requests WHERE id=p_authorization FOR SHARE;
 IF a.id IS NULL OR a.approved_until IS NULL OR a.approved_until<=clock_timestamp()
 OR NOT EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=a.actor_id AND g.account_id=a.account_id AND g.enabled AND g.expires_at=a.approved_until AND g.decision_ref=a.decision_ref)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=a.session_id AND s.user_id=a.actor_id AND (s.not_after IS NULL OR s.not_after>clock_timestamp()))
 THEN RAISE EXCEPTION 'protected card authorization required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=a.account_id AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO prior FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id FOR UPDATE;
 IF prior.id IS NOT NULL THEN
  IF prior.authorization_request_id IS DISTINCT FROM p_authorization OR prior.file_digest IS DISTINCT FROM p_file_digest OR prior.file_name IS DISTINCT FROM p_file_name OR prior.payload IS DISTINCT FROM p_payload OR prior.decision_ref IS DISTINCT FROM p_decision
  OR encode(sha256(convert_to(prior.ledger_snapshot::text,'UTF8')),'hex') IS DISTINCT FROM p_expected_snapshot_hash THEN RAISE EXCEPTION 'reviewed residual request conflict'; END IF;
  RETURN jsonb_build_object('id',p_id,'replayed',true,'approved_until',prior.approved_until);
 END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_payload) x(hash text))<>jsonb_array_length(p_payload)
 OR EXISTS(SELECT entry_id FROM jsonb_to_recordset(p_payload) x(entry_id uuid) WHERE entry_id IS NOT NULL GROUP BY entry_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'duplicate reviewed residual identity'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) LOOP
  IF r.mode IS NULL OR r.mode NOT IN('new','link','date') OR nullif(btrim(r.external_id),'') IS NULL OR length(r.external_id)>512
  OR r.description IS NULL OR length(r.description)>1000 OR r.hash IS NULL OR r.hash IS DISTINCT FROM fin_e3_card_private.statement_hash(a.account_id,r.source_date,r.amount,'pagar',r.description,r.external_id)
  OR (r.due_date IS NOT NULL AND r.due_date<r.source_date) OR (r.mode IN('new','date') AND r.due_date IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos'))
  THEN RAISE EXCEPTION 'invalid reviewed residual identity'; END IF;
  IF r.mode='new' THEN
   IF r.entry_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash) THEN RAISE EXCEPTION 'existing reviewed identity'; END IF;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE id=r.entry_id;
   IF e.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>'pagar' OR e.value<>r.amount OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' AND (e.purchase_order_id IS NULL OR e.order_id IS NOT NULL OR (e.account_id IS NOT NULL AND e.account_id<>a.account_id)
    OR e.import_hash IS NOT NULL OR e.import_source IS NOT NULL OR (e.category_id IS NOT NULL AND e.category_id<>r.category_id)
    OR (r.due_date IS NOT NULL AND r.due_date<>e.due_date) OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash))
   THEN RAISE EXCEPTION 'reviewed purchase link mismatch'; END IF;
   IF r.mode='date' AND (e.purchase_order_id IS NOT NULL OR e.account_id IS DISTINCT FROM a.account_id OR e.import_hash IS DISTINCT FROM r.hash OR e.import_source IS DISTINCT FROM 'extrato_cartao'
    OR coalesce(e.import_transaction_date,e.due_date)<>r.source_date OR e.category_id IS DISTINCT FROM r.category_id)
   THEN RAISE EXCEPTION 'reviewed due date target mismatch'; END IF;
  END IF;
 END LOOP;
 snap:=fin_e3_card_private.residual_snapshot(a.account_id,p_payload);
 IF encode(sha256(convert_to(snap::text,'UTF8')),'hex') IS DISTINCT FROM p_expected_snapshot_hash THEN RAISE EXCEPTION 'reviewed candidate snapshot changed'; END IF;
 INSERT INTO fin_e3_card_private.reviewed_residuals(id,authorization_request_id,actor_id,session_id,account_id,file_name,file_digest,payload,ledger_snapshot,decision_ref,approved_until)
 VALUES(p_id,a.id,a.actor_id,a.session_id,a.account_id,p_file_name,p_file_digest,p_payload,snap,p_decision,a.approved_until);
 RETURN jsonb_build_object('id',p_id,'replayed',false,'approved_until',a.approved_until);
END $prepare$;
REVOKE ALL ON FUNCTION fin_e3_card_private.g3_lab_prepare_exact(uuid,uuid,text,text,jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;
