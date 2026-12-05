DO $$
BEGIN
  IF to_regnamespace('finance_agent_private') IS NULL THEN RAISE EXCEPTION '0030 not installed: schema'; END IF;
  IF to_regclass('finance_agent_private.actions') IS NULL THEN RAISE EXCEPTION '0030 not installed: actions'; END IF;
  IF to_regprocedure('public.finance_agent_dispatch_v1(uuid,text,jsonb,text)') IS NULL THEN RAISE EXCEPTION '0030 not installed: dispatch'; END IF;
  IF to_regprocedure('fin_e3_card_private.agent_apply_reviewed_residual(uuid,uuid)') IS NULL THEN RAISE EXCEPTION '0030 not installed: apply'; END IF;
  IF NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE id=32 AND hash='9695e0b6b7769a8e2d2dabc8f65fe5af278c5ded2fdeec8a156a99fd37595a30' AND created_at=1796475194428) THEN RAISE EXCEPTION '0029 ledger row changed'; END IF;
END $$;