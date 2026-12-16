-- Candidate E02.4. Do not deploy before CI and explicit operator designation.
-- Administrative authority is distinct from G3, financial ownership and family consent.
CREATE TABLE fin_mc_private.global_finance_admin (
 actor_id uuid PRIMARY KEY REFERENCES auth.users(id),
 active boolean NOT NULL DEFAULT true,
 designated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX fin_mc_single_active_global_finance_admin ON fin_mc_private.global_finance_admin((active)) WHERE active;
--> statement-breakpoint
CREATE TABLE fin_mc_private.admin_managed_contexts (
 context_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 admin_id uuid NOT NULL REFERENCES fin_mc_private.global_finance_admin(actor_id),
 granted_by uuid NOT NULL REFERENCES auth.users(id),
 origin text NOT NULL CHECK(origin IN ('provisioned','holder_grant')),
 active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(context_id,admin_id)
);
--> statement-breakpoint
CREATE TABLE fin_mc_private.global_finance_admin_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 context_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 action text NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE fin_mc_private.global_finance_admin ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE fin_mc_private.admin_managed_contexts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE fin_mc_private.global_finance_admin_audit ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON fin_mc_private.global_finance_admin,fin_mc_private.admin_managed_contexts,fin_mc_private.global_finance_admin_audit FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

CREATE FUNCTION fin_mc_private.is_global_finance_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT auth.uid() IS NOT NULL AND nullif(auth.jwt()->>'client_id','') IS NULL AND EXISTS(
 SELECT 1 FROM fin_mc_private.global_finance_admin g JOIN auth.users u ON u.id=g.actor_id
 JOIN public.app_users a ON a.auth_user_id=g.actor_id
 WHERE g.actor_id=auth.uid() AND g.active AND u.is_anonymous IS FALSE AND a.is_active
 AND a.role='Administrador' AND a.access_model='legacy')
$$;
--> statement-breakpoint
CREATE FUNCTION fin_mc_private.admin_can_manage(p_context uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT fin_mc_private.is_global_finance_admin() AND EXISTS(
 SELECT 1 FROM fin_mc_private.admin_managed_contexts s JOIN public.financial_contexts c ON c.id=s.context_id
 WHERE s.context_id=p_context AND s.admin_id=auth.uid() AND s.active AND c.active
 AND c.policy='standard' AND c.model<>'business'
 AND EXISTS(SELECT 1 FROM public.financial_context_members m JOIN auth.users u ON u.id=m.auth_user_id WHERE m.context_id=c.id AND m.active AND m.access_level='owner' AND u.is_anonymous IS FALSE AND (s.origin='provisioned' OR m.auth_user_id=s.granted_by)))
$$;
--> statement-breakpoint
CREATE FUNCTION fin_mc_private.admin_manage_write(p_context uuid,p_action text) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NOT fin_mc_private.admin_can_manage(p_context) THEN RETURN false; END IF;
 PERFORM 1 FROM fin_mc_private.global_finance_admin g JOIN fin_mc_private.admin_managed_contexts s ON s.admin_id=g.actor_id
 JOIN public.financial_contexts c ON c.id=s.context_id JOIN public.app_users a ON a.auth_user_id=g.actor_id
 JOIN auth.users u ON u.id=g.actor_id
 WHERE g.actor_id=auth.uid() AND g.active AND s.context_id=p_context AND s.active AND c.active
 AND c.policy='standard' AND c.model<>'business' AND a.is_active AND a.role='Administrador' AND a.access_model='legacy' AND u.is_anonymous IS FALSE
 FOR SHARE OF g,s,c,a,u;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO fin_mc_private.global_finance_admin_audit(actor_id,context_id,action) VALUES(auth.uid(),p_context,p_action);
 RETURN true;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.is_global_finance_admin(),fin_mc_private.admin_can_manage(uuid),fin_mc_private.admin_manage_write(uuid,text) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

-- Administrator provisions an empty managed context, never takes over an existing private one.
CREATE FUNCTION public.fin_mc_admin_create_personal_v1(p_id uuid,p_holder uuid,p_name text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); clean text:=btrim(p_name);
BEGIN
 IF NOT fin_mc_private.is_global_finance_admin() OR p_id IS NULL OR p_holder IS NULL OR clean IS NULL OR length(clean) NOT BETWEEN 1 AND 120
 THEN RAISE EXCEPTION 'Administração financeira não autorizada ou dados inválidos' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM fin_mc_private.global_finance_admin g JOIN public.app_users a ON a.auth_user_id=g.actor_id JOIN auth.users u ON u.id=g.actor_id WHERE g.actor_id=actor AND g.active AND a.is_active AND a.role='Administrador' AND a.access_model='legacy' AND u.is_anonymous IS FALSE FOR SHARE OF g,a,u;
 IF NOT FOUND THEN RAISE EXCEPTION 'Autoridade revogada' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('fin_mc_self_context:'||p_holder::text,0));
 IF NOT EXISTS(SELECT 1 FROM auth.users u JOIN public.app_users a ON a.auth_user_id=u.id WHERE u.id=p_holder AND u.is_anonymous IS FALSE AND a.is_active)
 THEN RAISE EXCEPTION 'Titular indisponível' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_contexts WHERE id=p_id) THEN
 IF EXISTS(SELECT 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
 JOIN fin_mc_private.admin_managed_contexts s ON s.context_id=c.id
 WHERE c.id=p_id AND c.name=clean AND c.model='personal' AND c.policy='standard' AND c.active
 AND m.auth_user_id=p_holder AND m.active AND m.access_level='owner' AND s.admin_id=actor AND s.active AND s.origin='provisioned') THEN RETURN p_id; END IF;
 RAISE EXCEPTION 'Contexto em conflito' USING ERRCODE='23505'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id WHERE c.model='personal' AND c.active AND m.auth_user_id=p_holder AND m.active AND m.access_level='owner')
 THEN RAISE EXCEPTION 'Titular já possui contexto; solicite autorização de administração' USING ERRCODE='23505'; END IF;
 INSERT INTO public.financial_contexts(id,name,model,policy) VALUES(p_id,clean,'personal','standard');
 INSERT INTO public.financial_context_members(context_id,auth_user_id,access_level) VALUES(p_id,p_holder,'owner');
 INSERT INTO fin_mc_private.admin_managed_contexts(context_id,admin_id,granted_by,origin) VALUES(p_id,actor,actor,'provisioned');
 INSERT INTO fin_mc_private.global_finance_admin_audit(actor_id,context_id,action) VALUES(actor,p_id,'provision_empty_context');
 RETURN p_id;
