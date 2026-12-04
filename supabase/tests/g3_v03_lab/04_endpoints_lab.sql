-- Only after 01,02 and generated 03. All functions are candidate lab endpoints.
DO $$ BEGIN IF current_database()<>'fin_e3_disposable' THEN RAISE EXCEPTION 'G3_LAB_ONLY'; END IF; END $$;
CREATE FUNCTION fin_e3_card_private.g3_lab_review_approve(p_id uuid,p_snapshot_hash text,p_confirm boolean,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cap uuid; p fin_e3_card_private.g3_lab_review_proposals%ROWTYPE; result jsonb;
BEGIN
 cap:=fin_e3_card_private.g3_lab_authority();
 IF p_confirm IS DISTINCT FROM true OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 12 AND 500 THEN RAISE EXCEPTION 'G3_CONFIRM_EXACT_REVIEW'; END IF;
 SELECT r.* INTO p FROM fin_e3_card_private.g3_lab_review_proposals r JOIN fin_e3_card_private.authorization_requests q ON q.id=r.authorization_request_id WHERE r.id=p_id AND q.authority_capability_id=cap AND q.approved_by_auth_user_id=auth.uid() AND r.actor_id<>auth.uid() FOR UPDATE OF r;
 IF p.id IS NULL OR p.approved_at IS NOT NULL OR p.snapshot_hash IS DISTINCT FROM p_snapshot_hash THEN RAISE EXCEPTION 'G3_REVIEW_NOT_AVAILABLE'; END IF;
 PERFORM 1 FROM fin_e3_card_private.authorizations a JOIN fin_e3_card_private.authorization_requests q ON q.id=a.source_request_id WHERE a.actor_id=p.actor_id AND a.account_id=p.account_id AND q.id=p.authorization_request_id FOR SHARE OF a,q;
 IF NOT FOUND OR NOT fin_e3_card_private.g3_scope_matches_draft(p.actor_id,p.account_id,p.session_id,'reviewed',clock_timestamp()) THEN RAISE EXCEPTION 'G3_SCOPE_REQUIRED'; END IF;
 UPDATE fin_e3_card_private.g3_lab_review_proposals SET approved_by=auth.uid(),approved_at=clock_timestamp() WHERE id=p.id;
 -- This function is private and ungranted; it reuses the exact 0016 validation body.
 -- A stale snapshot or invalid target raises and rolls back the approval as well.
 result:=fin_e3_card_private.g3_lab_prepare_exact(p.id,p.authorization_request_id,p.file_name,p.file_digest,p.payload,p.snapshot_hash,btrim(p_reason));
 RETURN result;
END $$;

CREATE FUNCTION fin_e3_card_private.g3_lab_review_preview(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE p fin_e3_card_private.reviewed_residuals%ROWTYPE; req uuid;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'G3_SESSION_REQUIRED'; END IF;
 SELECT * INTO p FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id AND actor_id=auth.uid() AND session_id::text=auth.jwt()->>'session_id';
 IF p.id IS NULL THEN RAISE EXCEPTION 'G3_REVIEW_NOT_AVAILABLE'; END IF;
 req:=fin_e3_card_private.g3_lab_scope(p.account_id,'reviewed');
 IF req IS DISTINCT FROM p.authorization_request_id THEN RAISE EXCEPTION 'G3_REVIEW_NOT_AVAILABLE'; END IF;
 RETURN fin_e3_card_private.reviewed_residual_preview(p_id);
END $$;

CREATE FUNCTION fin_e3_card_private.g3_lab_apply(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE p fin_e3_card_private.reviewed_residuals%ROWTYPE; req uuid;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'G3_SESSION_REQUIRED'; END IF;
 SELECT * INTO p FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id AND actor_id=auth.uid() AND session_id::text=auth.jwt()->>'session_id';
 IF p.id IS NULL THEN RAISE EXCEPTION 'G3_REVIEW_NOT_AVAILABLE'; END IF;
 req:=fin_e3_card_private.g3_lab_scope(p.account_id,'reviewed');
 IF req IS DISTINCT FROM p.authorization_request_id THEN RAISE EXCEPTION 'G3_REVIEW_NOT_AVAILABLE'; END IF;
 RETURN fin_e3_card_private.apply_reviewed_residual(p_id);
END $$;

-- Close legacy write/preview RPCs in the isolated experiment so tests cannot
-- accidentally pass via the old path. No such change is performed in production.
REVOKE EXECUTE ON FUNCTION public.fin_e3_import_card_purchases_v1(uuid,text,jsonb),public.fin_e3_card_writer_status_v1(uuid),public.fin_op02_reviewed_residual_preview_v1(uuid),public.fin_op02_apply_reviewed_residual_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION fin_e3_card_private.import_purchases(uuid,text,jsonb),fin_e3_card_private.writer_status(uuid),fin_e3_card_private.reviewed_residual_preview(uuid),fin_e3_card_private.apply_reviewed_residual(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Public functions are unprivileged invokers. The bounded private functions
-- retain their own mandatory authorization checks, including direct calls.
CREATE FUNCTION public.fin_g3_lab_status(p_account uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.g3_lab_writer_status(p_account) $$;
CREATE FUNCTION public.fin_g3_lab_request_preview(p_request uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.g3_lab_request_preview(p_request) $$;
CREATE FUNCTION public.fin_g3_lab_decide(p_request uuid,p_ordinary boolean,p_reviewed boolean,p_reason text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.g3_lab_decide(p_request,p_ordinary,p_reviewed,p_reason) $$;
CREATE FUNCTION public.fin_g3_lab_revoke(p_request uuid) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.g3_lab_revoke(p_request) $$;
CREATE FUNCTION public.fin_g3_lab_import(p_account uuid,p_file_name text,p_rows jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.g3_lab_import(p_account,p_file_name,p_rows) $$;
CREATE FUNCTION public.fin_g3_lab_propose_review(p_account uuid,p_file_name text,p_file_digest text,p_payload jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.g3_lab_propose_review(p_account,p_file_name,p_file_digest,p_payload) $$;
CREATE FUNCTION public.fin_g3_lab_review_inspect(p_id uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.g3_lab_review_inspect(p_id) $$;
CREATE FUNCTION public.fin_g3_lab_review_approve(p_id uuid,p_snapshot_hash text,p_confirm boolean,p_reason text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.g3_lab_review_approve(p_id,p_snapshot_hash,p_confirm,p_reason) $$;
CREATE FUNCTION public.fin_g3_lab_review_preview(p_id uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.g3_lab_review_preview(p_id) $$;
CREATE FUNCTION public.fin_g3_lab_apply(p_id uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT fin_e3_card_private.g3_lab_apply(p_id) $$;

-- Enumerate exact function signatures; revoke default PUBLIC execute.
DO $acl$
DECLARE f record; n text; s text;
BEGIN
 FOR f IN SELECT p.oid::regprocedure::text AS sig,n.nspname,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='fin_e3_card_private' AND p.proname LIKE 'g3_lab_%') OR (n.nspname='public' AND p.proname LIKE 'fin_g3_lab_%') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f.sig);
  IF f.nspname='public' OR f.proname IN ('g3_lab_writer_status','g3_lab_request_preview','g3_lab_decide','g3_lab_revoke','g3_lab_import','g3_lab_propose_review','g3_lab_review_inspect','g3_lab_review_approve','g3_lab_review_preview','g3_lab_apply') THEN
   EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.sig);
  END IF;
 END LOOP;
END $acl$;
