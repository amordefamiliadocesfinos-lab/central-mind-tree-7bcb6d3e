-- EXP04: decisions from the approved ordered map, with legacy CRM-SA compatibility.
-- Authority #1037/7424015558. No additional table, writer or operational permission.
ALTER TABLE public.nucleo_expectation_stage_acts
 DROP CONSTRAINT nucleo_expectation_stage_acts_act_check,
 DROP CONSTRAINT nucleo_expectation_stage_acts_check;
ALTER TABLE public.nucleo_expectation_stage_acts
 ADD CONSTRAINT nucleo_expectation_stage_acts_act_check CHECK (
  act IN ('avaliar_s0','autorizar_s1','avaliar_s1','autorizar_implantacao_s1')
  OR act ~ '^(autorizar_etapa:[A-Z][A-Z0-9_-]{0,15}|avaliar_etapa:[A-Z][A-Z0-9_-]{0,15}(:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})?|implantar_etapa:[A-Z][A-Z0-9_-]{0,15})),
 ADD CONSTRAINT nucleo_expectation_stage_acts_check CHECK (
  ((act IN ('avaliar_s0','avaliar_s1') OR act LIKE 'avaliar_etapa:%') AND outcome IN ('atendido','parcialmente_atendido','nao_atendido') AND scope='')
  OR ((act IN ('autorizar_s1','autorizar_implantacao_s1') OR act LIKE 'autorizar_etapa:%' OR act LIKE 'implantar_etapa:%') AND outcome='autorizado' AND btrim(scope)<>''));

-- Read-only projection, same manager capability and RLS as existing table.
-- Scope/options are derived on the server and recomputed by the existing INSERT guard.
CREATE FUNCTION public.nucleo_exp04_stage_options(p_front uuid) RETURNS jsonb
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w public.nucleo_development_workstreams%ROWTYPE;
 d public.nucleo_expectation_decisions%ROWTYPE;
 codes text[]; titles text[]; i integer; code text; title text; previous text;
 legacy boolean; anchor uuid; since_at timestamptz; delivered uuid; delta text; rev text; ref text;
 a public.nucleo_expectation_stage_acts%ROWTYPE; ev public.nucleo_expectation_stage_acts%ROWTYPE;
 opts jsonb:='[]'::jsonb; stages jsonb:='[]'::jsonb; s text; action_key text;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=auth.uid() AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'EXP04 manager required' USING ERRCODE='42501'; END IF;
 SELECT * INTO w FROM public.nucleo_development_workstreams WHERE id=p_front;
 IF NOT FOUND THEN RETURN jsonb_build_object('stages',stages,'options',opts); END IF;
 SELECT dd.* INTO d FROM public.nucleo_expectation_decisions dd JOIN public.nucleo_manager_expectations e ON e.id=dd.expectation_id
 JOIN public.nucleo_development_workstreams m ON m.id=e.module_id AND m.kind='modulo' AND m.parent_id IS NULL
 WHERE dd.front_id=w.id AND dd.decision='aprovar' AND w.kind='frente' AND w.parent_id=m.id
 AND dd.proposal->>'code'=w.code AND e.original_text=w.user_need AND dd.proposal->>'expected_result'=w.expected_result;
 IF NOT FOUND THEN RETURN jsonb_build_object('stages',stages,'options',opts); END IF;
 SELECT array_agg(parts[1] ORDER BY n),array_agg(btrim(parts[2]) ORDER BY n)
 INTO codes,titles FROM (
 SELECT regexp_match(line,'^[[:blank:]]*([A-Z][A-Z0-9_-]{0,15})[[:blank:]]+[—–-][[:blank:]]+(.+)$') AS parts,n
 FROM regexp_split_to_table(coalesce(d.proposal->>'map',''),E'\\r?\\n') WITH ORDINALITY AS x(line,n)
 ) q WHERE parts IS NOT NULL;
 IF coalesce(cardinality(codes),0)=0 OR cardinality(codes)<>(SELECT count(DISTINCT c) FROM unnest(codes) c)
 THEN RETURN jsonb_build_object('stages',stages,'options',opts,'reason','Mapa sem etapas identificáveis e únicas.'); END IF;
 legacy:=p_front='4d5f1494-064c-4b1a-8c74-d5615806102e'::uuid;
 IF legacy AND (codes[1] IS DISTINCT FROM 'S0' OR codes[2] IS DISTINCT FROM 'S1')
 THEN RETURN jsonb_build_object('stages',stages,'options',opts,'reason','Mapa legado divergente.'); END IF;
 FOR i IN 1..cardinality(codes) LOOP
  code:=codes[i]; title:=titles[i];
  stages:=stages||jsonb_build_array(jsonb_build_object('code',code,'title',title,'legacy',legacy AND i<=2));
 END LOOP;
 IF w.status IN ('concluido','bloqueado') OR w.result_assessment<>'nao_avaliado'
 THEN RETURN jsonb_build_object('stages',stages,'options',opts); END IF;
 FOR i IN 1..cardinality(codes) LOOP
  IF legacy AND i<=2 THEN CONTINUE; END IF;
  code:=codes[i]; title:=titles[i]; previous:=codes[i-1]; anchor:=NULL; since_at:=NULL; delivered:=NULL; delta:=NULL; rev:=NULL; ref:=NULL;
  SELECT * INTO a FROM public.nucleo_expectation_stage_acts WHERE front_id=w.id AND act='autorizar_etapa:'||code;
  SELECT * INTO ev FROM public.nucleo_expectation_stage_acts t WHERE t.front_id=w.id AND split_part(t.act,':',1)='avaliar_etapa' AND split_part(t.act,':',2)=code ORDER BY t.decided_at DESC,t.act DESC LIMIT 1;
  IF i=1 THEN
   -- Original approval authorizes only the initial consultative stage.
   since_at:=d.decided_at;
  ELSIF a.act IS NOT NULL THEN
   IF a.outcome='autorizado' AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=a.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL) THEN since_at:=a.decided_at; END IF;
  ELSE
   IF legacy AND i=3 THEN
    -- Bridge only: four immutable legacy acts and the owner's deferral checkpoint.
    IF code='S2' AND (SELECT count(*) FROM public.nucleo_expectation_stage_acts t
     JOIN public.nucleo_development_events h ON h.id=t.delivery_event_id AND h.workstream_id=w.id
     WHERE t.front_id=w.id AND ((t.act='avaliar_s0' AND t.outcome='atendido') OR (t.act='autorizar_s1' AND t.outcome='autorizado')
      OR (t.act='avaliar_s1' AND t.outcome='atendido') OR (t.act='autorizar_implantacao_s1' AND t.outcome='autorizado'))
     AND h.registration_request_id=CASE WHEN t.act IN ('avaliar_s0','autorizar_s1') THEN 'e0040100-89d4-4b0f-91b4-2c5fe9747d06'::uuid ELSE '59d80c16-7e21-45bc-aea9-cde151900003'::uuid END
     AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=t.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL))=4 THEN
     SELECT h.id INTO anchor FROM public.nucleo_development_events h WHERE h.workstream_id=w.id
      AND h.event_type='alterado' AND h.registration_origin='administrativo_lovable' AND h.actor_auth_uid IS NULL
      AND h.registration_request_id='dfe47290-4f2b-4d72-9428-6a105e320b61'
      AND h.registration_reference='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7412803711'
      AND h.after_state->>'expected_result'=w.expected_result AND h.after_state->>'user_need'=w.user_need
      AND h.after_state->>'achieved_result'=w.achieved_result AND h.after_state->>'result_evidence'=w.result_evidence;
    END IF;
   ELSE
    SELECT t.delivery_event_id INTO anchor FROM public.nucleo_expectation_stage_acts t
    JOIN public.nucleo_development_events h ON h.id=t.delivery_event_id AND h.workstream_id=w.id
    WHERE t.front_id=w.id AND split_part(t.act,':',1)='avaliar_etapa' AND split_part(t.act,':',2)=previous AND t.outcome='atendido'
    AND NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts newer WHERE newer.front_id=t.front_id AND split_part(newer.act,':',1)='avaliar_etapa' AND split_part(newer.act,':',2)=previous AND (newer.decided_at,newer.act)>(t.decided_at,t.act))
    AND h.after_state->>'expected_result'=w.expected_result AND h.after_state->>'user_need'=w.user_need
    AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=t.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL);
   END IF;
   IF anchor IS NOT NULL THEN
    s:=code||' — '||title||'. Autorizar exclusivamente desenvolvimento e testes isolados, investigação por diferença e reaproveitamento de recursos existentes, conforme mapa aprovado e motivo desta decisão. Sem efeitos produtivos, piloto real, automação, novas permissões ou etapas posteriores. Implantação exige decisão específica quando aplicável.';
    IF legacy AND i=3 THEN
     s:=s||' Integrar continuidade entre Resultado, próxima ação, retomada, responsável e contexto; revisão, ajuste, rejeição e confirmação humana, deduplicação e abstenção por contexto insuficiente. Preservar CRM-UX02/CRM10, S1 residual diferida e investigações paralelas.';
    END IF;
    opts:=opts||jsonb_build_array(jsonb_build_object('act','autorizar_etapa:'||code,'code',code,'kind','authorize','event_id',anchor,'scope',s));
   END IF;
  END IF;
  IF since_at IS NOT NULL THEN
   -- A delivery is the NEW delta of an existing immutable checkpoint, not a historical
   -- marker copied forward. No separate form or writer; the specialist records the usual checkpoint.
   SELECT h.id,sub.new_delta,h.registration_reference INTO delivered,delta,ref
   FROM public.nucleo_development_events h
   CROSS JOIN LATERAL (SELECT regexp_replace(regexp_replace(coalesce(h.before_state->>'next_action',''),'Ação vigente:','Ação então vigente (histórica):','gi'),'Próxima ação:','Próxima ação então vigente (histórica):','gi') AS prefix) old
   CROSS JOIN LATERAL (SELECT substr(h.after_state->>'next_action',length(old.prefix)+1) AS new_delta) sub
   WHERE h.workstream_id=w.id AND h.recorded_at>since_at AND h.event_type='alterado'
    AND h.registration_origin='administrativo_lovable' AND h.actor_auth_uid IS NULL AND h.registration_request_id IS NOT NULL
    AND h.registration_reference ~ '^https://github[.]com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/[1-9][0-9]*#issuecomment-[1-9][0-9]*$'
    AND h.after_state->>'expected_result'=w.expected_result AND h.after_state->>'user_need'=w.user_need
    AND left(h.after_state->>'next_action',length(old.prefix))=old.prefix
    AND left(sub.new_delta,length(E'\n\nEXP04 entrega '||code||E'\n'))=E'\n\nEXP04 entrega '||code||E'\n'
   ORDER BY h.recorded_at DESC,h.id DESC LIMIT 1;
   IF delivered IS NOT NULL AND (ev.act IS NULL OR (ev.delivery_event_id<>delivered AND ev.outcome<>'atendido'))
    AND NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts t WHERE t.front_id=w.id AND split_part(t.act,':',1)='avaliar_etapa' AND split_part(t.act,':',2)=code AND t.delivery_event_id=delivered) THEN
    action_key:='avaliar_etapa:'||code||CASE WHEN ev.act IS NULL THEN '' ELSE ':'||delivered::text END;
    opts:=opts||jsonb_build_array(jsonb_build_object('act',action_key,'code',code,'kind','evaluate','event_id',delivered,'scope','','evidence',delta,'reference',ref));
   ELSIF delivered IS NOT NULL AND i>1 AND ev.outcome='atendido' AND ev.delivery_event_id=delivered
    AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=ev.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts t WHERE t.front_id=w.id AND t.act='implantar_etapa:'||code) THEN
    rev:=(regexp_match(delta,'(?m)^EXP04 revisão: ([a-f0-9]{40})$'))[1];
    IF rev IS NOT NULL THEN
     s:=code||' — Autorizar integração/publicação controlada exclusivamente da entrega avaliada, revisão '||rev||', conforme mapa e motivo desta decisão. Reconciliar revisão/CI e controles existentes; sem piloto real, efeitos comerciais não autorizados, automação ou novas permissões. Mudança material exige decisão competente.';
     opts:=opts||jsonb_build_array(jsonb_build_object('act','implantar_etapa:'||code,'code',code,'kind','deploy','event_id',delivered,'scope',s,'evidence',delta,'reference',ref));
    END IF;
   END IF;
  END IF;
 END LOOP;
 RETURN jsonb_build_object('stages',stages,'options',opts);
