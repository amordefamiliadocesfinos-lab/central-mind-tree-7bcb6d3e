-- FIN E1/D1 + CRM: candidate only. DO NOT apply to official Cloud.
-- Explicit decision, consumer inventory and authenticated counterproof required.
-- Existing authenticated/service_role grants must already exist. No new grants.
BEGIN;
DO $guard$
DECLARE tbl text; priv text; api_role text; fn text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['public.financial_accounts','public.financial_entries','public.financial_movements'] LOOP
  FOREACH api_role IN ARRAY ARRAY['authenticated','service_role'] LOOP
   FOREACH priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE'] LOOP
    IF NOT EXISTS (
     SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
      JOIN pg_roles r ON r.oid=a.grantee
     WHERE c.oid=tbl::regclass AND r.rolname=api_role AND a.privilege_type=priv
    ) THEN RAISE EXCEPTION 'unexpected table ACL; stop and reconcile'; END IF;
   END LOOP;
  END LOOP;
 END LOOP;
 FOREACH fn IN ARRAY ARRAY['public.merge_contacts(uuid,uuid)','public.recalculate_contact_payment_metrics(uuid)'] LOOP
  FOREACH api_role IN ARRAY ARRAY['authenticated','service_role'] LOOP
   IF NOT EXISTS (
    SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
     JOIN pg_roles r ON r.oid=a.grantee
    WHERE p.oid=fn::regprocedure AND r.rolname=api_role AND a.privilege_type='EXECUTE'
   ) THEN RAISE EXCEPTION 'unexpected function ACL; stop and reconcile'; END IF;
  END LOOP;
 END LOOP;
END
$guard$;
REVOKE ALL PRIVILEGES ON TABLE public.financial_accounts,public.financial_entries,public.financial_movements FROM anon,PUBLIC;
REVOKE EXECUTE ON FUNCTION public.merge_contacts(uuid,uuid),public.recalculate_contact_payment_metrics(uuid) FROM anon,PUBLIC;
DO $guard$
DECLARE tbl text; priv text; fn text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['public.financial_accounts','public.financial_entries','public.financial_movements'] LOOP
  FOREACH priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
   IF has_table_privilege('anon',tbl,priv) THEN RAISE EXCEPTION 'anonymous table access remains'; END IF;
  END LOOP;
  FOREACH priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','REFERENCES'] LOOP
   IF has_any_column_privilege('anon',tbl,priv) THEN RAISE EXCEPTION 'anonymous column access remains'; END IF;
  END LOOP;
 END LOOP;
 FOREACH fn IN ARRAY ARRAY['public.merge_contacts(uuid,uuid)','public.recalculate_contact_payment_metrics(uuid)'] LOOP
  IF has_function_privilege('anon',fn,'EXECUTE') THEN RAISE EXCEPTION 'anonymous function access remains'; END IF;
 END LOOP;
END
$guard$;
COMMIT;
-- This closes only these anonymous paths. Authenticated authorization, anonymous
-- Auth sessions, other RPC/view/Edge Function paths and D1 activation remain separate gates.