END $$;
--> statement-breakpoint
-- Existing private contexts are opt-in; no family sharing or owner membership is modified.
CREATE FUNCTION public.fin_mc_admin_grant_v1(p_context uuid,p_enable boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=fin_mc_private.family_human(); admin uuid;
BEGIN
 IF p_enable IS NULL OR NOT EXISTS(SELECT 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
 WHERE c.id=p_context AND c.active AND c.policy='standard' AND c.model<>'business' AND m.auth_user_id=actor AND m.active AND m.access_level='owner')
 THEN RAISE EXCEPTION 'Titular não autorizado' USING ERRCODE='42501'; END IF;
 IF p_enable THEN
 SELECT g.actor_id INTO admin FROM fin_mc_private.global_finance_admin g JOIN public.app_users a ON a.auth_user_id=g.actor_id
 JOIN auth.users u ON u.id=g.actor_id WHERE g.active AND a.is_active AND a.role='Administrador' AND a.access_model='legacy' AND u.is_anonymous IS FALSE FOR SHARE OF g,a,u;
 IF admin IS NULL THEN RAISE EXCEPTION 'Administrador indisponível' USING ERRCODE='42501'; END IF;
 INSERT INTO fin_mc_private.admin_managed_contexts(context_id,admin_id,granted_by,origin,active)
 VALUES(p_context,admin,actor,'holder_grant',true) ON CONFLICT(context_id,admin_id) DO UPDATE SET active=true,granted_by=actor,origin='holder_grant';
 ELSE
 UPDATE fin_mc_private.admin_managed_contexts SET active=false WHERE context_id=p_context AND active;
 END IF;
 INSERT INTO fin_mc_private.global_finance_admin_audit(actor_id,context_id,action) VALUES(actor,p_context,CASE WHEN p_enable THEN 'holder_grant' ELSE 'holder_revoke' END);
END $$;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_admin_status_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=fin_mc_private.family_human();
BEGIN
 RETURN jsonb_build_object('is_admin',fin_mc_private.is_global_finance_admin(),
 'own_contexts',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'managed',EXISTS(SELECT 1 FROM fin_mc_private.admin_managed_contexts s JOIN fin_mc_private.global_finance_admin g ON g.actor_id=s.admin_id WHERE s.context_id=c.id AND s.active AND g.active)) ORDER BY c.name)
 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
 WHERE c.active AND c.policy='standard' AND c.model<>'business' AND m.auth_user_id=actor AND m.active AND m.access_level='owner'),'[]'::jsonb),
 'managed_contexts',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name) ORDER BY c.name)
 FROM public.financial_contexts c WHERE fin_mc_private.admin_can_manage(c.id)),'[]'::jsonb));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_admin_create_personal_v1(uuid,uuid,text),public.fin_mc_admin_grant_v1(uuid,boolean),public.fin_mc_admin_status_v1() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_admin_create_personal_v1(uuid,uuid,text),public.fin_mc_admin_grant_v1(uuid,boolean),public.fin_mc_admin_status_v1() TO authenticated;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.fin_mc_can_access(p_context uuid, p_write boolean)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
 SELECT 1 FROM public.financial_context_members m
 JOIN public.financial_contexts c ON c.id=m.context_id
 JOIN auth.users u ON u.id=m.auth_user_id
 WHERE m.context_id=p_context AND m.auth_user_id=auth.uid()
 AND m.active AND c.active AND u.is_anonymous IS FALSE
 AND (c.model<>'business' OR EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active))
 AND (nullif(auth.jwt()->>'client_id','') IS NULL OR (
 c.id='10000000-0000-4000-8000-000000000001'::uuid AND NOT p_write
 AND EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active AND a.role='Administrador' AND a.access_model='legacy')))
 AND (NOT p_write OR m.access_level IN ('owner','editor'))
 ) OR fin_mc_private.admin_can_manage(p_context);
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION fin_mc_private.personal_catalog_owner(p_context uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR nullif(auth.jwt()->>'client_id','') IS NOT NULL OR p_context IS NULL THEN
  RAISE EXCEPTION 'Cadastro pessoal não autorizado' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON m.context_id=c.id
 JOIN auth.users u ON u.id=m.auth_user_id
 WHERE c.id=p_context AND c.active AND c.model='personal' AND c.policy='standard'
 AND m.auth_user_id=auth.uid() AND m.active AND m.access_level='owner' AND u.is_anonymous IS FALSE
 FOR SHARE OF c,m,u;
 IF NOT FOUND THEN
  IF NOT EXISTS(SELECT 1 FROM public.financial_contexts c WHERE c.id=p_context AND c.model='personal' AND c.policy='standard' AND c.active) OR NOT fin_mc_private.admin_manage_write(p_context,'personal_catalog') THEN RAISE EXCEPTION 'Cadastro pessoal não autorizado' USING ERRCODE='42501'; END IF;
 END IF;
 -- Serialize only catalog creates within this context.
 PERFORM pg_advisory_xact_lock(hashtextextended('fin_mc_personal_catalog:'||p_context::text,0));
END $function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION fin_mc_private.import_scope(p_context uuid, p_account uuid, p_kind text, p_agent uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
  IF NOT FOUND THEN
   IF NOT fin_mc_private.admin_manage_write(p_context,'import_or_reconcile') THEN RAISE EXCEPTION 'Importação não autorizada neste contexto' USING ERRCODE='42501'; END IF;
   PERFORM 1;
  END IF;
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
END $function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.fin_mc_record_manual_obligation_v1(p_context uuid, p_request uuid, p_type text, p_description text, p_value numeric, p_due date, p_account uuid DEFAULT NULL::uuid, p_category uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE actor uuid:=auth.uid(); payload jsonb; prior public.fin_mc_manual_receipts%ROWTYPE; new_id uuid;
BEGIN
 -- Authorization is determined on the server, never by UI policy or arbitrary actor ID.
 IF actor IS NULL OR nullif(auth.jwt()->>'client_id','') IS NOT NULL OR p_context IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Contexto ou autorização inválida' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON m.context_id=c.id
 JOIN auth.users u ON u.id=m.auth_user_id
 WHERE c.id=p_context AND c.active AND c.policy='standard' AND c.model<>'business'
 AND m.auth_user_id=actor AND m.active AND m.access_level IN ('owner','editor') AND u.is_anonymous IS FALSE
 FOR SHARE OF c,m,u;
 IF NOT FOUND AND NOT fin_mc_private.admin_manage_write(p_context,'manual_obligation') THEN RAISE EXCEPTION 'Operação não autorizada neste contexto' USING ERRCODE='42501'; END IF;
 IF p_type IS NULL OR p_type NOT IN ('pagar','receber') OR p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 500
 OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value>999999999999.99 OR trunc(p_value,2)<>p_value
 OR p_due IS NULL OR NOT isfinite(p_due) THEN RAISE EXCEPTION 'Obrigação inválida' USING ERRCODE='22023'; END IF;
 payload:=jsonb_build_object('type',p_type,'description',btrim(p_description),'value',p_value,'due',p_due,'account',p_account,'category',p_category);
 PERFORM pg_advisory_xact_lock(hashtextextended(p_context::text||actor::text||p_request::text,0));
 SELECT * INTO prior FROM public.fin_mc_manual_receipts r WHERE r.context_id=p_context AND r.actor_id=actor AND r.request_id=p_request;
 IF FOUND THEN
  IF prior.payload<>payload THEN RAISE EXCEPTION 'Requisição já utilizada com outro conteúdo' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('entry_id',prior.entry_id,'context_id',p_context,'replayed',true);
 END IF;
 IF p_account IS NOT NULL THEN
  PERFORM 1 FROM public.financial_accounts a WHERE a.id=p_account AND a.context_id=p_context AND a.is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conta inválida para o contexto' USING ERRCODE='42501'; END IF;
 END IF;
 IF p_category IS NOT NULL THEN
  PERFORM 1 FROM public.financial_categories c WHERE c.id=p_category AND c.context_id=p_context AND c.is_active AND c.type IN(p_type,'ambos') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Categoria inválida para o contexto' USING ERRCODE='42501'; END IF;
 END IF;
 INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,lifecycle_status,is_conciliated)
 VALUES(p_context,p_type,btrim(p_description),p_value,0,p_due,p_due,p_account,p_category,'active',false) RETURNING id INTO new_id;
 INSERT INTO public.fin_mc_manual_receipts(context_id,actor_id,request_id,payload,entry_id) VALUES(p_context,actor,p_request,payload,new_id);
 RETURN jsonb_build_object('entry_id',new_id,'context_id',p_context,'replayed',false);
END $function$;
