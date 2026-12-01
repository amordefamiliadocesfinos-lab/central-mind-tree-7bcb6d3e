-- NUC-CO central V1 candidate. One independent, immutable order and one terminal transition.
-- Existing nucleo_manage capability only; no specialist identity or domain authority.
CREATE TABLE public.nucleo_coordination_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 module_id uuid NOT NULL REFERENCES public.nucleo_development_workstreams(id) ON DELETE RESTRICT,
 workstream_id uuid NOT NULL REFERENCES public.nucleo_development_workstreams(id) ON DELETE RESTRICT,
 title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 180),
 instruction text NOT NULL CHECK (length(btrim(instruction)) BETWEEN 10 AND 6000),
 expected_result text NOT NULL CHECK (length(btrim(expected_result)) BETWEEN 10 AND 4000),
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('baixa','normal','alta','critica')),
 status text NOT NULL DEFAULT 'disponibilizada' CHECK(status IN ('disponibilizada','entregue','bloqueada','cancelada')),
 issued_at timestamptz NOT NULL DEFAULT now(),
 issued_by uuid NOT NULL DEFAULT auth.uid(),
 result text NOT NULL DEFAULT '' CHECK(length(result)<=12000),
 evidence text NOT NULL DEFAULT '' CHECK(length(evidence)<=12000),
 residual text NOT NULL DEFAULT '' CHECK(length(residual)<=6000),
 cancel_reason text NOT NULL DEFAULT '' CHECK(length(cancel_reason)<=2000),
 terminal_at timestamptz,
 terminal_origin text CHECK(terminal_origin IN ('auth_app','administrativo_lovable')),
 terminal_actor uuid,
 return_request uuid UNIQUE,
 CHECK (
  (status='disponibilizada' AND terminal_at IS NULL AND terminal_origin IS NULL AND terminal_actor IS NULL AND return_request IS NULL AND result='' AND evidence='' AND residual='' AND cancel_reason='')
 OR (status IN ('entregue','bloqueada') AND terminal_at IS NOT NULL AND terminal_origin='administrativo_lovable' AND terminal_actor IS NULL AND return_request IS NOT NULL AND length(btrim(result))>0 AND length(btrim(evidence))>0 AND cancel_reason='')
 OR (status='cancelada' AND terminal_at IS NOT NULL AND terminal_origin='auth_app' AND terminal_actor IS NOT NULL AND return_request IS NULL AND result='' AND evidence='' AND residual='' AND length(btrim(cancel_reason))>0)
 )
);
CREATE UNIQUE INDEX nucleo_coordination_one_open_module ON public.nucleo_coordination_orders(module_id) WHERE status='disponibilizada';
CREATE INDEX nucleo_coordination_order_front ON public.nucleo_coordination_orders(workstream_id,issued_at DESC);
ALTER TABLE public.nucleo_coordination_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nucleo_coordination_orders FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.nucleo_coordination_orders TO authenticated;
GRANT INSERT(id,module_id,workstream_id,title,instruction,expected_result,priority) ON public.nucleo_coordination_orders TO authenticated;
GRANT UPDATE(status,cancel_reason) ON public.nucleo_coordination_orders TO authenticated;
CREATE POLICY nucleo_co_read ON public.nucleo_coordination_orders FOR SELECT TO authenticated USING (
 EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL));
CREATE POLICY nucleo_co_issue ON public.nucleo_coordination_orders FOR INSERT TO authenticated WITH CHECK (
 issued_by=(SELECT auth.uid()) AND status='disponibilizada' AND
 EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL));
CREATE POLICY nucleo_co_cancel ON public.nucleo_coordination_orders FOR UPDATE TO authenticated USING (
 status='disponibilizada' AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL))
 WITH CHECK(status='cancelada' AND terminal_actor=(SELECT auth.uid()) AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL));

