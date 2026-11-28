-- NUC-RE V1.0 — extensão do registro M3, sem novas tabelas, grants ou alteração de RLS.
ALTER TABLE public.nucleo_development_workstreams
 ADD COLUMN user_need text NOT NULL DEFAULT '',
 ADD COLUMN expected_result text NOT NULL DEFAULT '',
 ADD COLUMN result_source text NOT NULL DEFAULT '',
 ADD COLUMN achieved_result text NOT NULL DEFAULT '',
 ADD COLUMN result_assessment text NOT NULL DEFAULT 'nao_avaliado',
 ADD COLUMN result_evidence text NOT NULL DEFAULT '';
ALTER TABLE public.nucleo_development_workstreams ADD CONSTRAINT nucleo_re_result_contract CHECK (
 result_assessment IN ('nao_avaliado','nao_atendido','parcialmente_atendido','atendido')
 AND (
  (btrim(user_need)='' AND btrim(expected_result)='' AND btrim(result_source)='' AND btrim(achieved_result)='' AND btrim(result_evidence)='' AND result_assessment='nao_avaliado')
  OR (kind<>'modulo' AND btrim(user_need)<>'' AND btrim(expected_result)<>'' AND btrim(result_source)<>''
      AND (result_assessment='nao_avaliado' OR (btrim(achieved_result)<>'' AND btrim(result_evidence)<>'')))
 )
);
CREATE OR REPLACE FUNCTION public.nucleo_m3_workstream_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE parent_kind text;
BEGIN
 IF TG_OP='UPDATE' THEN
   IF NEW.id IS DISTINCT FROM OLD.id OR NEW.code IS DISTINCT FROM OLD.code
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by_auth_uid IS DISTINCT FROM OLD.created_by_auth_uid
     OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
     RAISE EXCEPTION 'M3 identity fields immutable';
   END IF;

   -- Uma expectativa já definida não muda silenciosamente nem herda o aceite anterior.
   IF btrim(OLD.expected_result)<>'' AND
      ROW(NEW.user_need,NEW.expected_result,NEW.result_source) IS DISTINCT FROM ROW(OLD.user_need,OLD.expected_result,OLD.result_source) THEN
     IF btrim(NEW.expected_result)='' OR NEW.result_source IS NOT DISTINCT FROM OLD.result_source
       OR NEW.result_assessment<>'nao_avaliado' OR btrim(NEW.achieved_result)<>'' OR btrim(NEW.result_evidence)<>'' THEN
       RAISE EXCEPTION 'RE: alteração de expectativa exige nova decisão e reinício do confronto';
     END IF;
   END IF;
   -- Ignorar os campos de auditoria preenchidos exclusivamente pelo servidor.
   -- Se o registro efetivo é idêntico, cancelar a atualização ANTES de gerar
   -- updated_at e ANTES do trigger AFTER de histórico.
   IF ROW(NEW.title,NEW.description,NEW.status,NEW.priority,NEW.specialist,
          NEW.next_action,NEW.acceptance_criteria,NEW.blocker,
          NEW.evidence_state,NEW.evidence_note,
          NEW.user_need,NEW.expected_result,NEW.result_source,NEW.achieved_result,NEW.result_assessment,NEW.result_evidence)
     IS NOT DISTINCT FROM
      ROW(OLD.title,OLD.description,OLD.status,OLD.priority,OLD.specialist,
          OLD.next_action,OLD.acceptance_criteria,OLD.blocker,
          OLD.evidence_state,OLD.evidence_note,
          OLD.user_need,OLD.expected_result,OLD.result_source,OLD.achieved_result,OLD.result_assessment,OLD.result_evidence) THEN
     RETURN NULL;
   END IF;
 END IF;
 IF NEW.parent_id IS NOT NULL THEN
   SELECT kind INTO parent_kind FROM public.nucleo_development_workstreams WHERE id=NEW.parent_id;
   IF parent_kind IS NULL
     OR (NEW.kind='frente' AND parent_kind<>'modulo')
     OR (NEW.kind='subfrente' AND parent_kind<>'frente') THEN
     RAISE EXCEPTION 'M3 invalid parent hierarchy';
   END IF;
 END IF;
 NEW.updated_at=now();
 NEW.updated_by_auth_uid=auth.uid();
 IF TG_OP='INSERT' THEN NEW.created_by_auth_uid=auth.uid(); END IF;
 RETURN NEW;
