-- ID06B candidate. Apply only through the official native migration mechanism.
-- Manage the administrator's own access; never remove the protected inbound scope.
CREATE FUNCTION crm_private_documents.manage_contact_access(p_actor uuid,p_session uuid,p_instance text,p_contact uuid,p_conversation uuid,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE sender text; binding_state text; n integer; live integer; revoked integer; expiry timestamptz;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' OR auth.uid() IS NOT NULL
 OR NOT crm_private_documents.session_is_live(p_actor,p_session)
 OR p_action IS NULL OR p_action NOT IN ('status','revoke')
 OR p_instance IS NULL OR p_instance !~ '^[0-9]{1,64}$' OR p_contact IS NULL OR p_conversation IS NULL
 OR (SELECT count(*) FROM public.app_users u WHERE u.auth_user_id=p_actor)<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_users u WHERE u.auth_user_id=p_actor AND u.is_active
 AND u.access_model='legacy' AND upper(btrim(coalesce(u.role,'')))='ADMINISTRADOR')
 THEN RETURN NULL; END IF;
 SELECT c.contact_handle INTO sender FROM public.service_conversations c
 WHERE c.id=p_conversation AND c.contact_id=p_contact AND c.channel='whatsapp' FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_action='revoke' THEN
  -- Same contact lock used by ID06A; only the caller's own read/OCR pair.
  -- Capture and all other actors' grants remain unchanged.
  PERFORM pg_advisory_xact_lock(hashtextextended('crm-private-id06-contact:'||p_contact::text,0));
  IF NOT EXISTS(SELECT 1 FROM crm_private_documents.provider_contact_authority a
   WHERE a.instance=p_instance AND a.contact_id=p_contact AND a.conversation_id=p_conversation) THEN RETURN NULL; END IF;
  UPDATE crm_private_documents.access_grants g SET revoked_at=clock_timestamp()
   WHERE g.auth_user_id=p_actor AND g.contact_id=p_contact AND g.purpose IN ('read','ocr') AND g.revoked_at IS NULL;
 END IF;
 SELECT CASE WHEN count(*)=0 THEN 'not_linked' WHEN count(*) FILTER(WHERE a.revoked_at IS NULL)=1 AND count(*)=1 THEN 'protected' ELSE 'blocked' END
 INTO binding_state FROM crm_private_documents.provider_contact_authority a
 WHERE a.instance=p_instance AND a.contact_id=p_contact AND a.conversation_id=p_conversation;
 SELECT count(*),count(*) FILTER(WHERE g.revoked_at IS NULL AND g.valid_until>clock_timestamp()),
 count(*) FILTER(WHERE g.revoked_at IS NOT NULL), min(g.valid_until) FILTER(WHERE g.revoked_at IS NULL)
 INTO n,live,revoked,expiry FROM crm_private_documents.access_grants g
 WHERE g.auth_user_id=p_actor AND g.contact_id=p_contact AND g.purpose IN ('read','ocr');
 -- Suggestions only. Reuse ID06A's exact validation; activation still requires explicit confirmation.
 IF binding_state='blocked' OR revoked>0 OR sender IS NULL OR sender !~ '^55[0-9]{10,11}$'
 OR EXISTS(SELECT 1 FROM crm_private_documents.provider_contact_authority a WHERE a.instance=p_instance AND (a.sender_id=sender OR a.conversation_id=p_conversation) AND (a.contact_id<>p_contact OR a.conversation_id<>p_conversation OR a.sender_id<>sender OR a.revoked_at IS NOT NULL))
 OR (SELECT count(*) FROM public.service_conversations c WHERE c.channel='whatsapp' AND c.contact_handle=sender)<>1
 OR (SELECT count(*) FROM public.contacts x WHERE x.phone_normalized=sender)<>1
 OR NOT EXISTS(SELECT 1 FROM public.contacts x WHERE x.id=p_contact AND x.phone_normalized=sender AND x.is_active)
 OR NOT EXISTS(SELECT 1 FROM public.service_messages m JOIN public.integration_webhook_receipts w
 ON w.deduplication_key='meta_cloud_api:'||p_instance||':message:'||m.external_message_id
 WHERE m.conversation_id=p_conversation AND m.provider_name='meta_cloud_api' AND m.provider_instance_ref=p_instance
 AND m.source='provider' AND m.sender='customer' AND m.direction='inbound'
 AND w.provider_name='meta_cloud_api' AND w.provider_instance_ref=p_instance AND w.event_type='message' AND w.processing_status IN ('processed','ignored'))
 THEN sender:=NULL; END IF;
 RETURN jsonb_build_object('binding',binding_state,'access',CASE WHEN revoked>0 THEN 'revoked' WHEN live=2 AND binding_state='protected' THEN 'active' WHEN n=0 THEN 'none' ELSE 'expired_or_partial' END,
 'valid_until',CASE WHEN live=2 AND revoked=0 AND binding_state='protected' THEN expiry ELSE NULL END,
 'suggested_sender',sender,'can_revoke',binding_state IN ('protected','blocked') AND n>revoked);
END $$;
REVOKE ALL ON FUNCTION crm_private_documents.manage_contact_access(uuid,uuid,text,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION crm_private_documents.manage_contact_access(uuid,uuid,text,uuid,uuid,text) TO service_role;
CREATE FUNCTION public.crm_private_document_manage_contact_access(p_actor uuid,p_session uuid,p_instance text,p_contact uuid,p_conversation uuid,p_action text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN current_user='service_role' AND auth.uid() IS NULL THEN crm_private_documents.manage_contact_access(p_actor,p_session,p_instance,p_contact,p_conversation,p_action) ELSE NULL END
$$;
REVOKE ALL ON FUNCTION public.crm_private_document_manage_contact_access(uuid,uuid,text,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.crm_private_document_manage_contact_access(uuid,uuid,text,uuid,uuid,text) TO service_role;
