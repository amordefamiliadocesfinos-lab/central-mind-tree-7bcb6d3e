-- Explicit server authority; browser G3 functions and JWT context remain unchanged.
CREATE SCHEMA finance_agent_private;
REVOKE ALL ON SCHEMA finance_agent_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE finance_agent_private.actions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor_id uuid NOT NULL CHECK(actor_id='701c0612-a2da-4a8e-b9f1-4322d801ca8c'),
 action text NOT NULL CHECK(action IN ('batch_update_categories','create_transaction','link_card_obligation')),
 idempotency_key text, request_hash text NOT NULL, summary jsonb NOT NULL,
 affected_count integer NOT NULL CHECK(affected_count>=0), receipt jsonb NOT NULL,
 UNIQUE(actor_id,idempotency_key)
);
ALTER TABLE finance_agent_private.actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON finance_agent_private.actions FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION finance_agent_private.lock_owner(p_actor uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $owner$
DECLARE cap uuid;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role'
 OR p_actor IS DISTINCT FROM '701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='server owner authority required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_actor AND is_anonymous IS FALSE)
 OR (SELECT count(*) FROM public.app_users WHERE auth_user_id=p_actor AND is_active)<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=p_actor AND is_active AND role='Administrador' AND access_model='legacy')
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner identity inactive'; END IF;
 SELECT id INTO cap FROM public.app_admin_capabilities WHERE auth_user_id=p_actor
 AND capability='finance_g3_owner' AND active AND revoked_at IS NULL FOR SHARE;
 IF cap IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner capability inactive'; END IF;
 RETURN cap;
END $owner$;
REVOKE ALL ON FUNCTION finance_agent_private.lock_owner(uuid) FROM PUBLIC,anon,authenticated,service_role;
-- NULL represents a server review, never a fabricated browser session.
ALTER TABLE fin_e3_card_private.reviewed_residuals ALTER COLUMN session_id DROP NOT NULL;
ALTER TABLE fin_e3_card_private.reviewed_residuals ADD CONSTRAINT agent_review_owner_only
 CHECK(session_id IS NOT NULL OR (owner_capability_id IS NOT NULL AND authorization_request_id IS NULL));
