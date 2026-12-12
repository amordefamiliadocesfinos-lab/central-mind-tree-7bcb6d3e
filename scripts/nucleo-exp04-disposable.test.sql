\set ON_ERROR_STOP on
BEGIN;
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title)
VALUES('ca888888-8888-4888-8888-111111111111','CRM','modulo','Expectation fixture');
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title,parent_id)
VALUES('ca888888-8888-4888-8888-222222222222','CRM-F','frente','Existing front','ca888888-8888-4888-8888-111111111111');
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES('33333333-3333-4333-8333-333333333333','nucleo_manage') ON CONFLICT DO NOTHING;
CREATE TEMP TABLE exp_m3 AS SELECT id,to_jsonb(w) AS state FROM public.nucleo_development_workstreams w;
CREATE TEMP TABLE exp_events AS SELECT id,to_jsonb(e) AS state FROM public.nucleo_development_events e;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 BEGIN
 INSERT INTO public.nucleo_manager_expectations(id,module_id,original_text,priority) VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','ca888888-8888-4888-8888-111111111111','Unauthorized expectation','normal');
 RAISE EXCEPTION 'unauthorized insert accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_manager_expectations(id,module_id,original_text,priority) VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','ca888888-8888-4888-8888-111111111111','  Minha expectativa original.  ','alta');
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.nucleo_manager_expectations WHERE id='4d5f1494-064c-4b1a-8c74-d5615806102e' AND original_text='  Minha expectativa original.  ' AND created_by=auth.uid()) OR EXISTS(SELECT 1 FROM public.nucleo_coordination_orders WHERE expectation_id='4d5f1494-064c-4b1a-8c74-d5615806102e') THEN RAISE EXCEPTION 'capture altered or auto-issued'; END IF;
 BEGIN INSERT INTO public.nucleo_manager_expectations(id,module_id,original_text) VALUES(gen_random_uuid(),'ca888888-8888-4888-8888-222222222222','Invalid module reference'); RAISE EXCEPTION 'nonroot accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.nucleo_manager_expectations SET original_text='Altered text' WHERE id='4d5f1494-064c-4b1a-8c74-d5615806102e'; RAISE EXCEPTION 'mutation accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.nucleo_coordination_orders(id,expectation_id,module_id,workstream_id,title,instruction,expected_result,priority)
 VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','4d5f1494-064c-4b1a-8c74-d5615806102e','ca888888-8888-4888-8888-111111111111','ca888888-8888-4888-8888-222222222222','Diagnóstico de expectativa do gestor','Modified instruction','Parecer fundamentado com necessidade original preservada, diagnóstico, proposta de frente e mapa incremental, critérios de aceite e próxima decisão do gestor.','alta');
 RAISE EXCEPTION 'modified order accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
INSERT INTO public.nucleo_coordination_orders(id,expectation_id,module_id,workstream_id,title,instruction,expected_result,priority)
VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','4d5f1494-064c-4b1a-8c74-d5615806102e','ca888888-8888-4888-8888-111111111111','ca888888-8888-4888-8888-222222222222','Diagnóstico de expectativa do gestor','Investigue exclusivamente a expectativa original abaixo, reconcilie patrimônio e mapa, indique frente existente ou proposta de nova, evidências, diferença residual e menor evolução. Não altere código, dados, permissões ou produção. Não autoriza desenvolvimento.'||chr(10)||chr(10)||'  Minha expectativa original.  ','Parecer fundamentado com necessidade original preservada, diagnóstico, proposta de frente e mapa incremental, critérios de aceite e próxima decisão do gestor.','alta');
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.nucleo_manager_expectations) THEN RAISE EXCEPTION 'unauthorized read'; END IF; END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
SELECT * FROM nucleo_u06f_private.register_co_return('ca888888-8888-4888-8888-444444444444','4d5f1494-064c-4b1a-8c74-d5615806102e','CRM','ca888888-8888-4888-8888-222222222222','entregue','Parecer','Evidência','Residual');
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.nucleo_manager_expectations e JOIN public.nucleo_coordination_orders o ON o.expectation_id=e.id WHERE e.id='4d5f1494-064c-4b1a-8c74-d5615806102e' AND o.status='entregue' AND o.result='Parecer' AND e.original_text='  Minha expectativa original.  ')
 OR EXISTS(SELECT 1 FROM exp_m3 prior FULL JOIN public.nucleo_development_workstreams w ON prior.id=w.id WHERE prior.state IS DISTINCT FROM to_jsonb(w))
 OR EXISTS(SELECT 1 FROM exp_events prior FULL JOIN public.nucleo_development_events e ON prior.id=e.id WHERE prior.state IS DISTINCT FROM to_jsonb(e))
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','service_role') AND (has_table_privilege(rolname,'public.nucleo_manager_expectations','SELECT') OR has_any_column_privilege(rolname,'public.nucleo_manager_expectations','INSERT,UPDATE')))
 THEN RAISE EXCEPTION 'expectation return, preservation or ACL failed'; END IF;
END $$;