END $function$;
-- Preserva a trilha histórica existente; apenas a criação exata do piloto pode usar origem administrativa.
ALTER TABLE public.nucleo_development_events DROP CONSTRAINT nucleo_m3_registration_origin_check;
ALTER TABLE public.nucleo_development_events ADD CONSTRAINT nucleo_m3_registration_origin_check CHECK (
 (registration_origin='legado_nao_classificado' AND registration_reference IS NULL AND registration_request_id IS NULL)
 OR (registration_origin='auth_app' AND actor_auth_uid IS NOT NULL AND registration_reference IS NULL AND registration_request_id IS NULL)
 OR (registration_origin='administrativo_lovable' AND actor_auth_uid IS NULL AND registration_reference IS NOT NULL AND registration_request_id IS NOT NULL AND
 ((event_type='alterado' AND before_state IS NOT NULL)
 OR (event_type='criado' AND before_state IS NULL AND workstream_id='43bc9a9b-2ee9-4a9c-972e-49e29fd2711a'::uuid AND registration_request_id='6eaa0e4c-1c69-4c69-86ef-31c5ab2e61f1'::uuid AND registration_reference='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7242890707')))
);
CREATE OR REPLACE FUNCTION nucleo_u06f_private.m3_event_origin_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE ctx jsonb;
BEGIN
 IF NEW.registration_origin='administrativo_lovable' THEN
  IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL OR pg_trigger_depth()<2 THEN
   RAISE EXCEPTION 'U06-F M3 origem indevida' USING ERRCODE='42501'; END IF;
  ctx:=nullif(current_setting('nucleo.u06f_m3_context',true),'')::jsonb;
  -- Exceção única de criação administrativa: frente piloto RE aprovada, sem escritor genérico.
  IF NEW.event_type='criado' THEN
    IF ctx IS NULL OR ctx->>'request'<>'6eaa0e4c-1c69-4c69-86ef-31c5ab2e61f1' OR ctx->>'workstream'<>'43bc9a9b-2ee9-4a9c-972e-49e29fd2711a'
      OR ctx->>'decision'<>'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7242890707'
      OR NEW.registration_request_id IS DISTINCT FROM '6eaa0e4c-1c69-4c69-86ef-31c5ab2e61f1'::uuid OR NEW.workstream_id IS DISTINCT FROM '43bc9a9b-2ee9-4a9c-972e-49e29fd2711a'::uuid
      OR NEW.registration_reference IS DISTINCT FROM 'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7242890707' OR NEW.before_state IS NOT NULL
      OR NEW.actor_auth_uid IS NOT NULL OR NEW.after_state->>'code' IS DISTINCT FROM 'NUC-RE'
      OR NEW.after_state->>'kind' IS DISTINCT FROM 'frente'
      OR NEW.after_state->>'result_source' IS DISTINCT FROM 'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7242890707'
      OR NEW.after_state->>'result_assessment' IS DISTINCT FROM 'nao_avaliado'
      OR NEW.after_state->>'created_by_auth_uid' IS NOT NULL OR NEW.after_state->>'updated_by_auth_uid' IS NOT NULL
      OR NOT EXISTS(SELECT 1 FROM public.nucleo_development_workstreams w WHERE w.code='NUC' AND w.kind='modulo' AND w.id::text=NEW.after_state->>'parent_id')
    THEN RAISE EXCEPTION 'RE: criação administrativa fora do piloto' USING ERRCODE='42501'; END IF;
    RETURN NEW;
  END IF;
  IF ctx IS NULL OR NEW.registration_request_id::text IS DISTINCT FROM ctx->>'request'
    OR NEW.workstream_id::text IS DISTINCT FROM ctx->>'workstream'
    OR NEW.registration_reference IS DISTINCT FROM ctx->>'decision'
    OR NEW.actor_auth_uid IS NOT NULL OR NEW.event_type<>'alterado'
    OR NEW.before_state IS NULL
    OR (NEW.before_state-ARRAY['next_action','updated_at','updated_by_auth_uid']) IS DISTINCT FROM
       (NEW.after_state-ARRAY['next_action','updated_at','updated_by_auth_uid'])
    OR NEW.before_state->>'next_action' IS NOT DISTINCT FROM NEW.after_state->>'next_action'
    OR NEW.after_state->>'updated_by_auth_uid' IS NOT NULL
  THEN RAISE EXCEPTION 'U06-F M3 delta ou contexto invalido' USING ERRCODE='42501'; END IF;
 ELSE
  IF NEW.registration_origin NOT IN ('legado_nao_classificado','auth_app') OR NEW.registration_reference IS NOT NULL OR NEW.registration_request_id IS NOT NULL
  THEN RAISE EXCEPTION 'U06-F M3 origem invalida' USING ERRCODE='42501'; END IF;
  NEW.registration_origin:=CASE WHEN auth.uid() IS NOT NULL AND NEW.actor_auth_uid=auth.uid() AND pg_trigger_depth()>=2 THEN 'auth_app' ELSE 'legado_nao_classificado' END;
 END IF;
 RETURN NEW;
