-- PROMOTION CANDIDATE, NOT A MIGRATION. Only the disposable integration proof
-- may apply this file. P4 requires explicit review/approval and a migration
-- generated via the approved workflow. No Auth schema changes or bucket setup.
BEGIN;
DO $$ BEGIN
 IF to_regclass('public.crm_p2_disposable_marker') IS NULL THEN RAISE EXCEPTION 'Disposable proof required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.crm_p2_disposable_marker WHERE marker='CRM-P2-SYNTHETIC-ONLY') THEN RAISE EXCEPTION 'Disposable proof required'; END IF;
 IF has_any_column_privilege('service_role','auth.sessions','SELECT') THEN RAISE EXCEPTION 'Unexpected direct session access'; END IF;
END $$;
CREATE SCHEMA crm_private_documents;
REVOKE ALL ON SCHEMA crm_private_documents FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA crm_private_documents TO service_role;
CREATE TABLE crm_private_documents.access_grants (
 auth_user_id uuid NOT NULL REFERENCES auth.users(id),
 contact_id uuid NOT NULL REFERENCES public.contacts(id),
 purpose text NOT NULL CHECK(purpose IN ('read','ocr')),
 valid_until timestamptz NOT NULL,
 revoked_at timestamptz,
 PRIMARY KEY(auth_user_id,contact_id,purpose)
);
CREATE TABLE crm_private_documents.assets (
 id uuid PRIMARY KEY, message_id uuid NOT NULL UNIQUE REFERENCES public.service_messages(id),
 conversation_id uuid NOT NULL REFERENCES public.service_conversations(id),
 contact_id uuid NOT NULL REFERENCES public.contacts(id),
 object_key text NOT NULL UNIQUE CHECK(object_key ~ '^[0-9a-f-]{36}$'),
 sha256_hex text NOT NULL CHECK(sha256_hex ~ '^[a-f0-9]{64}$'),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 5242880),
 mime text NOT NULL CHECK(mime IN ('application/pdf','text/plain')),
 state text NOT NULL CHECK(state IN ('ready','pending','error'))
);
CREATE TABLE crm_private_documents.audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor uuid, asset_id uuid, purpose text NOT NULL,
 allowed boolean NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE crm_private_documents.access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_private_documents.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_private_documents.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA crm_private_documents FROM PUBLIC,anon,authenticated;
GRANT SELECT ON crm_private_documents.assets,crm_private_documents.access_grants TO service_role;
GRANT INSERT ON crm_private_documents.audit TO service_role;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA crm_private_documents TO service_role;
-- No direct Storage permissions for the private bucket. Restrictive guards
-- defend against a later broad permissive policy, without changing media.
CREATE POLICY crm_private_document_no_direct_read ON storage.objects AS RESTRICTIVE FOR SELECT TO anon,authenticated USING(bucket_id <> 'crm-documents-private');
CREATE POLICY crm_private_document_no_direct_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO anon,authenticated WITH CHECK(bucket_id <> 'crm-documents-private');
CREATE POLICY crm_private_document_no_direct_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon,authenticated USING(bucket_id <> 'crm-documents-private') WITH CHECK(bucket_id <> 'crm-documents-private');
CREATE POLICY crm_private_document_no_direct_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO anon,authenticated USING(bucket_id <> 'crm-documents-private');

