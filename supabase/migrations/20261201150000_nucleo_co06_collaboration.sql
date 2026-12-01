-- CO06: proposals are not authority. Approval uses the existing CO05 authenticated order.
CREATE TABLE public.nucleo_collaboration_requests (
 id uuid PRIMARY KEY,
 source_front_id uuid NOT NULL REFERENCES public.nucleo_development_workstreams(id) ON DELETE RESTRICT,
 target_front_id uuid NOT NULL REFERENCES public.nucleo_development_workstreams(id) ON DELETE RESTRICT,
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 3 AND 180),
 instruction text NOT NULL CHECK(length(btrim(instruction)) BETWEEN 10 AND 6000),
 expected_result text NOT NULL CHECK(length(btrim(expected_result)) BETWEEN 10 AND 4000),
 priority text NOT NULL CHECK(priority IN ('baixa','normal','alta','critica')),
 source_reference text NOT NULL CHECK(source_reference ~ '^https://github[.]com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/[1-9][0-9]*#issuecomment-[1-9][0-9]*$'),
 requested_at timestamptz NOT NULL DEFAULT now(),
 registration_origin text NOT NULL DEFAULT 'administrativo_lovable' CHECK(registration_origin='administrativo_lovable'),
 rejected_at timestamptz,
 rejected_by uuid,
 rejection_reason text NOT NULL DEFAULT '' CHECK(length(rejection_reason)<=2000),
 CHECK(source_front_id<>target_front_id),
 CHECK((rejected_at IS NULL AND rejected_by IS NULL AND rejection_reason='') OR (rejected_at IS NOT NULL AND rejected_by IS NOT NULL AND length(btrim(rejection_reason))>0))
);
ALTER TABLE public.nucleo_collaboration_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nucleo_collaboration_requests FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.nucleo_collaboration_requests TO authenticated;
GRANT UPDATE(rejection_reason) ON public.nucleo_collaboration_requests TO authenticated;
CREATE POLICY nucleo_collab_read ON public.nucleo_collaboration_requests FOR SELECT TO authenticated USING (
 EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL));
CREATE POLICY nucleo_collab_reject ON public.nucleo_collaboration_requests FOR UPDATE TO authenticated USING (
 rejected_at IS NULL AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL))
 WITH CHECK(rejected_at IS NOT NULL AND rejected_by=(SELECT auth.uid()) AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL));

