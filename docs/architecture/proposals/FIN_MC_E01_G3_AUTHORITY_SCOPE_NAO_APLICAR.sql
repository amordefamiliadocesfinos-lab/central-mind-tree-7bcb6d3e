-- Stage B candidate: the human G3 channel must remain corporate, not inherited by a personal/OAuth user.
-- Existing session_admin conditions remain intact; this adds context membership only.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='session_admin' AND md5(pg_get_functiondef(p.oid))='368f430694791d5387775a53ab682233') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.session_admin'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.session_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT auth.uid() IS NOT NULL AND coalesce(auth.jwt()->>'role','')='authenticated'
 AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.is_anonymous IS FALSE)
 AND public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
 AND nullif(auth.jwt()->>'client_id','') IS NULL
 AND (SELECT count(*) FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active)=1
 AND EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active AND a.role='Administrador' AND a.access_model='legacy');
$function$;
