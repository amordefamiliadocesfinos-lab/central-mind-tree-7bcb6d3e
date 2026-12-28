DO $$ DECLARE s jsonb; BEGIN
 IF (SELECT count(*) FROM ope_economic_private.b9_capital_snapshots)<>1 THEN RAISE EXCEPTION 'duplicate snapshot'; END IF;
 IF (SELECT count(*) FROM public.economic_rule_versions WHERE engine_key='ope-working-capital')<>1 THEN RAISE EXCEPTION 'duplicate seed'; END IF;
 SELECT summary INTO s FROM ope_economic_private.b9_capital_snapshots;
 IF (s->>'stockPurchase')::numeric<>100 OR (s->>'stockEstimate')::numeric<>110 OR (s->>'stockPositions')::int<>4 OR (s->>'sealedPositions')::int<>1 OR (s->>'missingPositions')::int<>1 THEN RAISE EXCEPTION 'stock, sealed or receipt mismatch: %',s; END IF;
 IF (s->>'receivables')::numeric<>80 OR (s->>'suppliers')::numeric<>35 OR (s->>'supplierReview')::int<>1 THEN RAISE EXCEPTION 'financial scope mismatch: %',s; END IF;
 IF has_function_privilege('anon','public.ope_b9_read_month(date)','EXECUTE') OR has_function_privilege('authenticated','ope_economic_private.capture_b9_capital()','EXECUTE') OR has_table_privilege('authenticated','ope_economic_private.b9_capital_snapshots','SELECT') THEN RAISE EXCEPTION 'private capture exposed'; END IF;
 IF (SELECT sum(quantity) FROM public.inventory)<>40 OR (SELECT sum(value) FROM public.financial_entries)<>10160 THEN RAISE EXCEPTION 'truth mutated'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('test.uid','22222222-2222-2222-2222-222222222222',false);
DO $$ BEGIN
 BEGIN PERFORM public.ope_b9_read_month(date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date);RAISE EXCEPTION 'unexpected';EXCEPTION WHEN OTHERS THEN IF SQLERRM='unexpected' THEN RAISE; END IF;END;
 BEGIN PERFORM public.ope_b9_set_policy(1,0);RAISE EXCEPTION 'unexpected';EXCEPTION WHEN OTHERS THEN IF SQLERRM='unexpected' THEN RAISE; END IF;END;
END $$;
SELECT set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
DO $$ DECLARE r jsonb; BEGIN
 r:=public.ope_b9_read_month(date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date);
 IF jsonb_array_length(r->'days')<>1 OR (r->'rules'->0->'parameters'->'monthlyRatePercent') IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'rate invented or missing position';END IF;
 IF jsonb_array_length(public.ope_b9_read_month((date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')-interval '1 month')::date)->'days')<>0 THEN RAISE EXCEPTION 'manufactured history';END IF;
 PERFORM public.ope_b9_set_policy(1.2500,500);
 PERFORM public.ope_b9_set_policy(1.2500,500);
 r:=public.ope_b9_read_month(date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date);
 IF (r->'rules'->0->'parameters'->>'monthlyRatePercent')::numeric<>1.25 OR (r->'rules'->0->'parameters'->>'operatingReserve')::numeric<>500 THEN RAISE EXCEPTION 'policy not updated';END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.economic_rule_versions WHERE engine_key='ope-working-capital')<>2 THEN RAISE EXCEPTION 'policy duplicate'; END IF;
 IF (SELECT count(*) FROM ope_economic_private.b9_capital_snapshots)<>1 THEN RAISE EXCEPTION 'same day duplicated'; END IF;
END $$;