-- The prior fixture is an authenticated expectation with delivered CO05 return.
CREATE TEMP TABLE exp03_prior_m3 AS SELECT id,to_jsonb(w) AS state FROM public.nucleo_development_workstreams w;
CREATE TEMP TABLE exp03_prior_events AS SELECT id,to_jsonb(e) AS state FROM public.nucleo_development_events e;
CREATE TEMP TABLE exp03_prior_orders AS SELECT id,to_jsonb(o) AS state FROM public.nucleo_coordination_orders o;
CREATE TEMP TABLE exp03_prior_exp AS SELECT id,to_jsonb(e) AS state FROM public.nucleo_manager_expectations e;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 BEGIN INSERT INTO public.nucleo_expectation_decisions(expectation_id,return_request,decision,note) VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','ca888888-8888-4888-8888-444444444444','recusar','Unauthorized decision'); RAISE EXCEPTION 'unauthorized accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $$
DECLARE p jsonb:='{"code":"CRM-F","title":"Proposed front","specialist":"Functional role","expected_result":"Expected outcome","map":"S0 inspect; S1 future","initial_scope":"S0 inspect only","acceptance":"Verified inventory"}';
BEGIN
 BEGIN INSERT INTO public.nucleo_expectation_decisions(expectation_id,return_request,decision,note,proposal) VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','ca888888-8888-4888-8888-444444444445','aprovar','Wrong return test',p); RAISE EXCEPTION 'wrong return accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.nucleo_expectation_decisions(expectation_id,return_request,decision,note,proposal) VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','ca888888-8888-4888-8888-444444444444','aprovar','Collision test',p); RAISE EXCEPTION 'collision accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.nucleo_expectation_decisions WHERE expectation_id='4d5f1494-064c-4b1a-8c74-d5615806102e') THEN RAISE EXCEPTION 'decision leaked after collision'; END IF;
 p:=jsonb_set(jsonb_set(p,'{code}','"CRM-SA"'),'{map}',to_jsonb(E'S0 — Inventário por diferença.\nS1 — Atendimento integrado.\nS2 — Continuidade supervisionada.\nX7 — Etapa adicional de teste.\nS4 — Automação controlada.'::text));
 INSERT INTO public.nucleo_expectation_decisions(expectation_id,return_request,decision,note,proposal) VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','ca888888-8888-4888-8888-444444444444','aprovar','Approve initial scope only',p);
 BEGIN INSERT INTO public.nucleo_expectation_decisions(expectation_id,return_request,decision,note,proposal) VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','ca888888-8888-4888-8888-444444444444','aprovar','Duplicate decision',p); RAISE EXCEPTION 'replay accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN UPDATE public.nucleo_expectation_decisions SET note='Altered decision'; RAISE EXCEPTION 'decision mutable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_decisions d JOIN public.nucleo_development_workstreams w ON w.id=d.front_id JOIN public.nucleo_development_events h ON h.workstream_id=w.id WHERE d.expectation_id='4d5f1494-064c-4b1a-8c74-d5615806102e' AND w.code='CRM-SA' AND w.status='planejado' AND w.result_assessment='nao_avaliado' AND w.user_need='  Minha expectativa original.  ' AND w.created_by_auth_uid=d.decided_by AND h.actor_auth_uid=d.decided_by AND h.registration_origin='auth_app' AND h.event_type='criado' AND h.after_state=to_jsonb(w))
 OR (SELECT count(*) FROM public.nucleo_development_workstreams WHERE id NOT IN(SELECT id FROM exp03_prior_m3))<>1
 OR (SELECT count(*) FROM public.nucleo_development_events WHERE id NOT IN(SELECT id FROM exp03_prior_events))<>1
 OR EXISTS(SELECT 1 FROM exp03_prior_m3 p LEFT JOIN public.nucleo_development_workstreams w ON w.id=p.id WHERE p.state IS DISTINCT FROM to_jsonb(w))
 OR EXISTS(SELECT 1 FROM exp03_prior_events p LEFT JOIN public.nucleo_development_events w ON w.id=p.id WHERE p.state IS DISTINCT FROM to_jsonb(w))
 OR EXISTS(SELECT 1 FROM exp03_prior_orders p FULL JOIN public.nucleo_coordination_orders w ON w.id=p.id WHERE p.state IS DISTINCT FROM to_jsonb(w))
 OR EXISTS(SELECT 1 FROM exp03_prior_exp p FULL JOIN public.nucleo_manager_expectations w ON w.id=p.id WHERE p.state IS DISTINCT FROM to_jsonb(w))
 THEN RAISE EXCEPTION 'EXP03 preservation or audit failed'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_manager_expectations(id,module_id,original_text,priority)
VALUES('ca888888-8888-4888-8888-555555555555','ca888888-8888-4888-8888-111111111111','Outra expectativa de teste','normal');
DO $$ BEGIN
 BEGIN INSERT INTO public.nucleo_expectation_decisions(expectation_id,return_request,decision,note) VALUES('ca888888-8888-4888-8888-555555555555','ca888888-8888-4888-8888-444444444444','refinar','No delivered diagnostic'); RAISE EXCEPTION 'absent diagnostic accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
