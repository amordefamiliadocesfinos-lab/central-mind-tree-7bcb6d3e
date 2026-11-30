-- P3 LAB ONLY: extends the P2 disposable candidate, never a migration.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.crm_p2_disposable_marker WHERE marker='CRM-P2-SYNTHETIC-ONLY') THEN RAISE EXCEPTION 'Lab required'; END IF;
END $$;
CREATE TABLE crm_p2_private.receipts (
 id uuid PRIMARY KEY, instance text NOT NULL, external_message_id text NOT NULL, media_id text NOT NULL,
 message_id uuid NOT NULL UNIQUE REFERENCES public.service_messages(id), conversation_id uuid NOT NULL REFERENCES public.service_conversations(id),
 contact_id uuid NOT NULL REFERENCES public.contacts(id), mime text NOT NULL CHECK(mime IN ('application/pdf','text/plain')),
 verified boolean NOT NULL CHECK(verified), UNIQUE(instance,external_message_id)
);
CREATE TABLE crm_p2_private.reservations (
 receipt_id uuid PRIMARY KEY REFERENCES crm_p2_private.receipts(id),
 asset_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(), object_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 state text NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','ready','reconcile')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE crm_p2_private.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_p2_private.reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_p2_private.receipts,crm_p2_private.reservations FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON crm_p2_private.receipts TO service_role;
GRANT SELECT,INSERT,UPDATE ON crm_p2_private.reservations TO service_role;
GRANT INSERT ON crm_p2_private.assets TO service_role;
CREATE FUNCTION public.crm_p3_lab_receipt(p_receipt uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('receiptId',r.id,'provider','meta','direction','inbound','sender','customer',
 'instance',r.instance,'externalMessageId',r.external_message_id,'mediaId',r.media_id,'messageId',r.message_id,
 'conversationId',r.conversation_id,'contactId',r.contact_id,'mime',r.mime)
 FROM crm_p2_private.receipts r JOIN public.service_messages m ON m.id=r.message_id
 JOIN public.service_conversations c ON c.id=m.conversation_id
 WHERE current_user='service_role' AND r.id=p_receipt AND r.verified AND m.sender='customer'
 AND c.id=r.conversation_id AND c.contact_id=r.contact_id
$$;
CREATE FUNCTION public.crm_p3_lab_reserve(p_receipt uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE row crm_p2_private.reservations%ROWTYPE;
BEGIN
 IF current_user <> 'service_role' OR public.crm_p3_lab_receipt(p_receipt) IS NULL THEN RETURN NULL; END IF;
 INSERT INTO crm_p2_private.reservations(receipt_id) VALUES(p_receipt) ON CONFLICT DO NOTHING RETURNING * INTO row;
 IF FOUND THEN RETURN jsonb_build_object('state','reserved','assetId',row.asset_id,'objectKey',row.object_key); END IF;
 SELECT * INTO row FROM crm_p2_private.reservations WHERE receipt_id=p_receipt;
 RETURN jsonb_build_object('state',CASE WHEN row.state='ready' THEN 'ready' ELSE 'busy' END,'assetId',row.asset_id);
END $$;
CREATE FUNCTION public.crm_p3_lab_finish(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE row crm_p2_private.reservations%ROWTYPE; event crm_p2_private.receipts%ROWTYPE;
BEGIN
 IF current_user <> 'service_role' THEN RETURN 'denied'; END IF;
 SELECT * INTO row FROM crm_p2_private.reservations WHERE receipt_id=p_receipt FOR UPDATE;
 IF NOT FOUND OR row.asset_id<>p_asset OR row.object_key<>p_key OR row.state<>'reserved' THEN RETURN 'conflict'; END IF;
 IF public.crm_p3_lab_receipt(p_receipt) IS NULL THEN RETURN 'conflict'; END IF;
 SELECT * INTO event FROM crm_p2_private.receipts WHERE id=p_receipt;
 IF event.mime<>p_mime THEN RETURN 'conflict'; END IF;
 -- Local Storage metadata check: bytes/hash are computed and verified by the adapter.
 IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='crm-documents-private' AND o.name=p_key::text) THEN RETURN 'missing_object'; END IF;
 INSERT INTO crm_p2_private.assets(id,message_id,conversation_id,contact_id,object_key,sha256_hex,bytes,mime,state)
 VALUES(p_asset,event.message_id,event.conversation_id,event.contact_id,p_key::text,p_sha,p_bytes,p_mime,'ready');
 UPDATE crm_p2_private.reservations SET state='ready' WHERE receipt_id=p_receipt;
 RETURN 'ready';
END $$;
CREATE FUNCTION public.crm_p3_lab_reconcile(p_asset uuid,p_key uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 UPDATE crm_p2_private.reservations SET state='reconcile' WHERE current_user='service_role' AND asset_id=p_asset AND object_key=p_key AND state='reserved'
$$;
-- Immutable verified receipt insertion, service-only fixture producer.
CREATE FUNCTION public.crm_p3_lab_record_receipt(p_id uuid,p_instance text,p_external text,p_media text,p_message uuid,p_conversation uuid,p_contact uuid,p_mime text) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user <> 'service_role' THEN RETURN false; END IF;
 INSERT INTO crm_p2_private.receipts VALUES(p_id,p_instance,p_external,p_media,p_message,p_conversation,p_contact,p_mime,true) ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.crm_p3_lab_receipt(uuid),public.crm_p3_lab_reserve(uuid),public.crm_p3_lab_finish(uuid,uuid,uuid,text,integer,text),public.crm_p3_lab_reconcile(uuid,uuid),public.crm_p3_lab_record_receipt(uuid,text,text,text,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_p3_lab_receipt(uuid),public.crm_p3_lab_reserve(uuid),public.crm_p3_lab_finish(uuid,uuid,uuid,text,integer,text),public.crm_p3_lab_reconcile(uuid,uuid),public.crm_p3_lab_record_receipt(uuid,text,text,text,uuid,uuid,uuid,text) TO service_role;
