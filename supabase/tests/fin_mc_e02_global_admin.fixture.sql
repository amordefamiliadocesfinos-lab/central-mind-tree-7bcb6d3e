-- Candidate E02.4; synthetic identities only, rolled back by representative runner.
\ir ../../docs/architecture/proposals/FIN_MC_E02_GLOBAL_ADMIN_NAO_APLICAR.sql
INSERT INTO fin_mc_private.global_finance_admin(actor_id) VALUES('20000000-0000-4000-8000-000000000001');
INSERT INTO auth.users(id,is_anonymous) VALUES('20000000-0000-4000-8000-000000000003',false);
INSERT INTO public.app_users(name,auth_user_id,is_active,access_model) VALUES('Managed fixture','20000000-0000-4000-8000-000000000003',true,'scoped');
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000001',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000005'; holder uuid:='20000000-0000-4000-8000-000000000003'; acc uuid:='30000000-0000-4000-8000-000000000006';
BEGIN
 IF public.fin_mc_can_access('10000000-0000-4000-8000-000000000004',false) THEN RAISE EXCEPTION 'ungranted private context exposed'; END IF;
 IF public.fin_mc_admin_create_personal_v1(ctx,holder,'Managed fixture')<>ctx THEN RAISE EXCEPTION 'provision failed'; END IF;
 IF public.fin_mc_admin_create_personal_v1(ctx,holder,'Managed fixture')<>ctx THEN RAISE EXCEPTION 'replay failed'; END IF;
 IF NOT public.fin_mc_can_access(ctx,true) THEN RAISE EXCEPTION 'managed authority absent'; END IF;
 PERFORM public.fin_mc_personal_create_account_v1(ctx,acc,'Managed bank','banco',20,current_date-2,'Fixture');
 PERFORM public.fin_mc_record_manual_obligation_v1(ctx,gen_random_uuid(),'pagar','Managed obligation',5,current_date,acc,NULL);
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=acc)<>20 THEN RAISE EXCEPTION 'managed read failed'; END IF;
 PERFORM public.fin_mc_import_new_facts_v1(ctx,acc,'bank','managed.csv','csv',repeat('e',64),jsonb_build_array(jsonb_build_object('external_id','managed-receipt-1','type','receber','description','Managed deposit','value','7.25','movement_date',current_date-1,'due_date',current_date-1)));
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=acc)<>27.25 THEN RAISE EXCEPTION 'managed import failed'; END IF;
 BEGIN PERFORM public.fin_mc_family_share_cash_v1('10000000-0000-4000-8000-000000000002',ctx,true); RAISE EXCEPTION 'admin impersonated holder'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000003',true);
DO $$ BEGIN
 IF NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000005',true) THEN RAISE EXCEPTION 'holder lost own access'; END IF;
 IF (public.fin_mc_admin_status_v1()->>'is_admin')::boolean THEN RAISE EXCEPTION 'holder elevated'; END IF;
 BEGIN PERFORM public.fin_mc_admin_create_personal_v1(gen_random_uuid(),'20000000-0000-4000-8000-000000000001','Denied'); RAISE EXCEPTION 'ordinary user provisioned'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.fin_mc_admin_grant_v1('10000000-0000-4000-8000-000000000005',false);
END $$;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
 IF public.fin_mc_can_access('10000000-0000-4000-8000-000000000005',false) THEN RAISE EXCEPTION 'revoked access persisted'; END IF;
 BEGIN PERFORM public.fin_mc_personal_create_category_v1('10000000-0000-4000-8000-000000000005',gen_random_uuid(),'Denied','pagar'); RAISE EXCEPTION 'revoked write accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN PERFORM public.fin_mc_admin_grant_v1('10000000-0000-4000-8000-000000000004',true); END $$;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
 IF NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000004',false) THEN RAISE EXCEPTION 'explicit holder grant failed'; END IF;
END $$;
SELECT set_config('fixture.jwt','{"client_id":"90000000-0000-4000-8000-000000000001"}',true);
DO $$ BEGIN IF public.fin_mc_can_access('10000000-0000-4000-8000-000000000004',false) THEN RAISE EXCEPTION 'OAuth inherited admin'; END IF; END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM fin_mc_private.global_finance_admin_audit WHERE action IN ('provision_empty_context','personal_catalog','manual_obligation','holder_revoke','holder_grant','import_or_reconcile'))<>6 THEN RAISE EXCEPTION 'audit incomplete'; END IF;
 IF NOT EXISTS(SELECT 1 FROM fin_mc_private.import_fact_receipts WHERE external_id='managed-receipt-1' AND actor_id='20000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'import actor wrong'; END IF;
 IF has_function_privilege('anon','public.fin_mc_admin_create_personal_v1(uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'anonymous grant'; END IF;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id='30000000-0000-4000-8000-000000000001')<>80 THEN RAISE EXCEPTION 'business balance changed'; END IF;
END $$;
\echo FIN-MC E02.4 admin managed fixture passed