INSERT INTO public.nucleo_coordination_orders(id,expectation_id,module_id,workstream_id,title,instruction,expected_result,priority)
VALUES('ca888888-8888-4888-8888-555555555555','ca888888-8888-4888-8888-555555555555','ca888888-8888-4888-8888-111111111111','ca888888-8888-4888-8888-222222222222','Diagnóstico de expectativa do gestor','Investigue exclusivamente a expectativa original abaixo, reconcilie patrimônio e mapa, indique frente existente ou proposta de nova, evidências, diferença residual e menor evolução. Não altere código, dados, permissões ou produção. Não autoriza desenvolvimento.'||chr(10)||chr(10)||'Outra expectativa de teste','Parecer fundamentado com necessidade original preservada, diagnóstico, proposta de frente e mapa incremental, critérios de aceite e próxima decisão do gestor.','normal');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
SELECT * FROM nucleo_u06f_private.register_co_return('ca888888-8888-4888-8888-666666666666','ca888888-8888-4888-8888-555555555555','CRM','ca888888-8888-4888-8888-222222222222','entregue','Parecer','Evidência','Residual');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_expectation_decisions(expectation_id,return_request,decision,note) VALUES('ca888888-8888-4888-8888-555555555555','ca888888-8888-4888-8888-666666666666','refinar','Refinar a proposta antes de aprovar');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
SET CONSTRAINTS ALL IMMEDIATE;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_decisions WHERE expectation_id='ca888888-8888-4888-8888-555555555555' AND front_id IS NULL AND decision='refinar')
 OR EXISTS(SELECT 1 FROM public.nucleo_development_workstreams WHERE id='ca888888-8888-4888-8888-555555555555')
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','service_role') AND (has_table_privilege(rolname,'public.nucleo_expectation_decisions','SELECT') OR has_any_column_privilege(rolname,'public.nucleo_expectation_decisions','INSERT,UPDATE')))
 THEN RAISE EXCEPTION 'refinement or ACL failed'; END IF;
END $$;

-- No production rows; same pilot identifier in disposable fixture only.
SELECT a.* FROM public.nucleo_development_workstreams w CROSS JOIN LATERAL nucleo_u06f_private.register_m3_result('e0040100-89d4-4b0f-91b4-2c5fe9747d06','4d5f1494-064c-4b1a-8c74-d5615806102e','CRM','CRM-SA',w.updated_at,
 nucleo_u06f_private.m3_result_fields(to_jsonb(w)),nucleo_u06f_private.m3_result_fields(to_jsonb(w))||'{"achieved_result":"S0 delivered in fixture","result_evidence":"Fixture evidence"}'::jsonb,
 'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7326748624')
 AS a WHERE w.code='CRM-SA';
CREATE TEMP TABLE exp04_m3 AS SELECT id,to_jsonb(w) AS state FROM public.nucleo_development_workstreams w;
CREATE TEMP TABLE exp04_events AS SELECT id,to_jsonb(e) AS state FROM public.nucleo_development_events e;
CREATE TEMP TABLE exp04_decisions AS SELECT expectation_id,to_jsonb(d) AS state FROM public.nucleo_expectation_decisions d;
SELECT id AS delivery_id FROM public.nucleo_development_events WHERE registration_request_id='e0040100-89d4-4b0f-91b4-2c5fe9747d06' \gset
SELECT set_config('test.exp04_delivery',:'delivery_id',false);
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','avaliar_s0',current_setting('test.exp04_delivery')::uuid,'atendido','Unauthorized manager'); RAISE EXCEPTION 'unauthorized accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $$
DECLARE p uuid:='4d5f1494-064c-4b1a-8c74-d5615806102e'; h uuid:=current_setting('test.exp04_delivery')::uuid;
BEGIN
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'autorizar_s1',h,'autorizado','Skipping assessment'); RAISE EXCEPTION 'skip accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'avaliar_s0',gen_random_uuid(),'atendido','Incorrect delivery'); RAISE EXCEPTION 'wrong event accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(gen_random_uuid(),'avaliar_s0',h,'atendido','Wrong front test'); RAISE EXCEPTION 'wrong front accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'avaliar_s0',h,'parcialmente_atendido','Partial result test');
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'autorizar_s1',h,'autorizado','Attempt after partial'); RAISE EXCEPTION 'partial allowed advance'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RAISE SQLSTATE 'P1234' USING MESSAGE='rollback partial test';
 EXCEPTION WHEN SQLSTATE 'P1234' THEN NULL; END;
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'avaliar_s0',h,'atendido','Evaluate only S0');
 IF EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts WHERE front_id=p AND act='autorizar_s1') THEN RAISE EXCEPTION 'automatic authorization'; END IF;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'avaliar_s0',h,'atendido','Duplicate evaluation'); RAISE EXCEPTION 'duplicate accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN UPDATE public.nucleo_expectation_stage_acts SET outcome='nao_atendido'; RAISE EXCEPTION 'mutation accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','autorizar_s1',:'delivery_id','autorizado','Authorize only restricted S1');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.nucleo_expectation_stage_acts)<>2
 OR NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts WHERE act='autorizar_s1' AND scope LIKE 'S1 —%' AND decided_by='33333333-3333-4333-8333-333333333333')
 OR EXISTS(SELECT 1 FROM exp04_m3 p FULL JOIN public.nucleo_development_workstreams w ON p.id=w.id WHERE p.state IS DISTINCT FROM to_jsonb(w))
 OR EXISTS(SELECT 1 FROM exp04_events p FULL JOIN public.nucleo_development_events w ON p.id=w.id WHERE p.state IS DISTINCT FROM to_jsonb(w))
 OR EXISTS(SELECT 1 FROM exp04_decisions p FULL JOIN public.nucleo_expectation_decisions w ON p.expectation_id=w.expectation_id WHERE p.state IS DISTINCT FROM to_jsonb(w))
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','service_role') AND (has_table_privilege(rolname,'public.nucleo_expectation_stage_acts','SELECT') OR has_any_column_privilege(rolname,'public.nucleo_expectation_stage_acts','INSERT,UPDATE')))
 THEN RAISE EXCEPTION 'EXP04 preservation or authority failed'; END IF;
