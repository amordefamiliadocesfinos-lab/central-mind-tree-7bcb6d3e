DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM drizzle.__drizzle_migrations
    WHERE created_at = 1796679000000
      AND hash = 'e7cfdab2c499772763779d24995561878af46bad3c42557db3d4e88d57154818'
  ) THEN
    RAISE EXCEPTION 'R1.09 contraprova: entrada 0034 ausente ou com hash divergente';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'finish_shopee_d11_discovery'
      AND position('external_order_terminal' IN pg_get_functiondef(p.oid)) > 0
  ) THEN
    RAISE EXCEPTION 'R1.09 contraprova: finish_shopee_d11_discovery sem external_order_terminal';
  END IF;
END $$;