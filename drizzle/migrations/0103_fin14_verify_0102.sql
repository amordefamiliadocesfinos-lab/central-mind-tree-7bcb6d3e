-- FIN-14 / #1831 — contraprova da 0102 (somente verificação; nenhum DDL/DML).
DO $fin14_0103$
DECLARE
  definition text;
  broken text := E'FROM public.purchase_order_items\n  WHERE context_id=\'10000000-0000-4000-8000-000000000001\'::uuid AND purchase_order_id = p_purchase_order_id;';
  repaired text := E'FROM public.purchase_order_items\n  WHERE purchase_order_id = p_purchase_order_id;';
BEGIN
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations m
      WHERE m.hash='7a4ac10ab384c46ebf6339d21f73af0652dc52d1b36a114104b65a701f89f840'
        AND m.created_at=1797379200022) <> 1 THEN
    RAISE EXCEPTION '0103: ledger entry for 0102 missing or not exact';
  END IF;
  SELECT pg_get_functiondef('public.register_purchase_billing(uuid,jsonb)'::regprocedure) INTO definition;
  IF definition IS NULL THEN RAISE EXCEPTION '0103: register_purchase_billing RPC missing'; END IF;
  IF position(broken IN definition)>0 THEN
    RAISE EXCEPTION '0103: invalid purchase_order_items.context_id predicate still present';
  END IF;
  IF position(repaired IN definition)=0 THEN
    RAISE EXCEPTION '0103: repaired purchase_order_items predicate not found';
  END IF;
END $fin14_0103$;