-- Copies of the 0027 validation algorithms with explicit actor authority.
-- No set_config(request.jwt.claims), JWT impersonation, or changes to session_admin.
CREATE OR REPLACE FUNCTION fin_e3_card_private.agent_prepare_owner_residual(p_actor uuid,p_id uuid,p_account uuid,p_file_name text,p_file_digest text,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $prepare_owner$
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
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_account AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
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
  OR NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos'))
  THEN RAISE EXCEPTION 'invalid reviewed residual identity'; END IF;
  IF r.mode='new' THEN
   IF r.entry_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash) THEN RAISE EXCEPTION 'existing reviewed identity'; END IF;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE id=r.entry_id;
   IF e.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>'pagar' OR e.value<>r.amount OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' AND (e.order_id IS NOT NULL OR (e.account_id IS NOT NULL AND e.account_id<>p_account)
    OR (e.purchase_order_id IS NULL AND (
      e.account_id IS DISTINCT FROM p_account
      OR e.category_id IS DISTINCT FROM r.category_id
      OR r.due_date IS NULL OR e.due_date IS DISTINCT FROM r.due_date
      OR lower(btrim(e.description)) IS DISTINCT FROM lower(btrim(r.description))
      OR (SELECT count(*) FROM public.financial_entries m
          WHERE m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=p_account
          AND m.purchase_order_id IS NULL AND m.order_id IS NULL
          AND m.import_hash IS NULL AND m.import_source IS NULL
          AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
          AND lower(btrim(m.description))=lower(btrim(r.description))
          AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
          AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.entry_id=m.id))<>1))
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
END $prepare_owner$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.agent_apply_reviewed_residual(p_actor uuid,p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $apply$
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
 IF q.receipt IS NOT NULL THEN RETURN q.receipt||jsonb_build_object('replayed',true); END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=q.account_id AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 IF (CASE WHEN q.owner_capability_id IS NOT NULL THEN fin_e3_card_private.owner_residual_snapshot(q.account_id,q.payload) ELSE fin_e3_card_private.residual_snapshot(q.account_id,q.payload) END) IS DISTINCT FROM q.ledger_snapshot THEN RAISE EXCEPTION 'reviewed candidate snapshot changed'; END IF;
 SELECT count(*) INTO before_count FROM public.financial_entries;
 SELECT count(*) INTO before_moves FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO b FROM public.financial_accounts;
 FOR r IN SELECT * FROM jsonb_to_recordset(q.payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'reviewed category changed'; END IF;
  IF r.mode='new' THEN
   INSERT INTO public.financial_entries(type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('pagar',r.description,r.amount,0,coalesce(r.due_date,r.source_date),coalesce(r.due_date,r.source_date),q.account_id,r.category_id,'Compra OFX — revisão explícita aprovada','extrato_cartao',q.file_name,'ofx',clock_timestamp(),p_actor::text,r.hash,r.hash,r.source_date,r.source_date) RETURNING id INTO item_id;
   new_count:=new_count+1;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE id=r.entry_id FOR UPDATE;
   IF e.id IS NULL OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' THEN
    -- The explicit target is in the snapshot, but another identical manual
    -- obligation could have appeared outside the source-date window.
    IF e.purchase_order_id IS NULL AND (SELECT count(*) FROM public.financial_entries m
      WHERE m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=q.account_id
      AND m.purchase_order_id IS NULL AND m.order_id IS NULL
      AND m.import_hash IS NULL AND m.import_source IS NULL
      AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
      AND lower(btrim(m.description))=lower(btrim(r.description))
      AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
      AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.entry_id=m.id))<>1
    THEN RAISE EXCEPTION 'reviewed manual link no longer unique'; END IF;
    UPDATE public.financial_entries SET account_id=q.account_id,category_id=r.category_id,import_source='extrato_cartao',import_file_name=q.file_name,import_file_type='ofx',imported_at=clock_timestamp(),imported_by=p_actor::text,import_hash=r.hash,import_external_id=r.hash,import_transaction_date=r.source_date,updated_at=now() WHERE id=e.id;
   ELSE
    UPDATE public.financial_entries SET due_date=r.due_date,import_transaction_date=r.source_date,competence_date=coalesce(e.competence_date,r.source_date),updated_at=now() WHERE id=e.id;
   END IF;
   item_id:=e.id;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=item_id AND account_id=q.account_id AND import_hash=r.hash AND import_transaction_date=r.source_date AND value=r.amount AND value_paid=0 AND payment_date IS NULL AND NOT is_conciliated AND lifecycle_status='active' AND (r.due_date IS NULL OR due_date=r.due_date)) THEN RAISE EXCEPTION 'residual readback mismatch'; END IF;
  IF r.mode='link' AND NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=item_id AND purchase_order_id IS NOT DISTINCT FROM e.purchase_order_id AND order_id IS NOT DISTINCT FROM e.order_id AND description=e.description AND due_date=e.due_date) THEN RAISE EXCEPTION 'purchase link changed canonical obligation'; END IF;
  out_rows:=out_rows||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'mode',r.mode));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries)<>before_count+new_count OR (SELECT count(*) FROM public.financial_movements)<>before_moves OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM b THEN RAISE EXCEPTION 'reviewed residual changed cash or unexpected facts'; END IF;
 q.receipt:=jsonb_build_object('contract','fin-op02-reviewed-v1','id',q.id,'rows',out_rows,'new_count',new_count,'replayed',false);
 IF q.owner_capability_id IS NOT NULL THEN
  q.receipt:=q.receipt||jsonb_build_object('confirmed_by',p_actor,'authority_kind','owner_capability','authority_id',q.owner_capability_id);
 END IF;
 UPDATE fin_e3_card_private.reviewed_residuals SET applied_at=clock_timestamp(),receipt=q.receipt WHERE id=q.id;
 RETURN q.receipt;
