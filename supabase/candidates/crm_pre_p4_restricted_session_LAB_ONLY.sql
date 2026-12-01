-- PRE-P4 LAB ONLY. No linked project, no production migration.
DO $$ BEGIN
 IF to_regclass('public.crm_p2_disposable_marker') IS NULL THEN RAISE EXCEPTION 'Disposable fixture required'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.crm_p2_disposable_marker WHERE marker='CRM-P2-SYNTHETIC-ONLY') THEN RAISE EXCEPTION 'Disposable fixture required'; END IF;
END $$;
-- Reproduce official absence of broad auth.sessions privilege after baseline tests.
REVOKE SELECT ON auth.sessions FROM service_role;
DO $$ BEGIN
 IF has_table_privilege('service_role','auth.sessions','SELECT') OR has_any_column_privilege('service_role','auth.sessions','SELECT') THEN RAISE EXCEPTION 'Unexpected inherited session privileges'; END IF;
END $$;
-- Hosted-compatible candidate: the administrative channel already has
-- schema USAGE and the three required SELECT column privileges, but cannot
-- grant USAGE on auth to a new role. Do not alter Auth ownership or policies.
-- This explicit tradeoff (existing postgres owner) requires P4 review.
DO $$ BEGIN
 IF current_user<>'postgres' OR NOT has_schema_privilege(current_user,'auth','USAGE')
 OR NOT has_column_privilege(current_user,'auth.sessions','id','SELECT')
 OR NOT has_column_privilege(current_user,'auth.sessions','user_id','SELECT')
 OR NOT has_column_privilege(current_user,'auth.sessions','not_after','SELECT')
 OR has_table_privilege('authenticated','auth.sessions','SELECT')
 OR has_any_column_privilege('authenticated','auth.sessions','SELECT')
 OR has_any_column_privilege('anon','auth.sessions','SELECT')
 THEN RAISE EXCEPTION 'Existing authorized owner or direct-read boundary not available'; END IF;
END $$;
-- Private, fixed predicate. Only the trusted server can call it and only
-- after verifying the JWT with Auth. No dynamic SQL, arbitrary selectors,
-- session rows, user-granted identities or public SECURITY DEFINER endpoint.
CREATE FUNCTION crm_p2_private.session_is_live(p_actor uuid,p_session uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' SET row_security=on AS $$
 SELECT CASE WHEN current_setting('role',true)='service_role' AND auth.uid() IS NULL
 AND p_actor IS NOT NULL AND p_session IS NOT NULL THEN
 EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=p_session AND s.user_id=p_actor
 AND (s.not_after IS NULL OR s.not_after>clock_timestamp())) ELSE false END
$$;
REVOKE ALL ON FUNCTION crm_p2_private.session_is_live(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION crm_p2_private.session_is_live(uuid,uuid) TO service_role;
DO $$ BEGIN
 IF (SELECT pg_get_userbyid(p.proowner) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='crm_p2_private' AND p.proname='session_is_live') IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'Unexpected predicate owner'; END IF;
 IF has_function_privilege('authenticated','crm_p2_private.session_is_live(uuid,uuid)','EXECUTE')
 OR has_function_privilege('anon','crm_p2_private.session_is_live(uuid,uuid)','EXECUTE')
 OR NOT has_function_privilege('service_role','crm_p2_private.session_is_live(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected predicate ACL'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.crm_p2_resolve(p_actor uuid,p_session uuid,p_asset uuid,p_purpose text)
RETURNS TABLE(object_key text,sha256_hex text,bytes integer,mime text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a crm_p2_private.assets%ROWTYPE; ok boolean;
BEGIN
 IF current_user <> 'service_role' THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM crm_p2_private.assets x WHERE x.id=p_asset;
 ok := coalesce(
 p_purpose IN ('read','ocr') AND a.state='ready'
 AND crm_p2_private.session_is_live(p_actor,p_session)
 AND (SELECT count(*) FROM public.app_users u WHERE u.auth_user_id=p_actor)=1
 AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.auth_user_id=p_actor AND u.is_active)
 AND EXISTS(SELECT 1 FROM public.app_user_module_grants g WHERE g.auth_user_id=p_actor AND g.module_key='crm')
 AND EXISTS(SELECT 1 FROM public.service_messages m JOIN public.service_conversations c ON c.id=m.conversation_id
 WHERE m.id=a.message_id AND c.id=a.conversation_id AND c.contact_id=a.contact_id AND m.sender='customer')
 AND EXISTS(SELECT 1 FROM crm_p2_private.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=a.contact_id AND g.purpose='read' AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp())
 AND (p_purpose='read' OR EXISTS(SELECT 1 FROM crm_p2_private.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=a.contact_id AND g.purpose='ocr' AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp())),false);
 INSERT INTO crm_p2_private.audit(actor,asset_id,purpose,allowed) VALUES(p_actor,p_asset,coalesce(p_purpose,'invalid'),ok);
 IF ok THEN RETURN QUERY SELECT a.object_key,a.sha256_hex,a.bytes,a.mime; END IF;
END $$;
REVOKE ALL ON FUNCTION public.crm_p2_resolve(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_p2_resolve(uuid,uuid,uuid,text) TO service_role;

-- Only service_role may call, with actor/session from verified Auth response.
-- Scope comes from request but is never an authority; exact binding and
-- the existing resolver are required. Never return object path to browser.
CREATE FUNCTION public.crm_pre_p4_lab_resolve_scope(p_actor uuid,p_session uuid,p_contact uuid,p_conversation uuid,p_message uuid,p_asset uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a uuid;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN NULL; END IF;
 SELECT x.id INTO a FROM crm_p2_private.assets x
 WHERE x.contact_id=p_contact AND x.conversation_id=p_conversation AND x.message_id=p_message
 AND (p_asset IS NULL OR x.id=p_asset) AND x.mime IN ('application/pdf','image/png','image/jpeg') AND x.state='ready';
 IF a IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.crm_p2_resolve(p_actor,p_session,a,'ocr')) THEN RETURN NULL; END IF;
 RETURN a;
END $$;
REVOKE ALL ON FUNCTION public.crm_pre_p4_lab_resolve_scope(uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_pre_p4_lab_resolve_scope(uuid,uuid,uuid,uuid,uuid,uuid) TO service_role;
