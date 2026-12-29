DO $$ BEGIN IF (SELECT sacks FROM public.glucodry_sealed_stock)<>2 OR (SELECT quantity FROM public.inventory WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866')<>0 OR EXISTS(SELECT 1 FROM public.inventory_movements WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866') THEN RAISE EXCEPTION 'migration mutated inventory'; END IF; END $$;

-- Historical list equivalent: prove four loose orders can consume a single original sack.
SELECT public.fixture_gd_order(696,2); SELECT public.fixture_gd_order(731,4); SELECT public.fixture_gd_order(759,1); SELECT public.fixture_gd_order(760,3);
-- A later count forbids automatic historical recovery even if total capacity is sufficient.
SELECT public.fixture_gd_order(777,1);
INSERT INTO public.glucodry_sealed_events(event_key,reference_type,created_at) VALUES('count-test','inventory_count',now());
DO $$ BEGIN IF (ope_economic_private.shopee_dispatch_check('90000000-0000-4000-8000-000000000777',true)->>'state')<>'review' THEN RAISE EXCEPTION 'later count accepted'; END IF; END $$;
DELETE FROM public.glucodry_sealed_events WHERE event_key='count-test';
-- Fail after conversion but before exit: the E08 transaction must roll both ledgers back.
CREATE FUNCTION public.fixture_fail_gd_out() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.reference_type='order_stock_event' AND NEW.reference_id='90000000-0000-4000-8000-000000000696' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END$$;
CREATE TRIGGER fixture_fail_gd_out BEFORE INSERT ON public.inventory_movements FOR EACH ROW EXECUTE FUNCTION public.fixture_fail_gd_out();
SET ROLE authenticated;
SELECT set_config('test.uid','11111111-1111-4111-8111-111111111111',false);
DO $$ DECLARE v jsonb; BEGIN
 v:=public.ope_shopee_dispatch_reconcile(ARRAY['PED-00696','PED-00731','PED-00759','PED-00760'],false);
 IF v#>>'{results,0,state}'<>'ready' OR v#>>'{results,1,state}'<>'ready' OR v#>>'{results,2,state}'<>'ready' OR v#>>'{results,3,state}'<>'ready' THEN RAISE EXCEPTION 'preview mismatch %',v; END IF;
 v:=public.ope_shopee_dispatch_reconcile(ARRAY['PED-00696'],true);
 IF v#>>'{results,0,state}'<>'review' THEN RAISE EXCEPTION 'rollback not reported %',v; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT sacks FROM public.glucodry_sealed_stock)<>2 OR (SELECT quantity FROM public.inventory WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866')<>0 OR EXISTS(SELECT 1 FROM public.inventory_movements WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866') OR EXISTS(SELECT 1 FROM public.glucodry_sealed_events WHERE event_key LIKE 'glucodry:order:%') THEN RAISE EXCEPTION 'partial opening persisted'; END IF;
