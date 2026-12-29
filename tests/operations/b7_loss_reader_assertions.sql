DO $$ BEGIN
 IF has_function_privilege('anon','public.ope_b7_loss_sources()','EXECUTE') THEN RAISE EXCEPTION 'anon grant'; END IF;
 IF (SELECT count(*) FROM public.financial_entries WHERE type='receber' AND lifecycle_status='cancelled')<>3 THEN RAISE EXCEPTION 'fixture missing'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('test.uid','22222222-2222-2222-2222-222222222222',false);
DO $$ BEGIN
 BEGIN PERFORM public.ope_b7_loss_sources();RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='unexpected' THEN RAISE; END IF; END;
END $$;
SELECT set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
DO $$ DECLARE j jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM financial_entries WHERE lifecycle_status='cancelled') THEN RAISE EXCEPTION 'general RLS weakened'; END IF;
 j:=public.ope_b7_loss_sources();
 IF jsonb_array_length(j->'receipts')<>2 OR jsonb_array_length(j->'orders')<>2 OR jsonb_array_length(j->'freight')<>1 THEN RAISE EXCEPTION 'wrong evidence scope %',j; END IF;
 IF (SELECT x->>'value' FROM jsonb_array_elements(j->'receipts') x WHERE x->>'id'='11111111-aaaa-4111-8111-111111111111') IS DISTINCT FROM '498.29' THEN RAISE EXCEPTION 'cancelled evidence missing'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(j->'receipts') x WHERE x->>'id'='33333333-aaaa-4333-8333-333333333333') THEN RAISE EXCEPTION 'personal context leaked'; END IF;
 IF jsonb_array_length(j->'linkedOrderIds')<>0 OR jsonb_array_length(j->'receiptMovementIds')<>0 THEN RAISE EXCEPTION 'invented links'; END IF;
END $$;
RESET ROLE;
INSERT INTO public.financial_order_links(order_id,financial_entry_id) VALUES('33333333-3333-4333-8333-333333333333','11111111-aaaa-4111-8111-111111111111');
INSERT INTO public.financial_movements VALUES('55555555-aaaa-4555-8555-555555555555','11111111-aaaa-4111-8111-111111111111','10000000-0000-4000-8000-000000000001');
INSERT INTO public.financial_entries(id,context_id,type,lifecycle_status,value,order_id) VALUES('66666666-aaaa-4666-8666-666666666666','10000000-0000-4000-8000-000000000001','receber','active',100,'33333333-3333-4333-8333-333333333333');
SET ROLE authenticated;
DO $$ DECLARE j jsonb;
BEGIN
 j:=public.ope_b7_loss_sources();
 IF jsonb_array_length(j->'receipts')<>3 OR jsonb_array_length(j->'linkedOrderIds')<>1 OR jsonb_array_length(j->'receiptMovementIds')<>1 THEN RAISE EXCEPTION 'conflict evidence not returned %',j; END IF;
END $$;
RESET ROLE;