CREATE TABLE crm_private_documents.receipts (
 id uuid PRIMARY KEY, instance text NOT NULL, external_message_id text NOT NULL, media_id text NOT NULL,
 message_id uuid NOT NULL UNIQUE REFERENCES public.service_messages(id), conversation_id uuid NOT NULL REFERENCES public.service_conversations(id),
 contact_id uuid NOT NULL REFERENCES public.contacts(id), mime text NOT NULL CHECK(mime IN ('application/pdf','text/plain')),
 verified boolean NOT NULL CHECK(verified), UNIQUE(instance,external_message_id)
);
CREATE TABLE crm_private_documents.reservations (
 receipt_id uuid PRIMARY KEY REFERENCES crm_private_documents.receipts(id),
 asset_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(), object_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 state text NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','ready','reconcile')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE crm_private_documents.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_private_documents.reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_private_documents.receipts,crm_private_documents.reservations FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON crm_private_documents.receipts TO service_role;
GRANT SELECT,INSERT,UPDATE ON crm_private_documents.reservations TO service_role;
GRANT INSERT ON crm_private_documents.assets TO service_role;
CREATE FUNCTION public.crm_private_document_receipt(p_receipt uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('receiptId',r.id,'provider','meta','direction','inbound','sender','customer',
 'instance',r.instance,'externalMessageId',r.external_message_id,'mediaId',r.media_id,'messageId',r.message_id,
 'conversationId',r.conversation_id,'contactId',r.contact_id,'mime',r.mime)
 FROM crm_private_documents.receipts r JOIN public.service_messages m ON m.id=r.message_id
 JOIN public.service_conversations c ON c.id=m.conversation_id
 WHERE current_user='service_role' AND r.id=p_receipt AND r.verified AND m.sender='customer'
 AND c.id=r.conversation_id AND c.contact_id=r.contact_id
$$;
CREATE FUNCTION public.crm_private_document_reserve(p_receipt uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE row crm_private_documents.reservations%ROWTYPE;
BEGIN
 IF current_user <> 'service_role' OR public.crm_private_document_receipt(p_receipt) IS NULL OR NOT public.crm_private_document_inbound_current(p_receipt) THEN RETURN NULL; END IF;
 INSERT INTO crm_private_documents.reservations(receipt_id) VALUES(p_receipt) ON CONFLICT DO NOTHING RETURNING * INTO row;
 IF FOUND THEN RETURN jsonb_build_object('state','reserved','assetId',row.asset_id,'objectKey',row.object_key); END IF;
 SELECT * INTO row FROM crm_private_documents.reservations WHERE receipt_id=p_receipt;
 RETURN jsonb_build_object('state',CASE WHEN row.state='ready' THEN 'ready' ELSE 'busy' END,'assetId',row.asset_id);
END $$;
CREATE FUNCTION public.crm_private_document_finish(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE row crm_private_documents.reservations%ROWTYPE; event crm_private_documents.receipts%ROWTYPE;
BEGIN
 IF current_user <> 'service_role' THEN RETURN 'denied'; END IF;
 SELECT * INTO row FROM crm_private_documents.reservations WHERE receipt_id=p_receipt FOR UPDATE;
 IF NOT FOUND OR row.asset_id<>p_asset OR row.object_key<>p_key OR row.state<>'reserved' THEN RETURN 'conflict'; END IF;
 IF public.crm_private_document_receipt(p_receipt) IS NULL THEN RETURN 'conflict'; END IF;
 SELECT * INTO event FROM crm_private_documents.receipts WHERE id=p_receipt;
 IF event.mime<>p_mime THEN RETURN 'conflict'; END IF;
 -- Local Storage metadata check: bytes/hash are computed and verified by the adapter.
 IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='crm-documents-private' AND o.name=p_key::text) THEN RETURN 'missing_object'; END IF;
 INSERT INTO crm_private_documents.assets(id,message_id,conversation_id,contact_id,object_key,sha256_hex,bytes,mime,state)
 VALUES(p_asset,event.message_id,event.conversation_id,event.contact_id,p_key::text,p_sha,p_bytes,p_mime,'ready');
 UPDATE crm_private_documents.reservations SET state='ready' WHERE receipt_id=p_receipt;
 RETURN 'ready';
END $$;
CREATE FUNCTION public.crm_private_document_reconcile(p_asset uuid,p_key uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 UPDATE crm_private_documents.reservations SET state='reconcile' WHERE current_user='service_role' AND asset_id=p_asset AND object_key=p_key AND state='reserved'
$$;
REVOKE ALL ON FUNCTION public.crm_private_document_receipt(uuid),public.crm_private_document_reserve(uuid),public.crm_private_document_finish(uuid,uuid,uuid,text,integer,text),public.crm_private_document_reconcile(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_receipt(uuid),public.crm_private_document_reserve(uuid),public.crm_private_document_finish(uuid,uuid,uuid,text,integer,text),public.crm_private_document_reconcile(uuid,uuid) TO service_role;
ALTER TABLE crm_private_documents.assets DROP CONSTRAINT assets_mime_check;
ALTER TABLE crm_private_documents.assets ADD CONSTRAINT assets_mime_check CHECK(mime IN ('application/pdf','text/plain','image/png','image/jpeg'));
ALTER TABLE crm_private_documents.receipts DROP CONSTRAINT receipts_mime_check;
ALTER TABLE crm_private_documents.receipts ADD CONSTRAINT receipts_mime_check CHECK(mime IN ('application/pdf','text/plain','image/png','image/jpeg'));
-- Bucket MIME allowlist updated via local Storage API by fixture, not SQL.

CREATE TABLE crm_private_documents.inbound_enabled(instance text PRIMARY KEY);
CREATE TABLE crm_private_documents.inbound_binding(receipt_id uuid PRIMARY KEY REFERENCES crm_private_documents.receipts(id),provider_receipt_id uuid UNIQUE NOT NULL REFERENCES public.integration_webhook_receipts(id));
ALTER TABLE crm_private_documents.inbound_enabled ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_private_documents.inbound_binding ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_private_documents.inbound_enabled,crm_private_documents.inbound_binding FROM PUBLIC,anon,authenticated;
GRANT SELECT ON crm_private_documents.inbound_enabled,crm_private_documents.inbound_binding TO service_role;
GRANT INSERT ON crm_private_documents.inbound_binding TO service_role;
-- Durable exact intention before the canonical message insert. Never store
-- message content, provider URL or token in this journal.
CREATE TABLE crm_private_documents.prelink_intent(
 receipt_id uuid PRIMARY KEY REFERENCES public.integration_webhook_receipts(id),
 instance text NOT NULL, external_message_id text NOT NULL, media_id text NOT NULL,
 message_id uuid NOT NULL UNIQUE, conversation_id uuid NOT NULL REFERENCES public.service_conversations(id),
 contact_id uuid NOT NULL REFERENCES public.contacts(id),
 mime text NOT NULL CHECK(mime IN ('application/pdf','text/plain','image/png','image/jpeg')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(instance,external_message_id)
);
ALTER TABLE crm_private_documents.prelink_intent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_private_documents.prelink_intent FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON crm_private_documents.prelink_intent TO service_role;
CREATE FUNCTION public.crm_private_document_stage_prelink(p_receipt uuid,p_instance text,p_external text,p_media text,p_message uuid,p_conversation uuid,p_contact uuid,p_mime text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL
 OR p_instance IS NULL OR p_instance !~ '^[0-9]{1,64}
-- Production needs a trusted writer and full immutable provenance, not this fixture.
CREATE FUNCTION public.crm_private_document_bind_inbound(p_receipt uuid,p_provider_receipt uuid,p_instance text,p_external text,p_media text,p_message uuid,p_conversation uuid,p_contact uuid,p_mime text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM crm_private_documents.inbound_enabled e WHERE e.instance=p_instance)
 OR NOT EXISTS(SELECT 1 FROM public.integration_webhook_receipts w WHERE w.id=p_provider_receipt AND w.provider_name='meta_cloud_api' AND w.provider_instance_ref=p_instance AND w.event_type='message' AND (w.processing_status='processing' OR (w.processing_status IN ('processed','ignored','error') AND EXISTS(SELECT 1 FROM crm_private_documents.prelink_intent i WHERE i.receipt_id=p_provider_receipt AND i.instance=p_instance AND i.external_message_id=p_external AND i.media_id=p_media AND i.message_id=p_message AND i.conversation_id=p_conversation AND i.contact_id=p_contact AND i.mime=p_mime))) AND w.deduplication_key='meta_cloud_api:'||p_instance||':message:'||p_external)
 OR NOT EXISTS(SELECT 1 FROM public.service_messages m JOIN public.service_conversations c ON c.id=m.conversation_id WHERE m.id=p_message AND m.sender='customer' AND m.direction='inbound' AND m.source='provider' AND c.channel='whatsapp' AND m.provider_name='meta_cloud_api' AND m.provider_instance_ref=p_instance AND m.external_message_id=p_external AND m.media_url IS NULL AND m.media_mime_type=p_mime AND c.id=p_conversation AND c.contact_id=p_contact) THEN RETURN false; END IF;
 INSERT INTO crm_private_documents.receipts VALUES(p_receipt,p_instance,p_external,p_media,p_message,p_conversation,p_contact,p_mime,true) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN
  RETURN EXISTS(SELECT 1 FROM crm_private_documents.receipts r JOIN crm_private_documents.inbound_binding b ON b.receipt_id=r.id WHERE r.id=p_receipt AND b.provider_receipt_id=p_provider_receipt AND r.instance=p_instance AND r.external_message_id=p_external AND r.media_id=p_media AND r.message_id=p_message AND r.conversation_id=p_conversation AND r.contact_id=p_contact AND r.mime=p_mime);
 END IF;
 INSERT INTO crm_private_documents.inbound_binding VALUES(p_receipt,p_provider_receipt);
 RETURN true;
END $$;
CREATE FUNCTION public.crm_private_document_inbound_current(p_receipt uuid) RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT current_user='service_role' AND EXISTS(
 SELECT 1 FROM crm_private_documents.inbound_binding b JOIN crm_private_documents.receipts r ON r.id=b.receipt_id
 JOIN crm_private_documents.inbound_enabled e ON e.instance=r.instance
 JOIN public.integration_webhook_receipts w ON w.id=b.provider_receipt_id
 JOIN public.service_messages m ON m.id=r.message_id JOIN public.service_conversations c ON c.id=m.conversation_id
 WHERE r.id=p_receipt AND w.provider_name='meta_cloud_api' AND w.provider_instance_ref=r.instance AND w.event_type='message' AND w.processing_status IN ('processing','processed','ignored','error')
 AND w.deduplication_key='meta_cloud_api:'||r.instance||':message:'||r.external_message_id
 AND m.provider_name='meta_cloud_api' AND m.provider_instance_ref=r.instance AND m.external_message_id=r.external_message_id AND m.sender='customer' AND m.direction='inbound' AND m.source='provider' AND c.channel='whatsapp' AND m.media_url IS NULL AND m.media_mime_type=r.mime AND c.id=r.conversation_id AND c.contact_id=r.contact_id)
$$;
-- Atomic finish with authoritative binding recheck, same transaction as P3 finish.
CREATE FUNCTION public.crm_private_document_finish_inbound(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NOT public.crm_private_document_inbound_current(p_receipt) THEN RETURN 'conflict'; END IF;
 RETURN public.crm_private_document_finish(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_bind_inbound(uuid,uuid,text,text,text,uuid,uuid,uuid,text),public.crm_private_document_inbound_current(uuid),public.crm_private_document_finish_inbound(uuid,uuid,uuid,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_bind_inbound(uuid,uuid,text,text,text,uuid,uuid,uuid,text),public.crm_private_document_inbound_current(uuid),public.crm_private_document_finish_inbound(uuid,uuid,uuid,text,integer,text) TO service_role;

CREATE TABLE crm_private_documents.upload_intent(
 receipt_id uuid PRIMARY KEY REFERENCES crm_private_documents.reservations(receipt_id),
 asset_id uuid NOT NULL UNIQUE, object_key uuid NOT NULL UNIQUE,
 sha256_hex text NOT NULL CHECK(sha256_hex ~ '^[a-f0-9]{64}$'),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 5242880),
 mime text NOT NULL CHECK(mime IN ('application/pdf','text/plain','image/png','image/jpeg')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE crm_private_documents.upload_intent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_private_documents.upload_intent FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON crm_private_documents.upload_intent TO service_role;
CREATE FUNCTION public.crm_private_document_record_upload_intent(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r crm_private_documents.reservations%ROWTYPE;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN false; END IF;
 SELECT * INTO r FROM crm_private_documents.reservations WHERE receipt_id=p_receipt FOR UPDATE;
 IF NOT FOUND OR r.state<>'reserved' OR r.asset_id<>p_asset OR r.object_key<>p_key
 OR NOT public.crm_private_document_inbound_current(p_receipt)
 OR NOT EXISTS(SELECT 1 FROM crm_private_documents.receipts e WHERE e.id=p_receipt AND e.mime=p_mime) THEN RETURN false; END IF;
 INSERT INTO crm_private_documents.upload_intent(receipt_id,asset_id,object_key,sha256_hex,bytes,mime)
 VALUES(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime) ON CONFLICT(receipt_id) DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM crm_private_documents.upload_intent i WHERE i.receipt_id=p_receipt AND i.asset_id=p_asset AND i.object_key=p_key AND i.sha256_hex=p_sha AND i.bytes=p_bytes AND i.mime=p_mime);
END $$;
-- Recovery may inspect an immutable manifest on reserved/reconcile, but never
-- reclaim a worker, allocate a new key, change a digest or delete an object.
-- Server verifies the existing complete bytes before finalizing.
CREATE FUNCTION public.crm_private_document_recovery_intent(p_receipt uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('assetId',i.asset_id,'objectKey',i.object_key,'sha256',i.sha256_hex,'bytes',i.bytes,'mime',i.mime)
 FROM crm_private_documents.upload_intent i JOIN crm_private_documents.reservations r USING(receipt_id)
 WHERE current_user='service_role' AND auth.uid() IS NULL AND i.receipt_id=p_receipt AND r.state IN ('reconcile','reserved') AND r.asset_id=i.asset_id AND r.object_key=i.object_key
 AND public.crm_private_document_inbound_current(p_receipt)
$$;
-- A single transaction locks the reservation and checks the manifest, then
-- uses the existing finalizer. No retry/download or delete is performed.
CREATE FUNCTION public.crm_private_document_commit_upload(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text,p_recovery boolean)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r crm_private_documents.reservations%ROWTYPE; outcome text;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN 'denied'; END IF;
 SELECT * INTO r FROM crm_private_documents.reservations WHERE receipt_id=p_receipt FOR UPDATE;
 IF NOT FOUND OR r.asset_id<>p_asset OR r.object_key<>p_key THEN RETURN 'conflict'; END IF;
 IF NOT EXISTS(SELECT 1 FROM crm_private_documents.upload_intent i WHERE i.receipt_id=p_receipt AND i.asset_id=p_asset AND i.object_key=p_key AND i.sha256_hex=p_sha AND i.bytes=p_bytes AND i.mime=p_mime) THEN RETURN 'conflict'; END IF;
 IF NOT public.crm_private_document_inbound_current(p_receipt) THEN RETURN 'conflict'; END IF;
 IF r.state='ready' THEN
  IF EXISTS(SELECT 1 FROM crm_private_documents.assets a WHERE a.id=p_asset AND a.object_key=p_key::text AND a.sha256_hex=p_sha AND a.bytes=p_bytes AND a.mime=p_mime) THEN RETURN 'ready'; END IF;
  RETURN 'conflict';
 END IF;
 IF p_recovery IS TRUE AND r.state='reconcile' THEN
  -- Subtransaction rolls back the transition if finalization fails.
  BEGIN
   UPDATE crm_private_documents.reservations SET state='reserved' WHERE receipt_id=p_receipt;
   outcome:=public.crm_private_document_finish_inbound(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
   IF outcome<>'ready' THEN RAISE EXCEPTION 'recovery_conflict' USING ERRCODE='P0001'; END IF;
  EXCEPTION WHEN raise_exception THEN RETURN 'conflict';
  END;
  RETURN 'ready';
 END IF;
 IF p_recovery IS NULL OR r.state<>'reserved' THEN RETURN 'conflict'; END IF;
 RETURN public.crm_private_document_finish_inbound(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_record_upload_intent(uuid,uuid,uuid,text,integer,text),public.crm_private_document_recovery_intent(uuid),public.crm_private_document_commit_upload(uuid,uuid,uuid,text,integer,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_record_upload_intent(uuid,uuid,uuid,text,integer,text),public.crm_private_document_recovery_intent(uuid),public.crm_private_document_commit_upload(uuid,uuid,uuid,text,integer,text,boolean) TO service_role;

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
CREATE FUNCTION crm_private_documents.session_is_live(p_actor uuid,p_session uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' SET row_security=on AS $$
 SELECT CASE WHEN current_setting('role',true)='service_role' AND auth.uid() IS NULL
 AND p_actor IS NOT NULL AND p_session IS NOT NULL THEN
 EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=p_session AND s.user_id=p_actor
 AND (s.not_after IS NULL OR s.not_after>clock_timestamp())) ELSE false END
$$;
REVOKE ALL ON FUNCTION crm_private_documents.session_is_live(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION crm_private_documents.session_is_live(uuid,uuid) TO service_role;
DO $$ BEGIN
 IF (SELECT pg_get_userbyid(p.proowner) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='crm_private_documents' AND p.proname='session_is_live') IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'Unexpected predicate owner'; END IF;
 IF has_function_privilege('authenticated','crm_private_documents.session_is_live(uuid,uuid)','EXECUTE')
 OR has_function_privilege('anon','crm_private_documents.session_is_live(uuid,uuid)','EXECUTE')
 OR NOT has_function_privilege('service_role','crm_private_documents.session_is_live(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected predicate ACL'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.crm_private_document_resolve(p_actor uuid,p_session uuid,p_asset uuid,p_purpose text)
RETURNS TABLE(object_key text,sha256_hex text,bytes integer,mime text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a crm_private_documents.assets%ROWTYPE; ok boolean;
BEGIN
 IF current_user <> 'service_role' OR auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM crm_private_documents.assets x WHERE x.id=p_asset;
 ok := coalesce(
 p_purpose IN ('read','ocr') AND a.state='ready'
 AND crm_private_documents.session_is_live(p_actor,p_session)
 AND EXISTS(SELECT 1 FROM crm_private_documents.reservations r WHERE r.asset_id=a.id AND r.state='ready' AND public.crm_private_document_inbound_current(r.receipt_id))
 AND (SELECT count(*) FROM public.app_users u WHERE u.auth_user_id=p_actor)=1
 AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.auth_user_id=p_actor AND u.is_active)
 AND EXISTS(SELECT 1 FROM public.app_user_module_grants g WHERE g.auth_user_id=p_actor AND g.module_key='crm')
 AND EXISTS(SELECT 1 FROM public.service_messages m JOIN public.service_conversations c ON c.id=m.conversation_id
 WHERE m.id=a.message_id AND c.id=a.conversation_id AND c.contact_id=a.contact_id AND m.sender='customer')
 AND EXISTS(SELECT 1 FROM crm_private_documents.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=a.contact_id AND g.purpose='read' AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp())
 AND (p_purpose='read' OR EXISTS(SELECT 1 FROM crm_private_documents.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=a.contact_id AND g.purpose='ocr' AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp())),false);
 INSERT INTO crm_private_documents.audit(actor,asset_id,purpose,allowed) VALUES(p_actor,p_asset,coalesce(p_purpose,'invalid'),ok);
 IF ok THEN RETURN QUERY SELECT a.object_key,a.sha256_hex,a.bytes,a.mime; END IF;
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_resolve(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_resolve(uuid,uuid,uuid,text) TO service_role;

-- Only service_role may call, with actor/session from verified Auth response.
-- Scope comes from request but is never an authority; exact binding and
-- the existing resolver are required. Never return object path to browser.
CREATE FUNCTION public.crm_private_document_resolve_scope(p_actor uuid,p_session uuid,p_contact uuid,p_conversation uuid,p_message uuid,p_asset uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a uuid;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN NULL; END IF;
 SELECT x.id INTO a FROM crm_private_documents.assets x
 WHERE x.contact_id=p_contact AND x.conversation_id=p_conversation AND x.message_id=p_message
 AND (p_asset IS NULL OR x.id=p_asset) AND x.mime IN ('application/pdf','image/png','image/jpeg') AND x.state='ready';
 IF a IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.crm_private_document_resolve(p_actor,p_session,a,'ocr')) THEN RETURN NULL; END IF;
 RETURN a;
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_resolve_scope(uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_resolve_scope(uuid,uuid,uuid,uuid,uuid,uuid) TO service_role;

-- Trusted server, only after upstream verified signed replay. No inference of
-- contact or media from current conversation; no commercial writer calls.
CREATE FUNCTION public.crm_private_document_recover_prelink(p_instance text,p_external text,p_media text,p_mime text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE i crm_private_documents.prelink_intent%ROWTYPE;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN NULL; END IF;
 SELECT * INTO i FROM crm_private_documents.prelink_intent x WHERE x.instance=p_instance AND x.external_message_id=p_external AND x.media_id=p_media AND x.mime=p_mime;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT public.crm_private_document_bind_inbound(i.receipt_id,i.receipt_id,i.instance,i.external_message_id,i.media_id,i.message_id,i.conversation_id,i.contact_id,i.mime) THEN RETURN NULL; END IF;
 IF NOT public.crm_private_document_inbound_current(i.receipt_id) THEN RETURN NULL; END IF;
 RETURN i.receipt_id;
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_recover_prelink(text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_recover_prelink(text,text,text,text) TO service_role;

COMMIT;

 OR p_media IS NULL OR p_media !~ '^[0-9]{1,64}
-- Production needs a trusted writer and full immutable provenance, not this fixture.
CREATE FUNCTION public.crm_private_document_bind_inbound(p_receipt uuid,p_provider_receipt uuid,p_instance text,p_external text,p_media text,p_message uuid,p_conversation uuid,p_contact uuid,p_mime text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM crm_private_documents.inbound_enabled e WHERE e.instance=p_instance)
 OR NOT EXISTS(SELECT 1 FROM public.integration_webhook_receipts w WHERE w.id=p_provider_receipt AND w.provider_name='meta_cloud_api' AND w.provider_instance_ref=p_instance AND w.event_type='message' AND w.processing_status='processing' AND w.deduplication_key='meta_cloud_api:'||p_instance||':message:'||p_external)
 OR NOT EXISTS(SELECT 1 FROM public.service_messages m JOIN public.service_conversations c ON c.id=m.conversation_id WHERE m.id=p_message AND m.sender='customer' AND m.direction='inbound' AND m.source='provider' AND c.channel='whatsapp' AND m.provider_name='meta_cloud_api' AND m.provider_instance_ref=p_instance AND m.external_message_id=p_external AND m.media_url IS NULL AND m.media_mime_type=p_mime AND c.id=p_conversation AND c.contact_id=p_contact) THEN RETURN false; END IF;
 INSERT INTO crm_private_documents.receipts VALUES(p_receipt,p_instance,p_external,p_media,p_message,p_conversation,p_contact,p_mime,true) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN
  RETURN EXISTS(SELECT 1 FROM crm_private_documents.receipts r JOIN crm_private_documents.inbound_binding b ON b.receipt_id=r.id WHERE r.id=p_receipt AND b.provider_receipt_id=p_provider_receipt AND r.instance=p_instance AND r.external_message_id=p_external AND r.media_id=p_media AND r.message_id=p_message AND r.conversation_id=p_conversation AND r.contact_id=p_contact AND r.mime=p_mime);
 END IF;
 INSERT INTO crm_private_documents.inbound_binding VALUES(p_receipt,p_provider_receipt);
 RETURN true;
END $$;
CREATE FUNCTION public.crm_private_document_inbound_current(p_receipt uuid) RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT current_user='service_role' AND EXISTS(
 SELECT 1 FROM crm_private_documents.inbound_binding b JOIN crm_private_documents.receipts r ON r.id=b.receipt_id
 JOIN crm_private_documents.inbound_enabled e ON e.instance=r.instance
 JOIN public.integration_webhook_receipts w ON w.id=b.provider_receipt_id
 JOIN public.service_messages m ON m.id=r.message_id JOIN public.service_conversations c ON c.id=m.conversation_id
 WHERE r.id=p_receipt AND w.provider_name='meta_cloud_api' AND w.provider_instance_ref=r.instance AND w.event_type='message' AND w.processing_status IN ('processing','processed','ignored','error')
 AND w.deduplication_key='meta_cloud_api:'||r.instance||':message:'||r.external_message_id
 AND m.provider_name='meta_cloud_api' AND m.provider_instance_ref=r.instance AND m.external_message_id=r.external_message_id AND m.sender='customer' AND m.direction='inbound' AND m.source='provider' AND c.channel='whatsapp' AND m.media_url IS NULL AND m.media_mime_type=r.mime AND c.id=r.conversation_id AND c.contact_id=r.contact_id)
$$;
-- Atomic finish with authoritative binding recheck, same transaction as P3 finish.
CREATE FUNCTION public.crm_private_document_finish_inbound(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NOT public.crm_private_document_inbound_current(p_receipt) THEN RETURN 'conflict'; END IF;
 RETURN public.crm_private_document_finish(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_bind_inbound(uuid,uuid,text,text,text,uuid,uuid,uuid,text),public.crm_private_document_inbound_current(uuid),public.crm_private_document_finish_inbound(uuid,uuid,uuid,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_bind_inbound(uuid,uuid,text,text,text,uuid,uuid,uuid,text),public.crm_private_document_inbound_current(uuid),public.crm_private_document_finish_inbound(uuid,uuid,uuid,text,integer,text) TO service_role;

CREATE TABLE crm_private_documents.upload_intent(
 receipt_id uuid PRIMARY KEY REFERENCES crm_private_documents.reservations(receipt_id),
 asset_id uuid NOT NULL UNIQUE, object_key uuid NOT NULL UNIQUE,
 sha256_hex text NOT NULL CHECK(sha256_hex ~ '^[a-f0-9]{64}$'),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 5242880),
 mime text NOT NULL CHECK(mime IN ('application/pdf','text/plain','image/png','image/jpeg')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE crm_private_documents.upload_intent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_private_documents.upload_intent FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON crm_private_documents.upload_intent TO service_role;
CREATE FUNCTION public.crm_private_document_record_upload_intent(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r crm_private_documents.reservations%ROWTYPE;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN false; END IF;
 SELECT * INTO r FROM crm_private_documents.reservations WHERE receipt_id=p_receipt FOR UPDATE;
 IF NOT FOUND OR r.state<>'reserved' OR r.asset_id<>p_asset OR r.object_key<>p_key
 OR NOT public.crm_private_document_inbound_current(p_receipt)
 OR NOT EXISTS(SELECT 1 FROM crm_private_documents.receipts e WHERE e.id=p_receipt AND e.mime=p_mime) THEN RETURN false; END IF;
 INSERT INTO crm_private_documents.upload_intent(receipt_id,asset_id,object_key,sha256_hex,bytes,mime)
 VALUES(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime) ON CONFLICT(receipt_id) DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM crm_private_documents.upload_intent i WHERE i.receipt_id=p_receipt AND i.asset_id=p_asset AND i.object_key=p_key AND i.sha256_hex=p_sha AND i.bytes=p_bytes AND i.mime=p_mime);
END $$;
-- Recovery can only inspect a reconciled reservation; never reclaim a live
-- worker, change the expected digest, or delete an uncertain object.
CREATE FUNCTION public.crm_private_document_recovery_intent(p_receipt uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('assetId',i.asset_id,'objectKey',i.object_key,'sha256',i.sha256_hex,'bytes',i.bytes,'mime',i.mime)
 FROM crm_private_documents.upload_intent i JOIN crm_private_documents.reservations r USING(receipt_id)
 WHERE current_user='service_role' AND auth.uid() IS NULL AND i.receipt_id=p_receipt AND r.state='reconcile' AND r.asset_id=i.asset_id AND r.object_key=i.object_key
 AND public.crm_private_document_inbound_current(p_receipt)
$$;
-- A single transaction locks the reservation and checks the manifest, then
-- uses the existing finalizer. No retry/download or delete is performed.
CREATE FUNCTION public.crm_private_document_commit_upload(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text,p_recovery boolean)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r crm_private_documents.reservations%ROWTYPE; outcome text;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN 'denied'; END IF;
 SELECT * INTO r FROM crm_private_documents.reservations WHERE receipt_id=p_receipt FOR UPDATE;
 IF NOT FOUND OR r.asset_id<>p_asset OR r.object_key<>p_key THEN RETURN 'conflict'; END IF;
 IF NOT EXISTS(SELECT 1 FROM crm_private_documents.upload_intent i WHERE i.receipt_id=p_receipt AND i.asset_id=p_asset AND i.object_key=p_key AND i.sha256_hex=p_sha AND i.bytes=p_bytes AND i.mime=p_mime) THEN RETURN 'conflict'; END IF;
 IF NOT public.crm_private_document_inbound_current(p_receipt) THEN RETURN 'conflict'; END IF;
 IF r.state='ready' THEN
  IF EXISTS(SELECT 1 FROM crm_private_documents.assets a WHERE a.id=p_asset AND a.object_key=p_key::text AND a.sha256_hex=p_sha AND a.bytes=p_bytes AND a.mime=p_mime) THEN RETURN 'ready'; END IF;
  RETURN 'conflict';
 END IF;
 IF p_recovery IS TRUE AND r.state='reconcile' THEN
  -- Subtransaction rolls back the transition if finalization fails.
  BEGIN
   UPDATE crm_private_documents.reservations SET state='reserved' WHERE receipt_id=p_receipt;
   outcome:=public.crm_private_document_finish_inbound(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
   IF outcome<>'ready' THEN RAISE EXCEPTION 'recovery_conflict' USING ERRCODE='P0001'; END IF;
  EXCEPTION WHEN raise_exception THEN RETURN 'conflict';
  END;
  RETURN 'ready';
 END IF;
 IF p_recovery IS DISTINCT FROM false OR r.state<>'reserved' THEN RETURN 'conflict'; END IF;
 RETURN public.crm_private_document_finish_inbound(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_record_upload_intent(uuid,uuid,uuid,text,integer,text),public.crm_private_document_recovery_intent(uuid),public.crm_private_document_commit_upload(uuid,uuid,uuid,text,integer,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_record_upload_intent(uuid,uuid,uuid,text,integer,text),public.crm_private_document_recovery_intent(uuid),public.crm_private_document_commit_upload(uuid,uuid,uuid,text,integer,text,boolean) TO service_role;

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
CREATE FUNCTION crm_private_documents.session_is_live(p_actor uuid,p_session uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' SET row_security=on AS $$
 SELECT CASE WHEN current_setting('role',true)='service_role' AND auth.uid() IS NULL
 AND p_actor IS NOT NULL AND p_session IS NOT NULL THEN
 EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=p_session AND s.user_id=p_actor
 AND (s.not_after IS NULL OR s.not_after>clock_timestamp())) ELSE false END
$$;
REVOKE ALL ON FUNCTION crm_private_documents.session_is_live(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION crm_private_documents.session_is_live(uuid,uuid) TO service_role;
DO $$ BEGIN
 IF (SELECT pg_get_userbyid(p.proowner) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='crm_private_documents' AND p.proname='session_is_live') IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'Unexpected predicate owner'; END IF;
 IF has_function_privilege('authenticated','crm_private_documents.session_is_live(uuid,uuid)','EXECUTE')
 OR has_function_privilege('anon','crm_private_documents.session_is_live(uuid,uuid)','EXECUTE')
 OR NOT has_function_privilege('service_role','crm_private_documents.session_is_live(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected predicate ACL'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.crm_private_document_resolve(p_actor uuid,p_session uuid,p_asset uuid,p_purpose text)
RETURNS TABLE(object_key text,sha256_hex text,bytes integer,mime text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a crm_private_documents.assets%ROWTYPE; ok boolean;
BEGIN
 IF current_user <> 'service_role' OR auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM crm_private_documents.assets x WHERE x.id=p_asset;
 ok := coalesce(
 p_purpose IN ('read','ocr') AND a.state='ready'
 AND crm_private_documents.session_is_live(p_actor,p_session)
 AND EXISTS(SELECT 1 FROM crm_private_documents.reservations r WHERE r.asset_id=a.id AND r.state='ready' AND public.crm_private_document_inbound_current(r.receipt_id))
 AND (SELECT count(*) FROM public.app_users u WHERE u.auth_user_id=p_actor)=1
 AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.auth_user_id=p_actor AND u.is_active)
 AND EXISTS(SELECT 1 FROM public.app_user_module_grants g WHERE g.auth_user_id=p_actor AND g.module_key='crm')
 AND EXISTS(SELECT 1 FROM public.service_messages m JOIN public.service_conversations c ON c.id=m.conversation_id
 WHERE m.id=a.message_id AND c.id=a.conversation_id AND c.contact_id=a.contact_id AND m.sender='customer')
 AND EXISTS(SELECT 1 FROM crm_private_documents.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=a.contact_id AND g.purpose='read' AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp())
 AND (p_purpose='read' OR EXISTS(SELECT 1 FROM crm_private_documents.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=a.contact_id AND g.purpose='ocr' AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp())),false);
 INSERT INTO crm_private_documents.audit(actor,asset_id,purpose,allowed) VALUES(p_actor,p_asset,coalesce(p_purpose,'invalid'),ok);
 IF ok THEN RETURN QUERY SELECT a.object_key,a.sha256_hex,a.bytes,a.mime; END IF;
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_resolve(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_resolve(uuid,uuid,uuid,text) TO service_role;

-- Only service_role may call, with actor/session from verified Auth response.
-- Scope comes from request but is never an authority; exact binding and
-- the existing resolver are required. Never return object path to browser.
CREATE FUNCTION public.crm_private_document_resolve_scope(p_actor uuid,p_session uuid,p_contact uuid,p_conversation uuid,p_message uuid,p_asset uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a uuid;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN NULL; END IF;
 SELECT x.id INTO a FROM crm_private_documents.assets x
 WHERE x.contact_id=p_contact AND x.conversation_id=p_conversation AND x.message_id=p_message
 AND (p_asset IS NULL OR x.id=p_asset) AND x.mime IN ('application/pdf','image/png','image/jpeg') AND x.state='ready';
 IF a IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.crm_private_document_resolve(p_actor,p_session,a,'ocr')) THEN RETURN NULL; END IF;
 RETURN a;
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_resolve_scope(uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_resolve_scope(uuid,uuid,uuid,uuid,uuid,uuid) TO service_role;

COMMIT;

 OR p_external IS NULL OR length(p_external) NOT BETWEEN 1 AND 256
 OR p_mime IS NULL OR p_mime NOT IN ('application/pdf','text/plain','image/png','image/jpeg') THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM crm_private_documents.inbound_enabled WHERE instance=p_instance)
 OR NOT EXISTS(SELECT 1 FROM public.integration_webhook_receipts w WHERE w.id=p_receipt AND w.provider_name='meta_cloud_api' AND w.provider_instance_ref=p_instance AND w.event_type='message' AND w.processing_status='processing' AND w.deduplication_key='meta_cloud_api:'||p_instance||':message:'||p_external)
 OR NOT EXISTS(SELECT 1 FROM public.service_conversations c WHERE c.id=p_conversation AND c.contact_id=p_contact AND c.channel='whatsapp') THEN RETURN false; END IF;
 INSERT INTO crm_private_documents.prelink_intent(receipt_id,instance,external_message_id,media_id,message_id,conversation_id,contact_id,mime)
 VALUES(p_receipt,p_instance,p_external,p_media,p_message,p_conversation,p_contact,p_mime) ON CONFLICT DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM crm_private_documents.prelink_intent i WHERE i.receipt_id=p_receipt AND i.instance=p_instance AND i.external_message_id=p_external AND i.media_id=p_media AND i.message_id=p_message AND i.conversation_id=p_conversation AND i.contact_id=p_contact AND i.mime=p_mime);
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_stage_prelink(uuid,text,text,text,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_stage_prelink(uuid,text,text,text,uuid,uuid,uuid,text) TO service_role;

-- Only server-verified event admitted AFTER canonical message insertion.
-- Production needs a trusted writer and full immutable provenance, not this fixture.
CREATE FUNCTION public.crm_private_document_bind_inbound(p_receipt uuid,p_provider_receipt uuid,p_instance text,p_external text,p_media text,p_message uuid,p_conversation uuid,p_contact uuid,p_mime text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM crm_private_documents.inbound_enabled e WHERE e.instance=p_instance)
 OR NOT EXISTS(SELECT 1 FROM public.integration_webhook_receipts w WHERE w.id=p_provider_receipt AND w.provider_name='meta_cloud_api' AND w.provider_instance_ref=p_instance AND w.event_type='message' AND w.processing_status='processing' AND w.deduplication_key='meta_cloud_api:'||p_instance||':message:'||p_external)
 OR NOT EXISTS(SELECT 1 FROM public.service_messages m JOIN public.service_conversations c ON c.id=m.conversation_id WHERE m.id=p_message AND m.sender='customer' AND m.direction='inbound' AND m.source='provider' AND c.channel='whatsapp' AND m.provider_name='meta_cloud_api' AND m.provider_instance_ref=p_instance AND m.external_message_id=p_external AND m.media_url IS NULL AND m.media_mime_type=p_mime AND c.id=p_conversation AND c.contact_id=p_contact) THEN RETURN false; END IF;
 INSERT INTO crm_private_documents.receipts VALUES(p_receipt,p_instance,p_external,p_media,p_message,p_conversation,p_contact,p_mime,true) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN
  RETURN EXISTS(SELECT 1 FROM crm_private_documents.receipts r JOIN crm_private_documents.inbound_binding b ON b.receipt_id=r.id WHERE r.id=p_receipt AND b.provider_receipt_id=p_provider_receipt AND r.instance=p_instance AND r.external_message_id=p_external AND r.media_id=p_media AND r.message_id=p_message AND r.conversation_id=p_conversation AND r.contact_id=p_contact AND r.mime=p_mime);
 END IF;
 INSERT INTO crm_private_documents.inbound_binding VALUES(p_receipt,p_provider_receipt);
 RETURN true;
END $$;
CREATE FUNCTION public.crm_private_document_inbound_current(p_receipt uuid) RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT current_user='service_role' AND EXISTS(
 SELECT 1 FROM crm_private_documents.inbound_binding b JOIN crm_private_documents.receipts r ON r.id=b.receipt_id
 JOIN crm_private_documents.inbound_enabled e ON e.instance=r.instance
 JOIN public.integration_webhook_receipts w ON w.id=b.provider_receipt_id
 JOIN public.service_messages m ON m.id=r.message_id JOIN public.service_conversations c ON c.id=m.conversation_id
 WHERE r.id=p_receipt AND w.provider_name='meta_cloud_api' AND w.provider_instance_ref=r.instance AND w.event_type='message' AND w.processing_status IN ('processing','processed','ignored','error')
 AND w.deduplication_key='meta_cloud_api:'||r.instance||':message:'||r.external_message_id
 AND m.provider_name='meta_cloud_api' AND m.provider_instance_ref=r.instance AND m.external_message_id=r.external_message_id AND m.sender='customer' AND m.direction='inbound' AND m.source='provider' AND c.channel='whatsapp' AND m.media_url IS NULL AND m.media_mime_type=r.mime AND c.id=r.conversation_id AND c.contact_id=r.contact_id)
$$;
-- Atomic finish with authoritative binding recheck, same transaction as P3 finish.
CREATE FUNCTION public.crm_private_document_finish_inbound(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NOT public.crm_private_document_inbound_current(p_receipt) THEN RETURN 'conflict'; END IF;
 RETURN public.crm_private_document_finish(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_bind_inbound(uuid,uuid,text,text,text,uuid,uuid,uuid,text),public.crm_private_document_inbound_current(uuid),public.crm_private_document_finish_inbound(uuid,uuid,uuid,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_bind_inbound(uuid,uuid,text,text,text,uuid,uuid,uuid,text),public.crm_private_document_inbound_current(uuid),public.crm_private_document_finish_inbound(uuid,uuid,uuid,text,integer,text) TO service_role;

CREATE TABLE crm_private_documents.upload_intent(
 receipt_id uuid PRIMARY KEY REFERENCES crm_private_documents.reservations(receipt_id),
 asset_id uuid NOT NULL UNIQUE, object_key uuid NOT NULL UNIQUE,
 sha256_hex text NOT NULL CHECK(sha256_hex ~ '^[a-f0-9]{64}$'),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 5242880),
 mime text NOT NULL CHECK(mime IN ('application/pdf','text/plain','image/png','image/jpeg')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE crm_private_documents.upload_intent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_private_documents.upload_intent FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON crm_private_documents.upload_intent TO service_role;
CREATE FUNCTION public.crm_private_document_record_upload_intent(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r crm_private_documents.reservations%ROWTYPE;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN false; END IF;
 SELECT * INTO r FROM crm_private_documents.reservations WHERE receipt_id=p_receipt FOR UPDATE;
 IF NOT FOUND OR r.state<>'reserved' OR r.asset_id<>p_asset OR r.object_key<>p_key
 OR NOT public.crm_private_document_inbound_current(p_receipt)
 OR NOT EXISTS(SELECT 1 FROM crm_private_documents.receipts e WHERE e.id=p_receipt AND e.mime=p_mime) THEN RETURN false; END IF;
 INSERT INTO crm_private_documents.upload_intent(receipt_id,asset_id,object_key,sha256_hex,bytes,mime)
 VALUES(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime) ON CONFLICT(receipt_id) DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM crm_private_documents.upload_intent i WHERE i.receipt_id=p_receipt AND i.asset_id=p_asset AND i.object_key=p_key AND i.sha256_hex=p_sha AND i.bytes=p_bytes AND i.mime=p_mime);
END $$;
-- Recovery can only inspect a reconciled reservation; never reclaim a live
-- worker, change the expected digest, or delete an uncertain object.
CREATE FUNCTION public.crm_private_document_recovery_intent(p_receipt uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('assetId',i.asset_id,'objectKey',i.object_key,'sha256',i.sha256_hex,'bytes',i.bytes,'mime',i.mime)
 FROM crm_private_documents.upload_intent i JOIN crm_private_documents.reservations r USING(receipt_id)
 WHERE current_user='service_role' AND auth.uid() IS NULL AND i.receipt_id=p_receipt AND r.state='reconcile' AND r.asset_id=i.asset_id AND r.object_key=i.object_key
 AND public.crm_private_document_inbound_current(p_receipt)
$$;
-- A single transaction locks the reservation and checks the manifest, then
-- uses the existing finalizer. No retry/download or delete is performed.
CREATE FUNCTION public.crm_private_document_commit_upload(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text,p_recovery boolean)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r crm_private_documents.reservations%ROWTYPE; outcome text;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN 'denied'; END IF;
 SELECT * INTO r FROM crm_private_documents.reservations WHERE receipt_id=p_receipt FOR UPDATE;
 IF NOT FOUND OR r.asset_id<>p_asset OR r.object_key<>p_key THEN RETURN 'conflict'; END IF;
 IF NOT EXISTS(SELECT 1 FROM crm_private_documents.upload_intent i WHERE i.receipt_id=p_receipt AND i.asset_id=p_asset AND i.object_key=p_key AND i.sha256_hex=p_sha AND i.bytes=p_bytes AND i.mime=p_mime) THEN RETURN 'conflict'; END IF;
 IF NOT public.crm_private_document_inbound_current(p_receipt) THEN RETURN 'conflict'; END IF;
 IF r.state='ready' THEN
  IF EXISTS(SELECT 1 FROM crm_private_documents.assets a WHERE a.id=p_asset AND a.object_key=p_key::text AND a.sha256_hex=p_sha AND a.bytes=p_bytes AND a.mime=p_mime) THEN RETURN 'ready'; END IF;
  RETURN 'conflict';
 END IF;
 IF p_recovery IS TRUE AND r.state='reconcile' THEN
  -- Subtransaction rolls back the transition if finalization fails.
  BEGIN
   UPDATE crm_private_documents.reservations SET state='reserved' WHERE receipt_id=p_receipt;
   outcome:=public.crm_private_document_finish_inbound(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
   IF outcome<>'ready' THEN RAISE EXCEPTION 'recovery_conflict' USING ERRCODE='P0001'; END IF;
  EXCEPTION WHEN raise_exception THEN RETURN 'conflict';
  END;
  RETURN 'ready';
 END IF;
 IF p_recovery IS DISTINCT FROM false OR r.state<>'reserved' THEN RETURN 'conflict'; END IF;
 RETURN public.crm_private_document_finish_inbound(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_record_upload_intent(uuid,uuid,uuid,text,integer,text),public.crm_private_document_recovery_intent(uuid),public.crm_private_document_commit_upload(uuid,uuid,uuid,text,integer,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_record_upload_intent(uuid,uuid,uuid,text,integer,text),public.crm_private_document_recovery_intent(uuid),public.crm_private_document_commit_upload(uuid,uuid,uuid,text,integer,text,boolean) TO service_role;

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
CREATE FUNCTION crm_private_documents.session_is_live(p_actor uuid,p_session uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' SET row_security=on AS $$
 SELECT CASE WHEN current_setting('role',true)='service_role' AND auth.uid() IS NULL
 AND p_actor IS NOT NULL AND p_session IS NOT NULL THEN
 EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=p_session AND s.user_id=p_actor
 AND (s.not_after IS NULL OR s.not_after>clock_timestamp())) ELSE false END
$$;
REVOKE ALL ON FUNCTION crm_private_documents.session_is_live(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION crm_private_documents.session_is_live(uuid,uuid) TO service_role;
DO $$ BEGIN
 IF (SELECT pg_get_userbyid(p.proowner) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='crm_private_documents' AND p.proname='session_is_live') IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'Unexpected predicate owner'; END IF;
 IF has_function_privilege('authenticated','crm_private_documents.session_is_live(uuid,uuid)','EXECUTE')
 OR has_function_privilege('anon','crm_private_documents.session_is_live(uuid,uuid)','EXECUTE')
 OR NOT has_function_privilege('service_role','crm_private_documents.session_is_live(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected predicate ACL'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.crm_private_document_resolve(p_actor uuid,p_session uuid,p_asset uuid,p_purpose text)
RETURNS TABLE(object_key text,sha256_hex text,bytes integer,mime text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a crm_private_documents.assets%ROWTYPE; ok boolean;
BEGIN
 IF current_user <> 'service_role' OR auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM crm_private_documents.assets x WHERE x.id=p_asset;
 ok := coalesce(
 p_purpose IN ('read','ocr') AND a.state='ready'
 AND crm_private_documents.session_is_live(p_actor,p_session)
 AND EXISTS(SELECT 1 FROM crm_private_documents.reservations r WHERE r.asset_id=a.id AND r.state='ready' AND public.crm_private_document_inbound_current(r.receipt_id))
 AND (SELECT count(*) FROM public.app_users u WHERE u.auth_user_id=p_actor)=1
 AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.auth_user_id=p_actor AND u.is_active)
 AND EXISTS(SELECT 1 FROM public.app_user_module_grants g WHERE g.auth_user_id=p_actor AND g.module_key='crm')
 AND EXISTS(SELECT 1 FROM public.service_messages m JOIN public.service_conversations c ON c.id=m.conversation_id
 WHERE m.id=a.message_id AND c.id=a.conversation_id AND c.contact_id=a.contact_id AND m.sender='customer')
 AND EXISTS(SELECT 1 FROM crm_private_documents.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=a.contact_id AND g.purpose='read' AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp())
 AND (p_purpose='read' OR EXISTS(SELECT 1 FROM crm_private_documents.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=a.contact_id AND g.purpose='ocr' AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp())),false);
 INSERT INTO crm_private_documents.audit(actor,asset_id,purpose,allowed) VALUES(p_actor,p_asset,coalesce(p_purpose,'invalid'),ok);
 IF ok THEN RETURN QUERY SELECT a.object_key,a.sha256_hex,a.bytes,a.mime; END IF;
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_resolve(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_resolve(uuid,uuid,uuid,text) TO service_role;

-- Only service_role may call, with actor/session from verified Auth response.
-- Scope comes from request but is never an authority; exact binding and
-- the existing resolver are required. Never return object path to browser.
CREATE FUNCTION public.crm_private_document_resolve_scope(p_actor uuid,p_session uuid,p_contact uuid,p_conversation uuid,p_message uuid,p_asset uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a uuid;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN NULL; END IF;
 SELECT x.id INTO a FROM crm_private_documents.assets x
 WHERE x.contact_id=p_contact AND x.conversation_id=p_conversation AND x.message_id=p_message
 AND (p_asset IS NULL OR x.id=p_asset) AND x.mime IN ('application/pdf','image/png','image/jpeg') AND x.state='ready';
 IF a IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.crm_private_document_resolve(p_actor,p_session,a,'ocr')) THEN RETURN NULL; END IF;
 RETURN a;
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_resolve_scope(uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_resolve_scope(uuid,uuid,uuid,uuid,uuid,uuid) TO service_role;

COMMIT;
