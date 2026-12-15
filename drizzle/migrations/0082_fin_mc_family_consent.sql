-- E02.2 candidate only. Do not apply to production until representative CI, UI and consent review.
-- Existing financial facts, immutable context IDs, RLS and business G3 remain unchanged.
CREATE TABLE fin_mc_private.family_invitations (
 family_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 recipient uuid NOT NULL REFERENCES auth.users(id),
 invited_by uuid NOT NULL REFERENCES auth.users(id),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(family_id,recipient)
);
--> statement-breakpoint
CREATE TABLE fin_mc_private.family_cash_shares (
 family_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 personal_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 granted_by uuid NOT NULL REFERENCES auth.users(id),
 PRIMARY KEY(family_id,personal_id),
 CHECK(family_id<>personal_id)
);
--> statement-breakpoint
ALTER TABLE fin_mc_private.family_invitations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE fin_mc_private.family_cash_shares ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON fin_mc_private.family_invitations,fin_mc_private.family_cash_shares FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

CREATE FUNCTION fin_mc_private.family_human() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR nullif(auth.jwt()->>'client_id','') IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=actor AND is_anonymous IS FALSE)
 THEN RAISE EXCEPTION 'Sessão individual necessária' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.family_human() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

-- Self provisioning only; no caller-supplied owner. Replay is exact, never moves facts.
CREATE FUNCTION public.fin_mc_create_private_context_v1(p_id uuid,p_name text,p_model text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=fin_mc_private.family_human(); clean text:=btrim(p_name);
BEGIN
 IF p_id IS NULL OR clean IS NULL OR length(clean) NOT BETWEEN 1 AND 120
 OR p_model IS NULL OR p_model NOT IN ('personal','family')
 THEN RAISE EXCEPTION 'Contexto inválido' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('fin_mc_self_context:'||actor::text,0));
 IF EXISTS(SELECT 1 FROM public.financial_contexts WHERE id=p_id) THEN
  IF EXISTS(SELECT 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
    WHERE c.id=p_id AND c.name=clean AND c.model=p_model AND c.policy='standard' AND c.active
    AND m.auth_user_id=actor AND m.active AND m.access_level='owner') THEN RETURN p_id; END IF;
  RAISE EXCEPTION 'Contexto em conflito' USING ERRCODE='23505';
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
   WHERE c.model=p_model AND c.active AND m.auth_user_id=actor AND m.active AND m.access_level='owner')
 THEN RAISE EXCEPTION 'Contexto próprio já existe' USING ERRCODE='23505'; END IF;
 INSERT INTO public.financial_contexts(id,name,model,policy) VALUES(p_id,clean,p_model,'standard');
 INSERT INTO public.financial_context_members(context_id,auth_user_id,access_level) VALUES(p_id,actor,'owner');
 RETURN p_id;
END $$;
--> statement-breakpoint

-- Invitation addressed to an already authenticated account identity. No membership until acceptance.
CREATE FUNCTION public.fin_mc_family_invite_v1(p_family uuid,p_recipient uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=fin_mc_private.family_human();
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('fin_mc_family:'||p_family::text,0));
 IF p_recipient IS NULL OR p_recipient=actor OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_recipient AND is_anonymous IS FALSE)
 OR NOT EXISTS(SELECT 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
  WHERE c.id=p_family AND c.model='family' AND c.policy='standard' AND c.active AND m.auth_user_id=actor AND m.active AND m.access_level='owner')
 THEN RAISE EXCEPTION 'Convite não autorizado' USING ERRCODE='42501'; END IF;
 INSERT INTO fin_mc_private.family_invitations(family_id,recipient,invited_by,expires_at)
 VALUES(p_family,p_recipient,actor,now()+interval '7 days')
 ON CONFLICT(family_id,recipient) DO UPDATE SET invited_by=excluded.invited_by,expires_at=excluded.expires_at;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_family_pending_invites_v1()
