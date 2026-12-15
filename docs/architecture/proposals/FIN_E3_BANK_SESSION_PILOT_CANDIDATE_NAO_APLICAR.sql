-- Laboratory only. Requires metadata, atomic, identity, protected pilot and card session candidates.
-- Never apply to Core without a separately approved cutover. First pilot: attach
-- evidence to one existing bank movement; no new obligation, payment or movement.
BEGIN;
CREATE TABLE fin_e3_pilot_private.bank_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 session_id uuid NOT NULL,
 account_id uuid NOT NULL REFERENCES public.financial_accounts(id),
 movement_id uuid NOT NULL REFERENCES public.financial_movements(id),
 statement_hash text NOT NULL CHECK(statement_hash ~ '^[a-f0-9]{64}$'),
 file_name text NOT NULL, payload jsonb NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 request_expires_at timestamptz NOT NULL DEFAULT(clock_timestamp()+interval '24 hours'),
 approved_at timestamptz, approved_until timestamptz, decision_ref text,
 CHECK((approved_at IS NULL AND approved_until IS NULL AND decision_ref IS NULL)
 OR (approved_at IS NOT NULL AND approved_until=approved_at+interval '1 hour' AND nullif(btrim(decision_ref),'') IS NOT NULL))
);
ALTER TABLE fin_e3_pilot_private.bank_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_pilot_private.bank_requests FROM PUBLIC,anon,authenticated,service_role;

-- Protected private helper: read exact scope, never use a mutable role label alone.
CREATE FUNCTION fin_e3_pilot_private.bank_fact_matches(p_account uuid,p_movement uuid,p_date date,p_type text,p_value numeric,p_hash text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $fact$
 SELECT EXISTS(
 SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id
 JOIN public.financial_accounts a ON a.id=m.account_id
 WHERE m.id=p_movement AND a.id=p_account AND a.is_active AND a.type='banco'
 AND e.lifecycle_status='active' AND e.account_id=p_account AND e.type=p_type
 AND e.order_id IS NULL AND e.purchase_order_id IS NULL AND e.import_hash IS NULL
 AND e.channel_account_id IS NULL AND e.platform_id IS NULL AND nullif(btrim(e.marketplace_account),'') IS NULL
 AND e.value=e.value_paid AND e.value=p_value AND m.value=p_value AND e.payment_date=p_date AND m.movement_date=p_date
 AND ((NOT e.is_conciliated AND m.import_hash IS NULL) OR (e.is_conciliated AND m.import_hash=p_hash))
 AND (SELECT count(*) FROM public.financial_movements z WHERE z.entry_id=e.id)=1
 AND NOT EXISTS(SELECT 1 FROM public.production_closing_financial_entries l WHERE l.financial_entry_id=e.id)
 AND NOT EXISTS(SELECT 1 FROM public.financial_order_links l WHERE l.financial_entry_id=e.id)
 AND NOT EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.import_hash=p_hash)
 AND NOT EXISTS(SELECT 1 FROM public.financial_movements z WHERE z.import_hash=p_hash AND z.id<>m.id)
 );
