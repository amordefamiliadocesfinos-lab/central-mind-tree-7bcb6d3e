-- Candidate only. Do not apply to a live database outside a reviewed native migration.
-- Explicit scoped review, not a blanket exception to the existing duplicate guard.
-- Install after the G3 card authorization channel. No seed and no public writer grants
-- other than the narrow authenticated preview/apply functions below.
ALTER TABLE public.financial_entries ADD COLUMN IF NOT EXISTS import_transaction_date date;
CREATE TABLE fin_e3_card_private.reviewed_residuals (
 id uuid PRIMARY KEY, authorization_request_id uuid NOT NULL REFERENCES fin_e3_card_private.authorization_requests(id),
 actor_id uuid NOT NULL, session_id uuid NOT NULL, account_id uuid NOT NULL REFERENCES public.financial_accounts(id),
 file_name text NOT NULL, file_digest text NOT NULL CHECK(file_digest ~ '^[0-9a-f]{64}$'),
 payload jsonb NOT NULL, ledger_snapshot jsonb NOT NULL, decision_ref text NOT NULL,
 approved_until timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 applied_at timestamptz, receipt jsonb,
 CHECK ((applied_at IS NULL)=(receipt IS NULL))
);
ALTER TABLE fin_e3_card_private.reviewed_residuals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_card_private.reviewed_residuals FROM PUBLIC,anon,authenticated,service_role;
-- Complete snapshots are compared again under lock at apply. Unknown/changed
-- candidates cannot be silently accepted. Include unassigned obligations.
CREATE FUNCTION fin_e3_card_private.residual_snapshot(p_account uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $snapshot$
 SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.id),'[]'::jsonb)
 FROM public.financial_entries e
 WHERE EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload) x(hash text,source_date date,amount numeric,entry_id uuid)
 WHERE e.id=x.entry_id OR e.import_hash=x.hash OR
 (e.lifecycle_status='active' AND e.type='pagar' AND (e.account_id=p_account OR e.account_id IS NULL)
 AND e.value=x.amount AND coalesce(e.import_transaction_date,e.due_date) BETWEEN x.source_date-7 AND x.source_date+7));
