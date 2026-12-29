DO $$ BEGIN
 IF has_function_privilege('anon','public.ope_shopee_dispatch_reconcile(text[],boolean)','EXECUTE') OR has_function_privilege('authenticated','ope_economic_private.shopee_dispatch_apply(uuid,boolean,timestamptz)','EXECUTE') OR has_function_privilege('authenticated','ope_economic_private.run_shopee_dispatch_auto(timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'scope grant invalid'; END IF;
 IF (SELECT count(*) FROM cron.job WHERE jobname='ope-shopee-confirmed-dispatch' AND NOT active)<>1 THEN RAISE EXCEPTION 'schedule invalid'; END IF;
 IF (SELECT count(*) FROM public.inventory_movements)<>0 THEN RAISE EXCEPTION 'historical deployment mutation'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('test.uid','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 BEGIN PERFORM public.ope_shopee_dispatch_reconcile(ARRAY['PED-00001'],true); RAISE EXCEPTION 'non-admin accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Acesso disponível à gestão empresarial' THEN RAISE; END IF; END;
END $$;
SELECT set_config('test.uid','11111111-1111-4111-8111-111111111111',false);
DO $$ DECLARE q jsonb; BEGIN
 q:=public.ope_shopee_dispatch_reconcile(ARRAY['PED-00001','PED-00002','PED-00003','PED-00004','PED-00005','PED-00008','PED-00010','PED-00011','PED-00012'],false);
 IF q#>>'{results,0,state}'<>'ready' OR q#>>'{results,1,state}'<>'waiting' OR q#>>'{results,2,state}'<>'review' OR q#>>'{results,3,state}'<>'review' OR q#>>'{results,4,state}'<>'review' OR q#>>'{results,5,state}'<>'waiting' OR q#>>'{results,6,state}'<>'review' OR q#>>'{results,7,state}'<>'review' OR q#>>'{results,8,state}'<>'review'
 THEN RAISE EXCEPTION 'preview classification mismatch: %',q; END IF;
 q:=public.ope_shopee_dispatch_reconcile(ARRAY['PED-00001','PED-00004','PED-00013'],true);
 IF q#>>'{results,0,state}'<>'finalized' OR q#>>'{results,1,state}'<>'review' OR q#>>'{results,2,state}'<>'review' THEN RAISE EXCEPTION 'apply proof mismatch: %',q; END IF;
 q:=public.ope_shopee_dispatch_reconcile(ARRAY['PED-00001'],true);
 IF q#>>'{results,0,state}'<>'already_finalized' THEN RAISE EXCEPTION 'idempotence failed'; END IF;
 BEGIN PERFORM public.ope_shopee_dispatch_reconcile(ARRAY['PED-00001','PED-00001'],true); RAISE EXCEPTION 'duplicates accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Informe uma lista explícita e única de até 100 pedidos' THEN RAISE; END IF; END;
 PERFORM public.ope_shopee_dispatch_set_active(true);
 PERFORM public.ope_shopee_dispatch_set_active(false);
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT quantity FROM public.inventory LIMIT 1)<>14000 OR (SELECT count(*) FROM public.inventory_movements)<>1 THEN RAISE EXCEPTION 'partial, duplicate or unexpected stock movement'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_separation WHERE order_id='00000000-0000-4000-8000-000000000001' AND finalized_by IS NOT NULL AND external_finalization_evidence->>'mode'='authorized_recovery') THEN RAISE EXCEPTION 'actor/evidence absent'; END IF;
 IF EXISTS(SELECT 1 FROM cron.job WHERE jobname='ope-shopee-confirmed-dispatch' AND active) THEN RAISE EXCEPTION 'pause failed'; END IF;
END $$;
SET ROLE authenticated;
SELECT public.ope_shopee_dispatch_set_active(true);
RESET ROLE;
SELECT set_config('test.uid','',false);
DO $$ DECLARE n integer; BEGIN
 n:=ope_economic_private.run_shopee_dispatch_auto(now()-interval '1 hour');
 IF n<>2 THEN RAISE EXCEPTION 'expected two prospective successes, received %',n; END IF;
 IF ope_economic_private.run_shopee_dispatch_auto(now()-interval '1 hour')<>0 THEN RAISE EXCEPTION 'worker replay changed state'; END IF;
 IF (SELECT quantity FROM public.inventory LIMIT 1)<>12000 OR (SELECT count(*) FROM public.inventory_movements)<>3 THEN RAISE EXCEPTION 'unexpected auto movement'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_separation WHERE order_id='00000000-0000-4000-8000-000000000006' AND external_finalization_evidence->>'mode'='automatic' AND finalized_by IS NULL) THEN RAISE EXCEPTION 'machine provenance absent'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_separation WHERE order_id='00000000-0000-4000-8000-000000000014' AND external_finalization_evidence->>'mode'='automatic') THEN RAISE EXCEPTION 'open-at-activation transition not processed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.orders WHERE internal_order_number='PED-00007' AND operational_status='preparing') OR NOT EXISTS(SELECT 1 FROM public.orders WHERE internal_order_number='PED-00009' AND operational_status='preparing') THEN RAISE EXCEPTION 'historical imported order was processed'; END IF;
 IF (SELECT count(*) FROM public.orders WHERE status<>'pendente')<>0 THEN RAISE EXCEPTION 'commercial state mutated'; END IF;
END $$;