END;$function$;
REVOKE ALL ON FUNCTION nucleo_u06f_private.m3_event_origin_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION nucleo_u06f_private.register_nuc_re_pilot()
RETURNS TABLE(workstream_id uuid,event_id uuid,result text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w public.nucleo_development_workstreams%ROWTYPE;
 e public.nucleo_development_events%ROWTYPE;
 root_id uuid;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL OR nullif(current_setting('nucleo.u06f_m3_context',true),'') IS NOT NULL THEN
  RAISE EXCEPTION 'RE: canal administrativo exigido' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('nucleo-re-pilot',0));
 SELECT id INTO STRICT root_id FROM public.nucleo_development_workstreams WHERE code='NUC' AND kind='modulo' AND parent_id IS NULL;
 SELECT * INTO e FROM public.nucleo_development_events d WHERE d.registration_request_id='6eaa0e4c-1c69-4c69-86ef-31c5ab2e61f1'::uuid;
 IF FOUND THEN
  IF e.workstream_id<>'43bc9a9b-2ee9-4a9c-972e-49e29fd2711a'::uuid OR e.registration_reference<>'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7242890707' OR e.event_type<>'criado' OR e.registration_origin<>'administrativo_lovable'
    OR NOT EXISTS(SELECT 1 FROM public.nucleo_development_workstreams d WHERE d.id=e.workstream_id AND d.code='NUC-RE' AND d.parent_id=root_id)
  THEN RAISE EXCEPTION 'RE: replay divergente'; END IF;
  RETURN QUERY SELECT e.workstream_id,e.id,'confirmado_existente'::text; RETURN;
 END IF;
 IF EXISTS(SELECT 1 FROM public.nucleo_development_workstreams WHERE code='NUC-RE' OR id='43bc9a9b-2ee9-4a9c-972e-49e29fd2711a'::uuid) THEN
  RAISE EXCEPTION 'RE: identidade já existente sem evento esperado'; END IF;
 PERFORM set_config('nucleo.u06f_m3_context',jsonb_build_object('request','6eaa0e4c-1c69-4c69-86ef-31c5ab2e61f1','workstream','43bc9a9b-2ee9-4a9c-972e-49e29fd2711a','decision','https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7242890707')::text,true);
 INSERT INTO public.nucleo_development_workstreams(id,code,parent_id,kind,title,description,status,priority,specialist,next_action,acceptance_criteria,user_need,expected_result,result_source)
 VALUES('43bc9a9b-2ee9-4a9c-972e-49e29fd2711a'::uuid,'NUC-RE',root_id,'frente','Resultado esperado — concretização da intenção humana',
 'RE01 estrutura canônica; RE02 Visão do gestor e Núcleo; RE03 método transversal; RE04 ASS1/MAP1/CHK1/MET1; RE05 contraprova real. Mapa V1.0 FROZEN; decisão do proprietário de 28/11/2026. Não altera M0–M5, F6/F7 ou Entrega B.',
 'em_andamento','alta','Núcleo 2.0 — Governança e Desenvolvimento',
 'Ação vigente: concluir a implantação RE01–RE04 e comprovar RE05 na frente NUC-RE em ambas as visões, com recuperação pelos comandos e avaliação humana.',
 'Registro único M3 visível nas duas experiências; intenção e critérios preservados; histórico auditável; comandos recuperam o resultado; avaliação com evidência e aceite humano distintos do status técnico.',
 'Evitar que as frentes percam a finalidade humana, desviem do escopo ou terminem tecnicamente sem atender às necessidades do usuário.',
 'O gestor e os especialistas conseguem recuperar, visualizar, acompanhar e confrontar a expectativa original de cada frente com aquilo que efetivamente foi entregue, com fonte e evidência, no Núcleo, na Visão do gestor e nos comandos de continuidade.',
 'https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7242890707') RETURNING * INTO w;
 PERFORM set_config('nucleo.u06f_m3_context','',true);
 SELECT * INTO e FROM public.nucleo_development_events d WHERE d.registration_request_id='6eaa0e4c-1c69-4c69-86ef-31c5ab2e61f1'::uuid;
 IF NOT FOUND OR e.after_state IS DISTINCT FROM to_jsonb(w) OR e.event_type<>'criado' OR e.before_state IS NOT NULL THEN RAISE EXCEPTION 'RE: readback divergente'; END IF;
 RETURN QUERY SELECT w.id,e.id,'confirmado_por_readback'::text;
END;$$;
REVOKE ALL ON FUNCTION nucleo_u06f_private.register_nuc_re_pilot() FROM PUBLIC,anon,authenticated,service_role;