ALTER TABLE public.nucleo_coordination_orders ADD COLUMN collaboration_id uuid REFERENCES public.nucleo_collaboration_requests(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX nucleo_co_single_collaboration ON public.nucleo_coordination_orders(collaboration_id) WHERE collaboration_id IS NOT NULL;
GRANT INSERT(collaboration_id) ON public.nucleo_coordination_orders TO authenticated;

CREATE FUNCTION public.nucleo_collab_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL OR current_setting('nucleo.co06_request',true) IS DISTINCT FROM NEW.id::text
  OR NEW.rejected_at IS NOT NULL OR NEW.rejected_by IS NOT NULL OR NEW.rejection_reason<>'' OR NEW.registration_origin<>'administrativo_lovable'
  THEN RAISE EXCEPTION 'CO06 request channel invalid' USING ERRCODE='42501'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.rejected_at IS NOT NULL OR auth.uid() IS NULL OR length(btrim(NEW.rejection_reason))=0
 OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=auth.uid() AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)
 OR (to_jsonb(OLD)-ARRAY['rejection_reason','rejected_at','rejected_by']) IS DISTINCT FROM (to_jsonb(NEW)-ARRAY['rejection_reason','rejected_at','rejected_by'])
 OR EXISTS(SELECT 1 FROM public.nucleo_coordination_orders o WHERE o.collaboration_id=OLD.id)
 THEN RAISE EXCEPTION 'CO06 request cannot be rejected' USING ERRCODE='42501'; END IF;
 NEW.rejected_at:=now(); NEW.rejected_by:=auth.uid(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nucleo_collab_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER nucleo_collab_guard BEFORE INSERT OR UPDATE ON public.nucleo_collaboration_requests FOR EACH ROW EXECUTE FUNCTION public.nucleo_collab_guard();
CREATE TRIGGER nucleo_collab_no_delete BEFORE DELETE ON public.nucleo_collaboration_requests FOR EACH ROW EXECUTE FUNCTION public.nucleo_reject_delete_guard();
CREATE TRIGGER nucleo_collab_no_truncate BEFORE TRUNCATE ON public.nucleo_collaboration_requests FOR EACH STATEMENT EXECUTE FUNCTION nucleo_u06f_private.reject_history_truncate();

CREATE FUNCTION public.nucleo_collab_order_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE q public.nucleo_collaboration_requests%ROWTYPE;
BEGIN
 IF NEW.collaboration_id IS NULL THEN RETURN NEW; END IF;
 -- Same row lock serializes approval against rejection. Existing CO05 guard and RLS still apply.
 SELECT * INTO q FROM public.nucleo_collaboration_requests c WHERE c.id=NEW.collaboration_id FOR UPDATE;
 IF NOT FOUND OR q.rejected_at IS NOT NULL OR NEW.id IS DISTINCT FROM q.id
 OR NEW.workstream_id IS DISTINCT FROM q.target_front_id OR NEW.title IS DISTINCT FROM q.title
 OR NEW.instruction IS DISTINCT FROM q.instruction OR NEW.expected_result IS DISTINCT FROM q.expected_result OR NEW.priority IS DISTINCT FROM q.priority
 OR NOT EXISTS(SELECT 1 FROM public.nucleo_development_workstreams f JOIN public.nucleo_development_workstreams m ON m.id=f.parent_id WHERE f.id=q.source_front_id AND f.kind='frente' AND f.status<>'concluido' AND m.kind='modulo' AND m.parent_id IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.nucleo_development_workstreams f WHERE f.id=q.target_front_id AND f.kind='frente' AND f.parent_id=NEW.module_id AND f.status<>'concluido')
 THEN RAISE EXCEPTION 'CO06 approval mismatches or request no longer valid' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nucleo_collab_order_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER nucleo_collab_order_guard BEFORE INSERT ON public.nucleo_coordination_orders FOR EACH ROW EXECUTE FUNCTION public.nucleo_collab_order_guard();

CREATE FUNCTION nucleo_u06f_private.register_co_collaboration(p_request uuid,p_source uuid,p_source_code text,p_target uuid,p_target_code text,p_title text,p_instruction text,p_expected text,p_priority text,p_reference text)
RETURNS TABLE(request_id uuid,confirmation text) LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE q public.nucleo_collaboration_requests%ROWTYPE;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL OR nullif(current_setting('nucleo.co06_request',true),'') IS NOT NULL THEN RAISE EXCEPTION 'CO06 wrong channel' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_source IS NULL OR p_target IS NULL OR p_source=p_target OR p_source_code IS NULL OR p_target_code IS NULL
 OR p_title IS NULL OR p_instruction IS NULL OR p_expected IS NULL OR p_priority IS NULL OR p_reference IS NULL
 OR p_reference !~ '^https://github[.]com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/[1-9][0-9]*#issuecomment-[1-9][0-9]*$'
 OR p_priority NOT IN ('baixa','normal','alta','critica') OR length(btrim(p_title)) NOT BETWEEN 3 AND 180 OR length(btrim(p_instruction)) NOT BETWEEN 10 AND 6000 OR length(btrim(p_expected)) NOT BETWEEN 10 AND 4000
 THEN RAISE EXCEPTION 'CO06 invalid request' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('co06:'||p_request::text,0));
 IF NOT EXISTS(SELECT 1 FROM public.nucleo_development_workstreams WHERE id=p_source AND code=p_source_code AND kind='frente')
 OR NOT EXISTS(SELECT 1 FROM public.nucleo_development_workstreams WHERE id=p_target AND code=p_target_code AND kind='frente') THEN RAISE EXCEPTION 'CO06 front identity mismatch' USING ERRCODE='42501'; END IF;
 SELECT * INTO q FROM public.nucleo_collaboration_requests c WHERE c.id=p_request;
 IF FOUND THEN
  IF q.source_front_id IS DISTINCT FROM p_source OR q.target_front_id IS DISTINCT FROM p_target OR q.title IS DISTINCT FROM p_title OR q.instruction IS DISTINCT FROM p_instruction OR q.expected_result IS DISTINCT FROM p_expected OR q.priority IS DISTINCT FROM p_priority OR q.source_reference IS DISTINCT FROM p_reference
  THEN RAISE EXCEPTION 'CO06 divergent request replay' USING ERRCODE='23505'; END IF;
  RETURN QUERY SELECT q.id,'confirmado_existente'::text; RETURN;
 END IF;
 -- Serialize one undecided proposal per ordered pair, without blocking unrelated CO05 orders.
 PERFORM pg_advisory_xact_lock(hashtextextended('co06-pair:'||p_source::text||':'||p_target::text,0));
 IF EXISTS(SELECT 1 FROM public.nucleo_collaboration_requests c WHERE c.source_front_id=p_source AND c.target_front_id=p_target AND c.rejected_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.nucleo_coordination_orders o WHERE o.collaboration_id=c.id AND o.status<>'disponibilizada')) THEN RAISE EXCEPTION 'CO06 existing active request for pair; reconcile' USING ERRCODE='23505'; END IF;
 IF (SELECT count(*) FROM public.nucleo_development_workstreams f JOIN public.nucleo_development_workstreams m ON m.id=f.parent_id WHERE f.id IN (p_source,p_target) AND f.kind='frente' AND f.status<>'concluido' AND m.kind='modulo' AND m.parent_id IS NULL)<>2 THEN RAISE EXCEPTION 'CO06 closed or invalid front' USING ERRCODE='42501'; END IF;
 PERFORM set_config('nucleo.co06_request',p_request::text,true);
 INSERT INTO public.nucleo_collaboration_requests(id,source_front_id,target_front_id,title,instruction,expected_result,priority,source_reference) VALUES(p_request,p_source,p_target,p_title,p_instruction,p_expected,p_priority,p_reference) RETURNING * INTO q;
 PERFORM set_config('nucleo.co06_request','',true);
 IF q.id IS DISTINCT FROM p_request OR q.source_front_id IS DISTINCT FROM p_source OR q.target_front_id IS DISTINCT FROM p_target OR q.title IS DISTINCT FROM p_title OR q.instruction IS DISTINCT FROM p_instruction OR q.expected_result IS DISTINCT FROM p_expected OR q.priority IS DISTINCT FROM p_priority OR q.source_reference IS DISTINCT FROM p_reference OR q.registration_origin<>'administrativo_lovable' OR q.rejected_at IS NOT NULL THEN RAISE EXCEPTION 'CO06 request readback mismatch'; END IF;
 RETURN QUERY SELECT q.id,'confirmado_por_readback'::text;
END $$;
REVOKE ALL ON FUNCTION nucleo_u06f_private.register_co_collaboration(uuid,uuid,text,uuid,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
