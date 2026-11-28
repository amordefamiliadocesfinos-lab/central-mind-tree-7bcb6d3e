\set ON_ERROR_STOP on
BEGIN;
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title)
VALUES ('bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb','NUC','modulo','Núcleo CI') ON CONFLICT (code) DO NOTHING;
DO $re$
DECLARE a record;b record;w public.nucleo_development_workstreams%ROWTYPE;e public.nucleo_development_events%ROWTYPE;
BEGIN
 SELECT * INTO a FROM nucleo_u06f_private.register_nuc_re_pilot();
 SELECT * INTO b FROM nucleo_u06f_private.register_nuc_re_pilot();
 SELECT * INTO w FROM public.nucleo_development_workstreams WHERE code='NUC-RE';
 SELECT * INTO e FROM public.nucleo_development_events WHERE id=a.event_id;
 IF a.result<>'confirmado_por_readback' OR b.result<>'confirmado_existente' OR a.event_id IS DISTINCT FROM b.event_id
 OR w.id IS DISTINCT FROM a.workstream_id OR w.parent_id IS DISTINCT FROM (SELECT id FROM public.nucleo_development_workstreams WHERE code='NUC' AND kind='modulo' AND parent_id IS NULL)
 OR w.expected_result='' OR w.user_need='' OR w.result_assessment<>'nao_avaliado' OR w.status<>'em_andamento'
 OR e.registration_origin<>'administrativo_lovable' OR e.actor_auth_uid IS NOT NULL
 OR e.before_state IS NOT NULL OR e.after_state IS DISTINCT FROM to_jsonb(w)
 OR (SELECT count(*) FROM public.nucleo_development_events WHERE workstream_id=w.id)<>1
 THEN RAISE EXCEPTION 'RE piloto/proveniência/replay inválido'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') AND has_function_privilege(rolname,'nucleo_u06f_private.register_nuc_re_pilot()','EXECUTE')) THEN RAISE EXCEPTION 'RE escritor exposto'; END IF;
END $re$;
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES ('33333333-3333-4333-8333-333333333333','nucleo_manage') ON CONFLICT DO NOTHING;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $human$
DECLARE n int;old_result text;old_source text;
BEGIN
 SELECT expected_result,result_source INTO old_result,old_source FROM public.nucleo_development_workstreams WHERE code='NUC-RE';
 BEGIN
  UPDATE public.nucleo_development_workstreams SET result_assessment='atendido' WHERE code='NUC-RE';
  RAISE EXCEPTION 'RE aceite sem prova aceito';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE public.nucleo_development_workstreams SET achieved_result='Resultado sintético',result_evidence='Evidência sintética',result_assessment='parcialmente_atendido' WHERE code='NUC-RE';
 IF NOT EXISTS(SELECT 1 FROM public.nucleo_development_events WHERE workstream_id='43bc9a9b-2ee9-4a9c-972e-49e29fd2711a' AND registration_origin='auth_app' AND actor_auth_uid=auth.uid() AND before_state->>'result_assessment'='nao_avaliado' AND after_state->>'result_assessment'='parcialmente_atendido' AND after_state->>'status'='em_andamento') THEN RAISE EXCEPTION 'RE histórico humano ou estado técnico inválido'; END IF;
 BEGIN
  UPDATE public.nucleo_development_workstreams SET expected_result='Mudança sem decisão' WHERE code='NUC-RE';
  RAISE EXCEPTION 'RE teste negativo não bloqueado';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE 'RE: alteração de expectativa%' THEN RAISE; END IF;
 END;
 UPDATE public.nucleo_development_workstreams SET expected_result='Revisão sintética autorizada',result_source='nova decisão sintética',achieved_result='',result_evidence='',result_assessment='nao_avaliado' WHERE code='NUC-RE';
 IF NOT EXISTS(SELECT 1 FROM public.nucleo_development_events WHERE workstream_id='43bc9a9b-2ee9-4a9c-972e-49e29fd2711a' AND before_state->>'expected_result'=old_result AND before_state->>'result_source'=old_source AND after_state->>'expected_result'='Revisão sintética autorizada' AND after_state->>'result_assessment'='nao_avaliado') THEN RAISE EXCEPTION 'RE versão anterior perdida'; END IF;
 SELECT count(*) INTO n FROM public.nucleo_development_events WHERE workstream_id='43bc9a9b-2ee9-4a9c-972e-49e29fd2711a';
 UPDATE public.nucleo_development_workstreams SET expected_result=expected_result WHERE code='NUC-RE';
 IF (SELECT count(*) FROM public.nucleo_development_events WHERE workstream_id='43bc9a9b-2ee9-4a9c-972e-49e29fd2711a')<>n THEN RAISE EXCEPTION 'RE no-op gerou evento'; END IF;
END $human$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $replay$
DECLARE a record;
BEGIN
 SELECT * INTO a FROM nucleo_u06f_private.register_nuc_re_pilot();
 IF a.result<>'confirmado_existente' OR (SELECT expected_result FROM public.nucleo_development_workstreams WHERE code='NUC-RE')<>'Revisão sintética autorizada' THEN RAISE EXCEPTION 'RE replay sobrescreveu revisão'; END IF;
END $replay$;
ROLLBACK;
SELECT 'PASS RE01: piloto único, história humana, revisão, prova, no-op e privilégios' AS result;