END $$;
REVOKE ALL ON FUNCTION public.nucleo_exp04_stage_options(uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.nucleo_exp04_stage_options(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.nucleo_exp04_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w public.nucleo_development_workstreams%ROWTYPE; h public.nucleo_development_events%ROWTYPE; s1 public.nucleo_development_events%ROWTYPE; opt jsonb;
BEGIN
 IF TG_OP<>'INSERT' OR auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=auth.uid() AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'EXP04 manager and immutable insert required' USING ERRCODE='42501'; END IF;
 IF NEW.act ~ '^(autorizar_etapa|avaliar_etapa|implantar_etapa):[A-Z][A-Z0-9_-]{0,15}$' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('exp04-stage:'||NEW.front_id::text,0));
  PERFORM 1 FROM public.nucleo_development_workstreams WHERE id=NEW.front_id FOR SHARE;
  -- Preserve uniqueness/error semantics without creating a second writer.
  IF EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts t WHERE t.front_id=NEW.front_id AND t.act=NEW.act)
  THEN RAISE EXCEPTION 'EXP04 duplicate decision' USING ERRCODE='23505'; END IF;
  SELECT o INTO opt FROM jsonb_array_elements(public.nucleo_exp04_stage_options(NEW.front_id)->'options') o WHERE o->>'act'=NEW.act;
  IF NOT FOUND OR (opt->>'event_id')::uuid IS DISTINCT FROM NEW.delivery_event_id OR
   (CASE WHEN opt->>'kind'='evaluate' THEN NEW.outcome NOT IN ('atendido','parcialmente_atendido','nao_atendido') ELSE NEW.outcome<>'autorizado' END)
  THEN RAISE EXCEPTION 'EXP04 decision not available for exact approved map and delivery' USING ERRCODE='42501'; END IF;
  NEW.scope:=opt->>'scope'; NEW.decided_by:=auth.uid(); NEW.decided_at:=clock_timestamp();
  RETURN NEW;
 END IF;
 IF NEW.front_id IS DISTINCT FROM '4d5f1494-064c-4b1a-8c74-d5615806102e'::uuid THEN RAISE EXCEPTION 'EXP04 pilot only' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('exp04-stage:'||NEW.front_id::text,0));
 SELECT * INTO w FROM public.nucleo_development_workstreams WHERE id=NEW.front_id FOR SHARE;
 IF NOT FOUND OR w.code<>'CRM-SA' OR w.kind<>'frente' OR w.status IN ('concluido','bloqueado') OR w.result_assessment<>'nao_avaliado' OR NOT EXISTS(
 SELECT 1 FROM public.nucleo_expectation_decisions d JOIN public.nucleo_manager_expectations e ON e.id=d.expectation_id
 JOIN public.nucleo_development_workstreams m ON m.id=e.module_id AND m.kind='modulo' AND m.code='CRM' AND m.parent_id IS NULL
 WHERE d.front_id=w.id AND d.decision='aprovar' AND w.parent_id=m.id AND d.proposal->>'code'=w.code AND w.user_need=e.original_text AND w.expected_result=d.proposal->>'expected_result')
 THEN RAISE EXCEPTION 'EXP04 front or original decision invalid' USING ERRCODE='42501'; END IF;
 SELECT * INTO h FROM public.nucleo_development_events WHERE (NEW.act IN ('avaliar_s1','autorizar_implantacao_s1') OR id=NEW.delivery_event_id) AND workstream_id=w.id AND event_type='alterado'
 AND registration_origin='administrativo_lovable' AND registration_request_id='e0040100-89d4-4b0f-91b4-2c5fe9747d06'
 AND registration_reference='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7326748624';
 IF NOT FOUND OR btrim(w.achieved_result)='' OR btrim(w.result_evidence)='' OR h.after_state->>'achieved_result' IS DISTINCT FROM w.achieved_result OR h.after_state->>'result_evidence' IS DISTINCT FROM w.result_evidence OR h.after_state->>'expected_result' IS DISTINCT FROM w.expected_result
 THEN RAISE EXCEPTION 'EXP04 exact S0 delivery required' USING ERRCODE='42501'; END IF;
 NEW.decided_by:=auth.uid(); NEW.decided_at:=clock_timestamp();
 IF NEW.act='avaliar_s0' THEN
  NEW.scope:='';
 ELSIF NEW.act='autorizar_s1' THEN
  IF NEW.outcome<>'autorizado' OR NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts a WHERE a.front_id=w.id AND a.act='avaliar_s0' AND a.outcome='atendido' AND a.delivery_event_id=h.id) THEN RAISE EXCEPTION 'EXP04 accepted S0 required' USING ERRCODE='42501'; END IF;
  NEW.scope:='S1 — Desenvolver exclusivamente a integração funcional entre fila prioritária, Inbox, Assistente CRM, sugestões de resposta/Resultado/Próxima Ação e confirmação humana, reaproveitando componentes e escritores existentes. Validar com dados sintéticos, revisão, aprovação, rejeição, contexto insuficiente e invalidação de sugestões; sem efeitos produtivos, novas permissões, S2–S4, OCR, Digital, CA15 ou interferência CRM 10. Implantação produtiva e piloto real exigem decisão específica.';
 ELSIF NEW.act IN ('avaliar_s1','autorizar_implantacao_s1') THEN
  IF (SELECT count(*) FROM public.nucleo_expectation_stage_acts a WHERE a.front_id=w.id AND a.delivery_event_id=h.id AND ((a.act='avaliar_s0' AND a.outcome='atendido') OR (a.act='autorizar_s1' AND a.outcome='autorizado')) AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=a.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL))<>2 THEN
   RAISE EXCEPTION 'EXP04 active S0 and S1 development authorization required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO s1 FROM public.nucleo_development_events WHERE id=NEW.delivery_event_id AND workstream_id=w.id AND event_type='alterado'
   AND registration_origin='administrativo_lovable' AND registration_request_id='59d80c16-7e21-45bc-aea9-cde151900003'
   AND registration_reference='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7390776221'
   AND actor_auth_uid IS NULL;
  IF NOT FOUND OR s1.id=h.id OR s1.after_state->>'expected_result' IS DISTINCT FROM w.expected_result
   OR s1.after_state->>'user_need' IS DISTINCT FROM w.user_need
   OR s1.after_state->>'achieved_result' IS DISTINCT FROM w.achieved_result
   OR s1.after_state->>'result_evidence' IS DISTINCT FROM w.result_evidence
   OR position('8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa' IN coalesce(s1.after_state->>'next_action',''))=0
   OR position('8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa' IN coalesce(w.next_action,''))=0 THEN
   RAISE EXCEPTION 'EXP04 exact pinned S1 delivery required' USING ERRCODE='42501';
  END IF;
  IF NEW.act='avaliar_s1' THEN
   NEW.scope:='';
  ELSE
   IF NEW.outcome<>'autorizado' OR NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts a WHERE a.front_id=w.id AND a.act='avaliar_s1' AND a.outcome='atendido' AND a.delivery_event_id=s1.id AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=a.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)) THEN
    RAISE EXCEPTION 'EXP04 accepted S1 required' USING ERRCODE='42501';
   END IF;
   NEW.scope:='S1 — Autorizar integração e publicação controlada exclusivamente do candidato PR #1519 head 8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa, após reconciliação GitHub/main/CI e autoridade, preservados os controles vigentes de segurança e publicação. Alertas de dependências em avaliação paralela pelo especialista competente (#1524); não equivalem a parecer favorável. Contraprova supervisionada sem efeitos comerciais não autorizados. Mudança material de candidato exige nova decisão; sem piloto real, S2–S4, automação ou novas permissões.';
  END IF;
 ELSE RAISE EXCEPTION 'EXP04 invalid act' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nucleo_exp04_guard() FROM PUBLIC,anon,authenticated,service_role;
),
 ADD CONSTRAINT nucleo_expectation_stage_acts_check CHECK (
  ((act IN ('avaliar_s0','avaliar_s1') OR act LIKE 'avaliar_etapa:%') AND outcome IN ('atendido','parcialmente_atendido','nao_atendido') AND scope='')
  OR ((act IN ('autorizar_s1','autorizar_implantacao_s1') OR act LIKE 'autorizar_etapa:%' OR act LIKE 'implantar_etapa:%') AND outcome='autorizado' AND btrim(scope)<>''));

