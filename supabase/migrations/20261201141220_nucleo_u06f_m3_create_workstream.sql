-- U06-F A07.3-CREATE V1 — writer privado; sem grants, novas identidades ou novos módulos.
CREATE FUNCTION nucleo_u06f_private.m3_create_fields(j jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('code',j->'code','title',j->'title','description',j->'description',
 'specialist',j->'specialist','next_action',j->'next_action','acceptance_criteria',j->'acceptance_criteria',
 'user_need',j->'user_need','expected_result',j->'expected_result','priority',j->'priority');
$$;
CREATE FUNCTION nucleo_u06f_private.m3_create_snapshot_ok(j jsonb,p jsonb,parent text,decision text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(
  nucleo_u06f_private.m3_create_fields(j)=p
  AND j->>'parent_id'=parent AND j->>'kind'='frente'
  AND j->>'status'='planejado' AND j->>'result_assessment'='nao_avaliado'
  AND j->>'evidence_state'='sem_evidencia'
  AND j->>'result_source'=decision AND j->>'achieved_result'='' AND j->>'result_evidence'=''
  AND j->>'blocker'='' AND j->>'evidence_note'=''
  AND j->>'created_by_auth_uid' IS NULL AND j->>'updated_by_auth_uid' IS NULL
  AND EXISTS(SELECT 1 FROM public.nucleo_development_workstreams root WHERE root.id::text=parent AND root.kind='modulo' AND root.parent_id IS NULL AND starts_with(p->>'code',root.code||'-')),false);
$$;
REVOKE ALL ON FUNCTION nucleo_u06f_private.m3_create_fields(jsonb),nucleo_u06f_private.m3_create_snapshot_ok(jsonb,jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.nucleo_development_events DROP CONSTRAINT nucleo_m3_registration_origin_check;
ALTER TABLE public.nucleo_development_events ADD CONSTRAINT nucleo_m3_registration_origin_check CHECK (
 (registration_origin='legado_nao_classificado' AND registration_reference IS NULL AND registration_request_id IS NULL)
 OR (registration_origin='auth_app' AND actor_auth_uid IS NOT NULL AND registration_reference IS NULL AND registration_request_id IS NULL)
 OR (registration_origin='administrativo_lovable' AND actor_auth_uid IS NULL AND registration_reference IS NOT NULL AND registration_request_id IS NOT NULL AND
 ((event_type='alterado' AND before_state IS NOT NULL)
 OR (event_type='criado' AND before_state IS NULL AND coalesce(
  after_state->>'id'=workstream_id::text AND after_state->>'kind'='frente'
  AND after_state->>'status'='planejado' AND after_state->>'result_assessment'='nao_avaliado'
  AND after_state->>'evidence_state'='sem_evidencia'
  AND after_state->>'result_source'=registration_reference
  AND registration_reference ~ '^https://github[.]com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/[1-9][0-9]*#issuecomment-[1-9][0-9]*'43bc9a9b-2ee9-4a9c-972e-49e29fd2711a'::uuid AND registration_request_id='6eaa0e4c-1c69-4c69-86ef-31c5ab2e61f1'::uuid AND registration_reference='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7242890707')))
);

  AND after_state->>'created_by_auth_uid' IS NULL AND after_state->>'updated_by_auth_uid' IS NULL
  AND after_state->>'achieved_result'='' AND after_state->>'result_evidence'='',false))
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
  -- Novo canal de criação de frente, preservando exceção RE e os demais escritores.
  IF ctx->>'operation'='create_front_v1' THEN
    IF NEW.event_type IS DISTINCT FROM 'criado' OR NEW.before_state IS NOT NULL
      OR NEW.registration_request_id::text IS DISTINCT FROM ctx->>'request'
      OR NEW.workstream_id::text IS DISTINCT FROM ctx->>'workstream'
      OR NEW.registration_reference IS DISTINCT FROM ctx->>'decision'
      OR NEW.actor_auth_uid IS NOT NULL OR NEW.after_state->>'id' IS DISTINCT FROM NEW.workstream_id::text
      OR NOT nucleo_u06f_private.m3_create_snapshot_ok(NEW.after_state,ctx->'payload',ctx->>'parent',ctx->>'decision')
    THEN RAISE EXCEPTION 'U06-F criação: contexto ou delta inválido' USING ERRCODE='42501'; END IF;
    RETURN NEW;
  END IF;
  -- Exceção histórica de criação administrativa do piloto RE.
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
  -- Canal RE: delta documental estrito, sem aceite ou encerramento administrativo.
  IF ctx->>'operation'='result_v1' THEN
    IF NEW.registration_request_id::text IS DISTINCT FROM ctx->>'request'
      OR NEW.workstream_id::text IS DISTINCT FROM ctx->>'workstream'
      OR NEW.registration_reference IS DISTINCT FROM ctx->>'decision'
      OR NEW.actor_auth_uid IS NOT NULL OR NEW.event_type<>'alterado'
      OR NEW.before_state IS NULL OR NEW.after_state->>'updated_by_auth_uid' IS NOT NULL
      OR (NEW.before_state-ARRAY['user_need','expected_result','result_source','achieved_result','result_evidence','updated_at','updated_by_auth_uid']) IS DISTINCT FROM
         (NEW.after_state-ARRAY['user_need','expected_result','result_source','achieved_result','result_evidence','updated_at','updated_by_auth_uid'])
      OR NOT nucleo_u06f_private.m3_result_delta_ok(NEW.before_state,NEW.after_state)
      OR NEW.after_state->>'code' IS DISTINCT FROM ctx->>'code'
      OR NOT EXISTS (
        SELECT 1 FROM public.nucleo_development_workstreams root
        LEFT JOIN public.nucleo_development_workstreams parent ON parent.parent_id=root.id AND parent.kind='frente'
        WHERE root.code=ctx->>'module' AND root.kind='modulo' AND root.parent_id IS NULL
        AND ((NEW.after_state->>'kind'='frente' AND NEW.after_state->>'parent_id'=root.id::text)
          OR (NEW.after_state->>'kind'='subfrente' AND NEW.after_state->>'parent_id'=parent.id::text))
      )
    THEN RAISE EXCEPTION 'U06-F RE delta ou contexto invalido' USING ERRCODE='42501'; END IF;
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
CREATE FUNCTION nucleo_u06f_private.register_m3_workstream(p_request uuid,p_module uuid,p_module_code text,p_payload jsonb,p_decision text)
RETURNS TABLE(workstream_id uuid,event_id uuid,registration_origin text,result text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE root public.nucleo_development_workstreams%ROWTYPE; w public.nucleo_development_workstreams%ROWTYPE; e public.nucleo_development_events%ROWTYPE; target_code text;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL OR nullif(current_setting('nucleo.u06f_m3_context',true),'') IS NOT NULL THEN
  RAISE EXCEPTION 'U06-F criação: canal administrativo exigido' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_module IS NULL OR p_module_code IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload)<>'object'
  OR p_payload IS DISTINCT FROM nucleo_u06f_private.m3_create_fields(p_payload)
  OR p_decision IS NULL OR p_decision !~ '^https://github[.]com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/[1-9][0-9]*#issuecomment-[1-9][0-9]*$'
 THEN RAISE EXCEPTION 'U06-F criação: payload ou referência inválidos' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_payload) x WHERE jsonb_typeof(x.value)<>'string' OR btrim(x.value#>>'{}')='' OR char_length(x.value#>>'{}')>12000)
  OR char_length(p_payload->>'title') NOT BETWEEN 3 AND 180
  OR char_length(p_payload->>'code')>120
  OR (p_payload->>'code') !~ '^[A-Z][A-Z0-9]{0,11}(-[A-Z0-9]{1,12})*$'
  OR p_payload->>'priority' NOT IN ('baixa','normal','alta','critica')
 THEN RAISE EXCEPTION 'U06-F criação: campos inválidos' USING ERRCODE='22023'; END IF;
 target_code:=p_payload->>'code';
 PERFORM pg_advisory_xact_lock(hashtextextended('m3-request:'||p_request::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('m3-create-code:'||target_code,0));
 SELECT * INTO root FROM public.nucleo_development_workstreams d WHERE d.id=p_module AND d.code=p_module_code AND d.kind='modulo' AND d.parent_id IS NULL FOR KEY SHARE;
 IF NOT FOUND OR NOT starts_with(target_code,p_module_code||'-') THEN RAISE EXCEPTION 'U06-F criação: módulo ou código divergente' USING ERRCODE='42501'; END IF;
 SELECT * INTO e FROM public.nucleo_development_events d WHERE d.registration_request_id=p_request;
 IF FOUND THEN
  IF e.event_type<>'criado' OR e.registration_origin<>'administrativo_lovable' OR e.registration_reference IS DISTINCT FROM p_decision OR e.before_state IS NOT NULL
   OR e.actor_auth_uid IS NOT NULL OR NOT nucleo_u06f_private.m3_create_snapshot_ok(e.after_state,p_payload,p_module::text,p_decision)
   OR NOT EXISTS(SELECT 1 FROM public.nucleo_development_workstreams d WHERE d.id=e.workstream_id AND d.code=target_code AND d.parent_id=p_module AND d.kind='frente')
  THEN RAISE EXCEPTION 'U06-F criação: request divergente' USING ERRCODE='23505'; END IF;
  RETURN QUERY SELECT e.workstream_id,e.id,e.registration_origin,'confirmado_existente'::text; RETURN;
 END IF;
 IF EXISTS(SELECT 1 FROM public.nucleo_development_workstreams d WHERE d.code=target_code) THEN RAISE EXCEPTION 'U06-F criação: código existente, reconciliar' USING ERRCODE='23505'; END IF;
 w.id:=gen_random_uuid();
 PERFORM set_config('nucleo.u06f_m3_context',jsonb_build_object('operation','create_front_v1','request',p_request,'workstream',w.id,'decision',p_decision,'parent',p_module::text,'payload',p_payload)::text,true);
 INSERT INTO public.nucleo_development_workstreams(id,code,parent_id,kind,title,description,priority,specialist,next_action,acceptance_criteria,user_need,expected_result,result_source)
 VALUES(w.id,target_code,p_module,'frente',p_payload->>'title',p_payload->>'description',p_payload->>'priority',p_payload->>'specialist',p_payload->>'next_action',p_payload->>'acceptance_criteria',p_payload->>'user_need',p_payload->>'expected_result',p_decision) RETURNING * INTO w;
 PERFORM set_config('nucleo.u06f_m3_context','',true);
 SELECT * INTO e FROM public.nucleo_development_events d WHERE d.registration_request_id=p_request;
 IF NOT FOUND OR e.workstream_id IS DISTINCT FROM w.id OR e.after_state IS DISTINCT FROM to_jsonb(w) OR e.event_type<>'criado' OR e.before_state IS NOT NULL OR e.registration_reference IS DISTINCT FROM p_decision OR e.registration_origin<>'administrativo_lovable' OR e.actor_auth_uid IS NOT NULL THEN RAISE EXCEPTION 'U06-F criação: readback divergente'; END IF;
 RETURN QUERY SELECT w.id,e.id,e.registration_origin,'confirmado_por_readback'::text;
END;$$;
REVOKE ALL ON FUNCTION nucleo_u06f_private.register_m3_workstream(uuid,uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
