-- FIN-MC V1.2 candidate, disposable database only.
-- One server-side import scope for UI and the authorized chat channel.
-- This is eligibility/authorization, not an import writer or permission to
-- call a legacy unscoped writer. No G3 changes and no real grants seeded.
CREATE SCHEMA fin_mc_private;
REVOKE ALL ON SCHEMA fin_mc_private FROM PUBLIC,anon,authenticated;
CREATE TABLE fin_mc_private.agent_import_grants (
 agent_id uuid NOT NULL,
 context_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 account_id uuid NOT NULL,
 granted_by uuid NOT NULL REFERENCES auth.users(id),
 allow_bank boolean NOT NULL DEFAULT false,
 allow_card boolean NOT NULL DEFAULT false,
 active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(agent_id,context_id,account_id),
 FOREIGN KEY(context_id,account_id) REFERENCES public.financial_accounts(context_id,id),
 CHECK(allow_bank OR allow_card)
);
ALTER TABLE fin_mc_private.agent_import_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_mc_private.agent_import_grants FROM PUBLIC,anon,authenticated;

-- Private common resolver; the outer trusted server channel supplies agent_id
-- only after authenticating its credential and resolving its actual identity.
-- Never use a user/agent ID supplied by an arbitrary chat payload.
CREATE FUNCTION fin_mc_private.import_scope(
 p_context uuid,p_account uuid,p_kind text,p_agent uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_actor uuid:=auth.uid(); v_context public.financial_contexts%ROWTYPE; v_account public.financial_accounts%ROWTYPE;
BEGIN
 IF p_context IS NULL OR p_account IS NULL OR p_kind IS NULL OR p_kind NOT IN ('bank','card') THEN
  RAISE EXCEPTION 'Contexto, conta ou origem inválida' USING ERRCODE='22023';
 END IF;
 SELECT * INTO v_context FROM public.financial_contexts WHERE id=p_context AND active FOR SHARE;
 IF NOT FOUND OR v_context.policy<>'standard' OR v_context.model='business' THEN
  RAISE EXCEPTION 'Contexto não habilitado neste canal' USING ERRCODE='42501';
 END IF;
 SELECT * INTO v_account FROM public.financial_accounts
 WHERE id=p_account AND context_id=p_context AND is_active FOR SHARE;
 IF NOT FOUND OR v_account.type IS DISTINCT FROM (CASE WHEN p_kind='bank' THEN 'banco' ELSE 'cartao' END) THEN
  RAISE EXCEPTION 'Conta não autorizada para esta importação' USING ERRCODE='42501';
 END IF;
 IF p_agent IS NULL THEN
  IF nullif(auth.jwt()->>'client_id','') IS NOT NULL THEN RAISE EXCEPTION 'Use o canal OAuth autorizado' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.financial_context_members m JOIN auth.users u ON u.id=m.auth_user_id
  WHERE m.context_id=p_context AND m.auth_user_id=v_actor AND m.active
   AND m.access_level IN ('owner','editor') AND u.is_anonymous IS FALSE
  FOR SHARE OF m,u;
 ELSE
  -- Grant is specific to an agent, context, account and source kind;
  -- revoked grants and former grantor membership never authorize a replay.
  PERFORM 1 FROM fin_mc_private.agent_import_grants g
  JOIN public.financial_context_members m ON m.context_id=g.context_id AND m.auth_user_id=g.granted_by
  JOIN auth.users u ON u.id=m.auth_user_id
  WHERE g.agent_id=p_agent AND g.context_id=p_context AND g.account_id=p_account AND g.active
   AND m.active AND m.access_level='owner' AND u.is_anonymous IS FALSE
   AND CASE WHEN p_kind='bank' THEN g.allow_bank ELSE g.allow_card END
  FOR SHARE OF g,m,u;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Importação não autorizada neste contexto' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('context_id',p_context,'account_id',p_account,'kind',p_kind,
  'policy','standard','authorization_confirmed',true,'writer_enabled',false);
END $$;
REVOKE ALL ON FUNCTION fin_mc_private.import_scope(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated;

-- UI preflight only. Agent identity cannot be supplied here.
CREATE FUNCTION public.fin_mc_import_scope_v1(p_context uuid,p_account uuid,p_kind text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT fin_mc_private.import_scope(p_context,p_account,p_kind,NULL::uuid)
$$;
REVOKE ALL ON FUNCTION public.fin_mc_import_scope_v1(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fin_mc_import_scope_v1(uuid,uuid,text) TO authenticated;

-- Next: the agent gateway must authenticate its own identity, use this private
-- resolver in the SAME transaction as the scoped import kernel, and log
-- agent identity separately from grantor. No service endpoint exposed here.
-- The future writer must repeat the check under lock, not rely on the UI preview.
