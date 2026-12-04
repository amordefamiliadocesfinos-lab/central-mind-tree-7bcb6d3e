-- APENAS LABORATORIO V0.3. Executar dentro de transacao de teste.
DO $guard$
BEGIN
 IF current_database() <> 'fin_e3_disposable' THEN
  RAISE EXCEPTION 'G3 V0.3: somente banco descartavel fin_e3_disposable';
 END IF;
END $guard$;

ALTER TABLE public.app_admin_capabilities
 DROP CONSTRAINT app_admin_capabilities_capability_check,
 ADD CONSTRAINT app_admin_capabilities_capability_check CHECK (
 capability IN ('provision_users','nucleo_manage','shopee_manage_cycle_policy','finance_g3_authorize'));

ALTER TABLE fin_e3_card_private.authorization_requests
 ADD COLUMN authority_capability_id uuid REFERENCES public.app_admin_capabilities(id) ON DELETE SET NULL,
 ADD COLUMN approved_by_auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 ADD COLUMN allow_ordinary boolean NOT NULL DEFAULT false,
 ADD COLUMN allow_reviewed boolean NOT NULL DEFAULT false,
 ADD COLUMN revoked_at timestamptz,
 ADD COLUMN revoked_by_auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE fin_e3_card_private.authorizations
 ADD COLUMN source_request_id uuid REFERENCES fin_e3_card_private.authorization_requests(id) ON DELETE SET NULL;

-- Predicado interno de modelo. NÃO é uma RPC, não autentica uma sessão e
-- não autoriza escrita por si só. Os parâmetros actor/session/time devem vir
-- da identidade e do relógio do servidor na integração futura, nunca do cliente.
-- A confirmação de revisão exata e as verificações do writer 0016 são adicionais.
CREATE FUNCTION fin_e3_card_private.g3_scope_matches_draft(
 p_actor uuid, p_account uuid, p_session uuid, p_operation text, p_at timestamptz
) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog,pg_temp AS $scope$
 SELECT coalesce(p_operation IN ('ordinary','reviewed') AND p_at IS NOT NULL
 AND p_actor IS NOT NULL AND p_account IS NOT NULL AND p_session IS NOT NULL
 AND EXISTS (
   SELECT 1
   FROM fin_e3_card_private.authorizations a
   JOIN fin_e3_card_private.authorization_requests q ON q.id=a.source_request_id
   JOIN public.app_admin_capabilities c ON c.id=q.authority_capability_id
   WHERE a.actor_id=p_actor AND a.account_id=p_account AND a.enabled
     AND a.expires_at>p_at
     AND q.actor_id=a.actor_id AND q.account_id=a.account_id
     AND q.approved_at IS NOT NULL AND q.approved_at<=p_at AND q.revoked_at IS NULL
     AND q.approved_at<q.request_expires_at
     AND q.approved_until=a.expires_at AND q.decision_ref=a.decision_ref
     AND nullif(btrim(q.decision_ref),'') IS NOT NULL
     AND c.capability='finance_g3_authorize' AND c.active AND c.revoked_at IS NULL
     AND c.created_at<=q.approved_at
     AND q.approved_by_auth_user_id=c.auth_user_id
     AND ((p_operation='ordinary' AND q.allow_ordinary)
       OR (p_operation='reviewed' AND q.allow_reviewed AND q.session_id=p_session))
 ),false);
$scope$;
REVOKE ALL ON FUNCTION fin_e3_card_private.g3_scope_matches_draft(uuid,uuid,uuid,text,timestamptz) FROM PUBLIC;
REVOKE ALL ON SCHEMA fin_e3_card_private FROM PUBLIC;
-- Em particular, não modificar os ACLs existentes de authenticated, anon ou
-- service_role no produto. Este arquivo não é uma migration de produção.
