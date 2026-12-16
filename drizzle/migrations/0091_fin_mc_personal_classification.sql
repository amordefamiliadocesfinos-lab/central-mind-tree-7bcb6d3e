-- FIN-MC E03.3: classification of an existing ordinary personal entry.
-- No new financial fact, movement, payment, account or context.
CREATE FUNCTION public.fin_mc_personal_classify_entry_v1(p_context uuid,p_entry uuid,p_expected_category uuid,p_category uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); e public.financial_entries%ROWTYPE;
BEGIN
 IF actor IS NULL OR nullif(auth.jwt()->>'client_id','') IS NOT NULL OR p_context IS NULL OR p_entry IS NULL
 THEN RAISE EXCEPTION 'Classificação não autorizada' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.financial_contexts c WHERE c.id=p_context AND c.active AND c.model='personal' AND c.policy='standard' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Classificação não autorizada' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.financial_context_members m JOIN auth.users u ON u.id=m.auth_user_id
 WHERE m.context_id=p_context AND m.auth_user_id=actor AND m.active AND m.access_level IN ('owner','editor') AND u.is_anonymous IS FALSE FOR SHARE OF m,u;
 IF NOT FOUND AND NOT fin_mc_private.admin_manage_write(p_context,'classify_entry')
 THEN RAISE EXCEPTION 'Classificação não autorizada' USING ERRCODE='42501'; END IF;
 SELECT * INTO e FROM public.financial_entries WHERE id=p_entry AND context_id=p_context AND lifecycle_status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Lançamento indisponível' USING ERRCODE='42501'; END IF;
 IF e.type NOT IN ('pagar','receber') THEN RAISE EXCEPTION 'Tipo de lançamento inválido' USING ERRCODE='22023'; END IF;
 IF p_category IS NOT NULL THEN
  PERFORM 1 FROM public.financial_categories c WHERE c.id=p_category AND c.context_id=p_context AND c.is_active AND c.type IN(e.type,'ambos') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Categoria incompatível ou indisponível' USING ERRCODE='42501'; END IF;
 END IF;
 -- Retry of the same desired state is harmless; stale conflicting changes are rejected.
 IF e.category_id IS NOT DISTINCT FROM p_category THEN
  RETURN jsonb_build_object('context_id',p_context,'entry_id',p_entry,'category_id',p_category,'changed',false);
 END IF;
 IF e.category_id IS DISTINCT FROM p_expected_category THEN
  RAISE EXCEPTION 'Categoria alterada; consulte novamente' USING ERRCODE='40001';
 END IF;
 -- Existing guards remain authoritative, including composite transfer/card allocations.
 UPDATE public.financial_entries SET category_id=p_category,updated_at=now()
 WHERE id=p_entry AND context_id=p_context;
 RETURN jsonb_build_object('context_id',p_context,'entry_id',p_entry,'category_id',p_category,'changed',true);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_personal_classify_entry_v1(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_personal_classify_entry_v1(uuid,uuid,uuid,uuid) TO authenticated;
