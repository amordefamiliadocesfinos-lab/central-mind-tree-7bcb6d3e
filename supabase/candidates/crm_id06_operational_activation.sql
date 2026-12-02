-- ID06A candidate for native Lovable/Drizzle migration. NOT an applied migration.
-- Explicit administrator confirmation of the provider sender, not automatic
-- enrollment based on editable phone fields or broad CRM RLS.
-- Existing protected-sender and review contracts remain authoritative.
CREATE TABLE crm_private_documents.operational_approvals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor uuid NOT NULL REFERENCES auth.users(id),
 instance text NOT NULL,
 sender_id text NOT NULL,
 conversation_id uuid NOT NULL REFERENCES public.service_conversations(id),
 contact_id uuid NOT NULL REFERENCES public.contacts(id),
 approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 valid_until timestamptz NOT NULL
);
ALTER TABLE crm_private_documents.operational_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_private_documents.operational_approvals FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION crm_private_documents.activate_contact(p_actor uuid,p_session uuid,p_instance text,p_sender text,p_contact uuid,p_conversation uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE expiry timestamptz; current_binding crm_private_documents.provider_contact_authority%ROWTYPE;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' OR auth.uid() IS NOT NULL
 OR NOT crm_private_documents.session_is_live(p_actor,p_session)
 OR p_instance IS NULL OR p_instance !~ '^[0-9]{1,64}$'
 OR p_sender IS NULL OR p_sender !~ '^55[0-9]{10,11}$'
 OR p_contact IS NULL OR p_conversation IS NULL THEN RETURN false; END IF;
 -- Reuse only the existing active legacy administrative authority, not UI role claims.
 IF (SELECT count(*) FROM public.app_users u WHERE u.auth_user_id=p_actor)<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_users u WHERE u.auth_user_id=p_actor AND u.is_active
 AND u.access_model='legacy' AND upper(btrim(coalesce(u.role,'')))='ADMINISTRADOR')
 OR NOT EXISTS(SELECT 1 FROM crm_private_documents.inbound_enabled e WHERE e.instance=p_instance) THEN RETURN false; END IF;
 -- No extension or bootstrap of authority: inherit the earliest expiry of the
 -- administrator's current live read/OCR pair for an approved contact in this instance.
 SELECT min(least(g.valid_until,o.valid_until)) INTO expiry
 FROM crm_private_documents.access_grants g
 JOIN crm_private_documents.access_grants o ON o.auth_user_id=g.auth_user_id AND o.contact_id=g.contact_id AND o.purpose='ocr'
 JOIN crm_private_documents.provider_contact_authority a ON a.contact_id=g.contact_id AND a.instance=p_instance AND a.revoked_at IS NULL
 WHERE g.auth_user_id=p_actor AND g.purpose='read' AND g.revoked_at IS NULL AND o.revoked_at IS NULL
 AND g.valid_until>clock_timestamp() AND o.valid_until>clock_timestamp();
 IF expiry IS NULL OR expiry<=clock_timestamp() THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('crm-private-id06:'||p_instance||':'||p_sender,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('crm-private-id06-contact:'||p_contact::text,0));
 -- The administrator confirms the raw sender from the original channel.
 -- Require an exact unique match plus an existing canonical Meta inbound receipt.
 PERFORM 1 FROM public.service_conversations c JOIN public.contacts x ON x.id=c.contact_id
 WHERE c.id=p_conversation AND c.contact_id=p_contact AND c.channel='whatsapp'
 AND c.contact_handle=p_sender AND x.phone_normalized=p_sender AND x.is_active
 FOR SHARE OF c,x;
 IF NOT FOUND OR (SELECT count(*) FROM public.service_conversations c WHERE c.channel='whatsapp' AND c.contact_handle=p_sender)<>1
 OR (SELECT count(*) FROM public.contacts x WHERE x.phone_normalized=p_sender)<>1
 OR NOT EXISTS(
 SELECT 1 FROM public.service_messages m JOIN public.integration_webhook_receipts w
 ON w.deduplication_key='meta_cloud_api:'||p_instance||':message:'||m.external_message_id
 WHERE m.conversation_id=p_conversation AND m.provider_name='meta_cloud_api' AND m.provider_instance_ref=p_instance
 AND m.source='provider' AND m.sender='customer' AND m.direction='inbound'
 AND w.provider_name='meta_cloud_api' AND w.provider_instance_ref=p_instance AND w.event_type='message'
 AND w.processing_status IN ('processed','ignored')
 ) THEN RETURN false; END IF;
 SELECT * INTO current_binding FROM crm_private_documents.provider_contact_authority a
 WHERE a.instance=p_instance AND a.sender_id=p_sender FOR UPDATE;
 IF FOUND AND (current_binding.revoked_at IS NOT NULL OR current_binding.contact_id<>p_contact OR current_binding.conversation_id<>p_conversation) THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM crm_private_documents.provider_contact_authority a WHERE a.instance=p_instance AND a.conversation_id=p_conversation AND a.sender_id<>p_sender)
 OR EXISTS(SELECT 1 FROM crm_private_documents.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=p_contact AND g.revoked_at IS NOT NULL) THEN RETURN false; END IF;
 -- Never revive a revoked binding/grant. Same contact may be activated idempotently.
 INSERT INTO crm_private_documents.provider_contact_authority(instance,sender_id,contact_id,conversation_id)
 VALUES(p_instance,p_sender,p_contact,p_conversation) ON CONFLICT DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM crm_private_documents.provider_contact_authority a WHERE a.instance=p_instance AND a.sender_id=p_sender AND a.contact_id=p_contact AND a.conversation_id=p_conversation AND a.revoked_at IS NULL) THEN RAISE EXCEPTION 'Binding changed'; END IF;
 INSERT INTO crm_private_documents.access_grants(auth_user_id,contact_id,purpose,valid_until)
 SELECT p_actor,p_contact,purpose,expiry FROM unnest(ARRAY['read','ocr']) AS purposes(purpose)
 ON CONFLICT(auth_user_id,contact_id,purpose) DO UPDATE SET valid_until=greatest(crm_private_documents.access_grants.valid_until,EXCLUDED.valid_until)
 WHERE crm_private_documents.access_grants.revoked_at IS NULL;
 IF (SELECT count(*) FROM crm_private_documents.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=p_contact AND g.purpose IN ('read','ocr') AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp())<>2
 THEN RAISE EXCEPTION 'Grant changed'; END IF;
 INSERT INTO crm_private_documents.operational_approvals(actor,instance,sender_id,conversation_id,contact_id,valid_until)
 VALUES(p_actor,p_instance,p_sender,p_conversation,p_contact,expiry);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION crm_private_documents.activate_contact(uuid,uuid,text,text,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION crm_private_documents.activate_contact(uuid,uuid,text,text,uuid,uuid) TO service_role;
CREATE FUNCTION public.crm_private_document_activate_contact(p_actor uuid,p_session uuid,p_instance text,p_sender text,p_contact uuid,p_conversation uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN current_user='service_role' AND auth.uid() IS NULL THEN
 crm_private_documents.activate_contact(p_actor,p_session,p_instance,p_sender,p_contact,p_conversation) ELSE false END
$$;
REVOKE ALL ON FUNCTION public.crm_private_document_activate_contact(uuid,uuid,text,text,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.crm_private_document_activate_contact(uuid,uuid,text,text,uuid,uuid) TO service_role;
