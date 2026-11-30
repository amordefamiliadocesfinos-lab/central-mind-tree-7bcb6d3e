-- P3.5 LAB ONLY. Never apply to a linked project.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.crm_p2_disposable_marker WHERE marker='CRM-P2-SYNTHETIC-ONLY') THEN RAISE EXCEPTION 'Lab required'; END IF;
END $$;
CREATE FUNCTION public.crm_p3_lab_review_context(p_actor uuid,p_session uuid,p_asset uuid,p_contact uuid,p_conversation uuid,p_message uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN current_user='service_role' AND EXISTS (
  SELECT 1 FROM crm_p2_private.assets a WHERE a.id=p_asset AND a.contact_id=p_contact
  AND a.conversation_id=p_conversation AND a.message_id=p_message
 ) THEN EXISTS(SELECT 1 FROM public.crm_p2_resolve(p_actor,p_session,p_asset,'ocr')) ELSE false END
$$;
REVOKE ALL ON FUNCTION public.crm_p3_lab_review_context(uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_p3_lab_review_context(uuid,uuid,uuid,uuid,uuid,uuid) TO service_role;
