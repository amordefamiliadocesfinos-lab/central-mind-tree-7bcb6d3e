-- E01.5 candidate only; requires disposable context foundation.
-- Thin authorized entry point to the SAME financial_entries table; no cash movement.
CREATE TABLE public.fin_mc_manual_receipts (
 context_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 request_id uuid NOT NULL,
 payload jsonb NOT NULL,
 entry_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(context_id,actor_id,request_id),
 FOREIGN KEY(context_id,entry_id) REFERENCES public.financial_entries(context_id,id)
);
ALTER TABLE public.fin_mc_manual_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_mc_manual_receipts FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.fin_mc_record_manual_obligation_v1(
 p_context uuid,p_request uuid,p_type text,p_description text,p_value numeric,
 p_due date,p_account uuid DEFAULT NULL,p_category uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); payload jsonb; prior public.fin_mc_manual_receipts%ROWTYPE; new_id uuid;
BEGIN
 -- Authorization is determined on the server, never by UI policy or arbitrary actor ID.
 IF actor IS NULL OR nullif(auth.jwt()->>'client_id','') IS NOT NULL OR p_context IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Contexto ou autorização inválida' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON m.context_id=c.id
 JOIN auth.users u ON u.id=m.auth_user_id
 WHERE c.id=p_context AND c.active AND c.policy='standard' AND c.model<>'business'
 AND m.auth_user_id=actor AND m.active AND m.access_level IN ('owner','editor') AND u.is_anonymous IS FALSE
 FOR SHARE OF c,m,u;
 IF NOT FOUND THEN RAISE EXCEPTION 'Operação não autorizada neste contexto' USING ERRCODE='42501'; END IF;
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
END $$;
REVOKE ALL ON FUNCTION public.fin_mc_record_manual_obligation_v1(uuid,uuid,text,text,numeric,date,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fin_mc_record_manual_obligation_v1(uuid,uuid,text,text,numeric,date,uuid,uuid) TO authenticated;
-- No authorization or write to the existing business G3 path. No bank/card import,
-- settlement, payment, external action or new context creation in this increment.
