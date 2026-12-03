-- Laboratory only. Reuse atomic transfer/invoice writers and real-session helper.
-- No production migration, seed, automatic approval, or change to legacy permissions.
BEGIN;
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

-- Exact immutable review for trusted administration; not a browser approval channel.
CREATE FUNCTION fin_e3_operations_private.review_operation(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $review$
DECLARE q fin_e3_operations_private.requests%ROWTYPE;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'trusted administration required'; END IF;
 SELECT * INTO q FROM fin_e3_operations_private.requests WHERE id=p_request;
 IF q.id IS NULL THEN RAISE EXCEPTION 'operation request unavailable'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-owner-review-v1','request_id',q.id,'actor_id',q.actor_id,'session_id',q.session_id,'kind',q.kind,'payload',q.payload,'payload_hash',q.payload_hash,'request_expires_at',q.request_expires_at,'approved_until',q.approved_until,'decision_ref',q.decision_ref,'completed_at',q.completed_at,'receipt',q.receipt,'closed_at',q.closed_at,'closure_ref',q.closure_ref);
END $review$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.review_operation(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION fin_e3_operations_private.approve_operation(p_request uuid,p_actor uuid,p_session uuid,p_kind text,p_hash text,p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $approve$
DECLARE q fin_e3_operations_private.requests%ROWTYPE; t timestamptz;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'trusted administration required'; END IF;
 IF nullif(btrim(p_decision),'') IS NULL OR length(p_decision)>500 THEN RAISE EXCEPTION 'explicit owner decision required'; END IF;
 SELECT * INTO q FROM fin_e3_operations_private.requests WHERE id=p_request FOR UPDATE;
 IF q.id IS NULL OR q.actor_id IS DISTINCT FROM p_actor OR q.session_id IS DISTINCT FROM p_session OR q.kind IS DISTINCT FROM p_kind OR q.payload_hash IS DISTINCT FROM p_hash THEN RAISE EXCEPTION 'operation approval scope mismatch'; END IF;
 IF q.closed_at IS NOT NULL THEN RAISE EXCEPTION 'operation closed'; END IF;
 IF q.approved_at IS NOT NULL THEN
  IF q.decision_ref IS DISTINCT FROM p_decision THEN RAISE EXCEPTION 'operation approval conflict'; END IF;
  RETURN jsonb_build_object('request_id',q.id,'expires_at',q.approved_until,'replayed',true);
 END IF;
 t:=clock_timestamp();
 IF q.request_expires_at<=t
 OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=q.actor_id AND u.is_anonymous IS FALSE)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=q.session_id AND s.user_id=q.actor_id AND (s.not_after IS NULL OR s.not_after>t))
 OR (SELECT count(*) FROM public.app_users a WHERE a.auth_user_id=q.actor_id AND a.is_active)<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=q.actor_id AND a.is_active AND a.role='Administrador' AND a.access_model='legacy')
 THEN RAISE EXCEPTION 'operation request no longer eligible'; END IF;
 IF fin_e3_operations_private.normalize_payload(q.kind,q.payload) IS DISTINCT FROM q.payload THEN RAISE EXCEPTION 'operation payload changed'; END IF;
 UPDATE fin_e3_operations_private.requests SET approved_at=t,approved_until=t+interval '1 hour',decision_ref=p_decision WHERE id=q.id;
 RETURN jsonb_build_object('request_id',q.id,'expires_at',t+interval '1 hour','replayed',false);
END $approve$;
REVOKE ALL ON FUNCTION fin_e3_operations_private.approve_operation(uuid,uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;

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
 IF q.decision_ref LIKE 'authenticated-decision:%' THEN
 IF NOT EXISTS(
  SELECT 1 FROM fin_e3_operations_private.authenticated_decisions d
  JOIN fin_e3_operations_private.decision_authorities g ON g.owner_id=d.owner_id AND g.kind=d.kind
  WHERE d.request_id=q.id AND d.owner_id=q.actor_id AND d.session_id=q.session_id AND d.kind=q.kind
   AND d.payload_hash=q.payload_hash AND g.enabled AND g.expires_at>clock_timestamp() AND g.authority_ref=d.authority_ref
   AND EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=d.owner_id AND f.factor_type='totp' AND f.status='verified')
 ) THEN RAISE EXCEPTION 'protected operation approval required'; END IF;
 END IF;
 -- Serialize against current legacy writers; reject contention rather than waiting.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF fin_e3_operations_private.normalize_payload(q.kind,q.payload) IS DISTINCT FROM q.payload THEN RAISE EXCEPTION 'operation payload changed'; END IF;
 IF q.kind='transfer' THEN
  SELECT * INTO x FROM jsonb_to_record(q.payload) v(source_id uuid,target_id uuid,value numeric,movement_date date,note text);
  result:=public.fin_e3_transfer_candidate(q.id,x.source_id,x.target_id,x.value,x.movement_date,x.note);
 ELSIF q.kind='invoice' THEN
  SELECT * INTO x FROM jsonb_to_record(q.payload) v(card_id uuid,source_id uuid,movement_date date,period_start date,period_end date,items jsonb);
  result:=public.fin_e3_invoice_candidate(q.id,x.card_id,x.source_id,x.movement_date,x.period_start,x.period_end,x.items);
 ELSE RAISE EXCEPTION 'unsupported operation'; END IF;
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
-- Old postgres approval exists solely in the disposable compatibility suite.
-- A production migration must exclude that path and enforce authenticated decision.
COMMIT;