$snapshot$;
REVOKE ALL ON FUNCTION fin_e3_card_private.residual_snapshot(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
-- A decision is prepared by trusted administration ONLY after inspecting the
-- actual OFX, every candidate and the intended existing purchase, if any.
-- p_payload: exact rows with mode new/link/date, source_date, amount, description,
-- external_id, hash, category_id, entry_id (link/date), due_date (confirmed or null).
-- The snapshot hash is supplied by the reviewer, not inferred from a changed ledger.
CREATE FUNCTION fin_e3_card_private.prepare_reviewed_residual(p_id uuid,p_authorization uuid,p_file_name text,p_file_digest text,p_payload jsonb,p_expected_snapshot_hash text,p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $prepare$
DECLARE a fin_e3_card_private.authorization_requests%ROWTYPE; prior fin_e3_card_private.reviewed_residuals%ROWTYPE; snap jsonb; r record; e public.financial_entries%ROWTYPE;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' THEN RAISE EXCEPTION 'trusted residual review required'; END IF;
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
REVOKE ALL ON FUNCTION fin_e3_card_private.prepare_reviewed_residual(uuid,uuid,text,text,jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;
-- No application can approve or change a request. Application user can preview
-- only their own approved request for the live session and confirm its exact ID.
CREATE FUNCTION fin_e3_card_private.reviewed_residual_preview(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $preview$
 SELECT jsonb_build_object('contract','fin-op02-reviewed-v1','id',r.id,'account_id',r.account_id,'file_name',r.file_name,'file_digest',r.file_digest,'rows',r.payload,'expires_at',r.approved_until,'receipt',r.receipt)
 FROM fin_e3_card_private.reviewed_residuals r
 WHERE r.id=p_id AND r.actor_id=auth.uid() AND r.session_id::text=auth.jwt()->>'session_id' AND fin_e3_card_private.session_admin() IS TRUE
 AND r.approved_until>now()
 AND EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=r.actor_id AND g.account_id=r.account_id AND g.enabled AND g.expires_at=r.approved_until AND g.expires_at>now());
$preview$;
REVOKE ALL ON FUNCTION fin_e3_card_private.reviewed_residual_preview(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION fin_e3_card_private.apply_reviewed_residual(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $apply$
DECLARE q fin_e3_card_private.reviewed_residuals%ROWTYPE; r record; e public.financial_entries%ROWTYPE; out_rows jsonb:='[]'; b jsonb; before_count bigint; before_moves bigint; new_count int:=0; item_id uuid;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 SELECT * INTO q FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id AND actor_id=auth.uid() AND session_id::text=auth.jwt()->>'session_id' FOR UPDATE;
 IF q.id IS NULL OR q.approved_until<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=q.actor_id AND g.account_id=q.account_id AND g.enabled AND g.expires_at=q.approved_until AND g.expires_at>clock_timestamp())
 THEN RAISE EXCEPTION 'protected residual approval required'; END IF;
 IF q.receipt IS NOT NULL THEN RETURN q.receipt||jsonb_build_object('replayed',true); END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=q.account_id AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 IF fin_e3_card_private.residual_snapshot(q.account_id,q.payload) IS DISTINCT FROM q.ledger_snapshot THEN RAISE EXCEPTION 'reviewed candidate snapshot changed'; END IF;
 SELECT count(*) INTO before_count FROM public.financial_entries;
 SELECT count(*) INTO before_moves FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO b FROM public.financial_accounts;
 FOR r IN SELECT * FROM jsonb_to_recordset(q.payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'reviewed category changed'; END IF;
  IF r.mode='new' THEN
   INSERT INTO public.financial_entries(type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('pagar',r.description,r.amount,0,coalesce(r.due_date,r.source_date),coalesce(r.due_date,r.source_date),q.account_id,r.category_id,'Compra OFX — revisão explícita aprovada','extrato_cartao',q.file_name,'ofx',clock_timestamp(),auth.uid()::text,r.hash,r.hash,r.source_date,r.source_date) RETURNING id INTO item_id;
   new_count:=new_count+1;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE id=r.entry_id FOR UPDATE;
   IF e.id IS NULL OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' THEN
    UPDATE public.financial_entries SET account_id=q.account_id,category_id=r.category_id,import_source='extrato_cartao',import_file_name=q.file_name,import_file_type='ofx',imported_at=clock_timestamp(),imported_by=auth.uid()::text,import_hash=r.hash,import_external_id=r.hash,import_transaction_date=r.source_date,updated_at=now() WHERE id=e.id;
   ELSE
    UPDATE public.financial_entries SET due_date=r.due_date,import_transaction_date=r.source_date,competence_date=coalesce(e.competence_date,r.source_date),updated_at=now() WHERE id=e.id;
   END IF;
   item_id:=e.id;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=item_id AND account_id=q.account_id AND import_hash=r.hash AND import_transaction_date=r.source_date AND value=r.amount AND value_paid=0 AND payment_date IS NULL AND NOT is_conciliated AND lifecycle_status='active' AND (r.due_date IS NULL OR due_date=r.due_date)) THEN RAISE EXCEPTION 'residual readback mismatch'; END IF;
  IF r.mode='link' AND NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=item_id AND purchase_order_id=e.purchase_order_id AND description=e.description AND due_date=e.due_date) THEN RAISE EXCEPTION 'purchase link changed canonical obligation'; END IF;
  out_rows:=out_rows||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'mode',r.mode));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries)<>before_count+new_count OR (SELECT count(*) FROM public.financial_movements)<>before_moves OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM b THEN RAISE EXCEPTION 'reviewed residual changed cash or unexpected facts'; END IF;
 q.receipt:=jsonb_build_object('contract','fin-op02-reviewed-v1','id',q.id,'rows',out_rows,'new_count',new_count,'replayed',false);
 UPDATE fin_e3_card_private.reviewed_residuals SET applied_at=clock_timestamp(),receipt=q.receipt WHERE id=q.id;
 RETURN q.receipt;
END $apply$;
REVOKE ALL ON FUNCTION fin_e3_card_private.apply_reviewed_residual(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fin_e3_card_private.reviewed_residual_preview(uuid),fin_e3_card_private.apply_reviewed_residual(uuid) TO authenticated;
CREATE FUNCTION public.fin_op02_reviewed_residual_preview_v1(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.reviewed_residual_preview(p_id) $$;
CREATE FUNCTION public.fin_op02_apply_reviewed_residual_v1(p_id uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.apply_reviewed_residual(p_id) $$;
REVOKE ALL ON FUNCTION public.fin_op02_reviewed_residual_preview_v1(uuid),public.fin_op02_apply_reviewed_residual_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_op02_reviewed_residual_preview_v1(uuid),public.fin_op02_apply_reviewed_residual_v1(uuid) TO authenticated;
-- v1 replay remains strict, but source identity no longer depends on a corrected due date.
-- Its new-purchase behavior is otherwise unchanged; only the reviewed contract
-- permits an explicitly reviewed overlap or a purchase link.
CREATE OR REPLACE FUNCTION fin_e3_card_private.import_purchases(p_account uuid,p_file_name text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $card$
DECLARE r record; a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 approval fin_e3_card_private.authorizations%ROWTYPE; output jsonb:='[]'; n integer; m_before bigint;
 new_count integer:=0; before_entries bigint; item_id uuid; replay boolean;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 SELECT * INTO approval FROM fin_e3_card_private.authorizations WHERE actor_id=auth.uid() AND account_id=p_account AND enabled AND expires_at>clock_timestamp() FOR SHARE;
 IF approval.actor_id IS NULL THEN RAISE EXCEPTION 'protected card authorization required'; END IF;
 IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'invalid card batch'; END IF;
 n:=jsonb_array_length(p_rows);
 IF n NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid card batch size'; END IF;
 IF p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx' THEN RAISE EXCEPTION 'OFX filename required'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(type text,mode text,hash text,description text,external_id text,movement_date date,value numeric,category_id uuid,order_id uuid,entry_id uuid,movement_id uuid,contact_id uuid)
 WHERE type IS DISTINCT FROM 'pagar' OR mode IS DISTINCT FROM 'new' OR nullif(btrim(external_id),'') IS NULL OR length(external_id)>512 OR description IS NULL OR length(description)>1000 OR category_id IS NULL OR order_id IS NOT NULL OR entry_id IS NOT NULL OR movement_id IS NOT NULL OR contact_id IS NOT NULL
 OR hash IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,movement_date,value,'pagar',description,external_id)) THEN RAISE EXCEPTION 'invalid card purchase identity'; END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_rows) x(hash text))<>n THEN RAISE EXCEPTION 'duplicate card hash'; END IF;
 -- Protect the precheck from concurrent legacy writes. Do not wait; laboratory
 -- evidence does not prove the production latency or prevent later legacy writes.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'cartao' THEN RAISE EXCEPTION 'invalid card account'; END IF;
 SELECT count(*) INTO m_before FROM public.financial_movements;
 SELECT count(*) INTO before_entries FROM public.financial_entries;
 -- Validate every selected fact against the PREEXISTING ledger before inserting.
 -- Distinct valid FITIDs on same day/amount within a single OFX are not duplicates.
 -- Existing similar facts with different hashes are ambiguous across formats.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(hash text,description text,external_id text,movement_date date,value numeric,category_id uuid) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'invalid card category'; END IF;
  SELECT * INTO e FROM public.financial_entries WHERE import_hash=r.hash;
  IF e.id IS NOT NULL THEN
   IF e.account_id IS DISTINCT FROM p_account OR e.type<>'pagar' OR e.value<>r.value OR coalesce(e.import_transaction_date,e.due_date)<>r.movement_date OR e.lifecycle_status<>'active' OR e.import_source IS DISTINCT FROM 'extrato_cartao' THEN RAISE EXCEPTION 'card hash conflict'; END IF;
  ELSIF EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.account_id IS NOT DISTINCT FROM p_account AND z.type='pagar' AND z.lifecycle_status='active' AND coalesce(z.import_transaction_date,z.due_date) BETWEEN r.movement_date-7 AND r.movement_date+7 AND z.value=r.value)
  THEN RAISE EXCEPTION 'possible existing card purchase requires review'; END IF;
 END LOOP;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(hash text,description text,external_id text,movement_date date,value numeric,category_id uuid) ORDER BY hash LOOP
  SELECT id INTO item_id FROM public.financial_entries WHERE import_hash=r.hash;
  replay:=item_id IS NOT NULL;
  IF NOT replay THEN
   INSERT INTO public.financial_entries(type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('pagar',r.description,r.value,0,r.movement_date,r.movement_date,p_account,r.category_id,'Compra no cartão — importada via extrato','extrato_cartao',p_file_name,'ofx',now(),auth.uid()::text,r.hash,r.hash,r.movement_date,r.movement_date)
   RETURNING id INTO item_id;
   IF NOT EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.id=item_id AND z.value=r.value AND z.value_paid=0 AND z.payment_date IS NULL AND NOT z.is_conciliated AND z.account_id=p_account AND z.category_id=r.category_id AND z.import_hash=r.hash) THEN RAISE EXCEPTION 'card purchase readback mismatch'; END IF;
   new_count:=new_count+1;
  END IF;
  output:=output||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'replayed',replay,'movement_id',NULL));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries)<>before_entries+new_count OR (SELECT count(*) FROM public.financial_movements)<>m_before OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'card batch changed cash or unexpected facts'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-card-v1','count',n,'new_count',new_count,'rows',output);
END $card$;
