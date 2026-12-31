-- Whole migration tested by production workflow; B9 exact tail is exercised here.
UPDATE public.production_facts SET integrated_consumption_snapshot='{"intermediates":[{"reason":"integrated_intermediate_estimate","componentName":"Fixture","quantity":20,"outputQty":20,"readyQuantity":0,"unit":"g","yieldBasis":"estimated_theoretical_input_mass","referenceYield":1000}]}'::jsonb WHERE id=b9_test_id(8300,2);
SELECT ope_economic_private.capture_b9_capital();
DO $$ DECLARE d jsonb; s jsonb; x jsonb; BEGIN
 SELECT detail,summary INTO d,s FROM ope_economic_private.b9_capital_snapshots WHERE position_date=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
 SELECT j INTO x FROM jsonb_array_elements(d) j WHERE j->>'key'='inventory:'||b9_test_id(8200,2)::text;
 IF x->>'source'<>'production_estimate' OR (x->>'unitCost')::numeric<>22 OR (x->>'productionLaborUnmeasuredBatches')::int<>1 OR x#>>'{productionIntermediateReferences,0,reason}'<>'integrated_intermediate_estimate' OR (s->>'productionPartialLaborPositions')::int<>1 THEN RAISE EXCEPTION 'integrated estimate loses partial status % %',s,x;END IF;
END $$;