END $apply$;
REVOKE ALL ON FUNCTION fin_e3_card_private.agent_prepare_owner_residual(uuid,uuid,uuid,text,text,jsonb),fin_e3_card_private.agent_apply_reviewed_residual(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.finance_agent_dispatch_v1(p_actor uuid,p_action text,p_payload jsonb,p_idempotency_key text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $rpc$
DECLARE cap uuid; req text; prior finance_agent_private.actions%ROWTYPE; result jsonb; affected int:=0;
 item record; e public.financial_entries%ROWTYPE; a public.financial_accounts%ROWTYPE;
 rows_json jsonb; rid uuid; tid uuid; n int; lim int; offst int;
BEGIN
 cap:=finance_agent_private.lock_owner(p_actor);
 IF p_action IS NULL OR p_action NOT IN ('list_reference_data','query_uncategorized','batch_update_categories','create_transaction','link_card_obligation')
 OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid action or payload'; END IF;
 IF p_idempotency_key IS NOT NULL AND (length(p_idempotency_key) NOT BETWEEN 8 AND 128 OR p_idempotency_key !~ '^[A-Za-z0-9_.:-]+$')
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid idempotency key'; END IF;
 IF p_action IN ('create_transaction','link_card_obligation') AND p_idempotency_key IS NULL
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='idempotency key required'; END IF;
 IF p_action IN ('batch_update_categories','create_transaction','link_card_obligation') THEN
  req:=encode(sha256(convert_to(jsonb_build_object('action',p_action,'payload',p_payload)::text,'UTF8')),'hex');
  IF p_idempotency_key IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text||p_idempotency_key,0));
   SELECT * INTO prior FROM finance_agent_private.actions WHERE actor_id=p_actor AND idempotency_key=p_idempotency_key;
   IF prior.id IS NOT NULL THEN
    IF prior.action<>p_action OR prior.request_hash<>req THEN RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='idempotency conflict'; END IF;
    RETURN prior.receipt||jsonb_build_object('replayed',true);
   END IF;
  END IF;
 END IF;
 lim:=coalesce((p_payload->>'limit')::int,100); offst:=coalesce((p_payload->>'offset')::int,0);
 IF lim NOT BETWEEN 1 AND 500 OR offst NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid pagination'; END IF;
 IF p_action='list_reference_data' THEN
  SELECT jsonb_build_object('accounts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'type',type,'owner_ready',type='cartao')),'[]') FROM public.financial_accounts WHERE is_active),
   'categories',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'type',type)),'[]') FROM public.financial_categories WHERE is_active),
   'open_obligations',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') FROM (
    SELECT f.id,f.description,f.value,f.due_date,f.account_id,f.category_id,f.purchase_order_id,f.purchase_installment_number,p.internal_purchase_number
    FROM public.financial_entries f LEFT JOIN public.purchase_orders p ON p.id=f.purchase_order_id
    WHERE f.lifecycle_status='active' AND f.type='pagar' AND f.value_paid=0 AND f.payment_date IS NULL AND NOT f.is_conciliated
     AND f.import_hash IS NULL AND NOT EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.entry_id=f.id)
    ORDER BY f.due_date,f.id LIMIT lim OFFSET offst) x),'limit',lim,'offset',offst) INTO result;
  RETURN result;
 ELSIF p_action='query_uncategorized' THEN
  IF p_payload->>'from_date' IS NOT NULL AND p_payload->>'to_date' IS NOT NULL AND (p_payload->>'from_date')::date>(p_payload->>'to_date')::date
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid date range'; END IF;
  SELECT jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(x)),'[]'),'limit',lim,'offset',offst) INTO result FROM (
   SELECT id,due_date,import_transaction_date,description,value,type,account_id FROM public.financial_entries
   WHERE category_id IS NULL AND lifecycle_status='active'
    AND (p_payload->>'from_date' IS NULL OR due_date>=(p_payload->>'from_date')::date)
    AND (p_payload->>'to_date' IS NULL OR due_date<=(p_payload->>'to_date')::date)
    AND (p_payload->>'account_id' IS NULL OR account_id=(p_payload->>'account_id')::uuid)
   ORDER BY due_date,id LIMIT lim OFFSET offst) x;
  RETURN result;
 ELSIF p_action='batch_update_categories' THEN
  IF jsonb_typeof(p_payload->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='items required'; END IF;
  n:=jsonb_array_length(p_payload->'items');
  IF n NOT BETWEEN 1 AND 300 OR (SELECT count(DISTINCT transaction_id) FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid))<>n
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid or duplicate batch'; END IF;
  -- Same ordering and lock mode as G3: excludes legacy writers and category deactivation.
  LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.financial_categories IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  FOR item IN SELECT * FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,category_id uuid,context text) ORDER BY transaction_id LOOP
   SELECT * INTO e FROM public.financial_entries WHERE id=item.transaction_id FOR UPDATE;
   IF e.id IS NULL OR e.lifecycle_status<>'active' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid transaction'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.financial_categories WHERE id=item.category_id AND is_active AND type IN(e.type,'ambos'))
   THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid category'; END IF;
   -- Categorization must not invalidate the G3 import identity or settled facts.
   IF e.import_source='extrato_cartao' OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
    OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id)
   THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='protected or settled transaction'; END IF;
  END LOOP;
  UPDATE public.financial_entries f SET category_id=x.category_id,updated_at=now()
   FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,category_id uuid) WHERE f.id=x.transaction_id;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>n THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='batch readback count mismatch'; END IF;
  result:=jsonb_build_object('affected_count',affected,'replayed',false);
 ELSIF p_action='create_transaction' THEN
  LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.financial_categories IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  SELECT * INTO a FROM public.financial_accounts WHERE id=(p_payload->>'account_id')::uuid;
  IF a.id IS NULL OR NOT a.is_active OR a.type='cartao' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='active non-card account required'; END IF;
  IF p_payload->>'type' IS NULL OR p_payload->>'type' NOT IN('pagar','receber') OR nullif(btrim(p_payload->>'description'),'') IS NULL
   OR length(p_payload->>'description')>1000 OR (p_payload->>'amount')::numeric IS NULL OR (p_payload->>'amount')::numeric<=0
   OR (p_payload->>'amount')::numeric>999999999.99 OR (p_payload->>'amount')::numeric<>round((p_payload->>'amount')::numeric,2)
   OR (p_payload->>'due_date')::date IS NULL
   OR NOT EXISTS(SELECT 1 FROM public.financial_categories WHERE id=(p_payload->>'category_id')::uuid AND is_active AND type IN(p_payload->>'type','ambos'))
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid transaction fields'; END IF;
  IF EXISTS(SELECT 1 FROM public.financial_entries WHERE lifecycle_status='active' AND account_id=a.id AND type=p_payload->>'type'
    AND value=(p_payload->>'amount')::numeric AND due_date=(p_payload->>'due_date')::date AND lower(btrim(description))=lower(btrim(p_payload->>'description')))
  THEN RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='possible duplicate transaction'; END IF;
  INSERT INTO public.financial_entries(type,description,value,value_paid,due_date,original_due_date,account_id,category_id)
   VALUES(p_payload->>'type',p_payload->>'description',(p_payload->>'amount')::numeric,0,(p_payload->>'due_date')::date,(p_payload->>'due_date')::date,a.id,(p_payload->>'category_id')::uuid) RETURNING id INTO tid;
  affected:=1; result:=jsonb_build_object('transaction_id',tid,'affected_count',1,'replayed',false);
 ELSE
  IF jsonb_typeof(p_payload->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='items required'; END IF;
  n:=jsonb_array_length(p_payload->'items');
  IF n NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid link batch'; END IF;
  LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.financial_categories IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  -- Only existing obligations, never mode=new/date, and no caller-controlled hashes.
  SELECT jsonb_agg(jsonb_build_object('mode','link','entry_id',x.transaction_id,'category_id',x.category_id,'source_date',x.source_date,
    'amount',x.amount,'description',x.description,'external_id',x.external_id,'due_date',x.due_date,
    'hash',fin_e3_card_private.statement_hash((p_payload->>'account_id')::uuid,x.source_date,x.amount,'pagar',x.description,x.external_id)))
   INTO rows_json FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,category_id uuid,source_date date,amount numeric,description text,external_id text,due_date date);
  -- Require caller's reviewed due date, positive cent amount and explicit target for every row.
  IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,due_date date,source_date date,amount numeric)
    WHERE transaction_id IS NULL OR due_date IS NULL OR source_date IS NULL OR amount IS NULL OR amount<=0 OR amount>999999999.99 OR amount<>round(amount,2))
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid obligation target'; END IF;
  rid:=gen_random_uuid();
  PERFORM fin_e3_card_private.agent_prepare_owner_residual(p_actor,rid,(p_payload->>'account_id')::uuid,p_payload->>'file_name',p_payload->>'file_digest',rows_json);
  result:=fin_e3_card_private.agent_apply_reviewed_residual(p_actor,rid);
  affected:=n; result:=result||jsonb_build_object('affected_count',n);
 END IF;
 -- Audit and idempotent receipt commit atomically with the mutation. No secrets or full descriptions.
 INSERT INTO finance_agent_private.actions(actor_id,action,idempotency_key,request_hash,summary,affected_count,receipt)
 VALUES(p_actor,p_action,p_idempotency_key,req,jsonb_build_object('item_count',affected,'account_id',p_payload->>'account_id'),affected,result);
 RETURN result;
END $rpc$;
REVOKE ALL ON FUNCTION public.finance_agent_dispatch_v1(uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.finance_agent_dispatch_v1(uuid,text,jsonb,text) TO service_role;