$fact$;
REVOKE ALL ON FUNCTION fin_e3_pilot_private.bank_fact_matches(uuid,uuid,date,text,numeric,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION fin_e3_pilot_private.request_bank_evidence(p_account uuid,p_movement uuid,p_date date,p_type text,p_value numeric,p_description text,p_external text,p_file_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $request$
DECLARE actor uuid:=auth.uid(); sess uuid; h text; row_payload jsonb; q fin_e3_pilot_private.bank_requests%ROWTYPE;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'bank administrator required'; END IF;
 IF p_movement IS NULL OR nullif(btrim(p_external),'') IS NULL OR length(p_external)>512 OR p_description IS NULL OR length(p_description)>1000
 OR p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx' THEN RAISE EXCEPTION 'invalid bank evidence'; END IF;
 sess:=(auth.jwt()->>'session_id')::uuid;
 h:=fin_e3_card_private.statement_hash(p_account,p_date,p_value,p_type,p_description,p_external);
 IF fin_e3_pilot_private.bank_fact_matches(p_account,p_movement,p_date,p_type,p_value,h) IS DISTINCT FROM true THEN RAISE EXCEPTION 'bank movement outside pilot scope'; END IF;
 row_payload:=jsonb_build_array(jsonb_build_object('mode','movement','movement_id',p_movement,'type',p_type,'value',p_value,'movement_date',p_date,'description',p_description,'external_id',p_external,'hash',h));
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:bank-request:'||actor::text||':'||p_movement::text,0));
 SELECT * INTO q FROM fin_e3_pilot_private.bank_requests z WHERE z.actor_id=actor AND z.session_id=sess AND z.account_id=p_account AND z.movement_id=p_movement AND z.statement_hash=h AND z.approved_at IS NULL AND z.request_expires_at>clock_timestamp() ORDER BY z.requested_at DESC LIMIT 1;
 IF q.id IS NULL THEN
  INSERT INTO fin_e3_pilot_private.bank_requests(actor_id,session_id,account_id,movement_id,statement_hash,file_name,payload)
  VALUES(actor,sess,p_account,p_movement,h,p_file_name,row_payload) RETURNING * INTO q;
 ELSIF q.file_name IS DISTINCT FROM p_file_name OR q.payload IS DISTINCT FROM row_payload THEN RAISE EXCEPTION 'bank request payload conflict'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-bank-pilot-request-v1','request_id',q.id,'account_id',q.account_id,'movement_id',q.movement_id,'expires_at',q.request_expires_at,'state','pending');
END $request$;
REVOKE ALL ON FUNCTION fin_e3_pilot_private.request_bank_evidence(uuid,uuid,date,text,numeric,text,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION fin_e3_pilot_private.approve_bank_evidence(p_request uuid,p_actor uuid,p_account uuid,p_movement uuid,p_hash text,p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $approve$
DECLARE q fin_e3_pilot_private.bank_requests%ROWTYPE; t timestamptz; v_until timestamptz;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'trusted administration required'; END IF;
 IF nullif(btrim(p_decision),'') IS NULL OR length(p_decision)>500 THEN RAISE EXCEPTION 'explicit owner decision required'; END IF;
 SELECT * INTO q FROM fin_e3_pilot_private.bank_requests WHERE id=p_request FOR UPDATE;
 IF q.id IS NULL OR q.actor_id IS DISTINCT FROM p_actor OR q.account_id IS DISTINCT FROM p_account OR q.movement_id IS DISTINCT FROM p_movement OR q.statement_hash IS DISTINCT FROM p_hash THEN RAISE EXCEPTION 'bank request scope mismatch'; END IF;
 IF q.approved_at IS NOT NULL THEN
  IF q.decision_ref IS DISTINCT FROM p_decision THEN RAISE EXCEPTION 'bank decision conflict'; END IF;
  RETURN jsonb_build_object('request_id',q.id,'expires_at',q.approved_until,'replayed',true);
 END IF;
 t:=clock_timestamp(); v_until:=t+interval '1 hour';
 IF q.request_expires_at<=t
 OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=q.actor_id AND u.is_anonymous IS FALSE)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=q.session_id AND s.user_id=q.actor_id AND (s.not_after IS NULL OR s.not_after>t))
 OR (SELECT count(*) FROM public.app_users a WHERE a.auth_user_id=q.actor_id AND a.is_active)<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=q.actor_id AND a.is_active AND a.role='Administrador' AND a.access_model='legacy')
 OR fin_e3_pilot_private.bank_fact_matches(q.account_id,q.movement_id,(q.payload->0->>'movement_date')::date,q.payload->0->>'type',(q.payload->0->>'value')::numeric,q.statement_hash) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'bank request no longer eligible'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:bank-request:'||q.actor_id::text||':'||q.movement_id::text,0));
 IF EXISTS(SELECT 1 FROM fin_e3_pilot_private.authorizations a WHERE a.actor_id=q.actor_id AND a.account_id=q.account_id AND a.movement_id=q.movement_id AND a.statement_hash=q.statement_hash AND a.enabled AND a.expires_at>t) THEN RAISE EXCEPTION 'active bank approval already exists'; END IF;
 INSERT INTO fin_e3_pilot_private.authorizations(actor_id,account_id,movement_id,statement_hash,decision_ref,expires_at,enabled)
 VALUES(q.actor_id,q.account_id,q.movement_id,q.statement_hash,p_decision,v_until,true)
 ON CONFLICT(actor_id,account_id,movement_id,statement_hash) DO UPDATE SET decision_ref=EXCLUDED.decision_ref,expires_at=EXCLUDED.expires_at,enabled=true;
 UPDATE fin_e3_pilot_private.bank_requests SET approved_at=t,approved_until=v_until,decision_ref=p_decision WHERE id=q.id;
 RETURN jsonb_build_object('request_id',q.id,'expires_at',v_until,'replayed',false);
END $approve$;
REVOKE ALL ON FUNCTION fin_e3_pilot_private.approve_bank_evidence(uuid,uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION fin_e3_pilot_private.apply_bank_evidence(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $apply$
DECLARE q fin_e3_pilot_private.bank_requests%ROWTYPE; n_entries bigint; balances jsonb; result jsonb;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'bank administrator required'; END IF;
 SELECT * INTO q FROM fin_e3_pilot_private.bank_requests z WHERE z.id=p_request AND z.actor_id=auth.uid() AND z.session_id::text=auth.jwt()->>'session_id' FOR SHARE;
 IF q.id IS NULL OR q.approved_until IS NULL OR q.approved_until<=clock_timestamp() OR NOT EXISTS(
 SELECT 1 FROM fin_e3_pilot_private.authorizations a WHERE a.actor_id=q.actor_id AND a.account_id=q.account_id AND a.movement_id=q.movement_id AND a.statement_hash=q.statement_hash AND a.enabled AND a.decision_ref=q.decision_ref AND a.expires_at=q.approved_until) THEN RAISE EXCEPTION 'protected bank approval required'; END IF;
 -- Fail rather than wait behind writers; also prevent concurrent new origin links.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 LOCK TABLE public.production_closing_financial_entries,public.financial_order_links IN SHARE MODE NOWAIT;
 IF fin_e3_pilot_private.bank_fact_matches(q.account_id,q.movement_id,(q.payload->0->>'movement_date')::date,q.payload->0->>'type',(q.payload->0->>'value')::numeric,q.statement_hash) IS DISTINCT FROM true THEN RAISE EXCEPTION 'bank movement outside pilot scope'; END IF;
 SELECT count(*) INTO n_entries FROM public.financial_entries;
 SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 result:=fin_e3_pilot_private.attach_approved_evidence_candidate(q.account_id,q.file_name,'ofx',q.payload);
 IF (SELECT count(*) FROM public.financial_entries)<>n_entries OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'bank pilot changed economic facts'; END IF;
 RETURN result||jsonb_build_object('request_id',q.id,'contract','fin-e3-bank-pilot-v1');
END $apply$;
REVOKE ALL ON FUNCTION fin_e3_pilot_private.apply_bank_evidence(uuid) FROM PUBLIC,anon,authenticated,service_role;
-- Lab endpoint boundary: only the fixed-scope request and apply functions.
GRANT USAGE ON SCHEMA fin_e3_pilot_private TO authenticated;
GRANT EXECUTE ON FUNCTION fin_e3_pilot_private.request_bank_evidence(uuid,uuid,date,text,numeric,text,text,text),fin_e3_pilot_private.apply_bank_evidence(uuid) TO authenticated;
CREATE FUNCTION public.fin_e3_request_bank_evidence_v1(p_account uuid,p_movement uuid,p_date date,p_type text,p_value numeric,p_description text,p_external text,p_file_name text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $api$ SELECT fin_e3_pilot_private.request_bank_evidence($1,$2,$3,$4,$5,$6,$7,$8) $api$;
CREATE FUNCTION public.fin_e3_apply_bank_evidence_v1(p_request uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $api$ SELECT fin_e3_pilot_private.apply_bank_evidence($1) $api$;
REVOKE ALL ON FUNCTION public.fin_e3_request_bank_evidence_v1(uuid,uuid,date,text,numeric,text,text,text),public.fin_e3_apply_bank_evidence_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_e3_request_bank_evidence_v1(uuid,uuid,date,text,numeric,text,text,text),public.fin_e3_apply_bank_evidence_v1(uuid) TO authenticated;
COMMIT;
