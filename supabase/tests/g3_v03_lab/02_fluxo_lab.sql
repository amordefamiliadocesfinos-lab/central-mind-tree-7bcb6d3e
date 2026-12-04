-- V0.3: PROTOTIPO INTEGRADO, NAO APLICAR EM PRODUCAO.
-- Requer 0011, 0012, 0016 e 01_modelo_lab.sql, em fixture descartavel.
DO $$ BEGIN
 IF current_database() <> 'fin_e3_disposable' THEN RAISE EXCEPTION 'G3_LAB_ONLY'; END IF;
END $$;

CREATE TABLE fin_e3_card_private.g3_lab_review_proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 authorization_request_id uuid NOT NULL REFERENCES fin_e3_card_private.authorization_requests(id),
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 account_id uuid NOT NULL REFERENCES public.financial_accounts(id),
 session_id uuid NOT NULL,
 file_name text NOT NULL,
 file_digest text NOT NULL CHECK(file_digest ~ '^[0-9a-f]{64}$'),
 payload jsonb NOT NULL,
 ledger_snapshot jsonb NOT NULL,
 snapshot_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 approved_by uuid REFERENCES auth.users(id),
 approved_at timestamptz,
 CHECK ((approved_by IS NULL) = (approved_at IS NULL)),
 CHECK (approved_by IS NULL OR approved_by<>actor_id)
);
ALTER TABLE fin_e3_card_private.g3_lab_review_proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_card_private.g3_lab_review_proposals FROM PUBLIC,anon,authenticated,service_role;

-- Only current authenticated administrator identities from the existing contract.
-- No expansion to scoped or agent identities in this lab.
CREATE FUNCTION fin_e3_card_private.g3_lab_authority()
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE c uuid;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'G3_SESSION_REQUIRED'; END IF;
 SELECT id INTO c FROM public.app_admin_capabilities WHERE auth_user_id=auth.uid() AND capability='finance_g3_authorize' AND active AND revoked_at IS NULL FOR SHARE;
 IF c IS NULL THEN RAISE EXCEPTION 'G3_AUTHORITY_REQUIRED'; END IF;
 RETURN c;
END $$;

-- Validate and lock the original decision and grant. Use server-side identity/time.
CREATE FUNCTION fin_e3_card_private.g3_lab_scope(p_account uuid,p_operation text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE req uuid;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'G3_SESSION_REQUIRED'; END IF;
 SELECT q.id INTO req FROM fin_e3_card_private.authorizations a
 JOIN fin_e3_card_private.authorization_requests q ON q.id=a.source_request_id
 JOIN public.app_admin_capabilities c ON c.id=q.authority_capability_id
 WHERE a.actor_id=auth.uid() AND a.account_id=p_account
 FOR SHARE OF a,q,c;
 IF req IS NULL OR NOT fin_e3_card_private.g3_scope_matches_draft(auth.uid(),p_account,(auth.jwt()->>'session_id')::uuid,p_operation,clock_timestamp()) THEN
  RAISE EXCEPTION 'G3_SCOPE_REQUIRED';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_account AND is_active AND type='cartao') THEN RAISE EXCEPTION 'G3_CARD_REQUIRED'; END IF;
 RETURN req;
END $$;

-- Owner decision. A request identifier alone never grants access.
CREATE FUNCTION fin_e3_card_private.g3_lab_decide(p_request uuid,p_ordinary boolean,p_reviewed boolean,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cap uuid; q fin_e3_card_private.authorization_requests%ROWTYPE; t timestamptz; old_grant fin_e3_card_private.authorizations%ROWTYPE;
BEGIN
 cap:=fin_e3_card_private.g3_lab_authority();
 IF p_ordinary IS NULL OR p_reviewed IS NULL OR NOT(p_ordinary OR p_reviewed) OR nullif(btrim(p_reason),'') IS NULL OR length(p_reason)>500 THEN RAISE EXCEPTION 'G3_DECISION_REQUIRED'; END IF;
 SELECT * INTO q FROM fin_e3_card_private.authorization_requests WHERE id=p_request FOR UPDATE;
 IF q.id IS NULL OR q.actor_id=auth.uid() THEN RAISE EXCEPTION 'G3_INDEPENDENT_APPROVER_REQUIRED'; END IF;
 IF q.approved_at IS NOT NULL THEN RAISE EXCEPTION 'G3_REQUEST_ALREADY_DECIDED'; END IF;
 t:=clock_timestamp();
 IF q.request_expires_at<=t OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=q.actor_id AND NOT u.is_anonymous)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=q.session_id AND s.user_id=q.actor_id AND (s.not_after IS NULL OR s.not_after>t))
 OR (SELECT count(*) FROM public.app_users u WHERE u.auth_user_id=q.actor_id AND u.is_active)<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_users u WHERE u.auth_user_id=q.actor_id AND u.is_active AND u.role='Administrador' AND u.access_model='legacy')
 OR NOT EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=q.account_id AND a.is_active AND a.type='cartao') THEN RAISE EXCEPTION 'G3_REQUEST_INELIGIBLE'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:card-request:'||q.actor_id::text||':'||q.account_id::text,0));
 SELECT * INTO old_grant FROM fin_e3_card_private.authorizations WHERE actor_id=q.actor_id AND account_id=q.account_id FOR UPDATE;
 IF old_grant.enabled AND old_grant.expires_at>t THEN RAISE EXCEPTION 'G3_ACTIVE_GRANT_EXISTS'; END IF;
 UPDATE fin_e3_card_private.authorization_requests SET approved_at=t,approved_until=t+interval '1 hour',decision_ref=btrim(p_reason),authority_capability_id=cap,approved_by_auth_user_id=auth.uid(),allow_ordinary=p_ordinary,allow_reviewed=p_reviewed WHERE id=q.id;
 INSERT INTO fin_e3_card_private.authorizations(actor_id,account_id,decision_ref,expires_at,enabled,source_request_id)
 VALUES(q.actor_id,q.account_id,btrim(p_reason),t+interval '1 hour',true,q.id)
 ON CONFLICT(actor_id,account_id) DO UPDATE SET decision_ref=EXCLUDED.decision_ref,expires_at=EXCLUDED.expires_at,enabled=true,source_request_id=EXCLUDED.source_request_id;
 RETURN jsonb_build_object('request_id',q.id,'account_id',q.account_id,'actor_id',q.actor_id,'expires_at',t+interval '1 hour');
