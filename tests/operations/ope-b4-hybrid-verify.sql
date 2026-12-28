DO $$ BEGIN
 IF (SELECT count(*) FROM digital_platforms WHERE dispatch_default_mode='company_dropoff')<>2
 OR (SELECT dispatch_default_mode FROM channel_accounts WHERE id='f81cb160-badf-4382-863e-b8fd78bdfe7a') IS NOT NULL
 OR (SELECT dispatch_default_mode FROM channel_accounts WHERE id='8a8ad166-0317-4597-8be6-e43fb46b4d1b') IS DISTINCT FROM 'carrier_pickup'
 OR (SELECT count(*) FROM economic_rule_versions WHERE parameters->>'fixedPct'='30')<>1
 THEN RAISE EXCEPTION 'Configuração ou exceção perdida'; END IF;
 BEGIN PERFORM ope_b4_set_dispatch_policy(40,6,NULL); RAISE EXCEPTION 'Sem acesso aceito'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Sem acesso aceito' THEN RAISE; END IF; END;
END $$;
SELECT set_config('test.uid','10000000-0000-4000-8000-000000000010',false);
-- Test in the runner's current civil month regardless of runtime clock.
UPDATE economic_rule_versions SET effective_from=date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date;
SELECT ope_b4_set_dispatch_policy(40,6,NULL);
SELECT ope_b4_set_dispatch_policy(40,6,NULL);
DO $$ BEGIN
 IF (SELECT count(*) FROM economic_rule_versions WHERE status='active' AND parameters->>'fixedPct'='40')<>1
 OR (SELECT count(*) FROM economic_rule_versions)<>2 THEN RAISE EXCEPTION 'Versão não preservada ou repetição'; END IF;
 BEGIN PERFORM ope_b4_link_dispatch_route('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000005'); RAISE EXCEPTION 'Viagem planejada aceita'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Viagem planejada aceita' THEN RAISE; END IF; END;
END $$;
SELECT ope_b4_link_dispatch_route('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004');
SELECT ope_b4_link_dispatch_route('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004');
DO $$ BEGIN
 IF (SELECT count(*) FROM economic_dispatch_route_sources)<>1 THEN RAISE EXCEPTION 'Duplicação da despesa'; END IF;
END $$;
INSERT INTO financial_order_links VALUES('00000000-0000-4000-8000-000000000003');
DO $$ BEGIN
 BEGIN PERFORM ope_b4_link_dispatch_route('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION 'Despesa vinculada aceita'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Despesa vinculada aceita' THEN RAISE; END IF; END;
END $$;
SELECT ope_b4_link_dispatch_route('00000000-0000-4000-8000-000000000003',NULL);
DO $$ BEGIN IF EXISTS(SELECT 1 FROM economic_dispatch_route_sources) OR (SELECT count(*) FROM financial_entries)<>1 OR (SELECT count(*) FROM financial_order_links)<>1 THEN RAISE EXCEPTION 'Vínculo regravou Financeiro'; END IF; END $$;
