DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE hash='5472019cbb6ab3b3345446e73a4a1a644d71fc2be6d7cbbea95247fab4677aad' AND created_at=1796918400011) THEN
    RAISE EXCEPTION '0058 ledger entry missing';
  END IF;
  IF to_regclass('public.fin_bank_account_observations') IS NULL THEN RAISE EXCEPTION 'table missing'; END IF;
  IF to_regprocedure('public.record_fin_bank_account_observation(uuid,date,text,numeric,text)') IS NULL THEN RAISE EXCEPTION 'record function missing'; END IF;
  IF to_regprocedure('public.list_fin_bank_account_management()') IS NULL THEN RAISE EXCEPTION 'list function missing'; END IF;
END $$;