END $$;

-- Owner sees exact request before deciding; no search/list of other identities.
CREATE FUNCTION fin_e3_card_private.g3_lab_request_preview(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 PERFORM fin_e3_card_private.g3_lab_authority();
 RETURN (SELECT jsonb_build_object('request_id',q.id,'actor_id',q.actor_id,'account_id',q.account_id,'requested_at',q.requested_at,'expires_at',q.request_expires_at,'state',CASE WHEN q.approved_at IS NULL THEN 'pending' ELSE 'decided' END) FROM fin_e3_card_private.authorization_requests q WHERE q.id=p_request AND q.actor_id<>auth.uid());
END $$;

-- Revocation linked to the original grant, no arbitrary client actor identity.
CREATE FUNCTION fin_e3_card_private.g3_lab_revoke(p_request uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cap uuid; n integer;
BEGIN
 cap:=fin_e3_card_private.g3_lab_authority();
 UPDATE fin_e3_card_private.authorizations a SET enabled=false FROM fin_e3_card_private.authorization_requests q
 WHERE q.id=p_request AND a.source_request_id=q.id AND a.actor_id=q.actor_id AND a.account_id=q.account_id AND q.authority_capability_id=cap AND q.approved_by_auth_user_id=auth.uid() AND a.enabled;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=1 THEN UPDATE fin_e3_card_private.authorization_requests SET revoked_at=clock_timestamp(),revoked_by_auth_user_id=auth.uid() WHERE id=p_request; END IF;
 RETURN n=1;
END $$;

-- Status is advisory. Every operation independently rechecks scope.
CREATE FUNCTION fin_e3_card_private.g3_lab_writer_status(p_account uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE o boolean:=false; r boolean:=false; c boolean:=false;
BEGIN
 IF fin_e3_card_private.session_admin() IS TRUE AND EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_account AND is_active AND type='cartao') THEN
  c:=EXISTS(SELECT 1 FROM public.app_admin_capabilities WHERE auth_user_id=auth.uid() AND capability='finance_g3_authorize' AND active AND revoked_at IS NULL);
  o:=fin_e3_card_private.g3_scope_matches_draft(auth.uid(),p_account,(auth.jwt()->>'session_id')::uuid,'ordinary',clock_timestamp());
  r:=fin_e3_card_private.g3_scope_matches_draft(auth.uid(),p_account,(auth.jwt()->>'session_id')::uuid,'reviewed',clock_timestamp());
 END IF;
 RETURN jsonb_build_object('contract','fin-e3-card-v2-lab','account_id',p_account,'ordinary_ready',o,'residual_ready',r,'authority_ready',c);
END $$;

-- Keep the original validated writer and original G3 authorization guard intact.
CREATE FUNCTION fin_e3_card_private.g3_lab_import(p_account uuid,p_file_name text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 PERFORM fin_e3_card_private.g3_lab_scope(p_account,'ordinary');
 RETURN fin_e3_card_private.import_purchases(p_account,p_file_name,p_rows);
END $$;

-- A proposal never writes financial entries. Snapshot generated by the server.
-- The existing prepare function's full row validation is still mandatory at approval.
CREATE FUNCTION fin_e3_card_private.g3_lab_propose_review(p_account uuid,p_file_name text,p_file_digest text,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE req uuid; rid uuid; snap jsonb; h text;
BEGIN
 req:=fin_e3_card_private.g3_lab_scope(p_account,'reviewed');
 IF p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx' OR p_file_digest IS NULL OR p_file_digest !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_payload) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'G3_INVALID_PROPOSAL'; END IF;
 IF jsonb_array_length(p_payload) NOT BETWEEN 1 AND 100 OR octet_length(p_payload::text)>250000 THEN RAISE EXCEPTION 'G3_INVALID_PROPOSAL'; END IF;
 -- Prevent arbitrary target lookup through the snapshot: require each explicit link/date target within the selected account, or an unassigned purchase obligation.
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload) x(entry_id uuid,mode text) LEFT JOIN public.financial_entries e ON e.id=x.entry_id WHERE x.mode IS NULL OR x.mode NOT IN ('new','link','date') OR (x.mode='new' AND x.entry_id IS NOT NULL) OR (x.mode IN ('link','date') AND (e.id IS NULL OR (e.account_id IS DISTINCT FROM p_account AND NOT (x.mode='link' AND e.account_id IS NULL AND e.purchase_order_id IS NOT NULL))))) THEN RAISE EXCEPTION 'G3_INVALID_TARGET'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload) x(hash text) JOIN public.financial_entries e ON e.import_hash=x.hash WHERE e.account_id IS DISTINCT FROM p_account) THEN RAISE EXCEPTION 'G3_INVALID_TARGET'; END IF;
 snap:=fin_e3_card_private.residual_snapshot(p_account,p_payload);
 h:=encode(sha256(convert_to(snap::text,'UTF8')),'hex');
 INSERT INTO fin_e3_card_private.g3_lab_review_proposals(authorization_request_id,actor_id,account_id,session_id,file_name,file_digest,payload,ledger_snapshot,snapshot_hash) VALUES(req,auth.uid(),p_account,(auth.jwt()->>'session_id')::uuid,p_file_name,p_file_digest,p_payload,snap,h) RETURNING id INTO rid;
 RETURN jsonb_build_object('id',rid,'state','pending','snapshot_hash',h);
