DO $$ BEGIN
 IF has_function_privilege('anon','public.ope_b3_set_print_reference(integer)','EXECUTE') OR has_function_privilege('anon','ope_economic_private.set_b3_print_reference(integer)','EXECUTE') THEN RAISE EXCEPTION 'anon granted'; END IF;
 IF (SELECT count(*) FROM public.economic_rule_versions WHERE engine_key='ope-preparation-print')<>1 OR NOT EXISTS(SELECT 1 FROM public.economic_rule_versions WHERE engine_key='ope-preparation-print' AND parameters='{"centsPerPrint":3}'::jsonb AND effective_from=(now() AT TIME ZONE 'America/Sao_Paulo')::date) THEN RAISE EXCEPTION 'seed invalid'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('test.uid','22222222-2222-2222-2222-222222222222',false);
DO $$ BEGIN
 BEGIN PERFORM public.ope_b3_set_print_reference(7); RAISE EXCEPTION 'unauthorized accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Ajuste disponível à gestão empresarial' THEN RAISE; END IF; END;
END $$;
SELECT set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
DO $$ BEGIN
 BEGIN PERFORM public.ope_b3_set_print_reference(0); RAISE EXCEPTION 'zero accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Referência por impressão inválida' THEN RAISE; END IF; END;
END $$;
SELECT public.ope_b3_set_print_reference(7);
SELECT public.ope_b3_set_print_reference(7);
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.economic_rule_versions WHERE engine_key='ope-preparation-print')<>2 OR NOT EXISTS(SELECT 1 FROM public.economic_rule_versions WHERE engine_key='ope-preparation-print' AND status='active' AND parameters='{"centsPerPrint":7}'::jsonb AND supersedes_rule_version_id IS NOT NULL) THEN RAISE EXCEPTION 'edit/idempotence invalid'; END IF;
 IF (SELECT cost_override FROM public.product_variants LIMIT 1)<>0.03 THEN RAISE EXCEPTION 'physical price changed'; END IF;
END $$;
SET ROLE authenticated;
SELECT public.ope_b3_set_print_reference(null);
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.economic_rule_versions WHERE engine_key='ope-preparation-print' AND status='active')<>1 OR NOT EXISTS(SELECT 1 FROM public.economic_rule_versions WHERE engine_key='ope-preparation-print' AND status='active' AND parameters='{"centsPerPrint":null}'::jsonb) THEN RAISE EXCEPTION 'pending policy invalid'; END IF;
END $$;