-- Read-only projection, same manager capability and RLS as existing table.
-- Scope/options are derived on the server and recomputed by the existing INSERT guard.
CREATE FUNCTION public.nucleo_exp04_stage_options(p_front uuid) RETURNS jsonb
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w public.nucleo_development_workstreams%ROWTYPE;
 d public.nucleo_expectation_decisions%ROWTYPE;
 codes text[]; titles text[]; i integer; code text; title text; previous text;
 legacy boolean; anchor uuid; since_at timestamptz; delivered uuid; delta text; rev text; ref text;
 a public.nucleo_expectation_stage_acts%ROWTYPE; ev public.nucleo_expectation_stage_acts%ROWTYPE;
 opts jsonb:='[]'::jsonb; stages jsonb:='[]'::jsonb; s text; action_key text;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=auth.uid() AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'EXP04 manager required' USING ERRCODE='42501'; END IF;
 SELECT * INTO w FROM public.nucleo_development_workstreams WHERE id=p_front;
 IF NOT FOUND THEN RETURN jsonb_build_object('stages',stages,'options',opts); END IF;
 SELECT dd.* INTO d FROM public.nucleo_expectation_decisions dd JOIN public.nucleo_manager_expectations e ON e.id=dd.expectation_id
 JOIN public.nucleo_development_workstreams m ON m.id=e.module_id AND m.kind='modulo' AND m.parent_id IS NULL
 WHERE dd.front_id=w.id AND dd.decision='aprovar' AND w.kind='frente' AND w.parent_id=m.id
 AND dd.proposal->>'code'=w.code AND e.original_text=w.user_need AND dd.proposal->>'expected_result'=w.expected_result;
 IF NOT FOUND THEN RETURN jsonb_build_object('stages',stages,'options',opts); END IF;
 SELECT array_agg(parts[1] ORDER BY n),array_agg(btrim(parts[2]) ORDER BY n)
 INTO codes,titles FROM (
 SELECT regexp_match(line,'^[[:blank:]]*([A-Z][A-Z0-9_-]{0,15})[[:blank:]]+[—–-][[:blank:]]+(.+)$') AS parts,n
 FROM regexp_split_to_table(coalesce(d.proposal->>'map',''),E'\\r?\\n') WITH ORDINALITY AS x(line,n)
 ) q WHERE parts IS NOT NULL;
 IF coalesce(cardinality(codes),0)=0 OR cardinality(codes)<>(SELECT count(DISTINCT c) FROM unnest(codes) c)
 THEN RETURN jsonb_build_object('stages',stages,'options',opts,'reason','Mapa sem etapas identificáveis e únicas.'); END IF;
 legacy:=p_front='4d5f1494-064c-4b1a-8c74-d5615806102e'::uuid;
 IF legacy AND (codes[1] IS DISTINCT FROM 'S0' OR codes[2] IS DISTINCT FROM 'S1')
 THEN RETURN jsonb_build_object('stages',stages,'options',opts,'reason','Mapa legado divergente.'); END IF;
 FOR i IN 1..cardinality(codes) LOOP
  code:=codes[i]; title:=titles[i];
  stages:=stages||jsonb_build_array(jsonb_build_object('code',code,'title',title,'legacy',legacy AND i<=2));
 END LOOP;
 IF w.status IN ('concluido','bloqueado') OR w.result_assessment<>'nao_avaliado'
 THEN RETURN jsonb_build_object('stages',stages,'options',opts); END IF;
 FOR i IN 1..cardinality(codes) LOOP
  IF legacy AND i<=2 THEN CONTINUE; END IF;
  code:=codes[i]; title:=titles[i]; previous:=codes[i-1]; anchor:=NULL; since_at:=NULL; delivered:=NULL; delta:=NULL; rev:=NULL; ref:=NULL;
  SELECT * INTO a FROM public.nucleo_expectation_stage_acts WHERE front_id=w.id AND act='autorizar_etapa:'||code;
  SELECT * INTO ev FROM public.nucleo_expectation_stage_acts WHERE front_id=w.id AND act='avaliar_etapa:'||code;
  IF i=1 THEN
   -- Original approval authorizes only the initial consultative stage.
   since_at:=d.decided_at;
  ELSIF a.act IS NOT NULL THEN
   IF a.outcome='autorizado' AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=a.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL) THEN since_at:=a.decided_at; END IF;
  ELSE
   IF legacy AND i=3 THEN
    -- Bridge only: four immutable legacy acts and the owner's deferral checkpoint.
    IF code='S2' AND (SELECT count(*) FROM public.nucleo_expectation_stage_acts t
     JOIN public.nucleo_development_events h ON h.id=t.delivery_event_id AND h.workstream_id=w.id
     WHERE t.front_id=w.id AND ((t.act='avaliar_s0' AND t.outcome='atendido') OR (t.act='autorizar_s1' AND t.outcome='autorizado')
      OR (t.act='avaliar_s1' AND t.outcome='atendido') OR (t.act='autorizar_implantacao_s1' AND t.outcome='autorizado'))
     AND h.registration_request_id=CASE WHEN t.act IN ('avaliar_s0','autorizar_s1') THEN 'e0040100-89d4-4b0f-91b4-2c5fe9747d06'::uuid ELSE '59d80c16-7e21-45bc-aea9-cde151900003'::uuid END
     AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=t.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL))=4 THEN
     SELECT h.id INTO anchor FROM public.nucleo_development_events h WHERE h.workstream_id=w.id
      AND h.event_type='alterado' AND h.registration_origin='administrativo_lovable' AND h.actor_auth_uid IS NULL
      AND h.registration_request_id='dfe47290-4f2b-4d72-9428-6a105e320b61'
      AND h.registration_reference='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7412803711'
      AND h.after_state->>'expected_result'=w.expected_result AND h.after_state->>'user_need'=w.user_need
      AND h.after_state->>'achieved_result'=w.achieved_result AND h.after_state->>'result_evidence'=w.result_evidence;
    END IF;
   ELSE
    SELECT t.delivery_event_id INTO anchor FROM public.nucleo_expectation_stage_acts t
    JOIN public.nucleo_development_events h ON h.id=t.delivery_event_id AND h.workstream_id=w.id
    WHERE t.front_id=w.id AND t.act='avaliar_etapa:'||previous AND t.outcome='atendido'
    AND h.after_state->>'expected_result'=w.expected_result AND h.after_state->>'user_need'=w.user_need
    AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=t.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL);
   END IF;
   IF anchor IS NOT NULL THEN
    s:=code||' — '||title||'. Autorizar exclusivamente desenvolvimento e testes isolados, investigação por diferença e reaproveitamento de recursos existentes, conforme mapa aprovado e motivo desta decisão. Sem efeitos produtivos, piloto real, automação, novas permissões ou etapas posteriores. Implantação exige decisão específica quando aplicável.';
    IF legacy AND i=3 THEN
     s:=s||' Integrar continuidade entre Resultado, próxima ação, retomada, responsável e contexto; revisão, ajuste, rejeição e confirmação humana, deduplicação e abstenção por contexto insuficiente. Preservar CRM-UX02/CRM10, S1 residual diferida e investigações paralelas.';
    END IF;
    opts:=opts||jsonb_build_array(jsonb_build_object('act','autorizar_etapa:'||code,'code',code,'kind','authorize','event_id',anchor,'scope',s));
   END IF;
  END IF;
  IF since_at IS NOT NULL THEN
   -- A delivery is the NEW delta of an existing immutable checkpoint, not a historical
   -- marker copied forward. No separate form or writer; the specialist records the usual checkpoint.
   SELECT h.id,sub.new_delta,h.registration_reference INTO delivered,delta,ref
   FROM public.nucleo_development_events h
   CROSS JOIN LATERAL (SELECT regexp_replace(regexp_replace(coalesce(h.before_state->>'next_action',''),'Ação vigente:','Ação então vigente (histórica):','gi'),'Próxima ação:','Próxima ação então vigente (histórica):','gi') AS prefix) old
   CROSS JOIN LATERAL (SELECT substr(h.after_state->>'next_action',length(old.prefix)+1) AS new_delta) sub
   WHERE h.workstream_id=w.id AND h.recorded_at>since_at AND h.event_type='alterado'
    AND h.registration_origin='administrativo_lovable' AND h.actor_auth_uid IS NULL AND h.registration_request_id IS NOT NULL
    AND h.registration_reference ~ '^https://github[.]com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/[1-9][0-9]*#issuecomment-[1-9][0-9]*$'
    AND h.after_state->>'expected_result'=w.expected_result AND h.after_state->>'user_need'=w.user_need
    AND left(h.after_state->>'next_action',length(old.prefix))=old.prefix
    AND left(sub.new_delta,length(E'\n\nEXP04 entrega '||code||E'\n'))=E'\n\nEXP04 entrega '||code||E'\n'
   ORDER BY h.recorded_at DESC,h.id DESC LIMIT 1;
   IF delivered IS NOT NULL AND ev.act IS NULL THEN
    opts:=opts||jsonb_build_array(jsonb_build_object('act','avaliar_etapa:'||code,'code',code,'kind','evaluate','event_id',delivered,'scope','','evidence',delta,'reference',ref));
   ELSIF delivered IS NOT NULL AND i>1 AND ev.outcome='atendido' AND ev.delivery_event_id=delivered
    AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=ev.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts t WHERE t.front_id=w.id AND t.act='implantar_etapa:'||code) THEN
    rev:=(regexp_match(delta,'(?m)^EXP04 revisão: ([a-f0-9]{40})$'))[1];
    IF rev IS NOT NULL THEN
     s:=code||' — Autorizar integração/publicação controlada exclusivamente da entrega avaliada, revisão '||rev||', conforme mapa e motivo desta decisão. Reconciliar revisão/CI e controles existentes; sem piloto real, efeitos comerciais não autorizados, automação ou novas permissões. Mudança material exige decisão competente.';
     opts:=opts||jsonb_build_array(jsonb_build_object('act','implantar_etapa:'||code,'code',code,'kind','deploy','event_id',delivered,'scope',s,'evidence',delta,'reference',ref));
    END IF;
   END IF;
  END IF;
 END LOOP;
 RETURN jsonb_build_object('stages',stages,'options',opts);