END $$;
-- S1 extension: official checkpoint in disposable fixture, not a production act.
SELECT a.* FROM public.nucleo_development_workstreams w CROSS JOIN LATERAL nucleo_u06f_private.register_m3_checkpoint(
 '59d80c16-7e21-45bc-aea9-cde151900003',w.id,w.updated_at,w.next_action,
 'Fixture S1 candidate 8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa',
 'Evaluate S1 candidate in laboratory only.',
 'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7390776221') a WHERE w.code='CRM-SA';
SELECT id AS s1_id FROM public.nucleo_development_events WHERE registration_request_id='59d80c16-7e21-45bc-aea9-cde151900003' \gset
SELECT set_config('test.exp04_s1',:'s1_id',false);
CREATE TEMP TABLE s1_prior_acts AS SELECT act,to_jsonb(a) AS state FROM public.nucleo_expectation_stage_acts a;
CREATE TEMP TABLE s1_prior_m3 AS SELECT id,to_jsonb(w) AS state FROM public.nucleo_development_workstreams w;
CREATE TEMP TABLE s1_prior_events AS SELECT id,to_jsonb(e) AS state FROM public.nucleo_development_events e;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $$
DECLARE p uuid:='4d5f1494-064c-4b1a-8c74-d5615806102e'; h uuid:=current_setting('test.exp04_s1')::uuid; old uuid:=current_setting('test.exp04_delivery')::uuid;
BEGIN
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'autorizar_implantacao_s1',h,'autorizado','Skip S1 assessment'); RAISE EXCEPTION 'S1 skip accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'avaliar_s1',old,'atendido','Wrong S0 event'); RAISE EXCEPTION 'S0 reused for S1'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'avaliar_s1',gen_random_uuid(),'atendido','Unknown delivery'); RAISE EXCEPTION 'unknown S1 accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'avaliar_s1',h,'parcialmente_atendido','Partial S1 result');
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'autorizar_implantacao_s1',h,'autorizado','Attempt after partial'); RAISE EXCEPTION 'partial S1 allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RAISE SQLSTATE 'P1234' USING MESSAGE='rollback partial S1 fixture'; EXCEPTION WHEN SQLSTATE 'P1234' THEN NULL; END;
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'avaliar_s1',h,'atendido','Evaluate laboratory delivery only');
 IF EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts WHERE front_id=p AND act='autorizar_implantacao_s1') THEN RAISE EXCEPTION 'automatic implantation'; END IF;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'avaliar_s1',h,'atendido','Duplicate S1 assessment'); RAISE EXCEPTION 'duplicate S1 accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.nucleo_expectation_stage_acts)<>3
 OR EXISTS(SELECT 1 FROM s1_prior_acts p LEFT JOIN public.nucleo_expectation_stage_acts a ON a.act=p.act WHERE p.state IS DISTINCT FROM to_jsonb(a))
 OR EXISTS(SELECT 1 FROM s1_prior_m3 p FULL JOIN public.nucleo_development_workstreams w ON p.id=w.id WHERE p.state IS DISTINCT FROM to_jsonb(w))
 OR EXISTS(SELECT 1 FROM s1_prior_events p FULL JOIN public.nucleo_development_events e ON p.id=e.id WHERE p.state IS DISTINCT FROM to_jsonb(e))
 THEN RAISE EXCEPTION 'S1 assessment changed previous acts or M3'; END IF;
END $$;
-- Manager decision is independent of pending dependency report; no synthetic security evidence.
CREATE TEMP TABLE s1_final_m3 AS SELECT id,to_jsonb(w) AS state FROM public.nucleo_development_workstreams w;
CREATE TEMP TABLE s1_final_events AS SELECT id,to_jsonb(e) AS state FROM public.nucleo_development_events e;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $$ BEGIN
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','autorizar_implantacao_s1',current_setting('test.exp04_delivery')::uuid,'autorizado','Wrong delivery for implementation'); RAISE EXCEPTION 'wrong delivery accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','autorizar_implantacao_s1',current_setting('test.exp04_s1')::uuid,'autorizado','Unauthorized implementation decision'); RAISE EXCEPTION 'unauthorized accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note)
 VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','autorizar_implantacao_s1',:'s1_id','autorizado','Separate authorized candidate fixture');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.nucleo_expectation_stage_acts)<>4
 OR NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts WHERE act='autorizar_implantacao_s1' AND scope LIKE '%8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa%' AND scope LIKE '%#1524%' AND delivery_event_id=current_setting('test.exp04_s1')::uuid)
 OR EXISTS(SELECT 1 FROM s1_final_m3 p FULL JOIN public.nucleo_development_workstreams w ON p.id=w.id WHERE p.state IS DISTINCT FROM to_jsonb(w))
 OR EXISTS(SELECT 1 FROM s1_final_events p FULL JOIN public.nucleo_development_events e ON p.id=e.id WHERE p.state IS DISTINCT FROM to_jsonb(e))
 THEN RAISE EXCEPTION 'S1 implantation fixture failed'; END IF;
END $$;


