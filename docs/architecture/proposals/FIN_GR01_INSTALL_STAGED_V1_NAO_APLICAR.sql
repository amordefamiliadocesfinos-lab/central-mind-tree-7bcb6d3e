-- GR01 / CT05 — reviewed installation candidate, staged by default.
-- NOT a native migration yet. No authority grant or activation; no financial
-- DML. Only transfer and invoice. Excludes D1, bank/statement, and card imports.
-- Source revision 79537b616c9c57ea84af5f3078c806cb655f41d0.
BEGIN;
DO $preflight$
BEGIN
 IF to_regprocedure('fin_e3_card_private.session_admin()') IS NULL OR to_regnamespace('fin_e3_operations_private') IS NOT NULL OR to_regnamespace('fin_settlement_private') IS NOT NULL THEN RAISE EXCEPTION 'GR01 installation preflight mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='financial_entries' AND c.relrowsecurity) THEN RAISE EXCEPTION 'GR01 RLS required'; END IF;
END $preflight$;
CREATE SCHEMA fin_e3_operations_private;
REVOKE ALL ON SCHEMA fin_e3_operations_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE fin_e3_operations_private.requests(
 id uuid PRIMARY KEY, actor_id uuid NOT NULL REFERENCES auth.users(id), session_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('transfer','invoice')), payload jsonb NOT NULL,
 payload_hash text NOT NULL CHECK(payload_hash ~ '^[a-f0-9]{64}$'),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 request_expires_at timestamptz NOT NULL DEFAULT(clock_timestamp()+interval '24 hours'),
 approved_at timestamptz, approved_until timestamptz, decision_ref text,
 completed_at timestamptz, receipt jsonb,
 closed_at timestamptz, closure_ref text,
 CHECK ((closed_at IS NULL AND closure_ref IS NULL) OR (closed_at IS NOT NULL AND nullif(btrim(closure_ref),'') IS NOT NULL AND completed_at IS NULL)),
 CHECK ((completed_at IS NULL AND receipt IS NULL) OR (completed_at IS NOT NULL AND receipt IS NOT NULL AND jsonb_typeof(receipt)='object' AND approved_at IS NOT NULL)),
 CHECK((approved_at IS NULL AND approved_until IS NULL AND decision_ref IS NULL)
 OR (approved_at IS NOT NULL AND approved_until>approved_at AND approved_until<=approved_at+interval '1 hour' AND nullif(btrim(decision_ref),'') IS NOT NULL))
);
ALTER TABLE fin_e3_operations_private.requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_operations_private.requests FROM PUBLIC,anon,authenticated,service_role;
-- Durable collision claims across actors and sessions. Conservative: even expired
-- or completed claims require separate evidence-based resolution; never recycle.
CREATE TABLE fin_e3_operations_private.operation_claims(
 claim_key text PRIMARY KEY, request_id uuid NOT NULL REFERENCES fin_e3_operations_private.requests(id)
);
ALTER TABLE fin_e3_operations_private.operation_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_operations_private.operation_claims FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE fin_e3_operations_private.claim_resolutions(
 request_id uuid PRIMARY KEY REFERENCES fin_e3_operations_private.requests(id),
 resolved_at timestamptz NOT NULL, decision_ref text NOT NULL,
 released_keys text[] NOT NULL CHECK(cardinality(released_keys)>0)
);
ALTER TABLE fin_e3_operations_private.claim_resolutions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_operations_private.claim_resolutions FROM PUBLIC,anon,authenticated,service_role;