END $$;
DROP TRIGGER fixture_fail_gd_out ON public.inventory_movements;
SET ROLE authenticated;
DO $$ DECLARE v jsonb; BEGIN
 v:=public.ope_shopee_dispatch_reconcile(ARRAY['PED-00696','PED-00731','PED-00759','PED-00760'],true);
 IF (SELECT count(*) FROM jsonb_array_elements(v->'results') x WHERE x->>'state'='finalized')<>4 THEN RAISE EXCEPTION 'historical recovery %',v; END IF;
 v:=public.ope_shopee_dispatch_reconcile(ARRAY['PED-00696','PED-00731','PED-00759','PED-00760'],true);
 IF (SELECT count(*) FROM jsonb_array_elements(v->'results') x WHERE x->>'state'='already_finalized')<>4 THEN RAISE EXCEPTION 'recover replay %',v; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT sacks FROM public.glucodry_sealed_stock)<>1 OR (SELECT quantity FROM public.inventory WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866')<>15000
 OR (SELECT count(*) FROM public.inventory_movements WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND reference_type='glucodry_physical_conversion' AND movement_type='in')<>1
 OR (SELECT sum(quantity) FROM public.inventory_movements WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND reference_type='order_stock_event')<>10000
 OR (SELECT count(*) FROM public.inventory_movements WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND reference_type='order_stock_event')<>4
 OR (SELECT count(*) FROM public.glucodry_sealed_events WHERE event_key LIKE 'glucodry:order:%')<>1 THEN RAISE EXCEPTION 'historical 50kg -> 40kg invariant'; END IF;
 IF has_function_privilege('anon','ope_economic_private.glucodry_convert_core(text,integer,uuid,text,uuid)','EXECUTE') OR has_function_privilege('authenticated','ope_economic_private.glucodry_prepare_order_loose(uuid)','EXECUTE') OR has_function_privilege('service_role','ope_economic_private.glucodry_convert_core(text,integer,uuid,text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'private conversion exposed'; END IF;
END $$;
-- Canonical direct channels share the same path and do not open unnecessarily.
SELECT public.fixture_gd_order(801,1,'whatsapp');
SELECT public.finalize_order_separation_unguarded_01b('90000000-0000-4000-8000-000000000801');
DO $$ BEGIN IF (SELECT sacks FROM public.glucodry_sealed_stock)<>1 OR (SELECT quantity FROM public.inventory WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866')<>14000 THEN RAISE EXCEPTION 'loose-first failed'; END IF; END $$;
SELECT public.fixture_gd_order(802,25,'whatsapp',true);
SELECT public.finalize_order_separation_unguarded_01b('90000000-0000-4000-8000-000000000802');
DO $$ BEGIN IF (SELECT sacks FROM public.glucodry_sealed_stock)<>0 OR (SELECT quantity FROM public.inventory WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866')<>14000 OR (SELECT count(*) FROM public.glucodry_sealed_events WHERE reference_type='order_stock_event' AND reference_id='90000000-0000-4000-8000-000000000802')<>1 THEN RAISE EXCEPTION 'original sack routed to loose'; END IF; END $$;
SELECT public.fixture_gd_order(803,15);
DO $$ BEGIN IF ope_economic_private.shopee_dispatch_check('90000000-0000-4000-8000-000000000803',true)->>'state'<>'review' THEN RAISE EXCEPTION 'insufficient total accepted'; END IF; END $$;
-- Replenishment fixture, then a real prospective transition with no user session.
SELECT public.glucodry_move_sealed_internal('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',2,'purchase_receipt',gen_random_uuid(),'fixture-receipt','Disposable fixture only');
SELECT public.fixture_gd_order(804,16,'shopee',false,true);
SELECT set_config('test.uid','',false);
DO $$ DECLARE v int; BEGIN
 -- Do not run the scheduler over irrelevant fixture orders.
 UPDATE public.orders SET operational_status='cancelled' WHERE id::text LIKE '00000000-%';
 v:=ope_economic_private.run_shopee_dispatch_auto(now()-interval '1 hour');
 IF v<>1 THEN RAISE EXCEPTION 'prospective expected 1, got %',v; END IF;
 IF (SELECT sacks FROM public.glucodry_sealed_stock)<>1 OR (SELECT quantity FROM public.inventory WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866')<>23000
 OR NOT EXISTS(SELECT 1 FROM public.order_separation WHERE order_id='90000000-0000-4000-8000-000000000804' AND external_finalization_evidence->>'mode'='automatic' AND finalized_by IS NULL)
 OR ope_economic_private.run_shopee_dispatch_auto(now()-interval '1 hour')<>0 THEN RAISE EXCEPTION 'prospective conversion or replay failed'; END IF;
END $$;
-- Manual path retains permission and paired conservation; 1x25kg -> grams without sale.
SELECT set_config('test.uid','11111111-1111-4111-8111-111111111111',false);
SET ROLE authenticated;
SELECT public.glucodry_convert_physical_stock('open',1,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','glucodry:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
SELECT public.glucodry_convert_physical_stock('open',1,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','glucodry:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
RESET ROLE;
DO $$ BEGIN IF (SELECT sacks FROM public.glucodry_sealed_stock)<>0 OR (SELECT quantity FROM public.inventory WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866')<>48000 THEN RAISE EXCEPTION 'manual conversion conserved total incorrectly or replayed'; END IF; END $$;

-- Mixed direct order: reserve original sack first, then open the minimum 2 for 80kg loose.
SELECT public.glucodry_move_sealed_internal('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',3,'purchase_receipt',gen_random_uuid(),'fixture-receipt-mixed','Disposable fixture only');
SELECT public.fixture_gd_order(805,25,'whatsapp',true);
INSERT INTO public.order_items(order_id,product_id,quantity,physical_unit_label) VALUES('90000000-0000-4000-8000-000000000805','92088a70-8cc0-40ef-a39d-564603df6866',80000,'g');
SELECT public.finalize_order_separation_unguarded_01b('90000000-0000-4000-8000-000000000805');
DO $$ BEGIN
 IF (SELECT sacks FROM public.glucodry_sealed_stock)<>0 OR (SELECT quantity FROM public.inventory WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866')<>18000
 OR (SELECT sum(sacks) FROM public.glucodry_sealed_events WHERE event_key LIKE 'glucodry:order:90000000-0000-4000-8000-000000000805:%')<>2
 OR (SELECT count(*) FROM public.glucodry_sealed_events WHERE reference_type='order_stock_event' AND reference_id='90000000-0000-4000-8000-000000000805')<>1
 OR (SELECT sum(quantity) FROM public.inventory_movements WHERE reference_id='90000000-0000-4000-8000-000000000805' AND reference_type='order_stock_event')<>80000
 THEN RAISE EXCEPTION 'mixed original/loose 123kg ->18kg invariant'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('test.uid','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 BEGIN PERFORM public.glucodry_convert_physical_stock('open',1,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','glucodry:cccccccc-cccc-4ccc-8ccc-cccccccccccc',true); RAISE EXCEPTION 'unexpected privilege'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'inventory_manager_required' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
