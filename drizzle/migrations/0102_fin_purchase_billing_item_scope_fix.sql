-- FIN-14 / #1831 — repair the existing purchase billing RPC without changing its contract.
-- The parent table 'purchase_order_items' does NOT have context_id;
-- 'financial_entries' DOES have context_id and retains every enterprise scope check.
-- Deliberately change only the one broken predicate, preserving the whole original routine.
DO $fin14_0102$
DECLARE
  old_definition text;
  new_definition text;
  broken text := E'FROM public.purchase_order_items\n  WHERE context_id=\'10000000-0000-4000-8000-000000000001\'::uuid AND purchase_order_id = p_purchase_order_id;';
  repaired text := E'FROM public.purchase_order_items\n  WHERE purchase_order_id = p_purchase_order_id;';
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='purchase_order_items' AND column_name='context_id'
  ) THEN
    RAISE EXCEPTION '0102: schema drift: purchase_order_items unexpectedly has context_id';
  END IF;
  SELECT pg_get_functiondef('public.register_purchase_billing(uuid,jsonb)'::regprocedure)
    INTO old_definition;
  IF old_definition IS NULL THEN RAISE EXCEPTION '0102: expected register_purchase_billing RPC missing'; END IF;
  IF position(repaired IN old_definition)>0 AND position(broken IN old_definition)=0 THEN
    RETURN; -- idempotent: already repaired
  END IF;
  IF position(broken IN old_definition)=0 THEN
    RAISE EXCEPTION '0102: function drift; unsafe to substitute billing predicate';
  END IF;
  new_definition:=replace(old_definition,broken,repaired);
  IF new_definition=old_definition OR position(broken IN new_definition)>0 THEN
    RAISE EXCEPTION '0102: replacement failed';
  END IF;
  EXECUTE new_definition;
  IF position(repaired IN pg_get_functiondef('public.register_purchase_billing(uuid,jsonb)'::regprocedure))=0
  THEN RAISE EXCEPTION '0102: post-deployment readback failed'; END IF;
END $fin14_0102$;
