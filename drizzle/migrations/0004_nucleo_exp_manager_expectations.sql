-- NUC-EXP EXP01/02 — PR #1390 (cdabfe30). Literal de scripts/nucleo-exp-schema-candidate.sql blob b4e3e0c3444be647e0f48fe5279dae6e07550a8b.
CREATE TABLE public.nucleo_manager_expectations (
 id uuid PRIMARY KEY,
 module_id uuid NOT NULL REFERENCES public.nucleo_development_workstreams(id) ON DELETE RESTRICT,
 original_text text NOT NULL CHECK(length(btrim(original_text))>=10 AND length(original_text)<=4000),
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('baixa','normal','alta','critica')),
 created_by uuid NOT NULL DEFAULT auth.uid(),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.nucleo_manager_expectations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nucleo_manager_expectations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.nucleo_manager_expectations TO authenticated;
GRANT INSERT(id,module_id,original_text,priority) ON public.nucleo_manager_expectations TO authenticated;
CREATE POLICY nucleo_exp_read ON public.nucleo_manager_expectations FOR SELECT TO authenticated USING (
 EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL));
CREATE POLICY nucleo_exp_insert ON public.nucleo_manager_expectations FOR INSERT TO authenticated WITH CHECK (
 created_by=(SELECT auth.uid()) AND EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=(SELECT auth.uid()) AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL));
CREATE FUNCTION public.nucleo_exp_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'EXP immutable original' USING ERRCODE='42501'; END IF;
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=auth.uid() AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.nucleo_development_workstreams w WHERE w.id=NEW.module_id AND w.kind='modulo' AND w.parent_id IS NULL)
 THEN RAISE EXCEPTION 'EXP invalid manager or module' USING ERRCODE='42501'; END IF;
 NEW.created_by:=auth.uid(); NEW.created_at:=now(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nucleo_exp_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER nucleo_exp_guard BEFORE INSERT OR UPDATE OR DELETE ON public.nucleo_manager_expectations FOR EACH ROW EXECUTE FUNCTION public.nucleo_exp_guard();
CREATE TRIGGER nucleo_exp_no_truncate BEFORE TRUNCATE ON public.nucleo_manager_expectations FOR EACH STATEMENT EXECUTE FUNCTION nucleo_u06f_private.reject_history_truncate();
ALTER TABLE public.nucleo_coordination_orders ADD COLUMN expectation_id uuid REFERENCES public.nucleo_manager_expectations(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX nucleo_exp_one_order ON public.nucleo_coordination_orders(expectation_id) WHERE expectation_id IS NOT NULL;
GRANT INSERT(expectation_id) ON public.nucleo_coordination_orders TO authenticated;
CREATE FUNCTION public.nucleo_exp_order_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE e public.nucleo_manager_expectations%ROWTYPE;
BEGIN
 IF NEW.expectation_id IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO e FROM public.nucleo_manager_expectations WHERE id=NEW.expectation_id;
 IF NOT FOUND OR NEW.id IS DISTINCT FROM e.id OR NEW.module_id IS DISTINCT FROM e.module_id OR NEW.collaboration_id IS NOT NULL
 OR NEW.priority IS DISTINCT FROM e.priority
 OR NEW.title IS DISTINCT FROM 'Diagnóstico de expectativa do gestor'
 OR NEW.instruction IS DISTINCT FROM ('Investigue exclusivamente a expectativa original abaixo, reconcilie patrimônio e mapa, indique frente existente ou proposta de nova, evidências, diferença residual e menor evolução. Não altere código, dados, permissões ou produção. Não autoriza desenvolvimento.'||chr(10)||chr(10)||e.original_text)
 OR NEW.expected_result IS DISTINCT FROM 'Parecer fundamentado com necessidade original preservada, diagnóstico, proposta de frente e mapa incremental, critérios de aceite e próxima decisão do gestor.'
 THEN RAISE EXCEPTION 'EXP order must preserve original and scope' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nucleo_exp_order_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER nucleo_exp_order_guard BEFORE INSERT ON public.nucleo_coordination_orders FOR EACH ROW EXECUTE FUNCTION public.nucleo_exp_order_guard();