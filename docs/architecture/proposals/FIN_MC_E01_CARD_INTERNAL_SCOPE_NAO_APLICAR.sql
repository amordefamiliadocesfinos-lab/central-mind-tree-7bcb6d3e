-- Candidate only. Exact live definitions + source hash guards. Preserve G3 authorization, review and receipt.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='agent_apply_reviewed_residual' AND md5(pg_get_functiondef(p.oid))='cb729920eb29cf256f176c01d5e74a1c') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.agent_apply_reviewed_residual'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.agent_apply_reviewed_residual(p_actor uuid, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE q fin_e3_card_private.reviewed_residuals%ROWTYPE; r record; e public.financial_entries%ROWTYPE; out_rows jsonb:='[]'; b jsonb; before_count bigint; before_moves bigint; new_count int:=0; item_id uuid;
BEGIN
 PERFORM finance_agent_private.lock_owner(p_actor);
 SELECT * INTO q FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id AND actor_id=p_actor AND session_id IS NULL AND owner_capability_id IS NOT NULL FOR UPDATE;
 IF q.id IS NULL THEN RAISE EXCEPTION 'protected residual approval required'; END IF;
 IF q.owner_capability_id IS NOT NULL THEN
  IF finance_agent_private.lock_owner(p_actor) IS DISTINCT FROM q.owner_capability_id THEN RAISE EXCEPTION 'owner financial authority required'; END IF;
 ELSE
  IF q.approved_until<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=q.actor_id AND g.account_id=q.account_id AND g.enabled AND g.expires_at=q.approved_until AND g.expires_at>clock_timestamp())
  THEN RAISE EXCEPTION 'protected residual approval required'; END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=q.account_id) THEN RAISE EXCEPTION 'business card required' USING ERRCODE='42501'; END IF;
 IF q.receipt IS NOT NULL THEN RETURN q.receipt||jsonb_build_object('replayed',true); END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=q.account_id AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 IF (CASE WHEN q.owner_capability_id IS NOT NULL THEN fin_e3_card_private.owner_residual_snapshot(q.account_id,q.payload) ELSE fin_e3_card_private.residual_snapshot(q.account_id,q.payload) END) IS DISTINCT FROM q.ledger_snapshot THEN RAISE EXCEPTION 'reviewed candidate snapshot changed'; END IF;
 SELECT count(*) INTO before_count FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 SELECT count(*) INTO before_moves FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 SELECT jsonb_object_agg(id,current_balance) INTO b FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 FOR r IN SELECT * FROM jsonb_to_recordset(q.payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'reviewed category changed'; END IF;
  IF r.mode='new' THEN
   INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',r.description,r.amount,0,coalesce(r.due_date,r.source_date),coalesce(r.due_date,r.source_date),q.account_id,r.category_id,'Compra OFX — revisão explícita aprovada','extrato_cartao',q.file_name,'ofx',clock_timestamp(),p_actor::text,r.hash,r.hash,r.source_date,r.source_date) RETURNING id INTO item_id;
   new_count:=new_count+1;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=r.entry_id FOR UPDATE;
   IF e.id IS NULL OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' THEN
    -- The explicit target is in the snapshot, but another identical manual
    -- obligation could have appeared outside the source-date window.
    IF e.purchase_order_id IS NULL AND (SELECT count(*) FROM public.financial_entries m
      WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=q.account_id
      AND m.purchase_order_id IS NULL AND m.order_id IS NULL
      AND m.import_hash IS NULL AND m.import_source IS NULL
      AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
      AND lower(btrim(m.description))=lower(btrim(r.description))
      AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
      AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=m.context_id AND fm.entry_id=m.id))<>1
    THEN RAISE EXCEPTION 'reviewed manual link no longer unique'; END IF;
    UPDATE public.financial_entries SET account_id=q.account_id,category_id=r.category_id,import_source='extrato_cartao',import_file_name=q.file_name,import_file_type='ofx',imported_at=clock_timestamp(),imported_by=p_actor::text,import_hash=r.hash,import_external_id=r.hash,import_transaction_date=r.source_date,updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
   ELSE
    UPDATE public.financial_entries SET due_date=r.due_date,import_transaction_date=r.source_date,competence_date=coalesce(e.competence_date,r.source_date),updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
   END IF;
   item_id:=e.id;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=item_id AND account_id=q.account_id AND import_hash=r.hash AND import_transaction_date=r.source_date AND value=r.amount AND value_paid=0 AND payment_date IS NULL AND NOT is_conciliated AND lifecycle_status='active' AND (r.due_date IS NULL OR due_date=r.due_date)) THEN RAISE EXCEPTION 'residual readback mismatch'; END IF;
  IF r.mode='link' AND NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=item_id AND purchase_order_id IS NOT DISTINCT FROM e.purchase_order_id AND order_id IS NOT DISTINCT FROM e.order_id AND description=e.description AND due_date=e.due_date) THEN RAISE EXCEPTION 'purchase link changed canonical obligation'; END IF;
  out_rows:=out_rows||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'mode',r.mode));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>before_count+new_count OR (SELECT count(*) FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>before_moves OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid) IS DISTINCT FROM b THEN RAISE EXCEPTION 'reviewed residual changed cash or unexpected facts'; END IF;
 q.receipt:=jsonb_build_object('contract','fin-op02-reviewed-v1','id',q.id,'rows',out_rows,'new_count',new_count,'replayed',false);
 IF q.owner_capability_id IS NOT NULL THEN
  q.receipt:=q.receipt||jsonb_build_object('confirmed_by',p_actor,'authority_kind','owner_capability','authority_id',q.owner_capability_id);
 END IF;
 UPDATE fin_e3_card_private.reviewed_residuals SET applied_at=clock_timestamp(),receipt=q.receipt WHERE id=q.id;
 RETURN q.receipt;
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='agent_prepare_owner_residual' AND md5(pg_get_functiondef(p.oid))='c49281c52f1047923785bc3542527813') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.agent_prepare_owner_residual'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.agent_prepare_owner_residual(p_actor uuid, p_id uuid, p_account uuid, p_file_name text, p_file_digest text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE cap uuid; prior fin_e3_card_private.reviewed_residuals%ROWTYPE; snap jsonb; r record; e public.financial_entries%ROWTYPE; sess uuid;
BEGIN
 cap:=finance_agent_private.lock_owner(p_actor);
 IF cap IS NULL THEN RAISE EXCEPTION 'owner financial authority required'; END IF;
 sess:=NULL;
 IF p_id IS NULL OR p_account IS NULL OR p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx'
 OR p_file_digest IS NULL OR p_file_digest !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_payload) IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'invalid reviewed residual request'; END IF;
 IF jsonb_array_length(p_payload) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid residual batch size'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 SELECT * INTO prior FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id FOR UPDATE;
 IF prior.id IS NOT NULL THEN
  IF prior.owner_capability_id IS DISTINCT FROM cap OR prior.actor_id IS DISTINCT FROM p_actor OR prior.session_id IS DISTINCT FROM sess OR prior.account_id IS DISTINCT FROM p_account
   OR prior.file_digest IS DISTINCT FROM p_file_digest OR prior.file_name IS DISTINCT FROM p_file_name OR prior.payload IS DISTINCT FROM p_payload
  THEN RAISE EXCEPTION 'reviewed residual request conflict'; END IF;
  RETURN jsonb_build_object('id',p_id,'replayed',true);
 END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_payload) x(hash text))<>jsonb_array_length(p_payload)
 OR EXISTS(SELECT entry_id FROM jsonb_to_recordset(p_payload) x(entry_id uuid) WHERE entry_id IS NOT NULL GROUP BY entry_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'duplicate reviewed residual identity'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) LOOP
  IF r.mode IS NULL OR r.mode NOT IN('new','link','date') OR nullif(btrim(r.external_id),'') IS NULL OR length(r.external_id)>512
  OR r.description IS NULL OR length(r.description)>1000 OR r.hash IS NULL OR r.hash IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,r.source_date,r.amount,'pagar',r.description,r.external_id)
  OR (r.due_date IS NOT NULL AND r.due_date<r.source_date) OR (r.mode IN('new','date') AND r.due_date IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos'))
  THEN RAISE EXCEPTION 'invalid reviewed residual identity'; END IF;
  IF r.mode='new' THEN
   IF r.entry_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash) THEN RAISE EXCEPTION 'existing reviewed identity'; END IF;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=r.entry_id;
   IF e.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>'pagar' OR e.value<>r.amount OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' AND (e.order_id IS NOT NULL OR (e.account_id IS NOT NULL AND e.account_id<>p_account)
    OR (e.purchase_order_id IS NULL AND (
      e.account_id IS DISTINCT FROM p_account
      OR e.category_id IS DISTINCT FROM r.category_id
      OR r.due_date IS NULL OR e.due_date IS DISTINCT FROM r.due_date
      OR lower(btrim(e.description)) IS DISTINCT FROM lower(btrim(r.description))
      OR (SELECT count(*) FROM public.financial_entries m
          WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=p_account
          AND m.purchase_order_id IS NULL AND m.order_id IS NULL
          AND m.import_hash IS NULL AND m.import_source IS NULL
          AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
          AND lower(btrim(m.description))=lower(btrim(r.description))
          AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
          AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=m.context_id AND fm.entry_id=m.id))<>1))
    OR e.import_hash IS NOT NULL OR e.import_source IS NOT NULL OR (e.category_id IS NOT NULL AND e.category_id<>r.category_id)
    OR (r.due_date IS NOT NULL AND r.due_date<>e.due_date) OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash))
   THEN RAISE EXCEPTION 'reviewed purchase link mismatch'; END IF;
   IF r.mode='date' AND (e.purchase_order_id IS NOT NULL OR e.account_id IS DISTINCT FROM p_account OR e.import_hash IS DISTINCT FROM r.hash OR e.import_source IS DISTINCT FROM 'extrato_cartao'
    OR coalesce(e.import_transaction_date,e.due_date)<>r.source_date OR e.category_id IS DISTINCT FROM r.category_id)
   THEN RAISE EXCEPTION 'reviewed due date target mismatch'; END IF;
  END IF;
 END LOOP;

 snap:=fin_e3_card_private.owner_residual_snapshot(p_account,p_payload);
 INSERT INTO fin_e3_card_private.reviewed_residuals(id,authorization_request_id,actor_id,session_id,account_id,file_name,file_digest,payload,ledger_snapshot,decision_ref,approved_until,owner_capability_id)
 VALUES(p_id,NULL,p_actor,sess,p_account,p_file_name,p_file_digest,p_payload,snap,'owner exact review proposal; confirmation at apply',NULL,cap);
 RETURN jsonb_build_object('id',p_id,'replayed',false);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='apply_reviewed_residual' AND md5(pg_get_functiondef(p.oid))='74a3c89864ffa1aa7a928cb7f1054aee') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.apply_reviewed_residual'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.apply_reviewed_residual(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE q fin_e3_card_private.reviewed_residuals%ROWTYPE; r record; e public.financial_entries%ROWTYPE; out_rows jsonb:='[]'; b jsonb; before_count bigint; before_moves bigint; new_count int:=0; item_id uuid;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 SELECT * INTO q FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id AND actor_id=auth.uid() AND session_id::text=auth.jwt()->>'session_id' FOR UPDATE;
 IF q.id IS NULL THEN RAISE EXCEPTION 'protected residual approval required'; END IF;
 IF q.owner_capability_id IS NOT NULL THEN
  IF fin_e3_card_private.lock_owner_capability() IS DISTINCT FROM q.owner_capability_id THEN RAISE EXCEPTION 'owner financial authority required'; END IF;
 ELSE
  IF q.approved_until<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=q.actor_id AND g.account_id=q.account_id AND g.enabled AND g.expires_at=q.approved_until AND g.expires_at>clock_timestamp())
  THEN RAISE EXCEPTION 'protected residual approval required'; END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=q.account_id) THEN RAISE EXCEPTION 'business card required' USING ERRCODE='42501'; END IF;
 IF q.receipt IS NOT NULL THEN RETURN q.receipt||jsonb_build_object('replayed',true); END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=q.account_id AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 IF (CASE WHEN q.owner_capability_id IS NOT NULL THEN fin_e3_card_private.owner_residual_snapshot(q.account_id,q.payload) ELSE fin_e3_card_private.residual_snapshot(q.account_id,q.payload) END) IS DISTINCT FROM q.ledger_snapshot THEN RAISE EXCEPTION 'reviewed candidate snapshot changed'; END IF;
 SELECT count(*) INTO before_count FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 SELECT count(*) INTO before_moves FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 SELECT jsonb_object_agg(id,current_balance) INTO b FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 FOR r IN SELECT * FROM jsonb_to_recordset(q.payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'reviewed category changed'; END IF;
  IF r.mode='new' THEN
   INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',r.description,r.amount,0,coalesce(r.due_date,r.source_date),coalesce(r.due_date,r.source_date),q.account_id,r.category_id,'Compra OFX — revisão explícita aprovada','extrato_cartao',q.file_name,'ofx',clock_timestamp(),auth.uid()::text,r.hash,r.hash,r.source_date,r.source_date) RETURNING id INTO item_id;
   new_count:=new_count+1;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=r.entry_id FOR UPDATE;
   IF e.id IS NULL OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' THEN
    -- The explicit target is in the snapshot, but another identical manual
    -- obligation could have appeared outside the source-date window.
    IF e.purchase_order_id IS NULL AND (SELECT count(*) FROM public.financial_entries m
      WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=q.account_id
      AND m.purchase_order_id IS NULL AND m.order_id IS NULL
      AND m.import_hash IS NULL AND m.import_source IS NULL
      AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
      AND lower(btrim(m.description))=lower(btrim(r.description))
      AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
      AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=m.context_id AND fm.entry_id=m.id))<>1
    THEN RAISE EXCEPTION 'reviewed manual link no longer unique'; END IF;
    -- Owner-reviewed correction of a purchase invoice due date, without changing value or structural identity.
    IF e.purchase_order_id IS NOT NULL AND r.due_date IS NOT NULL AND e.due_date<>r.due_date THEN
      IF q.owner_capability_id IS NULL OR abs(e.due_date-r.due_date)>45 THEN RAISE EXCEPTION 'purchase due date correction requires owner review'; END IF;
      PERFORM set_config('app.purchase_regularization_authorized','1',true);
      UPDATE public.financial_entries SET original_due_date=coalesce(original_due_date,due_date),due_date=r.due_date,
        notes=concat_ws(E'\n',notes,format('FIN-02: vencimento da parcela corrigido de %s para %s pela fatura confirmada.',e.due_date,r.due_date)) WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
      PERFORM set_config('app.purchase_regularization_authorized','0',true);
    END IF;
    UPDATE public.financial_entries SET account_id=q.account_id,payment_method=CASE WHEN purchase_order_id IS NOT NULL THEN 'cartao' ELSE payment_method END,category_id=r.category_id,import_source='extrato_cartao',import_file_name=q.file_name,import_file_type='ofx',imported_at=clock_timestamp(),imported_by=auth.uid()::text,import_hash=r.hash,import_external_id=r.hash,import_transaction_date=r.source_date,updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
   ELSE
    UPDATE public.financial_entries SET due_date=r.due_date,import_transaction_date=r.source_date,competence_date=coalesce(e.competence_date,r.source_date),updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
   END IF;
   item_id:=e.id;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=item_id AND account_id=q.account_id AND import_hash=r.hash AND import_transaction_date=r.source_date AND value=r.amount AND value_paid=0 AND payment_date IS NULL AND NOT is_conciliated AND lifecycle_status='active' AND (r.due_date IS NULL OR due_date=r.due_date)) THEN RAISE EXCEPTION 'residual readback mismatch'; END IF;
  IF r.mode='link' AND NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=item_id AND purchase_order_id IS NOT DISTINCT FROM e.purchase_order_id AND order_id IS NOT DISTINCT FROM e.order_id AND description=e.description AND due_date=coalesce(r.due_date,e.due_date)) THEN RAISE EXCEPTION 'purchase link changed canonical obligation'; END IF;
  out_rows:=out_rows||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'mode',r.mode));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>before_count+new_count OR (SELECT count(*) FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>before_moves OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid) IS DISTINCT FROM b THEN RAISE EXCEPTION 'reviewed residual changed cash or unexpected facts'; END IF;
 q.receipt:=jsonb_build_object('contract','fin-op02-reviewed-v1','id',q.id,'rows',out_rows,'new_count',new_count,'replayed',false);
 IF q.owner_capability_id IS NOT NULL THEN
  q.receipt:=q.receipt||jsonb_build_object('confirmed_by',auth.uid(),'authority_kind','owner_capability','authority_id',q.owner_capability_id);
 END IF;
 UPDATE fin_e3_card_private.reviewed_residuals SET applied_at=clock_timestamp(),receipt=q.receipt WHERE id=q.id;
 RETURN q.receipt;
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='approve_authorization_request' AND md5(pg_get_functiondef(p.oid))='a9ac8e0787403d4714b519e1b073f3a8') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.approve_authorization_request'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.approve_authorization_request(p_request uuid, p_expected_actor uuid, p_expected_account uuid, p_decision text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE v_request fin_e3_card_private.authorization_requests%ROWTYPE; v_now timestamptz; v_until timestamptz;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' THEN RAISE EXCEPTION 'trusted database administration required'; END IF;
 IF p_request IS NULL OR p_expected_actor IS NULL OR p_expected_account IS NULL OR p_decision IS NULL OR btrim(p_decision)='' OR length(p_decision)>500 THEN RAISE EXCEPTION 'explicit owner decision required'; END IF;
 SELECT * INTO v_request FROM fin_e3_card_private.authorization_requests WHERE id=p_request FOR UPDATE;
 IF v_request.id IS NULL OR v_request.actor_id IS DISTINCT FROM p_expected_actor OR v_request.account_id IS DISTINCT FROM p_expected_account THEN RAISE EXCEPTION 'authorization request scope mismatch'; END IF;
 IF v_request.approved_at IS NOT NULL THEN
  IF v_request.decision_ref IS DISTINCT FROM p_decision THEN RAISE EXCEPTION 'authorization decision mismatch'; END IF;
  RETURN jsonb_build_object('request_id',v_request.id,'account_id',v_request.account_id,'expires_at',v_request.approved_until,'replayed',true);
 END IF;
 v_now:=clock_timestamp(); v_until:=v_now+interval '1 hour';
 IF v_request.request_expires_at<=v_now OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=v_request.actor_id AND u.is_anonymous IS FALSE)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=v_request.session_id AND s.user_id=v_request.actor_id AND (s.not_after IS NULL OR s.not_after>v_now))
 OR (SELECT count(*) FROM public.app_users a WHERE a.auth_user_id=v_request.actor_id AND a.is_active)<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=v_request.actor_id AND a.is_active AND a.role='Administrador' AND a.access_model='legacy')
 OR NOT EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=v_request.account_id AND a.is_active AND a.type='cartao') THEN RAISE EXCEPTION 'authorization request no longer eligible'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:card-request:'||v_request.actor_id::text||':'||v_request.account_id::text,0));
 IF EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=v_request.actor_id AND g.account_id=v_request.account_id AND g.enabled AND g.expires_at>v_now) THEN RAISE EXCEPTION 'active authorization already exists'; END IF;
 INSERT INTO fin_e3_card_private.authorizations(actor_id,account_id,decision_ref,expires_at,enabled)
 VALUES(v_request.actor_id,v_request.account_id,p_decision,v_until,true)
 ON CONFLICT(actor_id,account_id) DO UPDATE SET decision_ref=EXCLUDED.decision_ref,expires_at=EXCLUDED.expires_at,enabled=true;
 UPDATE fin_e3_card_private.authorization_requests SET approved_at=v_now,approved_until=v_until,decision_ref=p_decision WHERE id=p_request;
 RETURN jsonb_build_object('request_id',v_request.id,'account_id',v_request.account_id,'expires_at',v_until,'replayed',false);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='import_purchases' AND md5(pg_get_functiondef(p.oid))='c1134aadd1f510d7d5125e3da0e36bc9') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.import_purchases'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.import_purchases(p_account uuid, p_file_name text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE r record; a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 owner_cap uuid; approval fin_e3_card_private.authorizations%ROWTYPE; output jsonb:='[]'; n integer; m_before bigint;
 new_count integer:=0; before_entries bigint; item_id uuid; replay boolean;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 owner_cap:=fin_e3_card_private.lock_owner_capability();
 IF owner_cap IS NULL THEN
  SELECT * INTO approval FROM fin_e3_card_private.authorizations WHERE actor_id=auth.uid() AND account_id=p_account AND enabled AND expires_at>clock_timestamp() FOR SHARE;
  IF approval.actor_id IS NULL THEN RAISE EXCEPTION 'protected card authorization required'; END IF;
 END IF;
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
 SELECT * INTO a FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'cartao' THEN RAISE EXCEPTION 'invalid card account'; END IF;
 SELECT count(*) INTO m_before FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 SELECT count(*) INTO before_entries FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 -- Validate every selected fact against the PREEXISTING ledger before inserting.
 -- Distinct valid FITIDs on same day/amount within a single OFX are not duplicates.
 -- Existing similar facts with different hashes are ambiguous across formats.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(hash text,description text,external_id text,movement_date date,value numeric,category_id uuid) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'invalid card category'; END IF;
  SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND import_hash=r.hash;
  IF e.id IS NOT NULL THEN
   IF e.account_id IS DISTINCT FROM p_account OR e.type<>'pagar' OR e.value<>r.value OR coalesce(e.import_transaction_date,e.due_date)<>r.movement_date OR e.lifecycle_status<>'active' OR e.import_source IS DISTINCT FROM 'extrato_cartao' THEN RAISE EXCEPTION 'card hash conflict'; END IF;
  ELSIF EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.context_id='10000000-0000-4000-8000-000000000001'::uuid AND z.account_id IS NOT DISTINCT FROM p_account AND z.type='pagar' AND z.lifecycle_status='active' AND z.value=r.value AND (coalesce(z.import_transaction_date,z.due_date) BETWEEN r.movement_date-7 AND r.movement_date+7
   OR (z.import_hash IS NULL AND z.import_source IS NULL AND z.value_paid=0 AND z.payment_date IS NULL AND lower(btrim(z.description))=lower(btrim(r.description)))))
   OR EXISTS(SELECT 1 FROM public.financial_entries z
    WHERE z.context_id='10000000-0000-4000-8000-000000000001'::uuid AND (z.account_id IS NULL OR z.account_id=p_account) AND z.purchase_order_id IS NOT NULL
      AND z.type='pagar' AND z.lifecycle_status='active' AND z.value=r.value
      AND z.import_hash IS NULL AND z.import_source IS NULL AND z.value_paid=0 AND z.payment_date IS NULL)
  THEN RAISE EXCEPTION 'possible existing card purchase requires review'; END IF;
 END LOOP;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(hash text,description text,external_id text,movement_date date,value numeric,category_id uuid) ORDER BY hash LOOP
  SELECT id INTO item_id FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND import_hash=r.hash;
  replay:=item_id IS NOT NULL;
  IF NOT replay THEN
   INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',r.description,r.value,0,r.movement_date,r.movement_date,p_account,r.category_id,'Compra no cartão — importada via extrato','extrato_cartao',p_file_name,'ofx',now(),auth.uid()::text,r.hash,r.hash,r.movement_date,r.movement_date)
   RETURNING id INTO item_id;
   IF NOT EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.context_id='10000000-0000-4000-8000-000000000001'::uuid AND z.id=item_id AND z.value=r.value AND z.value_paid=0 AND z.payment_date IS NULL AND NOT z.is_conciliated AND z.account_id=p_account AND z.category_id=r.category_id AND z.import_hash=r.hash) THEN RAISE EXCEPTION 'card purchase readback mismatch'; END IF;
   new_count:=new_count+1;
  END IF;
  output:=output||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'replayed',replay,'movement_id',NULL));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>before_entries+new_count OR (SELECT count(*) FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>m_before OR (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'card batch changed cash or unexpected facts'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-card-v1','count',n,'new_count',new_count,'rows',output);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='owner_residual_snapshot' AND md5(pg_get_functiondef(p.oid))='ceca376007f47dc60f8f3fe7da91e8ec') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.owner_residual_snapshot'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.owner_residual_snapshot(p_account uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT coalesce(jsonb_agg(to_jsonb(e)-'context_id' ORDER BY e.id),'[]'::jsonb)
 FROM public.financial_entries e
 WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload) x(hash text,source_date date,due_date date,amount numeric,entry_id uuid)
 WHERE e.id=x.entry_id OR e.import_hash=x.hash OR
 (e.lifecycle_status='active' AND e.type='pagar' AND (e.account_id=p_account OR e.account_id IS NULL)
 AND e.value=x.amount AND (coalesce(e.import_transaction_date,e.due_date) BETWEEN x.source_date-7 AND x.source_date+7 OR e.due_date=x.due_date OR (e.purchase_order_id IS NOT NULL AND abs(e.due_date-x.due_date)<=45))));
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='prepare_owner_residual' AND md5(pg_get_functiondef(p.oid))='aeb5a5f66778409af3180cedeb78bfb3') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.prepare_owner_residual'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.prepare_owner_residual(p_id uuid, p_account uuid, p_file_name text, p_file_digest text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE cap uuid; prior fin_e3_card_private.reviewed_residuals%ROWTYPE; snap jsonb; r record; e public.financial_entries%ROWTYPE; sess uuid;
BEGIN
 cap:=fin_e3_card_private.lock_owner_capability();
 IF cap IS NULL THEN RAISE EXCEPTION 'owner financial authority required'; END IF;
 sess:=(auth.jwt()->>'session_id')::uuid;
 IF p_id IS NULL OR p_account IS NULL OR p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx'
 OR p_file_digest IS NULL OR p_file_digest !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_payload) IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'invalid reviewed residual request'; END IF;
 IF jsonb_array_length(p_payload) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid residual batch size'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 SELECT * INTO prior FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id FOR UPDATE;
 IF prior.id IS NOT NULL THEN
  IF prior.owner_capability_id IS DISTINCT FROM cap OR prior.actor_id IS DISTINCT FROM auth.uid() OR prior.session_id IS DISTINCT FROM sess OR prior.account_id IS DISTINCT FROM p_account
   OR prior.file_digest IS DISTINCT FROM p_file_digest OR prior.file_name IS DISTINCT FROM p_file_name OR prior.payload IS DISTINCT FROM p_payload
  THEN RAISE EXCEPTION 'reviewed residual request conflict'; END IF;
  RETURN jsonb_build_object('id',p_id,'replayed',true);
 END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_payload) x(hash text))<>jsonb_array_length(p_payload)
 OR EXISTS(SELECT entry_id FROM jsonb_to_recordset(p_payload) x(entry_id uuid) WHERE entry_id IS NOT NULL GROUP BY entry_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'duplicate reviewed residual identity'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) LOOP
  IF r.mode IS NULL OR r.mode NOT IN('new','link','date') OR nullif(btrim(r.external_id),'') IS NULL OR length(r.external_id)>512
  OR r.description IS NULL OR length(r.description)>1000 OR r.hash IS NULL OR r.hash IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,r.source_date,r.amount,'pagar',r.description,r.external_id)
  OR (r.due_date IS NOT NULL AND r.due_date<r.source_date) OR (r.mode IN('new','date') AND r.due_date IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos'))
  THEN RAISE EXCEPTION 'invalid reviewed residual identity'; END IF;
  IF r.mode='new' THEN
   IF r.entry_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash) THEN RAISE EXCEPTION 'existing reviewed identity'; END IF;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=r.entry_id;
   IF e.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>'pagar' OR e.value<>r.amount OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' AND (e.order_id IS NOT NULL OR (e.account_id IS NOT NULL AND e.account_id<>p_account)
    OR (e.purchase_order_id IS NULL AND (
      e.account_id IS DISTINCT FROM p_account
      OR e.category_id IS DISTINCT FROM r.category_id
      OR r.due_date IS NULL OR e.due_date IS DISTINCT FROM r.due_date
      OR lower(btrim(e.description)) IS DISTINCT FROM lower(btrim(r.description))
      OR (SELECT count(*) FROM public.financial_entries m
          WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=p_account
          AND m.purchase_order_id IS NULL AND m.order_id IS NULL
          AND m.import_hash IS NULL AND m.import_source IS NULL
          AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
          AND lower(btrim(m.description))=lower(btrim(r.description))
          AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
          AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=m.context_id AND fm.entry_id=m.id))<>1))
    OR e.import_hash IS NOT NULL OR e.import_source IS NOT NULL OR (e.category_id IS NOT NULL AND e.category_id<>r.category_id)
    OR (r.due_date IS NOT NULL AND r.due_date<>e.due_date AND (e.purchase_order_id IS NULL OR abs(e.due_date-r.due_date)>45)) OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash))
   THEN RAISE EXCEPTION 'reviewed purchase link mismatch'; END IF;
   IF r.mode='date' AND (e.purchase_order_id IS NOT NULL OR e.account_id IS DISTINCT FROM p_account OR e.import_hash IS DISTINCT FROM r.hash OR e.import_source IS DISTINCT FROM 'extrato_cartao'
    OR coalesce(e.import_transaction_date,e.due_date)<>r.source_date OR e.category_id IS DISTINCT FROM r.category_id)
   THEN RAISE EXCEPTION 'reviewed due date target mismatch'; END IF;
  END IF;
 END LOOP;

 snap:=fin_e3_card_private.owner_residual_snapshot(p_account,p_payload);
 INSERT INTO fin_e3_card_private.reviewed_residuals(id,authorization_request_id,actor_id,session_id,account_id,file_name,file_digest,payload,ledger_snapshot,decision_ref,approved_until,owner_capability_id)
 VALUES(p_id,NULL,auth.uid(),sess,p_account,p_file_name,p_file_digest,p_payload,snap,'owner exact review proposal; confirmation at apply',NULL,cap);
 RETURN jsonb_build_object('id',p_id,'replayed',false);
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='prepare_reviewed_residual' AND md5(pg_get_functiondef(p.oid))='6e04482e3b834786a1cc6b1716685207') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.prepare_reviewed_residual'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.prepare_reviewed_residual(p_id uuid, p_authorization uuid, p_file_name text, p_file_digest text, p_payload jsonb, p_expected_snapshot_hash text, p_decision text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=a.account_id AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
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
  OR NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos'))
  THEN RAISE EXCEPTION 'invalid reviewed residual identity'; END IF;
  IF r.mode='new' THEN
   IF r.entry_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash) THEN RAISE EXCEPTION 'existing reviewed identity'; END IF;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=r.entry_id;
   IF e.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>'pagar' OR e.value<>r.amount OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' AND (e.order_id IS NOT NULL OR (e.account_id IS NOT NULL AND e.account_id<>a.account_id)
    OR (e.purchase_order_id IS NULL AND (
      e.account_id IS DISTINCT FROM a.account_id
      OR e.category_id IS DISTINCT FROM r.category_id
      OR r.due_date IS NULL OR e.due_date IS DISTINCT FROM r.due_date
      OR lower(btrim(e.description)) IS DISTINCT FROM lower(btrim(r.description))
      OR (SELECT count(*) FROM public.financial_entries m
          WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=a.account_id
          AND m.purchase_order_id IS NULL AND m.order_id IS NULL
          AND m.import_hash IS NULL AND m.import_source IS NULL
          AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
          AND lower(btrim(m.description))=lower(btrim(r.description))
          AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
          AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=m.context_id AND fm.entry_id=m.id))<>1))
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
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='request_authorization' AND md5(pg_get_functiondef(p.oid))='9217ef6eac584c4fa8124b0854525e6a') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.request_authorization'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.request_authorization(p_account uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_session uuid; v_request fin_e3_card_private.authorization_requests%ROWTYPE;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=p_account AND a.is_active AND a.type='cartao') THEN RAISE EXCEPTION 'invalid card account'; END IF;
 v_session:=(auth.jwt()->>'session_id')::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:card-request:'||v_actor::text||':'||p_account::text,0));
 SELECT * INTO v_request FROM fin_e3_card_private.authorization_requests WHERE actor_id=v_actor AND account_id=p_account AND session_id=v_session AND approved_at IS NULL AND request_expires_at>clock_timestamp() ORDER BY requested_at DESC LIMIT 1;
 IF v_request.id IS NULL THEN
  INSERT INTO fin_e3_card_private.authorization_requests(actor_id,account_id,session_id) VALUES(v_actor,p_account,v_session) RETURNING * INTO v_request;
 END IF;
 RETURN jsonb_build_object('contract','fin-e3-card-request-v1','request_id',v_request.id,'account_id',p_account,'expires_at',v_request.request_expires_at,'state','pending');
