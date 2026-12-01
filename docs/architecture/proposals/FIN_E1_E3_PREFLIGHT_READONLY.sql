-- FIN E1/D1 and E3: READ ONLY. Run against the official Core or a disposable fixture.
-- Catalog and aggregate checks only; no role impersonation, external probing, data changes, or approval.
WITH targets AS (
 SELECT unnest(ARRAY['financial_accounts','financial_entries','financial_movements']) AS name
), tables AS (
 SELECT name,to_regclass('public.'||name) AS oid FROM targets
), perms AS (
 SELECT name,oid,
  CASE WHEN oid IS NOT NULL THEN
   has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR
   has_any_column_privilege('anon',oid,'SELECT,INSERT,UPDATE,REFERENCES')
  ELSE NULL END AS anon_access,
  CASE WHEN oid IS NOT NULL THEN
   has_table_privilege('authenticated',oid,'SELECT') AND has_table_privilege('authenticated',oid,'INSERT') AND
   has_table_privilege('authenticated',oid,'UPDATE') AND has_table_privilege('authenticated',oid,'DELETE')
  ELSE NULL END AS auth_crud,
  CASE WHEN oid IS NOT NULL THEN
   has_table_privilege('service_role',oid,'SELECT') AND has_table_privilege('service_role',oid,'INSERT') AND
   has_table_privilege('service_role',oid,'UPDATE') AND has_table_privilege('service_role',oid,'DELETE')
  ELSE NULL END AS service_crud
 FROM tables
), funcs AS (
 SELECT signature,to_regprocedure(signature) AS oid FROM (VALUES
 ('public.merge_contacts(uuid,uuid)'),
 ('public.recalculate_contact_payment_metrics(uuid)'),
 ('public.reconcile_imported_financial_line(text,uuid,uuid,uuid,text,numeric,date,text,text,text)')
 ) s(signature)
), rpc AS (
 SELECT signature,oid,CASE WHEN oid IS NOT NULL THEN has_function_privilege('anon',oid,'EXECUTE') ELSE NULL END AS anon_execute,
 CASE WHEN oid IS NOT NULL THEN has_function_privilege('authenticated',oid,'EXECUTE') ELSE NULL END AS auth_execute,
 CASE WHEN oid IS NOT NULL THEN has_function_privilege('service_role',oid,'EXECUTE') ELSE NULL END AS service_execute
 FROM funcs
), metadata AS (
 SELECT count(*)::int AS movement_columns
 FROM information_schema.columns WHERE table_schema='public' AND table_name='financial_movements'
 AND column_name IN ('import_hash','import_source','import_external_id','imported_at')
), idx AS (
 SELECT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
 WHERE i.indrelid=to_regclass('public.financial_movements') AND c.relname='uq_financial_movements_import_hash' AND i.indisunique AND i.indisvalid) AS unique_index_named
), history AS (
 SELECT count(*) AS hashed_entries,
 count(*) FILTER(WHERE account_id IS NULL OR import_source IS NULL) AS missing_identity,
 count(*) FILTER(WHERE import_hash !~ '^[a-f0-9]{64}$') AS invalid_hash,
 (SELECT count(*) FROM (SELECT import_hash FROM public.financial_entries WHERE import_hash IS NOT NULL GROUP BY import_hash HAVING count(*)>1) d) AS duplicate_hash_groups
 FROM public.financial_entries WHERE import_hash IS NOT NULL
)
SELECT jsonb_build_object(
 'table_acl',(SELECT jsonb_agg(jsonb_build_object('name',name,'present',oid IS NOT NULL,'anon_access',anon_access,'auth_crud',auth_crud,'service_crud',service_crud) ORDER BY name) FROM perms),
 'rpc_acl',(SELECT jsonb_agg(jsonb_build_object('signature',signature,'present',oid IS NOT NULL,'anon_execute',anon_execute,'auth_execute',auth_execute,'service_execute',service_execute) ORDER BY signature) FROM rpc),
 'movement_metadata_columns',(SELECT movement_columns FROM metadata),
 'named_unique_index_present',(SELECT unique_index_named FROM idx),
 'history',(SELECT to_jsonb(history) FROM history),
 'containment_required',EXISTS(SELECT 1 FROM perms WHERE anon_access IS DISTINCT FROM false) OR EXISTS(SELECT 1 FROM rpc WHERE signature NOT LIKE '%reconcile_imported_financial_line%' AND (oid IS NULL OR anon_execute IS DISTINCT FROM false)),
 'legacy_reconciliation_rpc_present',EXISTS(SELECT 1 FROM rpc WHERE signature LIKE '%reconcile_imported_financial_line%' AND oid IS NOT NULL),
 'production_writer_approved',false,
 'scope','Catalog/aggregate observations only. Named index is not a definition proof. No claim of authorization, RLS completeness, or operational readiness.'
) AS preflight;