-- Canonicalize only supported operation fields; monetary values must be exact.
CREATE FUNCTION fin_e3_operations_private.normalize_payload(p_kind text,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $normalize$
DECLARE x record; items jsonb; n integer; total numeric;
BEGIN
 IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' OR octet_length(p_payload::text)>150000 THEN RAISE EXCEPTION 'invalid operation payload'; END IF;
 IF p_kind='transfer' THEN
  SELECT * INTO x FROM jsonb_to_record(p_payload) AS v(source_id uuid,target_id uuid,value numeric,movement_date date,note text);
  IF x.source_id IS NULL OR x.target_id IS NULL OR x.source_id=x.target_id OR x.movement_date IS NULL
  OR x.value IS NULL OR x.value::text IN('NaN','Infinity','-Infinity') OR x.value<=0 OR x.value<>round(x.value,2)
  OR x.value*100>9007199254740991 OR length(coalesce(x.note,''))>1000 THEN RAISE EXCEPTION 'invalid transfer'; END IF;
  IF (SELECT count(*) FROM public.financial_accounts a WHERE a.id IN(x.source_id,x.target_id) AND a.is_active AND a.type IN('caixa','banco'))<>2 THEN RAISE EXCEPTION 'invalid transfer accounts'; END IF;
  RETURN jsonb_build_object('source_id',x.source_id,'target_id',x.target_id,'value',round(x.value,2),'movement_date',x.movement_date,'note',coalesce(x.note,''));
 ELSIF p_kind='invoice' THEN
  SELECT * INTO x FROM jsonb_to_record(p_payload) AS v(card_id uuid,source_id uuid,movement_date date,period_start date,period_end date,items jsonb);
  IF x.card_id IS NULL OR x.source_id IS NULL OR x.card_id=x.source_id OR x.movement_date IS NULL OR x.period_start IS NULL OR x.period_end IS NULL OR x.period_start>x.period_end OR x.items IS NULL OR jsonb_typeof(x.items)<>'array' THEN RAISE EXCEPTION 'invalid invoice'; END IF;
  n:=jsonb_array_length(x.items);
  IF n NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid invoice items'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=x.card_id AND a.is_active AND a.type='cartao') OR NOT EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=x.source_id AND a.is_active AND a.type IN('caixa','banco')) THEN RAISE EXCEPTION 'invalid invoice accounts'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_to_recordset(x.items) v(id uuid,value numeric,paid numeric,due_date date) WHERE v.id IS NULL OR v.value IS NULL OR v.paid IS NULL OR v.value::text IN('NaN','Infinity','-Infinity') OR v.paid::text IN('NaN','Infinity','-Infinity') OR v.value<=v.paid OR v.paid<0 OR v.value<>round(v.value,2) OR v.paid<>round(v.paid,2) OR v.value*100>9007199254740991 OR v.due_date IS NULL OR v.due_date NOT BETWEEN x.period_start AND x.period_end) THEN RAISE EXCEPTION 'invalid invoice item'; END IF;
  IF (SELECT count(DISTINCT v.id) FROM jsonb_to_recordset(x.items) v(id uuid))<>n THEN RAISE EXCEPTION 'duplicate invoice items'; END IF;
  SELECT jsonb_agg(jsonb_build_object('id',v.id,'value',round(v.value,2),'paid',round(v.paid,2),'due_date',v.due_date) ORDER BY v.id),sum(v.value-v.paid) INTO items,total FROM jsonb_to_recordset(x.items) v(id uuid,value numeric,paid numeric,due_date date);
  IF total*100>9007199254740991 THEN RAISE EXCEPTION 'invoice total outside safe precision'; END IF;
  RETURN jsonb_build_object('card_id',x.card_id,'source_id',x.source_id,'movement_date',x.movement_date,'period_start',x.period_start,'period_end',x.period_end,'items',items);
 END IF;
 RAISE EXCEPTION 'unsupported operation';
END $normalize$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.normalize_payload(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION fin_e3_operations_private.request_operation(p_request uuid,p_kind text,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $request$
DECLARE q fin_e3_operations_private.requests%ROWTYPE; actor uuid:=auth.uid(); sess uuid; canonical jsonb; h text; claim text; claimed integer;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'operation administrator required'; END IF;
 IF fin_e3_operations_private.cut_mode()<>'active' THEN RAISE EXCEPTION 'GR01 cut not active'; END IF;
 IF p_request IS NULL THEN RAISE EXCEPTION 'operation request required'; END IF;
 sess:=(auth.jwt()->>'session_id')::uuid;
 canonical:=fin_e3_operations_private.normalize_payload(p_kind,p_payload);
 h:=encode(sha256(convert_to(p_kind||'|'||canonical::text,'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:operation-request:'||p_request::text,0));
 SELECT * INTO q FROM fin_e3_operations_private.requests z WHERE z.id=p_request;
 IF q.id IS NULL THEN
  INSERT INTO fin_e3_operations_private.requests(id,actor_id,session_id,kind,payload,payload_hash)
  VALUES(p_request,actor,sess,p_kind,canonical,h) RETURNING * INTO q;
  -- Sorted unique claims are acquired in the same transaction. A conflict
  -- aborts the entire request, even if another device uses a fresh UUID.
  FOR claim IN SELECT k FROM (
   SELECT 'transfer:'||encode(sha256(convert_to((canonical-'note')::text,'UTF8')),'hex') AS k WHERE p_kind='transfer'
   UNION ALL SELECT 'invoice-entry:'||(v->>'id') FROM jsonb_array_elements(CASE WHEN p_kind='invoice' THEN canonical->'items' ELSE '[]'::jsonb END) v
  ) keys ORDER BY k LOOP
   INSERT INTO fin_e3_operations_private.operation_claims(claim_key,request_id) VALUES(claim,p_request) ON CONFLICT(claim_key) DO NOTHING;
   GET DIAGNOSTICS claimed=ROW_COUNT;
   IF claimed<>1 THEN RAISE EXCEPTION 'operation scope already claimed; review required'; END IF;
  END LOOP;
 ELSIF q.actor_id IS DISTINCT FROM actor OR q.session_id IS DISTINCT FROM sess OR q.kind IS DISTINCT FROM p_kind OR q.payload_hash IS DISTINCT FROM h OR q.payload IS DISTINCT FROM canonical THEN RAISE EXCEPTION 'operation request conflict'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-operation-request-v1','request_id',q.id,'kind',q.kind,'payload_hash',q.payload_hash,'expires_at',q.request_expires_at,'state',CASE WHEN q.completed_at IS NOT NULL THEN 'executed' WHEN q.closed_at IS NOT NULL THEN 'closed' WHEN q.approved_until>clock_timestamp() THEN 'approved' WHEN q.request_expires_at>clock_timestamp() AND q.approved_at IS NULL THEN 'pending' ELSE 'expired' END);
END $request$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.request_operation(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION fin_e3_operations_private.write_transfer(p_request uuid,p_from uuid,p_to uuid,p_value numeric,p_date date,p_note text)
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
REVOKE ALL ON FUNCTION fin_e3_operations_private.write_transfer(uuid,uuid,uuid,numeric,date,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION fin_e3_operations_private.write_invoice(p_request uuid,p_card uuid,p_bank uuid,p_date date,p_start date,p_end date,p_items jsonb)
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
REVOKE ALL ON FUNCTION fin_e3_operations_private.write_invoice(uuid,uuid,uuid,date,date,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION fin_e3_operations_private.apply_operation(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $apply$
DECLARE q fin_e3_operations_private.requests%ROWTYPE; result jsonb; x record;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'operation administrator required'; END IF;
 SELECT * INTO q FROM fin_e3_operations_private.requests z WHERE z.id=p_request AND z.actor_id=auth.uid() AND z.session_id::text=auth.jwt()->>'session_id' FOR UPDATE NOWAIT;
 IF q.id IS NULL OR q.closed_at IS NOT NULL OR q.approved_until IS NULL OR q.approved_until<=clock_timestamp() OR nullif(btrim(q.decision_ref),'') IS NULL THEN RAISE EXCEPTION 'protected operation approval required'; END IF;
 -- Owner-authorized requests must retain their exact authenticated decision
 -- and still have a valid registered capability at execution. Legacy lab
 -- approvals are not eligible for a production rollout.
 IF q.decision_ref IS DISTINCT FROM 'authenticated-decision:'||q.id::text OR NOT EXISTS(
  SELECT 1 FROM fin_e3_operations_private.authenticated_decisions d
  JOIN fin_e3_operations_private.decision_authorities g ON g.owner_id=d.owner_id AND g.kind=d.kind
  WHERE d.request_id=q.id AND d.owner_id=q.actor_id AND d.session_id=q.session_id AND d.kind=q.kind
   AND d.payload_hash=q.payload_hash AND g.enabled AND g.expires_at>clock_timestamp() AND g.authority_ref=d.authority_ref
   AND EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=d.owner_id AND f.factor_type='totp' AND f.status='verified')
 ) THEN RAISE EXCEPTION 'protected operation approval required'; END IF;
 IF fin_e3_operations_private.cut_mode()<>'active' THEN RAISE EXCEPTION 'GR01 cut not active'; END IF;
 -- Serialize against current legacy writers; reject contention rather than waiting.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF fin_e3_operations_private.normalize_payload(q.kind,q.payload) IS DISTINCT FROM q.payload THEN RAISE EXCEPTION 'operation payload changed'; END IF;
 INSERT INTO fin_e3_operations_private.cut_permits(xid,request_id) VALUES(pg_current_xact_id(),q.id);
 IF q.kind='transfer' THEN
  SELECT * INTO x FROM jsonb_to_record(q.payload) v(source_id uuid,target_id uuid,value numeric,movement_date date,note text);
  result:=fin_e3_operations_private.write_transfer(q.id,x.source_id,x.target_id,x.value,x.movement_date,x.note);
 ELSIF q.kind='invoice' THEN
  SELECT * INTO x FROM jsonb_to_record(q.payload) v(card_id uuid,source_id uuid,movement_date date,period_start date,period_end date,items jsonb);
  result:=fin_e3_operations_private.write_invoice(q.id,x.card_id,x.source_id,x.movement_date,x.period_start,x.period_end,x.items);
 ELSE RAISE EXCEPTION 'unsupported operation'; END IF;
 DELETE FROM fin_e3_operations_private.cut_permits WHERE xid=pg_current_xact_id() AND request_id=q.id;
 result:=result||jsonb_build_object('contract','fin-e3-operation-v1','request_id',q.id,'kind',q.kind);
 -- Persist the historical receipt in the same transaction as the writer; never overwrite on replay.
 IF q.completed_at IS NULL THEN
  UPDATE fin_e3_operations_private.requests SET completed_at=clock_timestamp(),receipt=result WHERE id=q.id;
 END IF;
 RETURN result;
END $apply$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.apply_operation(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA fin_e3_operations_private TO authenticated;
GRANT EXECUTE ON FUNCTION fin_e3_operations_private.request_operation(uuid,text,jsonb),fin_e3_operations_private.apply_operation(uuid) TO authenticated;
CREATE FUNCTION public.fin_e3_request_operation_v1(p_request uuid,p_kind text,p_payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_operations_private.request_operation(p_request,p_kind,p_payload) $$;
CREATE FUNCTION public.fin_e3_apply_operation_v1(p_request uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_operations_private.apply_operation(p_request) $$;
REVOKE ALL ON FUNCTION public.fin_e3_request_operation_v1(uuid,text,jsonb),public.fin_e3_apply_operation_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_e3_request_operation_v1(uuid,text,jsonb),public.fin_e3_apply_operation_v1(uuid) TO authenticated;
-- Read-only recovery of the exact request, including after approval expiry.
-- A historical receipt does not certify the current balances or later corrections.
CREATE FUNCTION fin_e3_operations_private.operation_status(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $status$
DECLARE q fin_e3_operations_private.requests%ROWTYPE;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'operation administrator required'; END IF;
 SELECT * INTO q FROM fin_e3_operations_private.requests z WHERE z.id=p_request AND z.actor_id=auth.uid() AND z.session_id::text=auth.jwt()->>'session_id';
 IF q.id IS NULL THEN RAISE EXCEPTION 'operation request unavailable'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-operation-status-v1','request_id',q.id,'kind',q.kind,'payload_hash',q.payload_hash,
  'state',CASE WHEN q.completed_at IS NOT NULL THEN 'executed' WHEN q.closed_at IS NOT NULL THEN 'closed' WHEN q.approved_until>statement_timestamp() THEN 'approved'
  WHEN q.approved_at IS NULL AND q.request_expires_at>statement_timestamp() THEN 'pending' ELSE 'expired' END,
  'request_expires_at',q.request_expires_at,'approved_until',q.approved_until,'completed_at',q.completed_at,'receipt',q.receipt,'closed_at',q.closed_at);
END $status$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.operation_status(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fin_e3_operations_private.operation_status(uuid) TO authenticated;
CREATE FUNCTION public.fin_e3_operation_status_v1(p_request uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $wrapper$ SELECT fin_e3_operations_private.operation_status(p_request) $wrapper$;
REVOKE ALL ON FUNCTION public.fin_e3_operation_status_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_e3_operation_status_v1(uuid) TO authenticated;
-- Release only an explicitly reviewed, never-executed request. The same row lock
-- excludes approval/apply while closing; a closed request can never execute.
-- No release of completed operations or inference from missing receipts.
CREATE FUNCTION fin_e3_operations_private.close_unexecuted_operation(p_request uuid,p_actor uuid,p_session uuid,p_kind text,p_hash text,p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $close$
DECLARE q fin_e3_operations_private.requests%ROWTYPE; keys text[]; t timestamptz; expected integer;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'trusted administration required'; END IF;
 IF nullif(btrim(p_decision),'') IS NULL OR length(p_decision)>500 THEN RAISE EXCEPTION 'explicit owner decision required'; END IF;
 SELECT * INTO q FROM fin_e3_operations_private.requests WHERE id=p_request FOR UPDATE NOWAIT;
 IF q.id IS NULL OR q.actor_id IS DISTINCT FROM p_actor OR q.session_id IS DISTINCT FROM p_session OR q.kind IS DISTINCT FROM p_kind OR q.payload_hash IS DISTINCT FROM p_hash THEN RAISE EXCEPTION 'operation closure scope mismatch'; END IF;
 IF q.closed_at IS NOT NULL THEN
  IF q.closure_ref IS DISTINCT FROM p_decision THEN RAISE EXCEPTION 'operation closure conflict'; END IF;
  RETURN jsonb_build_object('request_id',q.id,'closed_at',q.closed_at,'replayed',true);
 END IF;
 IF q.completed_at IS NOT NULL OR q.receipt IS NOT NULL THEN RAISE EXCEPTION 'executed operation cannot be released'; END IF;
 -- Approved requests are intentionally excluded: absence of a receipt alone
 -- is not proof against legacy writes or a lost operational confirmation.
 IF q.approved_at IS NOT NULL THEN RAISE EXCEPTION 'approved operation requires separate reconciliation'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE notes LIKE 'FIN-E3:transfer:'||q.id::text||' · %')
 OR EXISTS(SELECT 1 FROM public.financial_movements WHERE notes LIKE 'FIN-E3:transfer:'||q.id::text||' · %' OR notes LIKE 'FIN-E3:invoice:'||q.id::text||' · %') THEN RAISE EXCEPTION 'operation evidence requires reconciliation'; END IF;
 expected:=CASE WHEN q.kind='transfer' THEN 1 ELSE jsonb_array_length(q.payload->'items') END;
 SELECT array_agg(claim_key ORDER BY claim_key) INTO keys FROM fin_e3_operations_private.operation_claims WHERE request_id=q.id;
 IF coalesce(cardinality(keys),0)<>expected THEN RAISE EXCEPTION 'operation claim scope mismatch'; END IF;
 t:=clock_timestamp();
 UPDATE fin_e3_operations_private.requests SET closed_at=t,closure_ref=p_decision WHERE id=q.id;
 INSERT INTO fin_e3_operations_private.claim_resolutions VALUES(q.id,t,p_decision,keys);
 DELETE FROM fin_e3_operations_private.operation_claims WHERE request_id=q.id;
 RETURN jsonb_build_object('request_id',q.id,'closed_at',t,'replayed',false);
END $close$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.close_unexecuted_operation(uuid,uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
-- CT02 / Modelo A, approved by owner on 03/12/2026. No automatic grant.
-- Registry empty on install. TOTP step-up uses signed Auth claims, not browser assertions.
CREATE TABLE fin_e3_operations_private.decision_authorities(
 owner_id uuid NOT NULL REFERENCES auth.users(id),
 kind text NOT NULL CHECK(kind IN('transfer','invoice')),
 authority_ref text NOT NULL CHECK(nullif(btrim(authority_ref),'') IS NOT NULL),
 expires_at timestamptz NOT NULL, enabled boolean NOT NULL DEFAULT false,
 PRIMARY KEY(owner_id,kind)
);
ALTER TABLE fin_e3_operations_private.decision_authorities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_operations_private.decision_authorities FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE fin_e3_operations_private.authenticated_decisions(
 request_id uuid PRIMARY KEY REFERENCES fin_e3_operations_private.requests(id),
 owner_id uuid NOT NULL REFERENCES auth.users(id), session_id uuid NOT NULL,
 kind text NOT NULL, payload_hash text NOT NULL, authority_ref text NOT NULL,
 mfa_epoch bigint NOT NULL, decided_at timestamptz NOT NULL,
 UNIQUE(owner_id,session_id,mfa_epoch)
);
ALTER TABLE fin_e3_operations_private.authenticated_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_operations_private.authenticated_decisions FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION fin_e3_operations_private.review_authenticated(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $review_auth$
DECLARE q fin_e3_operations_private.requests%ROWTYPE; display_payload jsonb; display_items jsonb;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'operation decision authority required'; END IF;
 SELECT * INTO q FROM fin_e3_operations_private.requests WHERE id=p_request AND actor_id=auth.uid() AND session_id::text=auth.jwt()->>'session_id';
 IF q.id IS NULL OR NOT EXISTS(SELECT 1 FROM fin_e3_operations_private.decision_authorities d WHERE d.owner_id=auth.uid() AND d.kind=q.kind AND d.enabled AND d.expires_at>statement_timestamp()) THEN RAISE EXCEPTION 'operation decision authority required'; END IF;
 -- Exact decimal strings in the reviewed representation prevent JS rounding.
 IF q.kind='transfer' THEN
  display_payload:=jsonb_set(q.payload,'{value}',to_jsonb(q.payload->>'value'));
 ELSE
  SELECT jsonb_agg(jsonb_set(jsonb_set(v,'{value}',to_jsonb(v->>'value')),'{paid}',to_jsonb(v->>'paid')) ORDER BY v->>'id') INTO display_items FROM jsonb_array_elements(q.payload->'items') v;
  display_payload:=jsonb_set(q.payload,'{items}',display_items);
 END IF;
 RETURN jsonb_build_object('contract','fin-e3-authenticated-review-v1','request_id',q.id,'actor_id',q.actor_id,'session_id',q.session_id,'kind',q.kind,'payload',display_payload,'payload_hash',q.payload_hash,'request_expires_at',q.request_expires_at,'approved_until',q.approved_until,'closed_at',q.closed_at,'completed_at',q.completed_at);
END $review_auth$;

CREATE FUNCTION fin_e3_operations_private.decide_authenticated(p_request uuid,p_actor uuid,p_session uuid,p_kind text,p_hash text,p_confirm boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $decide_auth$
DECLARE q fin_e3_operations_private.requests%ROWTYPE; g fin_e3_operations_private.decision_authorities%ROWTYPE; d fin_e3_operations_private.authenticated_decisions%ROWTYPE;
 actor uuid:=auth.uid(); sess uuid; t timestamptz; proof bigint; grant_until timestamptz; amr jsonb;
BEGIN
 IF fin_e3_operations_private.cut_mode()<>'active' THEN RAISE EXCEPTION 'GR01 cut not active'; END IF;
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true OR p_confirm IS DISTINCT FROM true THEN RAISE EXCEPTION 'explicit authenticated decision required'; END IF;
 sess:=(auth.jwt()->>'session_id')::uuid;
 SELECT * INTO q FROM fin_e3_operations_private.requests WHERE id=p_request FOR UPDATE NOWAIT;
 IF q.id IS NULL OR q.actor_id IS DISTINCT FROM actor OR q.session_id IS DISTINCT FROM sess OR q.actor_id IS DISTINCT FROM p_actor OR q.session_id IS DISTINCT FROM p_session OR q.kind IS DISTINCT FROM p_kind OR q.payload_hash IS DISTINCT FROM p_hash THEN RAISE EXCEPTION 'operation approval scope mismatch'; END IF;
 SELECT * INTO g FROM fin_e3_operations_private.decision_authorities WHERE owner_id=actor AND kind=q.kind AND enabled AND expires_at>clock_timestamp() FOR SHARE;
 IF g.owner_id IS NULL THEN RAISE EXCEPTION 'operation decision authority required'; END IF;
 SELECT * INTO d FROM fin_e3_operations_private.authenticated_decisions WHERE request_id=q.id;
 IF d.request_id IS NOT NULL THEN
  IF d.owner_id IS DISTINCT FROM actor OR d.session_id IS DISTINCT FROM sess THEN RAISE EXCEPTION 'operation decision conflict'; END IF;
  RETURN jsonb_build_object('contract','fin-e3-authenticated-decision-v1','request_id',q.id,'payload_hash',q.payload_hash,'expires_at',q.approved_until,'replayed',true);
 END IF;
 t:=clock_timestamp();
 IF q.closed_at IS NOT NULL OR q.completed_at IS NOT NULL OR q.approved_at IS NOT NULL OR q.request_expires_at<=t THEN RAISE EXCEPTION 'operation request no longer eligible'; END IF;
 amr:=auth.jwt()->'amr';
 IF auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR jsonb_typeof(amr) IS DISTINCT FROM 'array' OR NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=actor AND f.factor_type='totp' AND f.status='verified') THEN RAISE EXCEPTION 'fresh owner authentication required'; END IF;
 SELECT max((v->>'timestamp')::bigint) INTO proof FROM jsonb_array_elements(amr) v WHERE v->>'method'='totp' AND v->>'timestamp' ~ '^[0-9]{1,12}$';
 IF proof IS NULL OR proof<=extract(epoch FROM q.requested_at) OR proof>extract(epoch FROM t) OR proof<=extract(epoch FROM t)-300 THEN RAISE EXCEPTION 'fresh owner authentication required'; END IF;
 IF EXISTS(SELECT 1 FROM fin_e3_operations_private.authenticated_decisions x WHERE x.owner_id=actor AND x.session_id=sess AND x.mfa_epoch=proof) THEN RAISE EXCEPTION 'owner authentication already used'; END IF;
 IF fin_e3_operations_private.normalize_payload(q.kind,q.payload) IS DISTINCT FROM q.payload THEN RAISE EXCEPTION 'operation payload changed'; END IF;
 grant_until:=least(t+interval '5 minutes',to_timestamp(proof)+interval '5 minutes',q.request_expires_at,g.expires_at);
 IF grant_until<=t THEN RAISE EXCEPTION 'fresh owner authentication required'; END IF;
 INSERT INTO fin_e3_operations_private.authenticated_decisions VALUES(q.id,actor,sess,q.kind,q.payload_hash,g.authority_ref,proof,t);
 UPDATE fin_e3_operations_private.requests SET approved_at=t,approved_until=grant_until,decision_ref='authenticated-decision:'||q.id::text WHERE id=q.id;
 RETURN jsonb_build_object('contract','fin-e3-authenticated-decision-v1','request_id',q.id,'payload_hash',q.payload_hash,'expires_at',grant_until,'replayed',false);
END $decide_auth$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.review_authenticated(uuid),fin_e3_operations_private.decide_authenticated(uuid,uuid,uuid,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fin_e3_operations_private.review_authenticated(uuid),fin_e3_operations_private.decide_authenticated(uuid,uuid,uuid,text,text,boolean) TO authenticated;
CREATE FUNCTION public.fin_e3_review_operation_v1(p_request uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $review_api$ SELECT fin_e3_operations_private.review_authenticated(p_request) $review_api$;
CREATE FUNCTION public.fin_e3_decide_operation_v1(p_request uuid,p_actor uuid,p_session uuid,p_kind text,p_hash text,p_confirm boolean)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $decision_api$ SELECT fin_e3_operations_private.decide_authenticated(p_request,p_actor,p_session,p_kind,p_hash,p_confirm) $decision_api$;
REVOKE ALL ON FUNCTION public.fin_e3_review_operation_v1(uuid),public.fin_e3_decide_operation_v1(uuid,uuid,uuid,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_e3_review_operation_v1(uuid),public.fin_e3_decide_operation_v1(uuid,uuid,uuid,text,text,boolean) TO authenticated;

CREATE TABLE fin_e3_operations_private.cut_state(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 mode text NOT NULL CHECK(mode IN('staged','active','paused')),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO fin_e3_operations_private.cut_state(mode) VALUES('staged');
ALTER TABLE fin_e3_operations_private.cut_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_operations_private.cut_state FROM PUBLIC,anon,authenticated,service_role;
-- Private, transaction-local-in-effect permit: no user-settable GUC or client role
-- flag. It is inserted and removed inside the approved writer's transaction.
CREATE TABLE fin_e3_operations_private.cut_permits(
 xid xid8 PRIMARY KEY, request_id uuid NOT NULL REFERENCES fin_e3_operations_private.requests(id)
);
ALTER TABLE fin_e3_operations_private.cut_permits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_operations_private.cut_permits FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION fin_e3_operations_private.cut_mode()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $mode$
 SELECT coalesce((SELECT mode FROM fin_e3_operations_private.cut_state WHERE singleton),'paused')
$mode$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.cut_mode() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION fin_e3_operations_private.cut_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $status$
BEGIN
 IF auth.uid() IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
 OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.is_anonymous IS FALSE)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.user_id=auth.uid() AND s.id::text=auth.jwt()->>'session_id' AND (s.not_after IS NULL OR s.not_after>now())) THEN RAISE EXCEPTION 'live authenticated session required'; END IF;
 RETURN jsonb_build_object('contract','fin-gr01-cut-v1','mode',fin_e3_operations_private.cut_mode());
END $status$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.cut_status() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fin_e3_operations_private.cut_status() TO authenticated;
CREATE FUNCTION public.fin_gr01_cut_status_v1()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $api$ SELECT fin_e3_operations_private.cut_status() $api$;
REVOKE ALL ON FUNCTION public.fin_gr01_cut_status_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_gr01_cut_status_v1() TO authenticated;

-- No claim is inferred from a marker alone. Protected scope = deterministic
-- transfer entry IDs or specific invoice obligations; permits are private.
CREATE FUNCTION fin_e3_operations_private.permitted_entry(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $permit$
 SELECT EXISTS(SELECT 1 FROM fin_e3_operations_private.cut_permits p
 JOIN fin_e3_operations_private.requests q ON q.id=p.request_id
 WHERE p.xid=pg_current_xact_id_if_assigned()
 AND ((q.kind='transfer' AND p_id IN(md5('FIN-E3:transfer:debit:'||q.id::text)::uuid,md5('FIN-E3:transfer:credit:'||q.id::text)::uuid))
 OR (q.kind='invoice' AND EXISTS(SELECT 1 FROM jsonb_array_elements(q.payload->'items') v WHERE (v->>'id')::uuid=p_id))))
$permit$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.permitted_entry(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION fin_e3_operations_private.reserved_entry(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $reserved$
 SELECT EXISTS(SELECT 1 FROM fin_e3_operations_private.operation_claims c JOIN fin_e3_operations_private.requests q ON q.id=c.request_id
 WHERE q.closed_at IS NULL AND (c.claim_key='invoice-entry:'||p_id::text OR (q.kind='transfer' AND p_id IN(md5('FIN-E3:transfer:debit:'||q.id::text)::uuid,md5('FIN-E3:transfer:credit:'||q.id::text)::uuid))))
$reserved$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.reserved_entry(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION fin_e3_operations_private.transfer_label(p_note text,p_description text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $label$
 SELECT coalesce(p_note LIKE 'FIN-E3:transfer:%',false) OR coalesce(p_description ILIKE 'Transferência para %' OR p_description ILIKE 'Transferência de %',false)
$label$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.transfer_label(text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION fin_e3_operations_private.guard_entry()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $entry$
DECLARE old_scope boolean:=false; new_scope boolean:=false; old_card boolean:=false; new_card boolean:=false; sensitive boolean:=true;
BEGIN
 IF fin_e3_operations_private.cut_mode()='staged' THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 IF TG_OP<>'INSERT' THEN
  old_scope:=fin_e3_operations_private.reserved_entry(OLD.id) OR fin_e3_operations_private.transfer_label(OLD.notes,OLD.description);
  old_card:=EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=OLD.account_id AND a.type='cartao');
 END IF;
 IF TG_OP<>'DELETE' THEN
  new_scope:=fin_e3_operations_private.reserved_entry(NEW.id) OR fin_e3_operations_private.transfer_label(NEW.notes,NEW.description);
  new_card:=EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=NEW.account_id AND a.type='cartao');
 END IF;
 IF TG_OP='UPDATE' THEN
  sensitive:=ROW(OLD.id,OLD.account_id,OLD.type,OLD.value,OLD.value_paid,OLD.payment_date,OLD.due_date,OLD.lifecycle_status,OLD.order_id,OLD.purchase_order_id,OLD.notes,OLD.description)
    IS DISTINCT FROM ROW(NEW.id,NEW.account_id,NEW.type,NEW.value,NEW.value_paid,NEW.payment_date,NEW.due_date,NEW.lifecycle_status,NEW.order_id,NEW.purchase_order_id,NEW.notes,NEW.description);
  -- Unreserved card purchases remain editable/insertable, but no direct paid
  -- principal/date mutation or reclassification out of a card obligation.
  IF (old_card OR new_card) AND (OLD.account_id IS DISTINCT FROM NEW.account_id OR OLD.type IS DISTINCT FROM NEW.type OR OLD.value_paid IS DISTINCT FROM NEW.value_paid OR OLD.payment_date IS DISTINCT FROM NEW.payment_date) THEN old_scope:=true;new_scope:=true;END IF;
 ELSIF TG_OP='INSERT' AND new_card AND (coalesce(NEW.value_paid,0)<>0 OR NEW.payment_date IS NOT NULL) THEN new_scope:=true;
 END IF;
 IF sensitive AND ((old_scope AND NOT fin_e3_operations_private.permitted_entry(OLD.id)) OR (new_scope AND NOT fin_e3_operations_private.permitted_entry(NEW.id))) THEN RAISE EXCEPTION 'GR01 protected entry requires coordinated operation'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $entry$;
CREATE FUNCTION fin_e3_operations_private.guard_movement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $movement$
DECLARE old_scope boolean:=false; new_scope boolean:=false; sensitive boolean:=true;
BEGIN
 IF fin_e3_operations_private.cut_mode()='staged' THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 IF TG_OP<>'INSERT' THEN
  old_scope:=fin_e3_operations_private.reserved_entry(OLD.entry_id) OR coalesce(OLD.notes LIKE 'FIN-E3:transfer:%' OR OLD.notes LIKE 'FIN-E3:invoice%:%',false)
   OR EXISTS(SELECT 1 FROM public.financial_entries e JOIN public.financial_accounts a ON a.id=e.account_id WHERE e.id=OLD.entry_id AND a.type='cartao' AND e.type='pagar');
 END IF;
 IF TG_OP<>'DELETE' THEN
  new_scope:=fin_e3_operations_private.reserved_entry(NEW.entry_id) OR coalesce(NEW.notes LIKE 'FIN-E3:transfer:%' OR NEW.notes LIKE 'FIN-E3:invoice%:%',false)
   OR EXISTS(SELECT 1 FROM public.financial_entries e JOIN public.financial_accounts a ON a.id=e.account_id WHERE e.id=NEW.entry_id AND a.type='cartao' AND e.type='pagar');
 END IF;
 IF TG_OP='UPDATE' THEN sensitive:=ROW(OLD.id,OLD.entry_id,OLD.account_id,OLD.value,OLD.movement_date,OLD.notes) IS DISTINCT FROM ROW(NEW.id,NEW.entry_id,NEW.account_id,NEW.value,NEW.movement_date,NEW.notes);END IF;
 IF sensitive AND ((old_scope AND NOT fin_e3_operations_private.permitted_entry(OLD.entry_id)) OR (new_scope AND NOT fin_e3_operations_private.permitted_entry(NEW.entry_id))) THEN RAISE EXCEPTION 'GR01 protected movement requires coordinated operation'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $movement$;
CREATE FUNCTION fin_e3_operations_private.guard_account()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $account$
BEGIN
 IF fin_e3_operations_private.cut_mode()<>'staged' AND OLD.type IS DISTINCT FROM NEW.type AND (OLD.type='cartao' OR NEW.type='cartao') THEN RAISE EXCEPTION 'GR01 card identity requires review';END IF;
 RETURN NEW;
END $account$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.guard_entry(),fin_e3_operations_private.guard_movement(),fin_e3_operations_private.guard_account() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER fin_gr01_guard_entry BEFORE INSERT OR UPDATE OR DELETE ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION fin_e3_operations_private.guard_entry();
CREATE TRIGGER fin_gr01_guard_movement BEFORE INSERT OR UPDATE OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION fin_e3_operations_private.guard_movement();
CREATE TRIGGER fin_gr01_guard_account BEFORE UPDATE OF type ON public.financial_accounts FOR EACH ROW EXECUTE FUNCTION fin_e3_operations_private.guard_account();
-- Activation and rollback are controlled administrative migration deltas, not an
-- RPC. Active -> paused preserves guard enforcement and history; no return to
-- staged after any productive request. Never remove guards to recover a payment.

COMMIT;
