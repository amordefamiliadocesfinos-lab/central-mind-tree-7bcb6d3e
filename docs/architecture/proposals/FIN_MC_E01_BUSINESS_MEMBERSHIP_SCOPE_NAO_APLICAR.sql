-- Candidate B only, after financial_context_members. Seed existing authority, never infer a new holder.
-- All other real member grants require their existing authorization contract to be verified.
DO $guard$
DECLARE owner_id uuid; n integer;
BEGIN
 SELECT count(*),min(c.auth_user_id::text)::uuid INTO n,owner_id
 FROM public.app_admin_capabilities c JOIN auth.users u ON u.id=c.auth_user_id
 JOIN public.app_users a ON a.auth_user_id=c.auth_user_id
 WHERE c.capability='finance_g3_owner' AND c.active AND c.revoked_at IS NULL
 AND u.is_anonymous IS FALSE AND a.is_active AND a.role='Administrador' AND a.access_model='legacy';
 IF n<>1 OR owner_id IS NULL THEN RAISE EXCEPTION 'Existing unique G3 owner identity not verified'; END IF;
 INSERT INTO public.financial_context_members(context_id,auth_user_id,access_level)
 VALUES ('10000000-0000-4000-8000-000000000001',owner_id,'owner');
END $guard$;
-- Corporate access remains tied to a current active app profile.
CREATE OR REPLACE FUNCTION public.fin_mc_can_access(p_context uuid,p_write boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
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
 );
$$;
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='finance_agent_private' AND p.proname='lock_owner' AND md5(pg_get_functiondef(p.oid))='909a286ee392a4bccbb2c938672dc157') THEN RAISE EXCEPTION 'Legacy definition drift: finance_agent_private.lock_owner'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION finance_agent_private.lock_owner(p_actor uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE cap uuid;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role'
 OR p_actor IS DISTINCT FROM '701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='server owner authority required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_actor AND is_anonymous IS FALSE)
 OR (SELECT count(*) FROM public.app_users WHERE auth_user_id=p_actor AND is_active)<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=p_actor AND is_active AND role='Administrador' AND access_model='legacy')
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner identity inactive'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_context_members m JOIN public.financial_contexts c ON c.id=m.context_id
 WHERE m.auth_user_id=p_actor AND m.active AND m.access_level IN ('owner','editor') AND c.active AND c.model='business' AND c.policy='g3'
 AND c.id='10000000-0000-4000-8000-000000000001'::uuid)
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='business context membership required'; END IF;
 SELECT id INTO cap FROM public.app_admin_capabilities WHERE auth_user_id=p_actor
 AND capability='finance_g3_owner' AND active AND revoked_at IS NULL FOR SHARE;
 IF cap IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner capability inactive'; END IF;
 RETURN cap;
END $function$;