END $function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='residual_snapshot' AND md5(pg_get_functiondef(p.oid))='4e15376786a047397f4cc8206c10f563') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.residual_snapshot'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.residual_snapshot(p_account uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT coalesce(jsonb_agg(to_jsonb(e)-'context_id' ORDER BY e.id),'[]'::jsonb)
 FROM public.financial_entries e
 WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload) x(hash text,source_date date,amount numeric,entry_id uuid)
 WHERE e.id=x.entry_id OR e.import_hash=x.hash OR
 (e.lifecycle_status='active' AND e.type='pagar' AND (e.account_id=p_account OR e.account_id IS NULL)
 AND e.value=x.amount AND coalesce(e.import_transaction_date,e.due_date) BETWEEN x.source_date-7 AND x.source_date+7));
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='reviewed_residual_preview' AND md5(pg_get_functiondef(p.oid))='51b285d0ff6a81871de4354e60d6c179') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.reviewed_residual_preview'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.reviewed_residual_preview(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT jsonb_build_object('contract','fin-op02-reviewed-v1','id',r.id,'account_id',r.account_id,'file_name',r.file_name,'file_digest',r.file_digest,'rows',r.payload,'expires_at',r.approved_until,'receipt',r.receipt,'owner_review',r.owner_capability_id IS NOT NULL,
 'candidates',CASE WHEN r.owner_capability_id IS NOT NULL THEN (
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',e->>'id','description',e->>'description','value',e->>'value','due_date',e->>'due_date','import_transaction_date',e->>'import_transaction_date','purchase_order_id',e->>'purchase_order_id','category_id',e->>'category_id','value_paid',e->>'value_paid','payment_date',e->>'payment_date','is_conciliated',e->>'is_conciliated','account_id',e->>'account_id','import_hash',e->>'import_hash')),'[]'::jsonb)
 FROM jsonb_array_elements(r.ledger_snapshot) e
 ) ELSE '[]'::jsonb END)
 FROM fin_e3_card_private.reviewed_residuals r
 WHERE EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=r.account_id) AND r.id=p_id AND r.actor_id=auth.uid() AND r.session_id::text=auth.jwt()->>'session_id' AND fin_e3_card_private.session_admin() IS TRUE
 AND ((r.owner_capability_id IS NOT NULL AND r.owner_capability_id=fin_e3_card_private.owner_capability_id()
 AND EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=r.account_id AND a.type='cartao' AND a.is_active))
 OR (r.owner_capability_id IS NULL AND r.approved_until>now()
 AND EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=r.actor_id AND g.account_id=r.account_id AND g.enabled AND g.expires_at=r.approved_until AND g.expires_at>now())));
$function$;

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='writer_status' AND md5(pg_get_functiondef(p.oid))='d0c6f3293dda2a8e6ba9b14222ca3b16') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.writer_status'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.writer_status(p_account uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 WITH flags AS (
 SELECT fin_e3_card_private.session_admin() IS TRUE AND EXISTS(
   SELECT 1 FROM public.financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=p_account AND a.is_active AND a.type='cartao'
 ) AS eligible,
 fin_e3_card_private.owner_capability_id() IS NOT NULL AS owner_authority,
 EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=auth.uid()
 AND g.account_id=p_account AND g.enabled AND g.expires_at>now()) AS temporary
 )
 SELECT jsonb_build_object('contract','fin-e3-card-v1','account_id',p_account,
 'ready',eligible AND temporary,
 'ordinary_ready',eligible AND (owner_authority OR temporary),
 'owner_ready',eligible AND owner_authority) FROM flags;
$function$;
