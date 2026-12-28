DO $$ BEGIN
 IF (SELECT count(*) FROM public.economic_rule_versions WHERE engine_key='ope-structural-allocation')<>1 THEN RAISE EXCEPTION 'seed duplicated'; END IF;
 IF has_function_privilege('anon','public.ope_b8_shopee_merchandise(uuid[])','EXECUTE') OR has_function_privilege('anon','public.ope_b8_set_structural_policy(uuid[])','EXECUTE') THEN RAISE EXCEPTION 'anon grant'; END IF;
 IF has_table_privilege('authenticated','public.marketplace_raw_snapshots','SELECT') THEN RAISE EXCEPTION 'raw exposed'; END IF;
END $$;
UPDATE public.economic_rule_versions SET effective_from=least(effective_from,date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date) WHERE engine_key='ope-structural-allocation';
SET ROLE authenticated;
SELECT set_config('test.uid','22222222-2222-2222-2222-222222222222',false);
DO $$ BEGIN
 BEGIN PERFORM * FROM public.ope_b8_shopee_merchandise(ARRAY['33333333-3333-4333-8333-333333333333'::uuid]);RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='unexpected' THEN RAISE; END IF; END;
 BEGIN PERFORM public.ope_b8_set_structural_policy(ARRAY['68202a84-20cd-403f-b1b8-b6ab872d5259'::uuid]);RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='unexpected' THEN RAISE; END IF; END;
END $$;
SELECT set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
DO $$ BEGIN
 IF (SELECT merchandise_value FROM public.ope_b8_shopee_merchandise(ARRAY['33333333-3333-4333-8333-333333333333'::uuid])) IS DISTINCT FROM 29.99::numeric THEN RAISE EXCEPTION 'merchandise incorrect'; END IF;
 IF (SELECT merchandise_value FROM public.ope_b8_shopee_merchandise(ARRAY['55555555-5555-4555-8555-555555555555'::uuid])) IS NOT NULL THEN RAISE EXCEPTION 'mismatch accepted'; END IF;
 BEGIN PERFORM public.ope_b8_set_structural_policy(ARRAY['99999999-9999-4999-8999-999999999999'::uuid]);RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='unexpected' THEN RAISE; END IF; END;
 PERFORM public.ope_b8_set_structural_policy(ARRAY['68202a84-20cd-403f-b1b8-b6ab872d5259'::uuid]);
 PERFORM public.ope_b8_set_structural_policy(ARRAY['68202a84-20cd-403f-b1b8-b6ab872d5259'::uuid]);
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.economic_rule_versions WHERE engine_key='ope-structural-allocation')<>2 THEN RAISE EXCEPTION 'version not idempotent'; END IF;
 IF (SELECT count(*) FROM public.economic_rule_versions WHERE engine_key='ope-structural-allocation' AND status='active' AND effective_from<=date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date AND (effective_to IS NULL OR effective_to>=date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date))<>1 THEN RAISE EXCEPTION 'policy overlap'; END IF;
END $$;

DO $$ BEGIN
 IF has_function_privilege('anon','public.ope_b8_salary_cost_reference(date)','EXECUTE') THEN RAISE EXCEPTION 'salary anon grant'; END IF;
 IF has_table_privilege('authenticated','public.production_salary_assessments','SELECT') THEN RAISE EXCEPTION 'salary details exposed'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('test.uid','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 BEGIN PERFORM * FROM public.ope_b8_salary_cost_reference('2026-12-01');RAISE EXCEPTION 'unexpected'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='unexpected' THEN RAISE; END IF; END;
END $$;
SELECT set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.ope_b8_salary_cost_reference('2026-12-01'))<>2 THEN RAISE EXCEPTION 'salary row count'; END IF;
 IF (SELECT sum(gross::numeric) FROM public.ope_b8_salary_cost_reference('2026-12-01'))<>3000 THEN RAISE EXCEPTION 'salary repeated'; END IF;
 IF (SELECT sum(process_reference::numeric) FROM public.ope_b8_salary_cost_reference('2026-12-01'))<>420 THEN RAISE EXCEPTION 'wrong process reference'; END IF;
 IF EXISTS(SELECT 1 FROM public.ope_b8_salary_cost_reference('2026-12-01') WHERE conflict) THEN RAISE EXCEPTION 'valid salary marked conflicting'; END IF;
 IF EXISTS(SELECT 1 FROM public.ope_b8_salary_cost_reference('2026-11-01')) THEN RAISE EXCEPTION 'wrong competence'; END IF;
END $$;
RESET ROLE;
UPDATE public.financial_entries SET lifecycle_status='cancelled' WHERE id='ffffffff-ffff-4fff-8fff-ffffffffffff';
SET ROLE authenticated;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.ope_b8_salary_cost_reference('2026-12-01') WHERE conflict) THEN RAISE EXCEPTION 'cancelled salary accepted'; END IF;
END $$;
RESET ROLE;
