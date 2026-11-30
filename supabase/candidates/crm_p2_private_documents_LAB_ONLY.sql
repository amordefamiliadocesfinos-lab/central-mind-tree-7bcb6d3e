-- P2 LAB ONLY. Never place in migrations or apply to a linked project.
-- Requires synthetic fixture, real local auth/storage, and explicit lab sentinel.
DO $$ BEGIN
 IF to_regclass('public.crm_p2_disposable_marker') IS NULL THEN RAISE EXCEPTION 'P2 disposable fixture required'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.crm_p2_disposable_marker WHERE marker='CRM-P2-SYNTHETIC-ONLY') THEN RAISE EXCEPTION 'P2 disposable fixture required'; END IF;
END $$;
CREATE SCHEMA crm_p2_private;
REVOKE ALL ON SCHEMA crm_p2_private FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA crm_p2_private TO service_role;
CREATE TABLE crm_p2_private.access_grants (
 auth_user_id uuid NOT NULL REFERENCES auth.users(id),
 contact_id uuid NOT NULL REFERENCES public.contacts(id),
 purpose text NOT NULL CHECK(purpose IN ('read','ocr')),
 valid_until timestamptz NOT NULL,
 revoked_at timestamptz,
 PRIMARY KEY(auth_user_id,contact_id,purpose)
);
CREATE TABLE crm_p2_private.assets (
 id uuid PRIMARY KEY, message_id uuid NOT NULL UNIQUE REFERENCES public.service_messages(id),
 conversation_id uuid NOT NULL REFERENCES public.service_conversations(id),
 contact_id uuid NOT NULL REFERENCES public.contacts(id),
 object_key text NOT NULL UNIQUE CHECK(object_key ~ '^[0-9a-f-]{36}$'),
 sha256_hex text NOT NULL CHECK(sha256_hex ~ '^[a-f0-9]{64}$'),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 5242880),
 mime text NOT NULL CHECK(mime IN ('application/pdf','text/plain')),
 state text NOT NULL CHECK(state IN ('ready','pending','error'))
);
CREATE TABLE crm_p2_private.audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor uuid, asset_id uuid, purpose text NOT NULL,
 allowed boolean NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE crm_p2_private.access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_p2_private.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_p2_private.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA crm_p2_private FROM PUBLIC,anon,authenticated;
GRANT SELECT ON crm_p2_private.assets,crm_p2_private.access_grants TO service_role;
GRANT INSERT ON crm_p2_private.audit TO service_role;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA crm_p2_private TO service_role;
-- Explicit server-only resolver. Actor/session are derived ONLY by the backend
-- from the verified JWT, never accepted from browser request parameters.
CREATE FUNCTION public.crm_p2_resolve(p_actor uuid,p_session uuid,p_asset uuid,p_purpose text)
RETURNS TABLE(object_key text,sha256_hex text,bytes integer,mime text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a crm_p2_private.assets%ROWTYPE; ok boolean;
BEGIN
 IF current_user <> 'service_role' THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM crm_p2_private.assets x WHERE x.id=p_asset;
 ok := coalesce(
 p_purpose IN ('read','ocr') AND a.state='ready'
 AND EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=p_session AND s.user_id=p_actor AND (s.not_after IS NULL OR s.not_after>clock_timestamp()))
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
-- No direct Storage permissions for the private bucket. Restrictive guards
-- defend against a later broad permissive policy, without changing media.
CREATE POLICY crm_p2_no_direct_read ON storage.objects AS RESTRICTIVE FOR SELECT TO anon,authenticated USING(bucket_id <> 'crm-documents-private');
CREATE POLICY crm_p2_no_direct_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO anon,authenticated WITH CHECK(bucket_id <> 'crm-documents-private');
CREATE POLICY crm_p2_no_direct_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon,authenticated USING(bucket_id <> 'crm-documents-private') WITH CHECK(bucket_id <> 'crm-documents-private');
CREATE POLICY crm_p2_no_direct_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO anon,authenticated USING(bucket_id <> 'crm-documents-private');
