\set ON_ERROR_STOP on
BEGIN;
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title)
VALUES ('ca111111-1111-4111-8111-111111111111','TSTRE','modulo','Root RE CI'),('ca111111-1111-4111-8111-222222222222','OTHERRE','modulo','Other root CI');
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title,parent_id,status)
VALUES ('ca111111-1111-4111-8111-333333333333','TSTRE-1','frente','Test result','ca111111-1111-4111-8111-111111111111','em_validacao');
DO $test$
DECLARE w public.nucleo_development_workstreams%ROWTYPE; e public.nucleo_development_events%ROWTYPE; a record;b record;
 target constant uuid:='ca111111-1111-4111-8111-333333333333'; req constant uuid:='ca111111-1111-4111-8111-444444444444';
 dec constant text:='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7294679661';
 bef jsonb; aft jsonb; initial_ts timestamptz; current_ts timestamptz; first_event uuid;
BEGIN
 SELECT * INTO w FROM public.nucleo_development_workstreams WHERE id=target;
 initial_ts:=w.updated_at; bef:=nucleo_u06f_private.m3_result_fields(to_jsonb(w));
 aft:=jsonb_build_object('user_need','Necessidade sintética','expected_result','Expectativa sintética','result_source',dec,'achieved_result','Prova sintética','result_evidence','Evidência inicial');
 SELECT * INTO a FROM nucleo_u06f_private.register_m3_result(req,target,'TSTRE','TSTRE-1',initial_ts,bef,aft,dec);
 first_event:=a.event_id;
 SELECT * INTO b FROM nucleo_u06f_private.register_m3_result(req,target,'TSTRE','TSTRE-1',initial_ts,bef,aft,dec);
 SELECT * INTO w FROM public.nucleo_development_workstreams WHERE id=target;
 SELECT * INTO e FROM public.nucleo_development_events WHERE id=a.event_id;
 IF a.result<>'confirmado_por_readback' OR b.result<>'confirmado_existente' OR b.event_id<>a.event_id
 OR e.actor_auth_uid IS NOT NULL OR e.registration_origin<>'administrativo_lovable' OR e.after_state IS DISTINCT FROM to_jsonb(w)
 OR w.result_assessment<>'nao_avaliado' OR w.status<>'em_validacao'
 OR (e.before_state-ARRAY['user_need','expected_result','result_source','achieved_result','result_evidence','updated_at','updated_by_auth_uid']) IS DISTINCT FROM (e.after_state-ARRAY['user_need','expected_result','result_source','achieved_result','result_evidence','updated_at','updated_by_auth_uid'])
 THEN RAISE EXCEPTION 'RE writer audit/replay invalid'; END IF;
 current_ts:=w.updated_at;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_result(gen_random_uuid(),target,'OTHERRE','TSTRE-1',current_ts,aft,aft||jsonb_build_object('result_evidence','Evidência nova'),dec);
 RAISE EXCEPTION 'wrong module accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_result(gen_random_uuid(),target,'TSTRE','TSTRE-1',initial_ts,bef,aft,dec);
 RAISE EXCEPTION 'stale CAS accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_result(req,target,'TSTRE','TSTRE-1',initial_ts,bef,aft||jsonb_build_object('achieved_result','Divergente'),dec);
 RAISE EXCEPTION 'divergent replay accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_result(gen_random_uuid(),target,'TSTRE','TSTRE-1',current_ts,aft,aft||jsonb_build_object('expected_result','Nova expectativa'),dec);
 RAISE EXCEPTION 'expectation rewrite accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_result(gen_random_uuid(),target,'TSTRE','TSTRE-1',current_ts,aft,aft||jsonb_build_object('result_assessment','atendido'),dec);
 RAISE EXCEPTION 'assessment accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_result(gen_random_uuid(),target,'TSTRE','TSTRE-1',current_ts,aft,aft||jsonb_build_object('result_evidence','Apagou anterior'),dec);
 RAISE EXCEPTION 'evidence replacement accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_result(gen_random_uuid(),target,'TSTRE','TSTRE-1',current_ts,aft,aft,dec);
 RAISE EXCEPTION 'no-op accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO a FROM nucleo_u06f_private.register_m3_result(gen_random_uuid(),target,'TSTRE','TSTRE-1',current_ts,aft,aft||jsonb_build_object('achieved_result','Prova nova','result_evidence',E'Evidência inicial\n\nEvidência adicional'),dec);
 SELECT * INTO b FROM nucleo_u06f_private.register_m3_result(req,target,'TSTRE','TSTRE-1',initial_ts,bef,aft,dec);
 IF b.event_id<>first_event OR (SELECT achieved_result FROM public.nucleo_development_workstreams WHERE id=target)<>'Prova nova' THEN RAISE EXCEPTION 'old replay restored state'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') AND has_function_privilege(rolname,'nucleo_u06f_private.register_m3_result(uuid,uuid,text,text,timestamptz,jsonb,jsonb,text)','EXECUTE')) THEN RAISE EXCEPTION 'RE writer exposed'; END IF;
END $test$;
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES ('33333333-3333-4333-8333-333333333333','nucleo_manage') ON CONFLICT DO NOTHING;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
UPDATE public.nucleo_development_workstreams SET result_assessment='atendido' WHERE code='TSTRE-1';
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $reserved$
DECLARE w public.nucleo_development_workstreams%ROWTYPE; j jsonb; dec constant text:='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7294679661';
BEGIN
 SELECT * INTO w FROM public.nucleo_development_workstreams WHERE code='TSTRE-1';
 j:=nucleo_u06f_private.m3_result_fields(to_jsonb(w));
 IF w.result_assessment<>'atendido' OR NOT EXISTS(SELECT 1 FROM public.nucleo_development_events WHERE workstream_id=w.id AND registration_origin='auth_app' AND actor_auth_uid IS NOT NULL AND after_state->>'result_assessment'='atendido') THEN RAISE EXCEPTION 'human path broken'; END IF;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_m3_result(gen_random_uuid(),w.id,'TSTRE','TSTRE-1',w.updated_at,j,j||jsonb_build_object('result_evidence',w.result_evidence||E'\n\nNova'),dec);
 RAISE EXCEPTION 'assessed row accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $reserved$;
ROLLBACK;
SELECT 'PASS U06-F RE: scoped writes, CAS, replay, history, reserved assessment, ACL' AS result;