-- This is an isolated CI database; commit the fixture to exercise chronological events
-- across real transactions (recorded_at uses now(), decided_at uses clock_timestamp()).
\if :{?exp04_map}
COMMIT;
BEGIN;
SELECT a.* FROM public.nucleo_development_workstreams w CROSS JOIN LATERAL nucleo_u06f_private.register_m3_checkpoint(
 'dfe47290-4f2b-4d72-9428-6a105e320b61',w.id,w.updated_at,w.next_action,
 'Fixture deferred residual and proposal S2 only.',
 'Wait for manager decision S2.',
 'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7412803711') a WHERE w.code='CRM-SA';
CREATE TEMP TABLE map_legacy AS SELECT act,to_jsonb(a) AS state FROM public.nucleo_expectation_stage_acts a;
CREATE TEMP TABLE map_before AS SELECT id,to_jsonb(w) AS state FROM public.nucleo_development_workstreams w;
CREATE TEMP TABLE map_events AS SELECT id,to_jsonb(e) AS state FROM public.nucleo_development_events e;
SELECT id AS bridge FROM public.nucleo_development_events WHERE registration_request_id='dfe47290-4f2b-4d72-9428-6a105e320b61' \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $$ DECLARE p uuid:='4d5f1494-064c-4b1a-8c74-d5615806102e'; j jsonb; BEGIN
 j:=public.nucleo_exp04_stage_options(p);
 IF jsonb_array_length(j->'stages')<>5 OR jsonb_array_length(j->'options')<>1 OR j->'options'->0->>'act'<>'autorizar_etapa:S2' THEN RAISE EXCEPTION 'map S2 unavailable %',j; END IF;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'autorizar_etapa:X7',(j->'options'->0->>'event_id')::uuid,'autorizado','Skip S2 test only'); RAISE EXCEPTION 'skip accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'autorizar_etapa:S2',gen_random_uuid(),'autorizado','Wrong event test only'); RAISE EXCEPTION 'wrong anchor accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'autorizar_etapa:UNKNOWN',(j->'options'->0->>'event_id')::uuid,'autorizado','Unknown stage test only'); RAISE EXCEPTION 'unknown stage accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 BEGIN PERFORM public.nucleo_exp04_stage_options('4d5f1494-064c-4b1a-8c74-d5615806102e'); RAISE EXCEPTION 'unauthorized projection'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note)
 VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','autorizar_etapa:S2',:'bridge','autorizado','Authorize development fixture');
DO $$ DECLARE p uuid:='4d5f1494-064c-4b1a-8c74-d5615806102e'; BEGIN
 IF jsonb_array_length(public.nucleo_exp04_stage_options(p)->'options')<>0 THEN RAISE EXCEPTION 'automatic progression'; END IF;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'autorizar_etapa:S2',current_setting('test.exp04_s1')::uuid,'autorizado','Duplicate S2 test'); RAISE EXCEPTION 'duplicate accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM map_legacy p LEFT JOIN public.nucleo_expectation_stage_acts a ON a.act=p.act WHERE p.state IS DISTINCT FROM to_jsonb(a))
 OR EXISTS(SELECT 1 FROM map_before p FULL JOIN public.nucleo_development_workstreams w ON p.id=w.id WHERE p.state IS DISTINCT FROM to_jsonb(w))
 OR EXISTS(SELECT 1 FROM map_events p FULL JOIN public.nucleo_development_events e ON p.id=e.id WHERE p.state IS DISTINCT FROM to_jsonb(e))
 THEN RAISE EXCEPTION 'authorization altered historical state'; END IF;
END $$;
COMMIT;
BEGIN;
SELECT a.* FROM public.nucleo_development_workstreams w CROSS JOIN LATERAL nucleo_u06f_private.register_m3_checkpoint(
 'dfe47290-4f2b-4d72-9428-6a105e320b62',w.id,w.updated_at,w.next_action,
 E'EXP04 entrega S2\nFixture delivery and tests.\nEXP04 revisão: 1111111111111111111111111111111111111111',
 'Evaluate S2 technical fixture.',
 'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7412803711') a WHERE w.code='CRM-SA';
SELECT id AS delivery2 FROM public.nucleo_development_events WHERE registration_request_id='dfe47290-4f2b-4d72-9428-6a105e320b62' \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $$ DECLARE p uuid:='4d5f1494-064c-4b1a-8c74-d5615806102e'; j jsonb; h uuid; BEGIN
 j:=public.nucleo_exp04_stage_options(p); h:=(j->'options'->0->>'event_id')::uuid;
 IF jsonb_array_length(j->'options')<>1 OR j->'options'->0->>'act'<>'avaliar_etapa:S2' THEN RAISE EXCEPTION 'evaluation unavailable %',j; END IF;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'implantar_etapa:S2',h,'autorizado','Skip evaluation test'); RAISE EXCEPTION 'skip evaluation accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'avaliar_etapa:S2',h,'parcialmente_atendido','Partial fixture decision');
 IF jsonb_array_length(public.nucleo_exp04_stage_options(p)->'options')<>0 THEN RAISE EXCEPTION 'partial allowed progression'; END IF;
 RAISE SQLSTATE 'P1234' USING MESSAGE='rollback partial'; EXCEPTION WHEN SQLSTATE 'P1234' THEN NULL; END;
