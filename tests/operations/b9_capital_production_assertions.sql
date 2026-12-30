SELECT ope_economic_private.capture_b9_capital();
SELECT ope_economic_private.capture_b9_capital();
DO $$ DECLARE s jsonb; d jsonb; x jsonb; n int; expected text[]:=ARRAY['production_estimate','production_estimate','production_consumption_pending','production_intermediate_pending','production_unit_review','production_output_review','production_consumption_review','production_process_review','production_fact_unavailable',null]; BEGIN
 SELECT summary,detail INTO s,d FROM ope_economic_private.b9_capital_snapshots WHERE position_date=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
 IF (s->>'stockPurchase')::numeric<>100 OR (s->>'stockEstimate')::numeric<>254 OR (s->>'productionPositions')::int<>2 OR (s->>'stockProductionEstimate')::numeric<>132 OR (s->>'stockPositions')::int<>14 OR (s->>'estimatePositions')::int<>5 OR (s->>'missingPositions')::int<>8 THEN RAISE EXCEPTION 'unexpected totals %',s; END IF;
 FOR n IN 1..10 LOOP
   SELECT item INTO x FROM jsonb_array_elements(d) item WHERE item->>'key'='inventory:'||b9_test_id(8200,n)::text;
   IF x IS NULL OR x->>'productionReason' IS DISTINCT FROM expected[n] THEN RAISE EXCEPTION 'identity % reason %',n,x; END IF;
   IF n IN(1,2) AND (x->>'source' IS DISTINCT FROM 'production_estimate' OR (x->>'unitCost')::numeric<>22 OR (x->>'value')::numeric<>66 OR (x->>'productionDocumentaryLines')::int<>1 OR (x->>'productionLegacyUnit')::boolean IS DISTINCT FROM (n=2)) THEN RAISE EXCEPTION 'estimate %',x; END IF;
   IF n BETWEEN 3 AND 9 AND (x->>'source'<>'missing' OR x->>'value' IS NOT NULL) THEN RAISE EXCEPTION 'invalid estimate %',x; END IF;
   IF n=10 AND (x->>'source' IS DISTINCT FROM 'catalog_estimate' OR (x->>'value')::numeric<>12) THEN RAISE EXCEPTION 'catalog replaced %',x; END IF;
 END LOOP;
 IF (SELECT summary FROM ope_economic_private.b9_capital_snapshots WHERE position_date=(now() AT TIME ZONE 'America/Sao_Paulo')::date-1) IS DISTINCT FROM '{"historical":true}'::jsonb THEN RAISE EXCEPTION 'historical snapshot changed'; END IF;
 IF (SELECT sum(quantity) FROM public.inventory)<>70 OR (SELECT sum(value) FROM public.financial_entries)<>10160 THEN RAISE EXCEPTION 'business truth mutated'; END IF;
 IF has_function_privilege('authenticated','ope_economic_private.capture_b9_capital()','EXECUTE') THEN RAISE EXCEPTION 'capture exposed'; END IF;
END $$;
-- More recent pending data must not be replaced silently by a calculated older fact.
INSERT INTO public.production_facts VALUES(b9_test_id(8300,11),'12300000-0000-4000-8000-000000000001',b9_test_id(8100,1),10,now()-interval '1 hour',now()-interval '1 hour','confirmed','un',null,null);
SELECT ope_economic_private.capture_b9_capital();
DO $$ DECLARE s jsonb; BEGIN
 SELECT summary INTO s FROM ope_economic_private.b9_capital_snapshots WHERE position_date=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
 IF (s->>'productionPositions')::int<>1 OR (s->>'stockProductionEstimate')::numeric<>66 OR (s->>'stockEstimate')::numeric<>188 THEN RAISE EXCEPTION 'older fact falsely reused %',s; END IF;
END $$;
