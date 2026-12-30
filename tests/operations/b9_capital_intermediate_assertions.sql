SELECT ope_economic_private.capture_b9_capital();
DO $$ DECLARE s jsonb; d jsonb; x jsonb; BEGIN
 SELECT summary,detail INTO s,d FROM ope_economic_private.b9_capital_snapshots WHERE position_date=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
 IF (s->>'productionPositions')::int<>4 OR (s->>'productionPartialLaborPositions')::int<>3 OR (s->>'stockProductionEstimate')::numeric<>96.24 THEN RAISE EXCEPTION 'chain totals %',s; END IF;
 SELECT j INTO x FROM jsonb_array_elements(d) j WHERE j->>'key'='inventory:'||b9_test_id(9200,1)::text;
 IF (x->>'unitCost')::numeric<>0.2 OR (x->>'value')::numeric<>20 OR (x->>'productionLaborUnmeasuredBatches')::int<>1 THEN RAISE EXCEPTION 'base %',x; END IF;
 SELECT j INTO x FROM jsonb_array_elements(d) j WHERE j->>'key'='inventory:'||b9_test_id(9200,2)::text;
 IF (x->>'unitCost')::numeric<>0.04 OR (x->>'value')::numeric<>4 OR (x->>'productionLaborUnmeasuredBatches')::int<>2 OR x#>>'{productionIntermediateReferences,0,dependencies,0,factId}' IS DISTINCT FROM b9_test_id(9300,1)::text THEN RAISE EXCEPTION 'recheio %',x; END IF;
 SELECT j INTO x FROM jsonb_array_elements(d) j WHERE j->>'key'='inventory:'||b9_test_id(8200,4)::text;
 IF (x->>'unitCost')::numeric<>2.08 OR (x->>'value')::numeric<>6.24 OR (x->>'productionLaborUnmeasuredBatches')::int<>2 OR x#>>'{productionIntermediateReferences,0,factId}' IS DISTINCT FROM b9_test_id(9300,2)::text THEN RAISE EXCEPTION 'finished %',x; END IF;
 SELECT j INTO x FROM jsonb_array_elements(d) j WHERE j->>'key'='inventory:'||b9_test_id(9200,3)::text;
 IF x->>'source'<>'missing' OR x->>'unitCost' IS NOT NULL THEN RAISE EXCEPTION 'yield invented %',x; END IF;
 IF has_function_privilege('authenticated','ope_economic_private.b9_intermediate_reference(uuid,uuid,text,timestamptz,timestamptz,jsonb,uuid[])','EXECUTE') OR has_function_privilege('anon','ope_economic_private.b9_intermediate_reference(uuid,uuid,text,timestamptz,timestamptz,jsonb,uuid[])','EXECUTE') THEN RAISE EXCEPTION 'helper exposed'; END IF;
END $$;
-- A newer base, after the filling was produced, must not change the earlier dependency.
INSERT INTO public.production_facts(id,product_id,quantity,occurred_at,created_at,status,output_unit_snapshot,source,batch_recipe_id)
VALUES (b9_test_id(9300,4),b9_test_id(9000,1),800,now()-interval '1 hour',now()-interval '1 hour','confirmed','g','intermediate_batch',b9_test_id(9100,1));
SELECT ope_economic_private.capture_b9_capital();
DO $$ DECLARE d jsonb; x jsonb; BEGIN
 SELECT detail INTO d FROM ope_economic_private.b9_capital_snapshots WHERE position_date=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
 SELECT j INTO x FROM jsonb_array_elements(d) j WHERE j->>'key'='inventory:'||b9_test_id(9200,1)::text;
 IF x->>'source'<>'missing' OR x#>>'{productionIntermediateReferences,0,reason}'<>'intermediate_output_review' THEN RAISE EXCEPTION 'newer missing output fallback %',x; END IF;
 SELECT j INTO x FROM jsonb_array_elements(d) j WHERE j->>'key'='inventory:'||b9_test_id(8200,4)::text;
 IF (x->>'unitCost')::numeric<>2.08 THEN RAISE EXCEPTION 'future batch was used %',x; END IF;
END $$;
-- A more recent eligible base before the filling, but without applied consumption, blocks propagation.
INSERT INTO public.production_facts(id,product_id,quantity,occurred_at,created_at,status,output_unit_snapshot,source,batch_recipe_id)
VALUES (b9_test_id(9300,5),b9_test_id(9000,1),800,now()-interval '3 hours 30 minutes',now()-interval '3 hours 30 minutes','confirmed','g','intermediate_batch',b9_test_id(9100,1));
INSERT INTO public.inventory_movements VALUES(b9_test_id(9500,5),'intermediate_batch_fact',b9_test_id(9300,5),'in',b9_test_id(9000,1),NULL,800,'intermediate_batch:'||b9_test_id(9300,5)||':finished:fixture',now()-interval '3 hours 30 minutes');
INSERT INTO public.production_fact_consumptions VALUES(b9_test_id(9400,5),b9_test_id(9300,5),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null,20,0,'pending','un',now()-interval '3 hours 30 minutes');
SELECT ope_economic_private.capture_b9_capital();
DO $$ DECLARE d jsonb; x jsonb; BEGIN
 SELECT detail INTO d FROM ope_economic_private.b9_capital_snapshots WHERE position_date=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
 SELECT j INTO x FROM jsonb_array_elements(d) j WHERE j->>'key'='inventory:'||b9_test_id(8200,4)::text;
 IF x->>'source'<>'missing' OR x->>'productionReason'<>'production_intermediate_pending' OR x#>>'{productionIntermediateReferences,0,dependencies,0,reason}'<>'intermediate_consumption_pending' THEN RAISE EXCEPTION 'unproved cost propagated %',x; END IF;
 IF (SELECT summary FROM ope_economic_private.b9_capital_snapshots WHERE position_date=(now() AT TIME ZONE 'America/Sao_Paulo')::date-1) IS DISTINCT FROM '{"historical":true}'::jsonb THEN RAISE EXCEPTION 'historical snapshot changed'; END IF;
 IF (SELECT sum(quantity) FROM public.inventory)<>370 OR (SELECT sum(value) FROM public.financial_entries)<>10160 THEN RAISE EXCEPTION 'business truth mutated'; END IF;
END $$;
