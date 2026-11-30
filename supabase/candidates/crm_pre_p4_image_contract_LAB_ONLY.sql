-- Candidate extension ONLY after baseline P2/P3 regressions, in disposable lab.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.crm_p2_disposable_marker WHERE marker='CRM-P2-SYNTHETIC-ONLY') THEN RAISE EXCEPTION 'Lab required'; END IF;
END $$;
ALTER TABLE crm_p2_private.assets DROP CONSTRAINT assets_mime_check;
ALTER TABLE crm_p2_private.assets ADD CONSTRAINT assets_mime_check CHECK(mime IN ('application/pdf','text/plain','image/png','image/jpeg'));
ALTER TABLE crm_p2_private.receipts DROP CONSTRAINT receipts_mime_check;
ALTER TABLE crm_p2_private.receipts ADD CONSTRAINT receipts_mime_check CHECK(mime IN ('application/pdf','text/plain','image/png','image/jpeg'));
-- Bucket MIME allowlist updated via local Storage API by fixture, not SQL.
