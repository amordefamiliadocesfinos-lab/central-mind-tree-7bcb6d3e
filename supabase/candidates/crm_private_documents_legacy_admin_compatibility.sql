-- CRM-UX02: delta for existing legacy administrator, not an executable migration.
-- Production installation through native migration ledger; no identity/grant creation.
-- Keep session, per-contact read/ocr grants, exact binding and service-only RPC.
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
 AND (EXISTS(SELECT 1 FROM public.app_user_module_grants g WHERE g.auth_user_id=p_actor AND g.module_key='crm')
      OR EXISTS(SELECT 1 FROM public.app_users u WHERE u.auth_user_id=p_actor AND u.is_active
        AND u.access_model='legacy' AND upper(btrim(coalesce(u.role,'')))='ADMINISTRADOR'))
 AND EXISTS(SELECT 1 FROM public.service_messages m JOIN public.service_conversations c ON c.id=m.conversation_id
 WHERE m.id=a.message_id AND c.id=a.conversation_id AND c.contact_id=a.contact_id AND m.sender='customer')
 AND EXISTS(SELECT 1 FROM crm_private_documents.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=a.contact_id AND g.purpose='read' AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp())
 AND (p_purpose='read' OR EXISTS(SELECT 1 FROM crm_private_documents.access_grants g WHERE g.auth_user_id=p_actor AND g.contact_id=a.contact_id AND g.purpose='ocr' AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp())),false);
 INSERT INTO crm_private_documents.audit(actor,asset_id,purpose,allowed) VALUES(p_actor,p_asset,coalesce(p_purpose,'invalid'),ok);
 IF ok THEN RETURN QUERY SELECT a.object_key,a.sha256_hex,a.bytes,a.mime; END IF;
END $$;
REVOKE ALL ON FUNCTION public.crm_private_document_resolve(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_resolve(uuid,uuid,uuid,text) TO service_role;