END $$;
INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note)
 VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','avaliar_etapa:S2',:'delivery2','atendido','Accept exact fixture');
DO $$ DECLARE p uuid:='4d5f1494-064c-4b1a-8c74-d5615806102e'; j jsonb; BEGIN
 j:=public.nucleo_exp04_stage_options(p);
 IF jsonb_array_length(j->'options')<>2 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'options') o WHERE o->>'act'='autorizar_etapa:X7') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'options') o WHERE o->>'act'='implantar_etapa:S2') THEN RAISE EXCEPTION 'map next stage and separate optional deployment failed %',j; END IF;
END $$;
-- Next map stage without a compulsory deployment gate. Different stage code proves generic routing.
INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note)
 VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','autorizar_etapa:X7',:'delivery2','autorizado','Proceed without compulsory deploy');
INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note)
 VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','implantar_etapa:S2',:'delivery2','autorizado','Separate deployment fixture');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.nucleo_expectation_stage_acts)<>8 OR NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts WHERE act='implantar_etapa:S2' AND scope LIKE '%1111111111111111111111111111111111111111%') OR EXISTS(SELECT 1 FROM map_legacy p LEFT JOIN public.nucleo_expectation_stage_acts a ON a.act=p.act WHERE p.state IS DISTINCT FROM to_jsonb(a)) THEN RAISE EXCEPTION 'generic decisions or legacy preservation failed'; END IF;
END $$;
COMMIT;
BEGIN;
SELECT a.* FROM public.nucleo_development_workstreams w CROSS JOIN LATERAL nucleo_u06f_private.register_m3_checkpoint(
 'dfe47290-4f2b-4d72-9428-6a105e320b63',w.id,w.updated_at,w.next_action,
 E'EXP04 entrega X7\nFixture partial delivery and evidence.',
 'Review partial fixture.',
 'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7412803711') a WHERE w.code='CRM-SA';
SELECT id AS deliveryx FROM public.nucleo_development_events WHERE registration_request_id='dfe47290-4f2b-4d72-9428-6a105e320b63' \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note)
 VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','avaliar_etapa:X7',:'deliveryx','parcialmente_atendido','Partial delivery needs improvement');
DO $$ BEGIN IF jsonb_array_length(public.nucleo_exp04_stage_options('4d5f1494-064c-4b1a-8c74-d5615806102e')->'options')<>0 THEN RAISE EXCEPTION 'partial or copied historical marker permits progression'; END IF; END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
COMMIT;
BEGIN;
SELECT a.* FROM public.nucleo_development_workstreams w CROSS JOIN LATERAL nucleo_u06f_private.register_m3_checkpoint(
 'dfe47290-4f2b-4d72-9428-6a105e320b64',w.id,w.updated_at,w.next_action,
 E'EXP04 entrega X7\nRevised fixture delivery and evidence.',
 'Review revised fixture.',
 'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7412803711') a WHERE w.code='CRM-SA';
SELECT id AS revised FROM public.nucleo_development_events WHERE registration_request_id='dfe47290-4f2b-4d72-9428-6a105e320b64' \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note)
 VALUES('4d5f1494-064c-4b1a-8c74-d5615806102e','avaliar_etapa:X7:'||:'revised',:'revised','atendido','Accept corrected delivery');
DO $$ DECLARE j jsonb; BEGIN
 j:=public.nucleo_exp04_stage_options('4d5f1494-064c-4b1a-8c74-d5615806102e');
 IF jsonb_array_length(j->'options')<>1 OR j->'options'->0->>'act'<>'autorizar_etapa:S4'
 OR NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts WHERE act='avaliar_etapa:X7' AND outcome='parcialmente_atendido')
 THEN RAISE EXCEPTION 'revised delivery or prior history failed %',j; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);

-- Incremental delivery: S2 already evaluated and deployed, without reopening development.
COMMIT;
BEGIN;
SELECT a.* FROM public.nucleo_development_workstreams w CROSS JOIN LATERAL nucleo_u06f_private.register_m3_checkpoint(
 'dfe47290-4f2b-4d72-9428-6a105e320b65',w.id,w.updated_at,w.next_action,
 E'EXP04 entrega S2\nEXP04 revisão: 2222222222222222222222222222222222222222\nIncremental delivery fixture.',
 'Review incremental delivery.',
 'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7412803711') a WHERE w.code='CRM-SA';
