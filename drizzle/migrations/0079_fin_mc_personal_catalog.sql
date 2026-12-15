-- E02.1.3 candidate: validate on representative disposable Core before migration.
-- Reuse canonical accounts/categories; no grants to agents, no new context or financial facts.
CREATE FUNCTION fin_mc_private.personal_catalog_owner(p_context uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR nullif(auth.jwt()->>'client_id','') IS NOT NULL OR p_context IS NULL THEN
  RAISE EXCEPTION 'Cadastro pessoal não autorizado' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON m.context_id=c.id
 JOIN auth.users u ON u.id=m.auth_user_id
 WHERE c.id=p_context AND c.active AND c.model='personal' AND c.policy='standard'
 AND m.auth_user_id=auth.uid() AND m.active AND m.access_level='owner' AND u.is_anonymous IS FALSE
 FOR SHARE OF c,m,u;
 IF NOT FOUND THEN RAISE EXCEPTION 'Cadastro pessoal não autorizado' USING ERRCODE='42501'; END IF;
 -- Serialize only catalog creates within this context.
 PERFORM pg_advisory_xact_lock(hashtextextended('fin_mc_personal_catalog:'||p_context::text,0));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.personal_catalog_owner(uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_personal_create_account_v1(p_context uuid,p_id uuid,p_name text,p_type text,p_initial numeric,p_opening date,p_bank text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE prior public.financial_accounts%ROWTYPE; clean_name text:=btrim(p_name); clean_bank text:=nullif(btrim(p_bank),'');
BEGIN
 PERFORM fin_mc_private.personal_catalog_owner(p_context);
 IF p_id IS NULL OR clean_name IS NULL OR length(clean_name) NOT BETWEEN 1 AND 120
 OR p_type IS NULL OR p_type NOT IN ('banco','caixa','cartao') OR p_initial IS NULL
 OR p_initial::text IN ('NaN','Infinity','-Infinity') OR abs(p_initial)>999999999999.99 OR trunc(p_initial,2)<>p_initial
 OR length(coalesce(clean_bank,''))>120
 OR (p_type='cartao' AND (p_initial<>0 OR p_opening IS NOT NULL))
 OR (p_type IN ('banco','caixa') AND (p_opening IS NULL OR NOT isfinite(p_opening) OR p_opening>current_date))
 OR (p_type='caixa' AND clean_bank IS NOT NULL)
 THEN RAISE EXCEPTION 'Dados de cadastro inválidos' USING ERRCODE='22023'; END IF;
 SELECT * INTO prior FROM public.financial_accounts WHERE id=p_id AND context_id=p_context;
 IF FOUND THEN
  IF prior.name IS DISTINCT FROM clean_name OR prior.type IS DISTINCT FROM p_type OR prior.initial_balance IS DISTINCT FROM p_initial
   OR prior.balance_opening_date IS DISTINCT FROM p_opening OR prior.bank_name IS DISTINCT FROM clean_bank
  THEN RAISE EXCEPTION 'Identificador de cadastro em conflito' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('id',p_id,'context_id',p_context,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id=p_context AND lower(btrim(name))=lower(clean_name))
 THEN RAISE EXCEPTION 'Nome de conta já cadastrado neste contexto' USING ERRCODE='23505'; END IF;
 INSERT INTO public.financial_accounts(id,context_id,name,type,initial_balance,current_balance,balance_opening_date,bank_name)
 VALUES(p_id,p_context,clean_name,p_type,p_initial,p_initial,p_opening,clean_bank);
 RETURN jsonb_build_object('id',p_id,'context_id',p_context,'replayed',false);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_personal_create_account_v1(uuid,uuid,text,text,numeric,date,text) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_personal_create_account_v1(uuid,uuid,text,text,numeric,date,text) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_personal_create_category_v1(p_context uuid,p_id uuid,p_name text,p_type text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE prior public.financial_categories%ROWTYPE; clean_name text:=btrim(p_name);
BEGIN
 PERFORM fin_mc_private.personal_catalog_owner(p_context);
 IF p_id IS NULL OR clean_name IS NULL OR length(clean_name) NOT BETWEEN 1 AND 120 OR p_type IS NULL OR p_type NOT IN ('pagar','receber','ambos')
 THEN RAISE EXCEPTION 'Categoria inválida' USING ERRCODE='22023'; END IF;
 SELECT * INTO prior FROM public.financial_categories WHERE id=p_id AND context_id=p_context;
 IF FOUND THEN
  IF prior.name IS DISTINCT FROM clean_name OR prior.type IS DISTINCT FROM p_type
  THEN RAISE EXCEPTION 'Identificador de cadastro em conflito' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('id',p_id,'context_id',p_context,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_categories WHERE context_id=p_context AND type=p_type AND lower(btrim(name))=lower(clean_name))
 THEN RAISE EXCEPTION 'Categoria já cadastrada neste contexto' USING ERRCODE='23505'; END IF;
 INSERT INTO public.financial_categories(id,context_id,name,type) VALUES(p_id,p_context,clean_name,p_type);
 RETURN jsonb_build_object('id',p_id,'context_id',p_context,'replayed',false);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_personal_create_category_v1(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_personal_create_category_v1(uuid,uuid,text,text) TO authenticated;
