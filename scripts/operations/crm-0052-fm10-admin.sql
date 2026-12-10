-- FM-10 | CRM17 S4.3 | 0052 | SQL Editor do backend oficial xkskyutmtlhivvpfxkjg
-- PR #1609; main 82080bcf890a6539b5500489615bdaab6b56ec57; liberação operacional autorizada.
DO $admin0052$
DECLARE
 payload constant text := $payload0052$-- S4.3 controlled release; existing invoker and administrator check remain unchanged.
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
$payload0052$;
 expected_hash constant text := '3290c47cece80517f3aa230bb12cab6f54ffcccdacc8b644e1824b69c9ffd5ca';
 predecessor_hash constant text := '40b21a30292262f4bb00f3b4bdb86113fe7a54461450cc92bb22f839479e78d3';
 target_when constant bigint := 1796918400005;
 previous_when constant bigint := 1796918400004;
 statement_sql text;
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres' THEN RAISE EXCEPTION 'CRM0052: ambiente administrativo inesperado'; END IF;
 IF encode(sha256(convert_to(payload,'UTF8')),'hex') IS DISTINCT FROM expected_hash THEN RAISE EXCEPTION 'CRM0052: hash divergente'; END IF;
 LOCK TABLE drizzle.__drizzle_migrations IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE id=54 AND hash=predecessor_hash AND created_at=previous_when) OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=previous_when)<>1 THEN RAISE EXCEPTION 'CRM0052: predecessor divergente'; END IF;
 IF EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE hash=expected_hash OR created_at=target_when) THEN
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE hash=expected_hash OR created_at=target_when)=1 AND EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE hash=expected_hash AND created_at=target_when) THEN
   IF NOT (EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.crm_acknowledge_simple_confirmation(uuid,uuid)') AND md5(p.prosrc)='1e8b7985f14a9d90374f62d4168ed16b' AND NOT p.prosecdef AND p.prorettype='text'::regtype AND p.proconfig @> ARRAY['search_path=public, pg_temp']) AND NOT has_function_privilege('anon','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') AND has_function_privilege('authenticated','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') IS TRUE AND NOT has_function_privilege('service_role','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE')) THEN RAISE EXCEPTION 'CRM0052: contrato instalado divergente; nao reativar automaticamente'; END IF;
   RAISE NOTICE 'CRM0052: ja instalada e registrada'; RETURN;
  END IF;
  RAISE EXCEPTION 'CRM0052: conflito no ledger';
 END IF;
 IF (SELECT count(*) FROM drizzle.__drizzle_migrations)<>54 OR (SELECT max(created_at) FROM drizzle.__drizzle_migrations) IS DISTINCT FROM previous_when THEN RAISE EXCEPTION 'CRM0052: ordem do ledger mudou'; END IF;
 IF NOT (EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.crm_acknowledge_simple_confirmation(uuid,uuid)') AND md5(p.prosrc)='1e8b7985f14a9d90374f62d4168ed16b' AND NOT p.prosecdef AND p.prorettype='text'::regtype AND p.proconfig @> ARRAY['search_path=public, pg_temp']) AND NOT has_function_privilege('anon','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') AND has_function_privilege('authenticated','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') IS FALSE AND NOT has_function_privilege('service_role','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE')) THEN RAISE EXCEPTION 'CRM0052: contrato anterior divergente'; END IF;
 FOREACH statement_sql IN ARRAY string_to_array(payload,'--> statement-breakpoint') LOOP EXECUTE statement_sql; END LOOP;
 IF NOT (EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.crm_acknowledge_simple_confirmation(uuid,uuid)') AND md5(p.prosrc)='1e8b7985f14a9d90374f62d4168ed16b' AND NOT p.prosecdef AND p.prorettype='text'::regtype AND p.proconfig @> ARRAY['search_path=public, pg_temp']) AND NOT has_function_privilege('anon','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') AND has_function_privilege('authenticated','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') IS TRUE AND NOT has_function_privilege('service_role','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE')) THEN RAISE EXCEPTION 'CRM0052: contrato posterior divergente'; END IF;
 INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES(expected_hash,target_when);
 IF (SELECT count(*) FROM drizzle.__drizzle_migrations)<>55 OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE hash=expected_hash AND created_at=target_when)<>1 THEN RAISE EXCEPTION 'CRM0052: registro divergente; rollback'; END IF;
 RAISE NOTICE 'CRM0052: instalada e registrada; RPC liberada para authenticated sob guarda administrativa';
END
$admin0052$;