END $$;
REVOKE ALL ON FUNCTION public.nucleo_exp04_stage_options(uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.nucleo_exp04_stage_options(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.nucleo_exp04_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w public.nucleo_development_workstreams%ROWTYPE; h public.nucleo_development_events%ROWTYPE; s1 public.nucleo_development_events%ROWTYPE; opt jsonb;
BEGIN
 IF TG_OP<>'INSERT' OR auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=auth.uid() AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'EXP04 manager and immutable insert required' USING ERRCODE='42501'; END IF;
 IF NEW.act ~ '^(autorizar_etapa:[A-Z][A-Z0-9_-]{0,15}|avaliar_etapa:[A-Z][A-Z0-9_-]{0,15}(:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})?|implantar_etapa:[A-Z][A-Z0-9_-]{0,15}) THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('exp04-stage:'||NEW.front_id::text,0));
  PERFORM 1 FROM public.nucleo_development_workstreams WHERE id=NEW.front_id FOR SHARE;
  -- Preserve uniqueness/error semantics without creating a second writer.
  IF EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts t WHERE t.front_id=NEW.front_id AND t.act=NEW.act)
  THEN RAISE EXCEPTION 'EXP04 duplicate decision' USING ERRCODE='23505'; END IF;
  SELECT o INTO opt FROM jsonb_array_elements(public.nucleo_exp04_stage_options(NEW.front_id)->'options') o WHERE o->>'act'=NEW.act;
  IF NOT FOUND OR (opt->>'event_id')::uuid IS DISTINCT FROM NEW.delivery_event_id OR
   (CASE WHEN opt->>'kind'='evaluate' THEN NEW.outcome NOT IN ('atendido','parcialmente_atendido','nao_atendido') ELSE NEW.outcome<>'autorizado' END)
  THEN RAISE EXCEPTION 'EXP04 decision not available for exact approved map and delivery' USING ERRCODE='42501'; END IF;
  NEW.scope:=opt->>'scope'; NEW.decided_by:=auth.uid(); NEW.decided_at:=clock_timestamp();
  RETURN NEW;
 END IF;
 IF NEW.front_id IS DISTINCT FROM '4d5f1494-064c-4b1a-8c74-d5615806102e'::uuid THEN RAISE EXCEPTION 'EXP04 pilot only' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('exp04-stage:'||NEW.front_id::text,0));
 SELECT * INTO w FROM public.nucleo_development_workstreams WHERE id=NEW.front_id FOR SHARE;
 IF NOT FOUND OR w.code<>'CRM-SA' OR w.kind<>'frente' OR w.status IN ('concluido','bloqueado') OR w.result_assessment<>'nao_avaliado' OR NOT EXISTS(
 SELECT 1 FROM public.nucleo_expectation_decisions d JOIN public.nucleo_manager_expectations e ON e.id=d.expectation_id
 JOIN public.nucleo_development_workstreams m ON m.id=e.module_id AND m.kind='modulo' AND m.code='CRM' AND m.parent_id IS NULL
 WHERE d.front_id=w.id AND d.decision='aprovar' AND w.parent_id=m.id AND d.proposal->>'code'=w.code AND w.user_need=e.original_text AND w.expected_result=d.proposal->>'expected_result')
 THEN RAISE EXCEPTION 'EXP04 front or original decision invalid' USING ERRCODE='42501'; END IF;
 SELECT * INTO h FROM public.nucleo_development_events WHERE (NEW.act IN ('avaliar_s1','autorizar_implantacao_s1') OR id=NEW.delivery_event_id) AND workstream_id=w.id AND event_type='alterado'
 AND registration_origin='administrativo_lovable' AND registration_request_id='e0040100-89d4-4b0f-91b4-2c5fe9747d06'
 AND registration_reference='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7326748624';
 IF NOT FOUND OR btrim(w.achieved_result)='' OR btrim(w.result_evidence)='' OR h.after_state->>'achieved_result' IS DISTINCT FROM w.achieved_result OR h.after_state->>'result_evidence' IS DISTINCT FROM w.result_evidence OR h.after_state->>'expected_result' IS DISTINCT FROM w.expected_result
 THEN RAISE EXCEPTION 'EXP04 exact S0 delivery required' USING ERRCODE='42501'; END IF;
 NEW.decided_by:=auth.uid(); NEW.decided_at:=clock_timestamp();
 IF NEW.act='avaliar_s0' THEN
  NEW.scope:='';
 ELSIF NEW.act='autorizar_s1' THEN
  IF NEW.outcome<>'autorizado' OR NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts a WHERE a.front_id=w.id AND a.act='avaliar_s0' AND a.outcome='atendido' AND a.delivery_event_id=h.id) THEN RAISE EXCEPTION 'EXP04 accepted S0 required' USING ERRCODE='42501'; END IF;
  NEW.scope:='S1 — Desenvolver exclusivamente a integração funcional entre fila prioritária, Inbox, Assistente CRM, sugestões de resposta/Resultado/Próxima Ação e confirmação humana, reaproveitando componentes e escritores existentes. Validar com dados sintéticos, revisão, aprovação, rejeição, contexto insuficiente e invalidação de sugestões; sem efeitos produtivos, novas permissões, S2–S4, OCR, Digital, CA15 ou interferência CRM 10. Implantação produtiva e piloto real exigem decisão específica.';
 ELSIF NEW.act IN ('avaliar_s1','autorizar_implantacao_s1') THEN
  IF (SELECT count(*) FROM public.nucleo_expectation_stage_acts a WHERE a.front_id=w.id AND a.delivery_event_id=h.id AND ((a.act='avaliar_s0' AND a.outcome='atendido') OR (a.act='autorizar_s1' AND a.outcome='autorizado')) AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=a.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL))<>2 THEN
   RAISE EXCEPTION 'EXP04 active S0 and S1 development authorization required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO s1 FROM public.nucleo_development_events WHERE id=NEW.delivery_event_id AND workstream_id=w.id AND event_type='alterado'
   AND registration_origin='administrativo_lovable' AND registration_request_id='59d80c16-7e21-45bc-aea9-cde151900003'
   AND registration_reference='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7390776221'
   AND actor_auth_uid IS NULL;
  IF NOT FOUND OR s1.id=h.id OR s1.after_state->>'expected_result' IS DISTINCT FROM w.expected_result
   OR s1.after_state->>'user_need' IS DISTINCT FROM w.user_need
   OR s1.after_state->>'achieved_result' IS DISTINCT FROM w.achieved_result
   OR s1.after_state->>'result_evidence' IS DISTINCT FROM w.result_evidence
   OR position('8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa' IN coalesce(s1.after_state->>'next_action',''))=0
   OR position('8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa' IN coalesce(w.next_action,''))=0 THEN
   RAISE EXCEPTION 'EXP04 exact pinned S1 delivery required' USING ERRCODE='42501';
  END IF;
  IF NEW.act='avaliar_s1' THEN
   NEW.scope:='';
  ELSE
   IF NEW.outcome<>'autorizado' OR NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts a WHERE a.front_id=w.id AND a.act='avaliar_s1' AND a.outcome='atendido' AND a.delivery_event_id=s1.id AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=a.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)) THEN
    RAISE EXCEPTION 'EXP04 accepted S1 required' USING ERRCODE='42501';
   END IF;
   NEW.scope:='S1 — Autorizar integração e publicação controlada exclusivamente do candidato PR #1519 head 8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa, após reconciliação GitHub/main/CI e autoridade, preservados os controles vigentes de segurança e publicação. Alertas de dependências em avaliação paralela pelo especialista competente (#1524); não equivalem a parecer favorável. Contraprova supervisionada sem efeitos comerciais não autorizados. Mudança material de candidato exige nova decisão; sem piloto real, S2–S4, automação ou novas permissões.';
  END IF;
 ELSE RAISE EXCEPTION 'EXP04 invalid act' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nucleo_exp04_guard() FROM PUBLIC,anon,authenticated,service_role;
 THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('exp04-stage:'||NEW.front_id::text,0));
  PERFORM 1 FROM public.nucleo_development_workstreams WHERE id=NEW.front_id FOR SHARE;
  -- Preserve uniqueness/error semantics without creating a second writer.
  IF EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts t WHERE t.front_id=NEW.front_id AND t.act=NEW.act)
  THEN RAISE EXCEPTION 'EXP04 duplicate decision' USING ERRCODE='23505'; END IF;
  SELECT o INTO opt FROM jsonb_array_elements(public.nucleo_exp04_stage_options(NEW.front_id)->'options') o WHERE o->>'act'=NEW.act;
  IF NOT FOUND OR (opt->>'event_id')::uuid IS DISTINCT FROM NEW.delivery_event_id OR
   (CASE WHEN opt->>'kind'='evaluate' THEN NEW.outcome NOT IN ('atendido','parcialmente_atendido','nao_atendido') ELSE NEW.outcome<>'autorizado' END)
  THEN RAISE EXCEPTION 'EXP04 decision not available for exact approved map and delivery' USING ERRCODE='42501'; END IF;
  NEW.scope:=opt->>'scope'; NEW.decided_by:=auth.uid(); NEW.decided_at:=clock_timestamp();
  RETURN NEW;
 END IF;
 IF NEW.front_id IS DISTINCT FROM '4d5f1494-064c-4b1a-8c74-d5615806102e'::uuid THEN RAISE EXCEPTION 'EXP04 pilot only' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('exp04-stage:'||NEW.front_id::text,0));
 SELECT * INTO w FROM public.nucleo_development_workstreams WHERE id=NEW.front_id FOR SHARE;
 IF NOT FOUND OR w.code<>'CRM-SA' OR w.kind<>'frente' OR w.status IN ('concluido','bloqueado') OR w.result_assessment<>'nao_avaliado' OR NOT EXISTS(
 SELECT 1 FROM public.nucleo_expectation_decisions d JOIN public.nucleo_manager_expectations e ON e.id=d.expectation_id
 JOIN public.nucleo_development_workstreams m ON m.id=e.module_id AND m.kind='modulo' AND m.code='CRM' AND m.parent_id IS NULL
 WHERE d.front_id=w.id AND d.decision='aprovar' AND w.parent_id=m.id AND d.proposal->>'code'=w.code AND w.user_need=e.original_text AND w.expected_result=d.proposal->>'expected_result')
 THEN RAISE EXCEPTION 'EXP04 front or original decision invalid' USING ERRCODE='42501'; END IF;
 SELECT * INTO h FROM public.nucleo_development_events WHERE (NEW.act IN ('avaliar_s1','autorizar_implantacao_s1') OR id=NEW.delivery_event_id) AND workstream_id=w.id AND event_type='alterado'
 AND registration_origin='administrativo_lovable' AND registration_request_id='e0040100-89d4-4b0f-91b4-2c5fe9747d06'
 AND registration_reference='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7326748624';
 IF NOT FOUND OR btrim(w.achieved_result)='' OR btrim(w.result_evidence)='' OR h.after_state->>'achieved_result' IS DISTINCT FROM w.achieved_result OR h.after_state->>'result_evidence' IS DISTINCT FROM w.result_evidence OR h.after_state->>'expected_result' IS DISTINCT FROM w.expected_result
 THEN RAISE EXCEPTION 'EXP04 exact S0 delivery required' USING ERRCODE='42501'; END IF;
 NEW.decided_by:=auth.uid(); NEW.decided_at:=clock_timestamp();
 IF NEW.act='avaliar_s0' THEN
  NEW.scope:='';
 ELSIF NEW.act='autorizar_s1' THEN
  IF NEW.outcome<>'autorizado' OR NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts a WHERE a.front_id=w.id AND a.act='avaliar_s0' AND a.outcome='atendido' AND a.delivery_event_id=h.id) THEN RAISE EXCEPTION 'EXP04 accepted S0 required' USING ERRCODE='42501'; END IF;
  NEW.scope:='S1 — Desenvolver exclusivamente a integração funcional entre fila prioritária, Inbox, Assistente CRM, sugestões de resposta/Resultado/Próxima Ação e confirmação humana, reaproveitando componentes e escritores existentes. Validar com dados sintéticos, revisão, aprovação, rejeição, contexto insuficiente e invalidação de sugestões; sem efeitos produtivos, novas permissões, S2–S4, OCR, Digital, CA15 ou interferência CRM 10. Implantação produtiva e piloto real exigem decisão específica.';
 ELSIF NEW.act IN ('avaliar_s1','autorizar_implantacao_s1') THEN
  IF (SELECT count(*) FROM public.nucleo_expectation_stage_acts a WHERE a.front_id=w.id AND a.delivery_event_id=h.id AND ((a.act='avaliar_s0' AND a.outcome='atendido') OR (a.act='autorizar_s1' AND a.outcome='autorizado')) AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=a.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL))<>2 THEN
   RAISE EXCEPTION 'EXP04 active S0 and S1 development authorization required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO s1 FROM public.nucleo_development_events WHERE id=NEW.delivery_event_id AND workstream_id=w.id AND event_type='alterado'
   AND registration_origin='administrativo_lovable' AND registration_request_id='59d80c16-7e21-45bc-aea9-cde151900003'
   AND registration_reference='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7390776221'
   AND actor_auth_uid IS NULL;
  IF NOT FOUND OR s1.id=h.id OR s1.after_state->>'expected_result' IS DISTINCT FROM w.expected_result
   OR s1.after_state->>'user_need' IS DISTINCT FROM w.user_need
   OR s1.after_state->>'achieved_result' IS DISTINCT FROM w.achieved_result
   OR s1.after_state->>'result_evidence' IS DISTINCT FROM w.result_evidence
   OR position('8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa' IN coalesce(s1.after_state->>'next_action',''))=0
   OR position('8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa' IN coalesce(w.next_action,''))=0 THEN
   RAISE EXCEPTION 'EXP04 exact pinned S1 delivery required' USING ERRCODE='42501';
  END IF;
  IF NEW.act='avaliar_s1' THEN
   NEW.scope:='';
  ELSE
   IF NEW.outcome<>'autorizado' OR NOT EXISTS(SELECT 1 FROM public.nucleo_expectation_stage_acts a WHERE a.front_id=w.id AND a.act='avaliar_s1' AND a.outcome='atendido' AND a.delivery_event_id=s1.id AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=a.decided_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)) THEN
    RAISE EXCEPTION 'EXP04 accepted S1 required' USING ERRCODE='42501';
   END IF;
   NEW.scope:='S1 — Autorizar integração e publicação controlada exclusivamente do candidato PR #1519 head 8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa, após reconciliação GitHub/main/CI e autoridade, preservados os controles vigentes de segurança e publicação. Alertas de dependências em avaliação paralela pelo especialista competente (#1524); não equivalem a parecer favorável. Contraprova supervisionada sem efeitos comerciais não autorizados. Mudança material de candidato exige nova decisão; sem piloto real, S2–S4, automação ou novas permissões.';
  END IF;
 ELSE RAISE EXCEPTION 'EXP04 invalid act' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nucleo_exp04_guard() FROM PUBLIC,anon,authenticated,service_role;