END $$;

-- Only the original independent authority can read/approve the proposed facts.
CREATE FUNCTION fin_e3_card_private.g3_lab_review_inspect(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cap uuid; p fin_e3_card_private.g3_lab_review_proposals%ROWTYPE;
BEGIN
 cap:=fin_e3_card_private.g3_lab_authority();
 SELECT r.* INTO p FROM fin_e3_card_private.g3_lab_review_proposals r JOIN fin_e3_card_private.authorization_requests q ON q.id=r.authorization_request_id WHERE r.id=p_id AND q.authority_capability_id=cap AND q.approved_by_auth_user_id=auth.uid() AND r.actor_id<>auth.uid();
 IF p.id IS NULL OR NOT fin_e3_card_private.g3_scope_matches_draft(p.actor_id,p.account_id,p.session_id,'reviewed',clock_timestamp()) THEN RAISE EXCEPTION 'G3_REVIEW_NOT_AVAILABLE'; END IF;
 RETURN jsonb_build_object('id',p.id,'actor_id',p.actor_id,'account_id',p.account_id,'file_name',p.file_name,'file_digest',p.file_digest,'rows',p.payload,'snapshot_hash',p.snapshot_hash,'candidates',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x->'id','description',x->'description','value',x->'value','due_date',x->'due_date','account_id',x->'account_id','purchase_order_id',x->'purchase_order_id','value_paid',x->'value_paid','import_hash',x->'import_hash')),'[]'::jsonb) FROM jsonb_array_elements(p.ledger_snapshot) x),'approved_at',p.approved_at);
END $$;

-- Called only by the controlled owner decision endpoint below. Generator supplies
-- a separate lab copy of the existing full prepare body with this exact predicate.
CREATE FUNCTION fin_e3_card_private.g3_lab_preparation_allowed(p_id uuid,p_authorization uuid,p_file_name text,p_file_digest text,p_payload jsonb,p_snapshot text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cap uuid;
BEGIN
 cap:=fin_e3_card_private.g3_lab_authority();
 RETURN EXISTS(SELECT 1 FROM fin_e3_card_private.g3_lab_review_proposals p JOIN fin_e3_card_private.authorization_requests q ON q.id=p.authorization_request_id
 WHERE p.id=p_id AND p.authorization_request_id=p_authorization AND p.file_name=p_file_name AND p.file_digest=p_file_digest AND p.payload=p_payload AND p.snapshot_hash=p_snapshot AND p.approved_by=auth.uid() AND p.approved_at IS NOT NULL AND p.actor_id<>auth.uid() AND q.authority_capability_id=cap AND q.approved_by_auth_user_id=auth.uid() AND fin_e3_card_private.g3_scope_matches_draft(p.actor_id,p.account_id,p.session_id,'reviewed',clock_timestamp()));
END $$;
