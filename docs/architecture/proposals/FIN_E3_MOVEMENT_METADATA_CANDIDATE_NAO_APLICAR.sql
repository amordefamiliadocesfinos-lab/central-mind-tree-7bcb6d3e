-- Disposable candidate only. Not a migration or authorization to apply on Core.
-- Do not install the historical reconcile_imported_financial_line RPC.
BEGIN;
ALTER TABLE public.financial_movements
 ADD COLUMN import_hash text,
 ADD COLUMN import_source text,
 ADD COLUMN import_external_id text,
 ADD COLUMN imported_at timestamptz;
-- A canonical hash includes the account identity. Reject the same hash even
-- if a mismatched account/source is supplied. Existing entry hash uniqueness
-- and writer-level cross-table checks remain necessary.
CREATE UNIQUE INDEX uq_financial_movements_import_hash
 ON public.financial_movements(import_hash) WHERE import_hash IS NOT NULL;
ALTER TABLE public.financial_movements ADD CONSTRAINT fin_e3_movement_import_identity
 CHECK (import_hash IS NULL OR (account_id IS NOT NULL AND import_source='extrato_arquivo'
 AND import_source IS NOT NULL AND import_hash ~ '^[a-f0-9]{64}$' AND imported_at IS NOT NULL));
COMMIT;
