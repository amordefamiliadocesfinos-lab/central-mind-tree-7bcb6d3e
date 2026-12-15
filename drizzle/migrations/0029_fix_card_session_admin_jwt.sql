CREATE OR REPLACE FUNCTION fin_e3_card_private.session_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT auth.uid() IS NOT NULL AND coalesce(auth.jwt()->>'role','')='authenticated'
 AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.is_anonymous IS FALSE)
 AND (SELECT count(*) FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active)=1
 AND EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active AND a.role='Administrador' AND a.access_model='legacy');
$function$;