RETURNS TABLE(family_id uuid,family_name text,expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=fin_mc_private.family_human();
BEGIN
 RETURN QUERY SELECT i.family_id,c.name,i.expires_at FROM fin_mc_private.family_invitations i
 JOIN public.financial_contexts c ON c.id=i.family_id
 JOIN public.financial_context_members m ON m.context_id=c.id AND m.auth_user_id=i.invited_by
 WHERE i.recipient=actor AND i.expires_at>now() AND c.active AND c.model='family' AND c.policy='standard'
 AND m.active AND m.access_level='owner';
END $$;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_family_accept_v1(p_family uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=fin_mc_private.family_human();
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('fin_mc_family:'||p_family::text,0));
 DELETE FROM fin_mc_private.family_invitations i USING public.financial_contexts c,public.financial_context_members m
 WHERE i.family_id=p_family AND i.recipient=actor AND i.expires_at>now() AND c.id=i.family_id
 AND c.active AND c.model='family' AND c.policy='standard' AND m.context_id=c.id AND m.auth_user_id=i.invited_by AND m.active AND m.access_level='owner';
 IF NOT FOUND THEN RAISE EXCEPTION 'Convite indisponível' USING ERRCODE='42501'; END IF;
 INSERT INTO public.financial_context_members(context_id,auth_user_id,access_level)
 VALUES(p_family,actor,'viewer') ON CONFLICT(context_id,auth_user_id) DO UPDATE SET active=true;
END $$;
--> statement-breakpoint
-- Explicit sharing of registered bank/cash totals only. No write access or raw entries are granted.
CREATE FUNCTION public.fin_mc_family_share_cash_v1(p_family uuid,p_personal uuid,p_enable boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=fin_mc_private.family_human();
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('fin_mc_family:'||p_family::text,0));
 IF p_enable IS NULL OR NOT EXISTS(SELECT 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
  WHERE c.id=p_personal AND c.active AND c.model='personal' AND c.policy='standard' AND m.auth_user_id=actor AND m.active AND m.access_level='owner')
 THEN RAISE EXCEPTION 'Compartilhamento não autorizado' USING ERRCODE='42501'; END IF;
 IF NOT p_enable THEN
  DELETE FROM fin_mc_private.family_cash_shares WHERE family_id=p_family AND personal_id=p_personal AND granted_by=actor; RETURN;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
  WHERE c.id=p_family AND c.active AND c.model='family' AND c.policy='standard' AND m.auth_user_id=actor AND m.active)
 THEN RAISE EXCEPTION 'Família não autorizada' USING ERRCODE='42501'; END IF;
 INSERT INTO fin_mc_private.family_cash_shares(family_id,personal_id,granted_by) VALUES(p_family,p_personal,actor)
 ON CONFLICT(family_id,personal_id) DO NOTHING;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_family_cash_position_v1(p_family uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=fin_mc_private.family_human(); result jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
  WHERE c.id=p_family AND c.active AND c.model='family' AND c.policy='standard' AND m.auth_user_id=actor AND m.active)
 THEN RAISE EXCEPTION 'Família não autorizada' USING ERRCODE='42501'; END IF;
 WITH scope AS (
  SELECT p_family AS id UNION
  SELECT s.personal_id FROM fin_mc_private.family_cash_shares s
  JOIN public.financial_contexts c ON c.id=s.personal_id AND c.active AND c.model='personal' AND c.policy='standard'
  JOIN public.financial_context_members po ON po.context_id=c.id AND po.auth_user_id=s.granted_by AND po.active AND po.access_level='owner'
  JOIN public.financial_context_members fm ON fm.context_id=s.family_id AND fm.auth_user_id=s.granted_by AND fm.active
  JOIN auth.users u ON u.id=s.granted_by AND u.is_anonymous IS FALSE
  WHERE s.family_id=p_family
 ), position AS (
  SELECT count(a.id) AS account_count,coalesce(sum(a.current_balance),0) AS cash
  FROM scope s LEFT JOIN public.financial_accounts a ON a.context_id=s.id AND a.is_active AND a.type IN ('banco','caixa')
 )
 SELECT jsonb_build_object('family_id',p_family,'shared_personal_count',(SELECT count(*)-1 FROM scope),
 'account_count',account_count,'registered_cash',cash::text) INTO result FROM position;
 RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_create_private_context_v1(uuid,text,text),public.fin_mc_family_invite_v1(uuid,uuid),public.fin_mc_family_pending_invites_v1(),public.fin_mc_family_accept_v1(uuid),public.fin_mc_family_share_cash_v1(uuid,uuid,boolean),public.fin_mc_family_cash_position_v1(uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_create_private_context_v1(uuid,text,text),public.fin_mc_family_invite_v1(uuid,uuid),public.fin_mc_family_pending_invites_v1(),public.fin_mc_family_accept_v1(uuid),public.fin_mc_family_share_cash_v1(uuid,uuid,boolean),public.fin_mc_family_cash_position_v1(uuid) TO authenticated;
--> statement-breakpoint

-- Remove a pending invite or revoke another member; an invited member may leave.
-- Shared cash is immediately excluded and consent is not revived by rejoining.
CREATE FUNCTION public.fin_mc_family_remove_v1(p_family uuid,p_member uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=fin_mc_private.family_human();
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('fin_mc_family:'||p_family::text,0));
 IF p_member IS NULL OR NOT EXISTS(SELECT 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
 WHERE c.id=p_family AND c.active AND c.model='family' AND c.policy='standard' AND m.auth_user_id=actor AND m.active
 AND (m.access_level='owner' OR p_member=actor))
 OR EXISTS(SELECT 1 FROM public.financial_context_members m WHERE m.context_id=p_family AND m.auth_user_id=p_member AND m.access_level='owner')
 THEN RAISE EXCEPTION 'Remoção não autorizada' USING ERRCODE='42501'; END IF;
 DELETE FROM fin_mc_private.family_invitations WHERE family_id=p_family AND recipient=p_member;
 DELETE FROM fin_mc_private.family_cash_shares WHERE family_id=p_family AND granted_by=p_member;
 UPDATE public.financial_context_members SET active=false WHERE context_id=p_family AND auth_user_id=p_member AND access_level<>'owner';
END $$;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_family_members_v1(p_family uuid)
RETURNS TABLE(member_id uuid,access_level text,member_state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=fin_mc_private.family_human();
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
 WHERE c.id=p_family AND c.active AND c.model='family' AND c.policy='standard' AND m.auth_user_id=actor AND m.active AND m.access_level='owner')
 THEN RAISE EXCEPTION 'Consulta não autorizada' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT m.auth_user_id,m.access_level,'active'::text FROM public.financial_context_members m WHERE m.context_id=p_family AND m.active
 UNION ALL SELECT i.recipient,'viewer'::text,'invited'::text FROM fin_mc_private.family_invitations i WHERE i.family_id=p_family AND i.expires_at>now()
 AND NOT EXISTS(SELECT 1 FROM public.financial_context_members m WHERE m.context_id=p_family AND m.auth_user_id=i.recipient AND m.active);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_family_remove_v1(uuid,uuid),public.fin_mc_family_members_v1(uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_family_remove_v1(uuid,uuid),public.fin_mc_family_members_v1(uuid) TO authenticated;
--> statement-breakpoint

-- Return only the caller's own authorized contexts and explicitly granted shares.
CREATE FUNCTION public.fin_mc_family_access_v1()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=fin_mc_private.family_human();
BEGIN
 RETURN jsonb_build_object('actor_id',actor,'contexts',coalesce((
 SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'model',c.model,'access_level',m.access_level) ORDER BY c.name,c.id)
 FROM public.financial_contexts c JOIN public.financial_context_members m ON c.id=m.context_id
 WHERE m.auth_user_id=actor AND m.active AND c.active AND c.policy='standard' AND c.model IN ('family','personal')
 ),'[]'::jsonb),'shares',coalesce((
 SELECT jsonb_agg(jsonb_build_object('family_id',s.family_id,'personal_id',s.personal_id))
 FROM fin_mc_private.family_cash_shares s WHERE s.granted_by=actor
 ),'[]'::jsonb));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_family_access_v1() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_family_access_v1() TO authenticated;