SELECT id AS increment FROM public.nucleo_development_events WHERE registration_request_id='dfe47290-4f2b-4d72-9428-6a105e320b65' \gset
SELECT set_config('test.exp04_increment',:'increment',false);
CREATE TEMP TABLE incremental_prior AS SELECT front_id,act,to_jsonb(a) state FROM public.nucleo_expectation_stage_acts a;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $$ DECLARE p uuid:='4d5f1494-064c-4b1a-8c74-d5615806102e'; h uuid:=current_setting('test.exp04_increment')::uuid; j jsonb; BEGIN
 j:=public.nucleo_exp04_stage_options(p);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'options') o WHERE o->>'act'='avaliar_etapa:S2:'||h::text AND o->>'event_id'=h::text)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(j->'options') o WHERE o->>'act'='implantar_etapa:S2:'||h::text OR o->>'act'='autorizar_etapa:S2') THEN RAISE EXCEPTION 'incremental evaluation unavailable or bypass %',j; END IF;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'implantar_etapa:S2:'||h::text,h,'autorizado','Attempt skip incremental evaluation'); RAISE EXCEPTION 'incremental skip accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'avaliar_etapa:S2:'||h::text,h,'atendido','Accept incremental fixture');
 j:=public.nucleo_exp04_stage_options(p);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'options') o WHERE o->>'act'='implantar_etapa:S2:'||h::text AND o->>'event_id'=h::text AND o->>'scope' LIKE '%2222222222222222222222222222222222222222%') THEN RAISE EXCEPTION 'incremental deployment unavailable %',j; END IF;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'implantar_etapa:S2:'||h::text,current_setting('test.exp04_s1')::uuid,'autorizado','Wrong incremental delivery'); RAISE EXCEPTION 'wrong incremental delivery accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'implantar_etapa:S2:'||h::text,h,'autorizado','Authorize incremental fixture');
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.nucleo_exp04_stage_options(p)->'options') o WHERE o->>'code'='S2') THEN RAISE EXCEPTION 'incremental replay offered'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM incremental_prior p LEFT JOIN public.nucleo_expectation_stage_acts a ON a.front_id=p.front_id AND a.act=p.act WHERE p.state IS DISTINCT FROM to_jsonb(a)) THEN RAISE EXCEPTION 'incremental changed history'; END IF;
END $$;
SELECT 'PASS EXP04 incremental: distinct delivery, exact revision, immutable history, no reauthorization or replay';

-- The scope pilot is opt-in; historical regression above runs with original contract.
\ir ../drizzle/migrations/0062_nucleo_exp04_scope.sql
CREATE TEMP TABLE scope_prior AS SELECT front_id,act,to_jsonb(a) state FROM public.nucleo_expectation_stage_acts a;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $$ DECLARE p uuid:='4d5f1494-064c-4b1a-8c74-d5615806102e'; j jsonb; opt jsonb; BEGIN
 -- S4 must have its original development authorization, not merely an available option.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.nucleo_exp04_stage_options(p)->'options') o WHERE o->>'kind'='scope') THEN RAISE EXCEPTION 'scope offered before S4 authorization'; END IF;
 SELECT o INTO opt FROM jsonb_array_elements(public.nucleo_exp04_stage_options(p)->'options') o WHERE o->>'act'='autorizar_etapa:S4';
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,opt->>'act',(opt->>'event_id')::uuid,'autorizado','Fixture S4 development');
 SELECT o INTO opt FROM jsonb_array_elements(public.nucleo_exp04_stage_options(p)->'options') o WHERE o->>'act'='autorizar_escopo:S4';
 IF opt IS NULL OR public.nucleo_exp04_scope_active(p) THEN RAISE EXCEPTION 'scope missing or automatic'; END IF;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'autorizar_escopo:S4',gen_random_uuid(),'autorizado','Wrong anchor must fail'); RAISE EXCEPTION 'wrong anchor accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,opt->>'act',(opt->>'event_id')::uuid,'autorizado','Approve bounded code-only continuity fixture');
 IF NOT public.nucleo_exp04_scope_active(p) THEN RAISE EXCEPTION 'scope inactive after explicit grant'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 IF public.nucleo_exp04_scope_active('4d5f1494-064c-4b1a-8c74-d5615806102e') THEN RAISE EXCEPTION 'unauthorized scope read'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $$ DECLARE p uuid:='4d5f1494-064c-4b1a-8c74-d5615806102e'; opt jsonb; BEGIN
 SELECT o INTO opt FROM jsonb_array_elements(public.nucleo_exp04_stage_options(p)->'options') o WHERE o->>'act'='revogar_escopo:S4';
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,opt->>'act',(opt->>'event_id')::uuid,'autorizado','Revoke bounded pilot fixture');
 IF public.nucleo_exp04_scope_active(p) THEN RAISE EXCEPTION 'revoked scope still active'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $$ BEGIN IF EXISTS(SELECT 1 FROM scope_prior p LEFT JOIN public.nucleo_expectation_stage_acts a ON a.front_id=p.front_id AND a.act=p.act WHERE p.state IS DISTINCT FROM to_jsonb(a)) THEN RAISE EXCEPTION 'scope changed history'; END IF; END $$;
SELECT 'PASS C05: explicit opt-in, exact anchor, restricted access, revocation and immutable history';
\ir ../drizzle/migrations/0063_nucleo_exp04_scope_renewal.sql
CREATE TEMP TABLE renewal_prior AS SELECT front_id,act,to_jsonb(a) state FROM public.nucleo_expectation_stage_acts a;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $renewal$ DECLARE p uuid:='4d5f1494-064c-4b1a-8c74-d5615806102e'; opt jsonb; BEGIN
 IF public.nucleo_exp04_scope_active(p) THEN RAISE EXCEPTION 'migration reactivated revoked authority'; END IF;
 SELECT o INTO opt FROM jsonb_array_elements(public.nucleo_exp04_stage_options(p)->'options') o WHERE o->>'act'='autorizar_escopo:S4:1';
 IF opt IS NULL THEN RAISE EXCEPTION 'explicit renewal unavailable'; END IF;
 BEGIN INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,'autorizar_escopo:S4:2',(opt->>'event_id')::uuid,'autorizado','Attempt skip scope cycle'); RAISE EXCEPTION 'skip accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,opt->>'act',(opt->>'event_id')::uuid,'autorizado','Explicit renewed scope fixture');
 IF NOT public.nucleo_exp04_scope_active(p) THEN RAISE EXCEPTION 'renewal inactive'; END IF;
 SELECT o INTO opt FROM jsonb_array_elements(public.nucleo_exp04_stage_options(p)->'options') o WHERE o->>'act'='revogar_escopo:S4:1';
 IF opt IS NULL THEN RAISE EXCEPTION 'renewed revocation missing'; END IF;
 INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note) VALUES(p,opt->>'act',(opt->>'event_id')::uuid,'autorizado','Revoke renewed scope fixture');
 IF public.nucleo_exp04_scope_active(p) THEN RAISE EXCEPTION 'renewed scope still active'; END IF;