CREATE FUNCTION public.nucleo_co_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=auth.uid() AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL) THEN RAISE EXCEPTION 'CO issuance requires existing authenticated manager' USING ERRCODE='42501'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.nucleo_development_workstreams root JOIN public.nucleo_development_workstreams f ON f.id=NEW.workstream_id
      LEFT JOIN public.nucleo_development_workstreams p ON p.id=f.parent_id
      WHERE root.id=NEW.module_id AND root.kind='modulo' AND root.parent_id IS NULL AND f.status<>'concluido'
      AND ((f.kind='frente' AND f.parent_id=root.id) OR (f.kind='subfrente' AND p.kind='frente' AND p.parent_id=root.id)))
   THEN RAISE EXCEPTION 'CO invalid module or closed front' USING ERRCODE='42501'; END IF;
   NEW.issued_by:=auth.uid(); NEW.issued_at:=now(); RETURN NEW;
 END IF;
 IF OLD.status<>'disponibilizada' OR (to_jsonb(OLD)-ARRAY['status','result','evidence','residual','cancel_reason','terminal_at','terminal_origin','terminal_actor','return_request']) IS DISTINCT FROM
   (to_jsonb(NEW)-ARRAY['status','result','evidence','residual','cancel_reason','terminal_at','terminal_origin','terminal_actor','return_request'])
 THEN RAISE EXCEPTION 'CO immutable issue or terminal state' USING ERRCODE='42501'; END IF;
 IF auth.uid() IS NOT NULL AND NEW.status='cancelada' THEN
   NEW.terminal_at:=now(); NEW.terminal_origin:='auth_app'; NEW.terminal_actor:=auth.uid();
 ELSIF current_user='postgres' AND session_user='postgres' AND auth.uid() IS NULL AND NEW.status IN ('entregue','bloqueada')
   AND current_setting('nucleo.co_return',true)=NEW.id::text THEN
   NEW.terminal_at:=now(); NEW.terminal_origin:='administrativo_lovable'; NEW.terminal_actor:=NULL;
 ELSE RAISE EXCEPTION 'CO unauthorized transition' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nucleo_co_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER nucleo_co_guard BEFORE INSERT OR UPDATE ON public.nucleo_coordination_orders FOR EACH ROW EXECUTE FUNCTION public.nucleo_co_guard();
CREATE TRIGGER nucleo_co_no_delete BEFORE DELETE ON public.nucleo_coordination_orders FOR EACH ROW EXECUTE FUNCTION public.nucleo_reject_delete_guard();
CREATE TRIGGER nucleo_co_no_truncate BEFORE TRUNCATE ON public.nucleo_coordination_orders FOR EACH STATEMENT EXECUTE FUNCTION nucleo_u06f_private.reject_history_truncate();

CREATE FUNCTION nucleo_u06f_private.register_co_return(p_request uuid,p_order uuid,p_module text,p_front uuid,p_status text,p_result text,p_evidence text,p_residual text)
RETURNS TABLE(order_id uuid,return_status text,confirmation text) LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE w public.nucleo_coordination_orders%ROWTYPE; module_code text;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL OR nullif(current_setting('nucleo.co_return',true),'') IS NOT NULL THEN RAISE EXCEPTION 'CO wrong channel' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_order IS NULL OR p_module IS NULL OR p_front IS NULL OR p_status IS NULL OR p_status NOT IN ('entregue','bloqueada') OR p_result IS NULL OR p_evidence IS NULL OR p_residual IS NULL OR btrim(p_result)='' OR btrim(p_evidence)='' THEN RAISE EXCEPTION 'CO invalid return' USING ERRCODE='22023'; END IF;
 SELECT * INTO w FROM public.nucleo_coordination_orders o WHERE o.id=p_order FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CO order missing' USING ERRCODE='42501'; END IF;
 SELECT code INTO module_code FROM public.nucleo_development_workstreams WHERE id=w.module_id;
 IF module_code IS DISTINCT FROM p_module OR w.workstream_id IS DISTINCT FROM p_front THEN RAISE EXCEPTION 'CO wrong target' USING ERRCODE='42501'; END IF;
 IF w.return_request=p_request AND w.status=p_status AND w.result=p_result AND w.evidence=p_evidence AND w.residual=p_residual THEN
 RETURN QUERY SELECT w.id,w.status,'confirmado_existente'::text; RETURN; END IF;
 IF w.status<>'disponibilizada' THEN RAISE EXCEPTION 'CO terminal order' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.nucleo_development_workstreams WHERE id=w.workstream_id AND status<>'concluido') THEN RAISE EXCEPTION 'CO front closed; reconcile' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=w.issued_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL) THEN RAISE EXCEPTION 'CO issuer authority revoked' USING ERRCODE='42501'; END IF;
 PERFORM set_config('nucleo.co_return',w.id::text,true);
 UPDATE public.nucleo_coordination_orders o SET status=p_status,result=p_result,evidence=p_evidence,residual=p_residual,return_request=p_request WHERE o.id=p_order RETURNING * INTO w;
 PERFORM set_config('nucleo.co_return','',true);
 IF w.status IS DISTINCT FROM p_status OR w.return_request IS DISTINCT FROM p_request OR w.result IS DISTINCT FROM p_result OR w.evidence IS DISTINCT FROM p_evidence OR w.residual IS DISTINCT FROM p_residual OR w.terminal_origin<>'administrativo_lovable' OR w.terminal_actor IS NOT NULL THEN RAISE EXCEPTION 'CO return readback mismatch'; END IF;
 RETURN QUERY SELECT w.id,w.status,'confirmado_por_readback'::text;
END $$;
REVOKE ALL ON FUNCTION nucleo_u06f_private.register_co_return(uuid,uuid,text,uuid,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
