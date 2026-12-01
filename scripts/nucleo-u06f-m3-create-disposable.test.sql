\set ON_ERROR_STOP on
BEGIN;
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title)
VALUES ('ca333333-3333-4333-8333-111111111111','TSTCREATE','modulo','Root Create CI'),('ca333333-3333-4333-8333-222222222222','OTHCREATE','modulo','Other root CI');
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title,parent_id)
VALUES ('ca333333-3333-4333-8333-333333333333','TSTCREATE-OLD','frente','Existing front','ca333333-3333-4333-8333-111111111111');
CREATE TEMP TABLE create_before AS SELECT id,to_jsonb(w) AS state FROM public.nucleo_development_workstreams w;
CREATE TEMP TABLE create_events_before AS SELECT id,to_jsonb(e) AS state FROM public.nucleo_development_events e;
DO $test$
DECLARE
 root constant uuid:='ca333333-3333-4333-8333-111111111111';
 req constant uuid:='ca333333-3333-4333-8333-444444444444';
 dec constant text:='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7313829224';
 p jsonb:=jsonb_build_object('code','TSTCREATE-NEW','title','Synthetic new front','description','Synthetic map V1 proposal','specialist','Functional role only','next_action','Start authorized fixture','acceptance_criteria','Fixture criteria','user_need','Synthetic need','expected_result','Synthetic expectation','priority','normal');
 a record; b record; w public.nucleo_development_workstreams%ROWTYPE; e public.nucleo_development_events%ROWTYPE;
BEGIN
 SELECT * INTO a FROM nucleo_u06f_private.register_m3_workstream(req,root,'TSTCREATE',p,dec);
 SELECT * INTO b FROM nucleo_u06f_private.register_m3_workstream(req,root,'TSTCREATE',p,dec);
 SELECT * INTO w FROM public.nucleo_development_workstreams WHERE id=a.workstream_id;
 SELECT * INTO e FROM public.nucleo_development_events WHERE id=a.event_id;
 IF a.result<>'confirmado_por_readback' OR b.result<>'confirmado_existente' OR a.workstream_id<>b.workstream_id OR a.event_id<>b.event_id
 OR e.after_state IS DISTINCT FROM to_jsonb(w) OR e.before_state IS NOT NULL OR e.event_type<>'criado' OR e.registration_origin<>'administrativo_lovable' OR e.actor_auth_uid IS NOT NULL
 OR w.status<>'planejado' OR w.result_assessment<>'nao_avaliado' OR w.evidence_state<>'sem_evidencia' OR w.result_source<>dec
 OR w.created_by_auth_uid IS NOT NULL OR w.updated_by_auth_uid IS NOT NULL
 OR (SELECT count(*) FROM public.nucleo_development_events WHERE workstream_id=w.id)<>1
 THEN RAISE EXCEPTION 'creation audit/replay invalid'; END IF;
 IF EXISTS(SELECT 1 FROM create_before b0 LEFT JOIN public.nucleo_development_workstreams w0 ON w0.id=b0.id WHERE to_jsonb(w0) IS DISTINCT FROM b0.state)
 OR EXISTS(SELECT 1 FROM create_events_before b0 LEFT JOIN public.nucleo_development_events e0 ON e0.id=b0.id WHERE to_jsonb(e0) IS DISTINCT FROM b0.state)
 THEN RAISE EXCEPTION 'existing records mutated'; END IF;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_workstream(req,root,'TSTCREATE',p||jsonb_build_object('expected_result','Changed'),dec);
 RAISE EXCEPTION 'divergent replay accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_workstream(gen_random_uuid(),root,'TSTCREATE',p,dec);
 RAISE EXCEPTION 'duplicate code accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_workstream(gen_random_uuid(),root,'TSTCREATE',p||jsonb_build_object('code','TSTCREATE-OLD'),dec);
 RAISE EXCEPTION 'existing front overwritten'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_workstream(gen_random_uuid(),'ca333333-3333-4333-8333-222222222222','OTHCREATE',p,dec);
 RAISE EXCEPTION 'wrong module accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_workstream(gen_random_uuid(),'ca333333-3333-4333-8333-333333333333','TSTCREATE-OLD',p,dec);
 RAISE EXCEPTION 'non-root accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_workstream(gen_random_uuid(),root,'TSTCREATE',p-'expected_result',dec);
 RAISE EXCEPTION 'missing required field accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_workstream(gen_random_uuid(),root,'TSTCREATE',p||jsonb_build_object('result_assessment','atendido'),dec);
 RAISE EXCEPTION 'extra assessment accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_workstream(gen_random_uuid(),root,'TSTCREATE',p,'https://example.com');
 RAISE EXCEPTION 'invalid decision accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_workstream(gen_random_uuid(),root,'TSTCREATE',p||jsonb_build_object('code','TSTCREATE-BLANK','user_need',' '),dec);
 RAISE EXCEPTION 'blank need accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') AND has_function_privilege(rolname,'nucleo_u06f_private.register_m3_workstream(uuid,uuid,text,jsonb,text)','EXECUTE')) THEN RAISE EXCEPTION 'creation writer exposed'; END IF;
 -- Subsequent legitimate result/checkpoint changes do not cause replay to restore history.
 UPDATE public.nucleo_development_workstreams SET title='Later title' WHERE id=w.id;
 SELECT * INTO b FROM nucleo_u06f_private.register_m3_workstream(req,root,'TSTCREATE',p,dec);
 IF b.event_id<>a.event_id OR (SELECT title FROM public.nucleo_development_workstreams WHERE id=w.id)<>'Later title' THEN RAISE EXCEPTION 'creation replay restored old state'; END IF;
END $test$;
-- Existing authenticated UI path remains available, with actual auth_app provenance.
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES ('33333333-3333-4333-8333-333333333333','nucleo_manage') ON CONFLICT DO NOTHING;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_development_workstreams(code,kind,title,parent_id,user_need,expected_result,result_source) VALUES ('TSTCREATE-UI','frente','UI fixture','ca333333-3333-4333-8333-111111111111','Need','Expectation','UI fixture decision');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.nucleo_development_events e JOIN public.nucleo_development_workstreams w ON w.id=e.workstream_id WHERE w.code='TSTCREATE-UI' AND e.event_type='criado' AND e.registration_origin='auth_app' AND e.actor_auth_uid='33333333-3333-4333-8333-333333333333') THEN RAISE EXCEPTION 'UI provenance broken'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS U06-F CREATE: scoped creation, exact replay, duplicate protection, prior state, UI and ACL' AS result;
