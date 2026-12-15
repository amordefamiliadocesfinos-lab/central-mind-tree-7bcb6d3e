-- EXP04 S1: append-only evolution. Candidate for native Cloud migration only after validation.
-- No production DML; the security pin intentionally stays closed pending real qualification.
ALTER TABLE public.nucleo_expectation_stage_acts DROP CONSTRAINT nucleo_expectation_stage_acts_act_check,
 DROP CONSTRAINT nucleo_expectation_stage_acts_check;
ALTER TABLE public.nucleo_expectation_stage_acts ADD CONSTRAINT nucleo_expectation_stage_acts_act_check CHECK(act IN ('avaliar_s0','autorizar_s1','avaliar_s1','autorizar_implantacao_s1')),
 ADD CONSTRAINT nucleo_expectation_stage_acts_check CHECK((act IN ('avaliar_s0','avaliar_s1') AND outcome IN ('atendido','parcialmente_atendido','nao_atendido') AND scope='') OR (act IN ('autorizar_s1','autorizar_implantacao_s1') AND outcome='autorizado' AND btrim(scope)<>''));
CREATE OR REPLACE FUNCTION public.nucleo_exp04_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w public.nucleo_development_workstreams%ROWTYPE; h public.nucleo_development_events%ROWTYPE; s1 public.nucleo_development_events%ROWTYPE;
-- Release pin remains NULL until a competent security disposition for this exact candidate is verified.
 security_event uuid := NULL;
BEGIN
 IF TG_OP<>'INSERT' OR auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=auth.uid() AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'EXP04 manager and immutable insert required' USING ERRCODE='42501'; END IF;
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
   IF security_event IS NULL OR NOT EXISTS(SELECT 1 FROM public.nucleo_development_events e WHERE e.id=security_event AND e.workstream_id=w.id AND e.event_type='alterado' AND e.registration_origin='administrativo_lovable' AND e.registration_reference IS NOT NULL AND e.after_state->>'expected_result'=w.expected_result AND position('8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa' IN coalesce(e.after_state->>'next_action',''))>0) THEN
    RAISE EXCEPTION 'EXP04 security disposition pending' USING ERRCODE='42501';
   END IF;
   NEW.scope:='S1 — Autorizar integração e publicação controlada exclusivamente do candidato PR #1519 head 8b9fc6ab6d4cfb8132bb45542d62e3b136dd0dfa, após reconciliação GitHub/main/CI, segurança e autoridade. Evidência de segurança: '||security_event::text||'. Contraprova supervisionada sem efeitos comerciais não autorizados. Mudança material de candidato exige nova decisão; sem piloto real, S2–S4, automação ou novas permissões.';
  END IF;
 ELSE RAISE EXCEPTION 'EXP04 invalid act' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nucleo_exp04_guard() FROM PUBLIC,anon,authenticated,service_role;
