-- S4.3 controlled release; existing invoker and administrator check remain unchanged.
DO $release$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.crm_acknowledge_simple_confirmation(uuid,uuid)') AND NOT p.prosecdef AND md5(p.prosrc)='1e8b7985f14a9d90374f62d4168ed16b') THEN
  RAISE EXCEPTION 'CRM S4.3: unexpected function contract';
 END IF;
END
$release$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.crm_acknowledge_simple_confirmation(uuid,uuid) TO authenticated;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.crm_acknowledge_simple_confirmation(uuid,uuid) FROM PUBLIC,anon,service_role;
