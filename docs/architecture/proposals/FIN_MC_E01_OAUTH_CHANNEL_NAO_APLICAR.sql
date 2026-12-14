-- Candidate for the existing Painel Central OAuth/MCP channel. No production grants.
-- Apply only to a disposable fixture with the context/import/reconciliation candidates.
-- The OAuth client comes from the verified JWT and its Auth session, never tool arguments.
CREATE TABLE fin_mc_private.oauth_agent_bindings (
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 oauth_client_id uuid NOT NULL REFERENCES auth.oauth_clients(id),
 agent_id uuid NOT NULL UNIQUE,
 active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(actor_id,oauth_client_id)
);
ALTER TABLE fin_mc_private.oauth_agent_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_mc_private.oauth_agent_bindings FROM PUBLIC,anon,authenticated;
CREATE FUNCTION fin_mc_private.oauth_agent_identity()
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); client uuid; session_uuid uuid; agent uuid;
BEGIN
 IF actor IS NULL OR nullif(auth.jwt()->>'client_id','') IS NULL OR nullif(auth.jwt()->>'session_id','') IS NULL
 THEN RAISE EXCEPTION 'Canal OAuth não autorizado' USING ERRCODE='42501'; END IF;
 BEGIN
  client:=(auth.jwt()->>'client_id')::uuid;
  session_uuid:=(auth.jwt()->>'session_id')::uuid;
 EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'Identidade OAuth inválida' USING ERRCODE='42501'; END;
 SELECT b.agent_id INTO agent FROM fin_mc_private.oauth_agent_bindings b
 JOIN auth.users u ON u.id=b.actor_id
 JOIN auth.oauth_clients c ON c.id=b.oauth_client_id
 JOIN auth.sessions s ON s.id=session_uuid AND s.user_id=b.actor_id AND s.oauth_client_id=b.oauth_client_id
 JOIN auth.oauth_consents o ON o.user_id=b.actor_id AND o.client_id=b.oauth_client_id
 WHERE b.actor_id=actor AND b.oauth_client_id=client AND b.active AND u.is_anonymous IS FALSE
 AND c.deleted_at IS NULL AND o.revoked_at IS NULL AND (s.not_after IS NULL OR s.not_after>now())
 FOR SHARE OF b,u,c,s,o;
 IF agent IS NULL THEN RAISE EXCEPTION 'Mandato OAuth indisponível' USING ERRCODE='42501'; END IF;
 RETURN agent;
