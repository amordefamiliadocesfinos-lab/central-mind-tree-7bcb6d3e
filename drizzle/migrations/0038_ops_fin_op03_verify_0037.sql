DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM drizzle.__drizzle_migrations
    WHERE created_at = 1796776320000
      AND hash = 'd48d4d1e191bbac4c8761d6a35bb4f68487a8ec5911342df58035a4a5bd861ad'
  ) THEN
    RAISE EXCEPTION 'FIN-OP03: ledger entry for 0037 missing or hash mismatch';
  END IF;
  IF to_regprocedure('public.cancel_duplicate_received_purchase(uuid,uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'FIN-OP03: public.cancel_duplicate_received_purchase(uuid,uuid,text) not found';
  END IF;
END $$;