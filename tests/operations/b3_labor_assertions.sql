DO $$ BEGIN
 IF has_function_privilege('anon','public.ope_b3_labor_month(date)','EXECUTE') OR has_function_privilege('anon','public.ope_b3_set_labor_policy(text,uuid,integer,integer)','EXECUTE') THEN RAISE EXCEPTION 'anon grant'; END IF;
 IF EXISTS(SELECT 1 FROM public.economic_rule_versions WHERE engine_key='ope-preparation-labor') THEN RAISE EXCEPTION 'invented policy'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('test.uid','22222222-2222-2222-2222-222222222222',false);
DO $$ BEGIN
 BEGIN PERFORM public.ope_b3_labor_month(date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date);RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='unexpected' THEN RAISE; END IF; END;
 BEGIN PERFORM public.ope_b3_set_labor_policy('service',NULL,NULL,2000);RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='unexpected' THEN RAISE; END IF; END;
END $$;
SELECT set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
DO $$ DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date; j jsonb;
BEGIN
 j:=public.ope_b3_labor_month(m);
 IF j->'rule'<>'null'::jsonb OR jsonb_array_length(j->'rows')<>2 THEN RAISE EXCEPTION 'wrong sample %',j; END IF;
 IF (SELECT v->>'seconds' FROM jsonb_array_elements(j->'rows') v WHERE v->>'reference'='PED-FIXTURE') IS DISTINCT FROM '300' THEN RAISE EXCEPTION 'wrong revision'; END IF;
 BEGIN PERFORM public.ope_b3_set_labor_policy('salary','cccccccc-cccc-4ccc-8ccc-cccccccccccc',0,NULL);RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='unexpected' THEN RAISE; END IF; END;
 BEGIN PERFORM public.ope_b3_set_labor_policy('salary','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',12000,NULL);RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='unexpected' THEN RAISE; END IF; END;
 PERFORM public.ope_b3_set_labor_policy('salary','cccccccc-cccc-4ccc-8ccc-cccccccccccc',12000,NULL);
 PERFORM public.ope_b3_set_labor_policy('salary','cccccccc-cccc-4ccc-8ccc-cccccccccccc',12000,NULL);
 j:=public.ope_b3_labor_month(m);
 IF j#>>'{rule,parameters,mode}' IS DISTINCT FROM 'salary' OR j#>>'{rule,parameters,monthlyMinutes}' IS DISTINCT FROM '12000' THEN RAISE EXCEPTION 'wrong policy'; END IF;
 PERFORM public.ope_b3_set_labor_policy('service',NULL,NULL,2400);
 IF public.ope_b3_labor_month(m)#>>'{rule,parameters,hourlyCents}' IS DISTINCT FROM '2400' THEN RAISE EXCEPTION 'wrong service'; END IF;
 PERFORM public.ope_b3_set_labor_policy('unset',NULL,NULL,NULL);
 IF public.ope_b3_labor_month(m)#>>'{rule,parameters,mode}' IS DISTINCT FROM 'unset' THEN RAISE EXCEPTION 'unset not saved'; END IF;
 IF public.ope_b3_labor_month((m-interval '1 month')::date)->'rule'<>'null'::jsonb THEN RAISE EXCEPTION 'retroactive policy'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.economic_rule_versions WHERE engine_key='ope-preparation-labor')<>3 OR (SELECT count(*) FROM public.economic_rule_versions WHERE engine_key='ope-preparation-labor' AND status='active')<>1 THEN RAISE EXCEPTION 'nonidempotent or overlapping'; END IF;
 IF (SELECT count(*) FROM public.order_preparation_observations)<>6 OR (SELECT count(*) FROM public.financial_entries)<>3 OR (SELECT count(*) FROM public.financial_salary_terms)<>1 THEN RAISE EXCEPTION 'business facts changed'; END IF;
END $$;
