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
-- Non-login, isolated function owner; not a Supabase user or app identity.
CREATE ROLE crm_lab_session_reader NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA auth,crm_p2_private TO crm_lab_session_reader;
GRANT SELECT(id,user_id,not_after) ON auth.sessions TO crm_lab_session_reader;
-- Explicitly scoped if the local Auth table has RLS enabled. Lab only.
CREATE POLICY crm_lab_session_reader_select ON auth.sessions FOR SELECT TO crm_lab_session_reader USING(true);
CREATE FUNCTION crm_p2_private.session_is_live(p_actor uuid,p_session uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' SET row_security=on AS $$
 SELECT CASE WHEN current_setting('role',true)='service_role' AND auth.uid() IS NULL
 AND p_actor IS NOT NULL AND p_session IS NOT NULL THEN
 EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=p_session AND s.user_id=p_actor
 AND (s.not_after IS NULL OR s.not_after>clock_timestamp())) ELSE false END
$$;
-- Transfer ownership with a temporary, non-inherited SET entitlement, then remove it.
GRANT crm_lab_session_reader TO postgres WITH SET TRUE, INHERIT FALSE;
GRANT CREATE ON SCHEMA crm_p2_private TO crm_lab_session_reader;
REVOKE ALL ON FUNCTION crm_p2_private.session_is_live(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION crm_p2_private.session_is_live(uuid,uuid) TO service_role;
ALTER FUNCTION crm_p2_private.session_is_live(uuid,uuid) OWNER TO crm_lab_session_reader;
REVOKE CREATE ON SCHEMA crm_p2_private FROM crm_lab_session_reader;
REVOKE SET OPTION FOR crm_lab_session_reader FROM postgres;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles u ON u.oid=m.member WHERE r.rolname='crm_lab_session_reader' AND u.rolname='postgres' AND (m.set_option OR m.inherit_option)) THEN RAISE EXCEPTION 'Temporary SET entitlement not removed'; END IF;
 IF NOT has_schema_privilege('crm_lab_session_reader','auth','USAGE') OR NOT has_column_privilege('crm_lab_session_reader','auth.sessions','id','SELECT') OR NOT has_column_privilege('crm_lab_session_reader','auth.sessions','user_id','SELECT') OR NOT has_column_privilege('crm_lab_session_reader','auth.sessions','not_after','SELECT') THEN RAISE EXCEPTION 'Restricted owner lacks necessary Auth privileges'; END IF;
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
