DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_guard_commercial_entry_account_v1' AND t.tgrelid = 'public.financial_entries'::regclass AND t.tgenabled = 'O' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'FIN OP02 verification failed: trg_guard_commercial_entry_account_v1 missing or not enabled';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_guard_commercial_movement_account_v1' AND t.tgrelid = 'public.financial_movements'::regclass AND t.tgenabled = 'O' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'FIN OP02 verification failed: trg_guard_commercial_movement_account_v1 missing or not enabled';
  END IF;
END $$;