END $renewal$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $renewal$ BEGIN IF EXISTS(SELECT 1 FROM renewal_prior p LEFT JOIN public.nucleo_expectation_stage_acts a ON a.front_id=p.front_id AND a.act=p.act WHERE p.state IS DISTINCT FROM to_jsonb(a)) THEN RAISE EXCEPTION 'renewal changed history'; END IF; END $renewal$;
SELECT 'PASS C05 renewal: explicit renewed authorization, no automatic reactivation, skipped cycle rejected, revocation and immutable history';
-- A different approved front and different map codes, same capability and engine.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_manager_expectations(id,module_id,original_text,priority) VALUES('ca888888-8888-4888-8888-777777777777','ca888888-8888-4888-8888-111111111111','Generic map fixture','normal');
INSERT INTO public.nucleo_coordination_orders(id,expectation_id,module_id,workstream_id,title,instruction,expected_result,priority)
VALUES('ca888888-8888-4888-8888-777777777777','ca888888-8888-4888-8888-777777777777','ca888888-8888-4888-8888-111111111111','ca888888-8888-4888-8888-222222222222','Diagnóstico de expectativa do gestor','Investigue exclusivamente a expectativa original abaixo, reconcilie patrimônio e mapa, indique frente existente ou proposta de nova, evidências, diferença residual e menor evolução. Não altere código, dados, permissões ou produção. Não autoriza desenvolvimento.'||chr(10)||chr(10)||'Generic map fixture','Parecer fundamentado com necessidade original preservada, diagnóstico, proposta de frente e mapa incremental, critérios de aceite e próxima decisão do gestor.','normal');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
SELECT * FROM nucleo_u06f_private.register_co_return('ca888888-8888-4888-8888-888888888888','ca888888-8888-4888-8888-777777777777','CRM','ca888888-8888-4888-8888-222222222222','entregue','Generic map report','Fixture evidence','None');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_expectation_decisions(expectation_id,return_request,decision,note,proposal)
 VALUES('ca888888-8888-4888-8888-777777777777','ca888888-8888-4888-8888-888888888888','aprovar','Approve generic initial consultation',jsonb_build_object('code','CRM-GEN','title','Generic map fixture','specialist','Fixture specialist','expected_result','Fixture expected result','map',E'E01 — Diagnóstico de teste\nE02 — Entrega diferente','initial_scope','E01 — Consultar exclusivamente o inventário','acceptance','Inventory evidence'));
DO $$ DECLARE j jsonb; BEGIN
 j:=public.nucleo_exp04_stage_options('ca888888-8888-4888-8888-777777777777');
 IF jsonb_array_length(j->'stages')<>2 OR jsonb_array_length(j->'options')<>0 THEN RAISE EXCEPTION 'new front initial approval does not authorize later stages %',j; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
COMMIT;
BEGIN;
SELECT a.* FROM public.nucleo_development_workstreams w CROSS JOIN LATERAL nucleo_u06f_private.register_m3_checkpoint(
 'ca888888-8888-4888-8888-999999999999',w.id,w.updated_at,w.next_action,
 E'EXP04 entrega E01\nGeneric consultative delivery evidence.',
 'Evaluate initial consultation fixture.',
 'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7412803711') a WHERE w.code='CRM-GEN';
SELECT id AS deliverygen FROM public.nucleo_development_events WHERE registration_request_id='ca888888-8888-4888-8888-999999999999' \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note)
 VALUES('ca888888-8888-4888-8888-777777777777','avaliar_etapa:E01',:'deliverygen','atendido','Accept generic consultation');
DO $$ DECLARE j jsonb; BEGIN
 j:=public.nucleo_exp04_stage_options('ca888888-8888-4888-8888-777777777777');
 IF jsonb_array_length(j->'options')<>1 OR j->'options'->0->>'act'<>'autorizar_etapa:E02' THEN RAISE EXCEPTION 'second map progression unavailable %',j; END IF;
END $$;
INSERT INTO public.nucleo_expectation_stage_acts(front_id,act,delivery_event_id,outcome,note)
 VALUES('ca888888-8888-4888-8888-777777777777','autorizar_etapa:E02',:'deliverygen','autorizado','Authorize second map development');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
SELECT 'PASS EXP04 TRANSVERSAL: second approved front E01/E02 without CRM IDs or code changes';
ROLLBACK;
SELECT 'PASS EXP04 MAP: dynamic S2/X7/S4, revised delivery, independent deploy, exact delivery, no extra gate, legacy intact';
\else
ROLLBACK;
\endif
SELECT 'PASS EXP04 S1 and legacy: independent acts, no auto authorization, exact delivery, partial blocks, immutable decision and M3 preservation';
