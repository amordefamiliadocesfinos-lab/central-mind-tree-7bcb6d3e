-- U06-F RE V1.0: extensão privada, sem grants novos e sem autoridade de aceite.
CREATE FUNCTION nucleo_u06f_private.m3_result_fields(j jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('user_need',j->'user_need','expected_result',j->'expected_result','result_source',j->'result_source','achieved_result',j->'achieved_result','result_evidence',j->'result_evidence');
$$;
CREATE FUNCTION nucleo_u06f_private.m3_result_delta_ok(b jsonb,a jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(
 b->>'kind' IN ('frente','subfrente')
 AND b->>'status' NOT IN ('concluido','cancelado')
 AND b->>'result_assessment'='nao_avaliado'
 AND a->>'result_assessment'='nao_avaliado'
 AND btrim(a->>'user_need')<>'' AND btrim(a->>'expected_result')<>'' AND btrim(a->>'result_source')<>''
 AND ((btrim(b->>'user_need')='' AND btrim(b->>'expected_result')='' AND btrim(b->>'result_source')='')
   OR ROW(b->>'user_need',b->>'expected_result',b->>'result_source') IS NOT DISTINCT FROM ROW(a->>'user_need',a->>'expected_result',a->>'result_source'))
 AND ((btrim(a->>'achieved_result')='' AND btrim(a->>'result_evidence')='') OR (btrim(a->>'achieved_result')<>'' AND btrim(a->>'result_evidence')<>''))
 AND (btrim(b->>'achieved_result')='' OR btrim(a->>'achieved_result')<>'')
 AND (btrim(b->>'result_evidence')='' OR a->>'result_evidence'=b->>'result_evidence' OR starts_with(a->>'result_evidence',(b->>'result_evidence')||E'\n\n'))
 AND (a->>'achieved_result' IS NOT DISTINCT FROM b->>'achieved_result' OR a->>'result_evidence' IS DISTINCT FROM b->>'result_evidence')
 AND nucleo_u06f_private.m3_result_fields(b) IS DISTINCT FROM nucleo_u06f_private.m3_result_fields(a),false);
$$;
REVOKE ALL ON FUNCTION nucleo_u06f_private.m3_result_fields(jsonb),nucleo_u06f_private.m3_result_delta_ok(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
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
CREATE FUNCTION nucleo_u06f_private.register_m3_result(p_request uuid,p_workstream uuid,p_module text,p_code text,p_expected_updated_at timestamptz,p_before jsonb,p_after jsonb,p_decision text)
RETURNS TABLE(event_id uuid,workstream_id uuid,updated_at timestamptz,registration_origin text,result text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w public.nucleo_development_workstreams%ROWTYPE; e public.nucleo_development_events%ROWTYPE; j jsonb;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL OR nullif(current_setting('nucleo.u06f_m3_context',true),'') IS NOT NULL THEN RAISE EXCEPTION 'U06-F RE canal indevido' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_workstream IS NULL OR p_expected_updated_at IS NULL OR p_module IS NULL OR p_code IS NULL
 OR p_decision IS NULL OR p_decision !~ '^https://github[.]com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/[1-9][0-9]*#issuecomment-[1-9][0-9]*$'
 OR p_before IS NULL OR p_after IS NULL OR jsonb_typeof(p_before)<>'object' OR jsonb_typeof(p_after)<>'object'
 OR p_before IS DISTINCT FROM nucleo_u06f_private.m3_result_fields(p_before)
 OR p_after IS DISTINCT FROM nucleo_u06f_private.m3_result_fields(p_after)
 OR EXISTS(SELECT 1 FROM jsonb_each(p_before) x WHERE jsonb_typeof(x.value)<>'string')
 OR EXISTS(SELECT 1 FROM jsonb_each(p_after) x WHERE jsonb_typeof(x.value)<>'string' OR char_length(x.value#>>'{}')>12000)
 OR (btrim(p_before->>'result_source')='' AND p_after->>'result_source' !~ '^https://github[.]com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/(issues/[1-9][0-9]*#issuecomment-[1-9][0-9]*|blob/[^[:space:]]+) RAISE EXCEPTION 'U06-F RE payload invalido' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('m3-request:'||p_request::text,0));
 SELECT * INTO w FROM public.nucleo_development_workstreams d WHERE d.id=p_workstream FOR UPDATE;
 IF NOT FOUND OR w.code<>p_code OR NOT EXISTS(
 SELECT 1 FROM public.nucleo_development_workstreams root LEFT JOIN public.nucleo_development_workstreams parent ON parent.parent_id=root.id AND parent.kind='frente'
 WHERE root.code=p_module AND root.kind='modulo' AND root.parent_id IS NULL
 AND ((w.kind='frente' AND w.parent_id=root.id) OR (w.kind='subfrente' AND w.parent_id=parent.id)))
 THEN RAISE EXCEPTION 'U06-F RE alvo fora do modulo' USING ERRCODE='42501'; END IF;
 SELECT * INTO e FROM public.nucleo_development_events d WHERE d.registration_request_id=p_request;
 IF FOUND THEN
  IF e.workstream_id IS DISTINCT FROM p_workstream OR e.registration_reference IS DISTINCT FROM p_decision OR e.registration_origin<>'administrativo_lovable'
   OR (e.before_state->>'updated_at')::timestamptz IS DISTINCT FROM p_expected_updated_at
   OR nucleo_u06f_private.m3_result_fields(e.before_state) IS DISTINCT FROM p_before
   OR nucleo_u06f_private.m3_result_fields(e.after_state) IS DISTINCT FROM p_after
   OR NOT nucleo_u06f_private.m3_result_delta_ok(e.before_state,e.after_state)
  THEN RAISE EXCEPTION 'U06-F RE request divergente' USING ERRCODE='23505'; END IF;
  RETURN QUERY SELECT e.id,e.workstream_id,(e.after_state->>'updated_at')::timestamptz,e.registration_origin,'confirmado_existente'::text; RETURN;
 END IF;
 j:=to_jsonb(w);
 IF w.updated_at IS DISTINCT FROM p_expected_updated_at OR nucleo_u06f_private.m3_result_fields(j) IS DISTINCT FROM p_before THEN RAISE EXCEPTION 'U06-F RE estado anterior divergente' USING ERRCODE='40001'; END IF;
 IF NOT nucleo_u06f_private.m3_result_delta_ok(j,j||p_after) THEN RAISE EXCEPTION 'U06-F RE mudança não autorizada ou sem delta' USING ERRCODE='42501'; END IF;
 PERFORM set_config('nucleo.u06f_m3_context',jsonb_build_object('operation','result_v1','request',p_request,'workstream',p_workstream,'decision',p_decision,'module',p_module,'code',p_code)::text,true);
 UPDATE public.nucleo_development_workstreams d SET user_need=p_after->>'user_need',expected_result=p_after->>'expected_result',result_source=p_after->>'result_source',achieved_result=p_after->>'achieved_result',result_evidence=p_after->>'result_evidence' WHERE d.id=p_workstream RETURNING * INTO w;
 PERFORM set_config('nucleo.u06f_m3_context','',true);
 SELECT * INTO e FROM public.nucleo_development_events d WHERE d.registration_request_id=p_request;
 IF NOT FOUND OR e.before_state IS DISTINCT FROM j OR e.after_state IS DISTINCT FROM to_jsonb(w) OR nucleo_u06f_private.m3_result_fields(e.after_state) IS DISTINCT FROM p_after OR e.registration_origin<>'administrativo_lovable' OR e.actor_auth_uid IS NOT NULL THEN RAISE EXCEPTION 'U06-F RE readback divergente'; END IF;
 RETURN QUERY SELECT e.id,e.workstream_id,w.updated_at,e.registration_origin,'confirmado_por_readback'::text;
END;$$;
REVOKE ALL ON FUNCTION nucleo_u06f_private.register_m3_result(uuid,uuid,text,text,timestamptz,jsonb,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
)
 THEN RAISE EXCEPTION 'U06-F RE payload invalido' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('m3-request:'||p_request::text,0));
 SELECT * INTO w FROM public.nucleo_development_workstreams d WHERE d.id=p_workstream FOR UPDATE;
 IF NOT FOUND OR w.code<>p_code OR NOT EXISTS(
 SELECT 1 FROM public.nucleo_development_workstreams root LEFT JOIN public.nucleo_development_workstreams parent ON parent.parent_id=root.id AND parent.kind='frente'
 WHERE root.code=p_module AND root.kind='modulo' AND root.parent_id IS NULL
 AND ((w.kind='frente' AND w.parent_id=root.id) OR (w.kind='subfrente' AND w.parent_id=parent.id)))
 THEN RAISE EXCEPTION 'U06-F RE alvo fora do modulo' USING ERRCODE='42501'; END IF;
 SELECT * INTO e FROM public.nucleo_development_events d WHERE d.registration_request_id=p_request;
 IF FOUND THEN
  IF e.workstream_id IS DISTINCT FROM p_workstream OR e.registration_reference IS DISTINCT FROM p_decision OR e.registration_origin<>'administrativo_lovable'
   OR (e.before_state->>'updated_at')::timestamptz IS DISTINCT FROM p_expected_updated_at
   OR nucleo_u06f_private.m3_result_fields(e.before_state) IS DISTINCT FROM p_before
   OR nucleo_u06f_private.m3_result_fields(e.after_state) IS DISTINCT FROM p_after
   OR NOT nucleo_u06f_private.m3_result_delta_ok(e.before_state,e.after_state)
  THEN RAISE EXCEPTION 'U06-F RE request divergente' USING ERRCODE='23505'; END IF;
  RETURN QUERY SELECT e.id,e.workstream_id,(e.after_state->>'updated_at')::timestamptz,e.registration_origin,'confirmado_existente'::text; RETURN;
 END IF;
 j:=to_jsonb(w);
 IF w.updated_at IS DISTINCT FROM p_expected_updated_at OR nucleo_u06f_private.m3_result_fields(j) IS DISTINCT FROM p_before THEN RAISE EXCEPTION 'U06-F RE estado anterior divergente' USING ERRCODE='40001'; END IF;
 IF NOT nucleo_u06f_private.m3_result_delta_ok(j,j||p_after) THEN RAISE EXCEPTION 'U06-F RE mudança não autorizada ou sem delta' USING ERRCODE='42501'; END IF;
 PERFORM set_config('nucleo.u06f_m3_context',jsonb_build_object('operation','result_v1','request',p_request,'workstream',p_workstream,'decision',p_decision,'module',p_module,'code',p_code)::text,true);
 UPDATE public.nucleo_development_workstreams d SET user_need=p_after->>'user_need',expected_result=p_after->>'expected_result',result_source=p_after->>'result_source',achieved_result=p_after->>'achieved_result',result_evidence=p_after->>'result_evidence' WHERE d.id=p_workstream RETURNING * INTO w;
 PERFORM set_config('nucleo.u06f_m3_context','',true);
 SELECT * INTO e FROM public.nucleo_development_events d WHERE d.registration_request_id=p_request;
 IF NOT FOUND OR e.before_state IS DISTINCT FROM j OR e.after_state IS DISTINCT FROM to_jsonb(w) OR nucleo_u06f_private.m3_result_fields(e.after_state) IS DISTINCT FROM p_after OR e.registration_origin<>'administrativo_lovable' OR e.actor_auth_uid IS NOT NULL THEN RAISE EXCEPTION 'U06-F RE readback divergente'; END IF;
 RETURN QUERY SELECT e.id,e.workstream_id,w.updated_at,e.registration_origin,'confirmado_por_readback'::text;
END;$$;
REVOKE ALL ON FUNCTION nucleo_u06f_private.register_m3_result(uuid,uuid,text,text,timestamptz,jsonb,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
