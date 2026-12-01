-- CRM-UX02: consult existing association only; no new permission or identity.
-- Revoked associations remain private, never fall back to public media.
-- Native migration after integration; no direct production execution of candidate.
CREATE FUNCTION public.crm_private_document_protected_sender(p_instance text,p_sender text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT current_user='service_role' AND auth.uid() IS NULL
 AND EXISTS(SELECT 1 FROM crm_private_documents.provider_contact_authority a
 WHERE a.instance=p_instance AND a.sender_id=p_sender)
$$;
REVOKE ALL ON FUNCTION public.crm_private_document_protected_sender(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_private_document_protected_sender(text,text) TO service_role;