END $$;
REVOKE ALL ON FUNCTION fin_mc_private.oauth_agent_identity() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION fin_mc_private.oauth_import_agent(p_context uuid,p_account uuid,p_kind text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE agent uuid;
BEGIN
 agent:=fin_mc_private.oauth_agent_identity();
 PERFORM 1 FROM public.financial_context_members m WHERE m.context_id=p_context AND m.auth_user_id=auth.uid()
 AND m.active AND m.access_level IN ('owner','editor') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Usuário delegado sem acesso ao contexto' USING ERRCODE='42501'; END IF;
 PERFORM fin_mc_private.import_scope(p_context,p_account,p_kind,agent);
 RETURN agent;
END $$;
REVOKE ALL ON FUNCTION fin_mc_private.oauth_import_agent(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

-- Read-only discovery of accounts delegated to the exact OAuth user/client.
CREATE FUNCTION public.fin_mc_oauth_references_v1()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE agent uuid; result jsonb;
BEGIN
 agent:=fin_mc_private.oauth_agent_identity();
 SELECT jsonb_build_object('accounts',coalesce(jsonb_agg(jsonb_build_object('context_id',c.id,'context_name',c.name,'account_id',a.id,'account_name',a.name,'type',a.type,'current_balance',a.current_balance::text,'allow_bank',g.allow_bank,'allow_card',g.allow_card) ORDER BY c.id,a.id),'[]'::jsonb))
 INTO result FROM fin_mc_private.agent_import_grants g
 JOIN public.financial_contexts c ON c.id=g.context_id AND c.active AND c.policy='standard' AND c.model<>'business'
 JOIN public.financial_accounts a ON a.id=g.account_id AND a.context_id=c.id AND a.is_active
 JOIN public.financial_context_members m ON m.context_id=c.id AND m.auth_user_id=auth.uid() AND m.active AND m.access_level IN ('owner','editor')
 JOIN public.financial_context_members owner_member ON owner_member.context_id=c.id AND owner_member.auth_user_id=g.granted_by AND owner_member.active AND owner_member.access_level='owner'
 JOIN auth.users grantor ON grantor.id=g.granted_by AND grantor.is_anonymous IS FALSE
 WHERE g.agent_id=agent AND g.active AND ((a.type='banco' AND g.allow_bank) OR (a.type='cartao' AND g.allow_card));
 RETURN result||jsonb_build_object('categories',(
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',cat.id,'name',cat.name,'type',cat.type,'context_id',cat.context_id) ORDER BY cat.context_id,cat.name,cat.id),'[]'::jsonb)
  FROM public.financial_categories cat WHERE cat.is_active AND EXISTS(
   SELECT 1 FROM jsonb_array_elements(result->'accounts') x WHERE (x->>'context_id')::uuid=cat.context_id)));
END $$;
REVOKE ALL ON FUNCTION public.fin_mc_oauth_references_v1() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fin_mc_oauth_references_v1() TO authenticated;

-- Human UI uses its original candidate functions; OAuth has a dedicated route.
-- The RPC resolves identity and delegates to the SAME kernel in one transaction.
CREATE FUNCTION public.fin_mc_oauth_import_new_v1(p_context uuid,p_account uuid,p_kind text,p_file_name text,p_file_type text,p_file_digest text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE agent uuid;
BEGIN
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 agent:=fin_mc_private.oauth_import_agent(p_context,p_account,p_kind);
 RETURN fin_mc_private.import_new_facts(p_context,p_account,p_kind,p_file_name,p_file_type,p_file_digest,p_rows,agent);
END $$;
REVOKE ALL ON FUNCTION public.fin_mc_oauth_import_new_v1(uuid,uuid,text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fin_mc_oauth_import_new_v1(uuid,uuid,text,text,text,text,jsonb) TO authenticated;
CREATE FUNCTION public.fin_mc_oauth_reconcile_v1(p_context uuid,p_account uuid,p_mode text,p_target uuid,p_file_name text,p_file_type text,p_file_digest text,p_external text,p_type text,p_description text,p_value numeric,p_date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE agent uuid;
BEGIN
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 agent:=fin_mc_private.oauth_import_agent(p_context,p_account,'bank');
 RETURN fin_mc_private.reconcile_bank_fact(p_context,p_account,p_mode,p_target,p_file_name,p_file_type,p_file_digest,p_external,p_type,p_description,p_value,p_date,agent);
END $$;
REVOKE ALL ON FUNCTION public.fin_mc_oauth_reconcile_v1(uuid,uuid,text,uuid,text,text,text,text,text,text,numeric,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fin_mc_oauth_reconcile_v1(uuid,uuid,text,uuid,text,text,text,text,text,text,numeric,date) TO authenticated;
-- No OAuth binding, grant or client ID seeded here. Real account connection,
-- consent, membership and permission must be validated at activation.

-- Scoped ledger consultation, for comparing a statement to the selected account.
-- Date basis is obligation due date for entries and actual date for movements.
CREATE FUNCTION public.fin_mc_oauth_account_state_v1(p_context uuid,p_account uuid,p_kind text,p_from date,p_to date,p_limit integer DEFAULT 100,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE agent uuid; result jsonb;
BEGIN
 agent:=fin_mc_private.oauth_import_agent(p_context,p_account,p_kind);
 IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_to<p_from OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 300 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Recorte inválido' USING ERRCODE='22023'; END IF;
 SELECT jsonb_build_object('context_id',p_context,'account_id',p_account,'current_balance',a.current_balance::text,'from',p_from,'to',p_to,'limit',p_limit,'offset',p_offset,
 'entries',(SELECT coalesce(jsonb_agg(to_jsonb(e)),'[]'::jsonb) FROM (
 SELECT id,type,description,value::text,value_paid::text,due_date,payment_date,category_id,import_source,import_hash,import_transaction_date,is_conciliated
 FROM public.financial_entries WHERE context_id=p_context AND account_id=p_account AND lifecycle_status='active' AND due_date BETWEEN p_from AND p_to ORDER BY due_date,id LIMIT p_limit OFFSET p_offset) e),
 'movements',(SELECT coalesce(jsonb_agg(to_jsonb(m)),'[]'::jsonb) FROM (
 SELECT x.id,x.entry_id,e.type,x.value::text,x.movement_date,x.import_hash,x.import_external_id,x.import_source
 FROM public.financial_movements x JOIN public.financial_entries e ON e.id=x.entry_id AND e.context_id=x.context_id
 WHERE x.context_id=p_context AND x.account_id=p_account AND e.lifecycle_status='active' AND x.movement_date BETWEEN p_from AND p_to ORDER BY x.movement_date,x.id LIMIT p_limit OFFSET p_offset) m))
 INTO result FROM public.financial_accounts a WHERE a.id=p_account AND a.context_id=p_context;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.fin_mc_oauth_account_state_v1(uuid,uuid,text,date,date,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fin_mc_oauth_account_state_v1(uuid,uuid,text,date,date,integer,integer) TO authenticated;
