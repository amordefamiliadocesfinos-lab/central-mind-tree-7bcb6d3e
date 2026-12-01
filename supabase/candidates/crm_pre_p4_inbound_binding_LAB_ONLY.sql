-- LAB ONLY, after P2/P3 baseline. Synthetic projection of observed webhook fields.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.crm_p2_disposable_marker WHERE marker='CRM-P2-SYNTHETIC-ONLY') THEN RAISE EXCEPTION 'Lab required'; END IF;
END $$;
ALTER TABLE public.service_messages ADD COLUMN provider_name text, ADD COLUMN provider_instance_ref text, ADD COLUMN external_message_id text, ADD COLUMN direction text, ADD COLUMN media_url text, ADD COLUMN media_mime_type text;
CREATE TABLE public.integration_webhook_receipts(id uuid PRIMARY KEY,provider_name text NOT NULL,provider_instance_ref text NOT NULL,event_type text NOT NULL,deduplication_key text UNIQUE NOT NULL,processing_status text NOT NULL);
ALTER TABLE public.integration_webhook_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.integration_webhook_receipts FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.integration_webhook_receipts TO service_role;
CREATE TABLE crm_p2_private.inbound_enabled(instance text PRIMARY KEY);
CREATE TABLE crm_p2_private.inbound_binding(receipt_id uuid PRIMARY KEY REFERENCES crm_p2_private.receipts(id),provider_receipt_id uuid UNIQUE NOT NULL REFERENCES public.integration_webhook_receipts(id));
ALTER TABLE crm_p2_private.inbound_enabled ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_p2_private.inbound_binding ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_p2_private.inbound_enabled,crm_p2_private.inbound_binding FROM PUBLIC,anon,authenticated;
GRANT SELECT ON crm_p2_private.inbound_enabled,crm_p2_private.inbound_binding TO service_role;
GRANT INSERT ON crm_p2_private.inbound_binding TO service_role;
-- Only server-verified event admitted AFTER canonical message insertion.
-- Production needs a trusted writer and full immutable provenance, not this fixture.
CREATE FUNCTION public.crm_pre_p4_lab_bind_inbound(p_receipt uuid,p_provider_receipt uuid,p_instance text,p_external text,p_media text,p_message uuid,p_conversation uuid,p_contact uuid,p_mime text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM crm_p2_private.inbound_enabled e WHERE e.instance=p_instance)
 OR NOT EXISTS(SELECT 1 FROM public.integration_webhook_receipts w WHERE w.id=p_provider_receipt AND w.provider_name='meta_cloud_api' AND w.provider_instance_ref=p_instance AND w.event_type='message' AND w.processing_status='processing' AND w.deduplication_key='meta_cloud_api:'||p_instance||':message:'||p_external)
 OR NOT EXISTS(SELECT 1 FROM public.service_messages m JOIN public.service_conversations c ON c.id=m.conversation_id WHERE m.id=p_message AND m.sender='customer' AND m.direction='inbound' AND m.provider_name='meta_cloud_api' AND m.provider_instance_ref=p_instance AND m.external_message_id=p_external AND m.media_url IS NULL AND m.media_mime_type=p_mime AND c.id=p_conversation AND c.contact_id=p_contact) THEN RETURN false; END IF;
 INSERT INTO crm_p2_private.receipts VALUES(p_receipt,p_instance,p_external,p_media,p_message,p_conversation,p_contact,p_mime,true) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN
  RETURN EXISTS(SELECT 1 FROM crm_p2_private.receipts r JOIN crm_p2_private.inbound_binding b ON b.receipt_id=r.id WHERE r.id=p_receipt AND b.provider_receipt_id=p_provider_receipt AND r.instance=p_instance AND r.external_message_id=p_external AND r.media_id=p_media AND r.message_id=p_message AND r.conversation_id=p_conversation AND r.contact_id=p_contact AND r.mime=p_mime);
 END IF;
 INSERT INTO crm_p2_private.inbound_binding VALUES(p_receipt,p_provider_receipt);
 RETURN true;
END $$;
CREATE FUNCTION public.crm_pre_p4_lab_inbound_current(p_receipt uuid) RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT current_user='service_role' AND EXISTS(
 SELECT 1 FROM crm_p2_private.inbound_binding b JOIN crm_p2_private.receipts r ON r.id=b.receipt_id
 JOIN crm_p2_private.inbound_enabled e ON e.instance=r.instance
 JOIN public.integration_webhook_receipts w ON w.id=b.provider_receipt_id
 JOIN public.service_messages m ON m.id=r.message_id JOIN public.service_conversations c ON c.id=m.conversation_id
 WHERE r.id=p_receipt AND w.provider_name='meta_cloud_api' AND w.provider_instance_ref=r.instance AND w.event_type='message' AND w.processing_status='processing'
 AND w.deduplication_key='meta_cloud_api:'||r.instance||':message:'||r.external_message_id
 AND m.provider_name='meta_cloud_api' AND m.provider_instance_ref=r.instance AND m.external_message_id=r.external_message_id AND m.sender='customer' AND m.direction='inbound' AND m.media_url IS NULL AND m.media_mime_type=r.mime AND c.id=r.conversation_id AND c.contact_id=r.contact_id)
$$;
-- Atomic finish with authoritative binding recheck, same transaction as P3 finish.
CREATE FUNCTION public.crm_pre_p4_lab_finish_inbound(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NOT public.crm_pre_p4_lab_inbound_current(p_receipt) THEN RETURN 'conflict'; END IF;
 RETURN public.crm_p3_lab_finish(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
END $$;
REVOKE ALL ON FUNCTION public.crm_pre_p4_lab_bind_inbound(uuid,uuid,text,text,text,uuid,uuid,uuid,text),public.crm_pre_p4_lab_inbound_current(uuid),public.crm_pre_p4_lab_finish_inbound(uuid,uuid,uuid,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_pre_p4_lab_bind_inbound(uuid,uuid,text,text,text,uuid,uuid,uuid,text),public.crm_pre_p4_lab_inbound_current(uuid),public.crm_pre_p4_lab_finish_inbound(uuid,uuid,uuid,text,integer,text) TO service_role;
