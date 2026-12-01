-- EXP03 candidate; native migration only after CI.
CREATE TABLE public.nucleo_expectation_decisions (
 expectation_id uuid PRIMARY KEY REFERENCES public.nucleo_manager_expectations(id) ON DELETE RESTRICT,
 return_request uuid NOT NULL,
 decision text NOT NULL CHECK(decision IN ('aprovar','refinar','recusar')),
 note text NOT NULL CHECK(length(btrim(note))>=10 AND length(note)<=4000),
 proposal jsonb NOT NULL DEFAULT '{}'::jsonb,
 front_id uuid UNIQUE REFERENCES public.nucleo_development_workstreams(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 decided_by uuid NOT NULL DEFAULT auth.uid(),
 decided_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((decision='aprovar' AND front_id=expectation_id AND front_id IS NOT NULL) OR (decision<>'aprovar' AND front_id IS NULL AND proposal='{}'::jsonb))
);
ALTER TABLE public.nucleo_expectation_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nucleo_expectation_decisions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.nucleo_expectation_decisions TO authenticated;
GRANT INSERT(expectation_id,return_request,decision,note,proposal) ON public.nucleo_expectation_decisions TO authenticated;
CREATE POLICY nucleo_exp03_read ON public.nucleo_expectation_decisions FOR SELECT TO authenticated USING (
 EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL));
CREATE POLICY nucleo_exp03_insert ON public.nucleo_expectation_decisions FOR INSERT TO authenticated WITH CHECK (
 decided_by=(SELECT auth.uid()) AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL));
CREATE FUNCTION public.nucleo_exp03_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE module_code text; k text; lim integer;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'EXP03 immutable decision' USING ERRCODE='42501'; END IF;
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=auth.uid() AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'EXP03 manager required' USING ERRCODE='42501'; END IF;
 SELECT m.code INTO module_code FROM public.nucleo_manager_expectations e
 JOIN public.nucleo_coordination_orders o ON o.expectation_id=e.id AND o.id=e.id AND o.module_id=e.module_id
 JOIN public.nucleo_development_workstreams m ON m.id=e.module_id AND m.kind='modulo' AND m.parent_id IS NULL
 WHERE e.id=NEW.expectation_id AND o.status='entregue' AND o.return_request=NEW.return_request
 AND btrim(o.result)<>'' AND btrim(o.evidence)<>'';
 IF NOT FOUND THEN RAISE EXCEPTION 'EXP03 delivered diagnostic required' USING ERRCODE='42501'; END IF;
 NEW.decided_by:=auth.uid(); NEW.decided_at:=now();
 IF NEW.decision='aprovar' THEN
  IF jsonb_typeof(NEW.proposal) IS DISTINCT FROM 'object' OR
   (SELECT count(*) FROM jsonb_object_keys(NEW.proposal))<>7 THEN RAISE EXCEPTION 'EXP03 invalid proposal'; END IF;
  FOREACH k IN ARRAY ARRAY['code','title','specialist','expected_result','map','initial_scope','acceptance'] LOOP
   lim:=CASE k WHEN 'code' THEN 80 WHEN 'title' THEN 180 WHEN 'specialist' THEN 180 WHEN 'map' THEN 8000 ELSE 4000 END;
   IF jsonb_typeof(NEW.proposal->k) IS DISTINCT FROM 'string' OR length(btrim(NEW.proposal->>k))<3 OR length(NEW.proposal->>k)>lim
    THEN RAISE EXCEPTION 'EXP03 incomplete proposal'; END IF;
  END LOOP;
  IF NOT starts_with(NEW.proposal->>'code',module_code||'-') OR (NEW.proposal->>'code') !~ '^[A-Z][A-Z0-9]{0,11}(-[A-Z0-9]{1,12})*$' THEN RAISE EXCEPTION 'EXP03 invalid front code'; END IF;
  NEW.front_id:=NEW.expectation_id;
 ELSE
  NEW.front_id:=NULL;
  IF NEW.proposal<>'{}'::jsonb THEN RAISE EXCEPTION 'EXP03 nonapproval cannot create front'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION public.nucleo_exp03_create_front() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE e public.nucleo_manager_expectations%ROWTYPE;
BEGIN
 IF NEW.decision<>'aprovar' THEN RETURN NULL; END IF;
 SELECT * INTO STRICT e FROM public.nucleo_manager_expectations WHERE id=NEW.expectation_id;
 INSERT INTO public.nucleo_development_workstreams(id,code,parent_id,title,description,kind,status,priority,specialist,next_action,acceptance_criteria,user_need,expected_result,result_source)
 VALUES(NEW.front_id,NEW.proposal->>'code',e.module_id,NEW.proposal->>'title',
 'Mapa candidato — etapas posteriores não autorizadas:'||chr(10)||(NEW.proposal->>'map'),
 'frente','planejado',e.priority,NEW.proposal->>'specialist',
 'Etapa inicial exclusivamente consultiva, autorizada pelo gestor. '||(NEW.proposal->>'initial_scope')||chr(10)||'Não alterar código, dados, permissões ou produção. Demais etapas dependem de decisão expressa.',
 NEW.proposal->>'acceptance',e.original_text,NEW.proposal->>'expected_result',
 'NUC-EXP decisão autenticada '||NEW.expectation_id::text||'; diagnóstico entregue request '||NEW.return_request::text);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.nucleo_exp03_guard(),public.nucleo_exp03_create_front() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER nucleo_exp03_guard BEFORE INSERT OR UPDATE OR DELETE ON public.nucleo_expectation_decisions FOR EACH ROW EXECUTE FUNCTION public.nucleo_exp03_guard();
CREATE TRIGGER nucleo_exp03_create_front AFTER INSERT ON public.nucleo_expectation_decisions FOR EACH ROW EXECUTE FUNCTION public.nucleo_exp03_create_front();
CREATE TRIGGER nucleo_exp03_no_truncate BEFORE TRUNCATE ON public.nucleo_expectation_decisions FOR EACH STATEMENT EXECUTE FUNCTION nucleo_u06f_private.reject_history_truncate();
