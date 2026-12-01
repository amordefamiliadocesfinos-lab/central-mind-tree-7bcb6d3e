-- Disposable-only extension, after protected inbound baseline.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.crm_p2_disposable_marker WHERE marker='CRM-P2-SYNTHETIC-ONLY') THEN RAISE EXCEPTION 'Lab required'; END IF;
END $$;
-- Durable expected bytes before upload; immutable for one reservation.
CREATE TABLE crm_p2_private.upload_intent(
 receipt_id uuid PRIMARY KEY REFERENCES crm_p2_private.reservations(receipt_id),
 asset_id uuid NOT NULL UNIQUE, object_key uuid NOT NULL UNIQUE,
 sha256_hex text NOT NULL CHECK(sha256_hex ~ '^[a-f0-9]{64}$'),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 5242880),
 mime text NOT NULL CHECK(mime IN ('application/pdf','text/plain','image/png','image/jpeg')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE crm_p2_private.upload_intent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_p2_private.upload_intent FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON crm_p2_private.upload_intent TO service_role;
CREATE FUNCTION public.crm_pre_p4_lab_record_upload_intent(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r crm_p2_private.reservations%ROWTYPE;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN false; END IF;
 SELECT * INTO r FROM crm_p2_private.reservations WHERE receipt_id=p_receipt FOR UPDATE;
 IF NOT FOUND OR r.state<>'reserved' OR r.asset_id<>p_asset OR r.object_key<>p_key
 OR NOT public.crm_pre_p4_lab_inbound_current(p_receipt)
 OR NOT EXISTS(SELECT 1 FROM crm_p2_private.receipts e WHERE e.id=p_receipt AND e.mime=p_mime) THEN RETURN false; END IF;
 INSERT INTO crm_p2_private.upload_intent(receipt_id,asset_id,object_key,sha256_hex,bytes,mime)
 VALUES(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime) ON CONFLICT(receipt_id) DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM crm_p2_private.upload_intent i WHERE i.receipt_id=p_receipt AND i.asset_id=p_asset AND i.object_key=p_key AND i.sha256_hex=p_sha AND i.bytes=p_bytes AND i.mime=p_mime);
END $$;
-- Recovery can only inspect a reconciled reservation; never reclaim a live
-- worker, change the expected digest, or delete an uncertain object.
CREATE FUNCTION public.crm_pre_p4_lab_recovery_intent(p_receipt uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('assetId',i.asset_id,'objectKey',i.object_key,'sha256',i.sha256_hex,'bytes',i.bytes,'mime',i.mime)
 FROM crm_p2_private.upload_intent i JOIN crm_p2_private.reservations r USING(receipt_id)
 WHERE current_user='service_role' AND auth.uid() IS NULL AND i.receipt_id=p_receipt AND r.state='reconcile' AND r.asset_id=i.asset_id AND r.object_key=i.object_key
 AND public.crm_pre_p4_lab_inbound_current(p_receipt)
$$;
-- A single transaction locks the reservation and checks the manifest, then
-- uses the existing finalizer. No retry/download or delete is performed.
CREATE FUNCTION public.crm_pre_p4_lab_commit_upload(p_receipt uuid,p_asset uuid,p_key uuid,p_sha text,p_bytes integer,p_mime text,p_recovery boolean)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r crm_p2_private.reservations%ROWTYPE; outcome text;
BEGIN
 IF current_user<>'service_role' OR auth.uid() IS NOT NULL THEN RETURN 'denied'; END IF;
 SELECT * INTO r FROM crm_p2_private.reservations WHERE receipt_id=p_receipt FOR UPDATE;
 IF NOT FOUND OR r.asset_id<>p_asset OR r.object_key<>p_key THEN RETURN 'conflict'; END IF;
 IF NOT EXISTS(SELECT 1 FROM crm_p2_private.upload_intent i WHERE i.receipt_id=p_receipt AND i.asset_id=p_asset AND i.object_key=p_key AND i.sha256_hex=p_sha AND i.bytes=p_bytes AND i.mime=p_mime) THEN RETURN 'conflict'; END IF;
 IF NOT public.crm_pre_p4_lab_inbound_current(p_receipt) THEN RETURN 'conflict'; END IF;
 IF r.state='ready' THEN
  IF EXISTS(SELECT 1 FROM crm_p2_private.assets a WHERE a.id=p_asset AND a.object_key=p_key::text AND a.sha256_hex=p_sha AND a.bytes=p_bytes AND a.mime=p_mime) THEN RETURN 'ready'; END IF;
  RETURN 'conflict';
 END IF;
 IF p_recovery IS TRUE AND r.state='reconcile' THEN
  -- Subtransaction rolls back the transition if finalization fails.
  BEGIN
   UPDATE crm_p2_private.reservations SET state='reserved' WHERE receipt_id=p_receipt;
   outcome:=public.crm_pre_p4_lab_finish_inbound(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
   IF outcome<>'ready' THEN RAISE EXCEPTION 'recovery_conflict' USING ERRCODE='P0001'; END IF;
  EXCEPTION WHEN raise_exception THEN RETURN 'conflict';
  END;
  RETURN 'ready';
 END IF;
 IF p_recovery IS DISTINCT FROM false OR r.state<>'reserved' THEN RETURN 'conflict'; END IF;
 RETURN public.crm_pre_p4_lab_finish_inbound(p_receipt,p_asset,p_key,p_sha,p_bytes,p_mime);
END $$;
REVOKE ALL ON FUNCTION public.crm_pre_p4_lab_record_upload_intent(uuid,uuid,uuid,text,integer,text),public.crm_pre_p4_lab_recovery_intent(uuid),public.crm_pre_p4_lab_commit_upload(uuid,uuid,uuid,text,integer,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_pre_p4_lab_record_upload_intent(uuid,uuid,uuid,text,integer,text),public.crm_pre_p4_lab_recovery_intent(uuid),public.crm_pre_p4_lab_commit_upload(uuid,uuid,uuid,text,integer,text,boolean) TO service_role;
