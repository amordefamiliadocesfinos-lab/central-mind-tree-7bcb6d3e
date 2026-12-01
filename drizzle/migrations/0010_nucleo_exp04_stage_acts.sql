-- EXP04 pilot: CRM-SA S0 -> S1 only. No automatic authorization.
CREATE TABLE public.nucleo_expectation_stage_acts (
 front_id uuid NOT NULL REFERENCES public.nucleo_expectation_decisions(front_id) ON DELETE RESTRICT,
 act text NOT NULL CHECK(act IN ('avaliar_s0','autorizar_s1')),
 delivery_event_id uuid NOT NULL REFERENCES public.nucleo_development_events(id) ON DELETE RESTRICT,
 outcome text NOT NULL,
 note text NOT NULL CHECK(length(btrim(note))>=10 AND length(note)<=4000),
 scope text NOT NULL DEFAULT '',
 decided_by uuid NOT NULL DEFAULT auth.uid(),
 decided_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(front_id,act),
 CHECK((act='avaliar_s0' AND outcome IN ('atendido','parcialmente_atendido','nao_atendido') AND scope='') OR (act='autorizar_s1' AND outcome='autorizado' AND btrim(scope)<>'')));
ALTER TABLE public.nucleo_expectation_stage_acts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nucleo_expectation_stage_acts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.nucleo_expectation_stage_acts TO authenticated;
GRANT INSERT(front_id,act,delivery_event_id,outcome,note) ON public.nucleo_expectation_stage_acts TO authenticated;
CREATE POLICY nucleo_exp04_read ON public.nucleo_expectation_stage_acts FOR SELECT TO authenticated USING (
 EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL));
CREATE POLICY nucleo_exp04_insert ON public.nucleo_expectation_stage_acts FOR INSERT TO authenticated WITH CHECK (
 decided_by=(SELECT auth.uid()) AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL));
CREATE FUNCTION public.nucleo_exp04_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w public.nucleo_development_workstreams%ROWTYPE; h public.nucleo_development_events%ROWTYPE;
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
 SELECT * INTO h FROM public.nucleo_development_events WHERE id=NEW.delivery_event_id AND workstream_id=w.id AND event_type='alterado'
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
 ELSE RAISE EXCEPTION 'EXP04 invalid act' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nucleo_exp04_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER nucleo_exp04_guard BEFORE INSERT OR UPDATE OR DELETE ON public.nucleo_expectation_stage_acts FOR EACH ROW EXECUTE FUNCTION public.nucleo_exp04_guard();
CREATE TRIGGER nucleo_exp04_no_truncate BEFORE TRUNCATE ON public.nucleo_expectation_stage_acts FOR EACH STATEMENT EXECUTE FUNCTION nucleo_u06f_private.reject_history_truncate();
