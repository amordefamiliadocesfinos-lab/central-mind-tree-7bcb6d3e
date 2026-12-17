\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database()<>'fin_mc_representative' THEN RAISE EXCEPTION 'laboratory database required'; END IF; END $$;
\ir fin_mc_e01_core_shape.fixture.sql
\ir fin_mc_e01_core_routines.fixture.sql
-- Synthetic identities and facts; no personal records from Core.
INSERT INTO auth.users(id,is_anonymous) VALUES
 ('20000000-0000-4000-8000-000000000001',false),('20000000-0000-4000-8000-000000000002',false);
INSERT INTO public.app_users(name,role,auth_user_id,is_active,access_model) VALUES
 ('Corporate fixture','Administrador','20000000-0000-4000-8000-000000000001',true,'legacy'),
 ('Family fixture','Administrador','20000000-0000-4000-8000-000000000002',true,'legacy');
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES ('20000000-0000-4000-8000-000000000001','finance_g3_owner');
INSERT INTO public.financial_accounts(id,name,type,initial_balance,current_balance,balance_opening_date)
VALUES('30000000-0000-4000-8000-000000000001','Corporate fixture','banco',100,100,current_date-30);
INSERT INTO public.financial_categories(id,name,type) VALUES ('40000000-0000-4000-8000-000000000001','Corporate expense','pagar');
INSERT INTO public.financial_entries(id,type,description,value,due_date,account_id,category_id)
VALUES('50000000-0000-4000-8000-000000000001','pagar','Corporate obligation',20,current_date-2,'30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001');
INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date)
VALUES('50000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',20,current_date-2);
CREATE TEMP TABLE original_facts AS
 SELECT 'entry' AS kind,to_jsonb(e) AS fact FROM public.financial_entries e UNION ALL
 SELECT 'movement',to_jsonb(m) FROM public.financial_movements m UNION ALL
 SELECT 'account',to_jsonb(a) FROM public.financial_accounts a UNION ALL
 SELECT 'category',to_jsonb(c) FROM public.financial_categories c;
\ir ../../drizzle/migrations/0074_fin_mc_transition_a.sql
DO $$ BEGIN
 IF EXISTS(SELECT * FROM original_facts EXCEPT ALL (
 SELECT 'entry',to_jsonb(e)-'context_id' FROM public.financial_entries e UNION ALL
 SELECT 'movement',to_jsonb(m)-'context_id' FROM public.financial_movements m UNION ALL
 SELECT 'account',to_jsonb(a)-'context_id' FROM public.financial_accounts a UNION ALL
 SELECT 'category',to_jsonb(c)-'context_id' FROM public.financial_categories c))
 THEN RAISE EXCEPTION 'A changed original facts'; END IF;
END $$;
\if :{?FIN_MC_B_SQL}
\i :FIN_MC_B_SQL
\else
\ir ../../docs/architecture/proposals/FIN_MC_E01_CONTEXT_FOUNDATION_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_IMPORT_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_COMMERCIAL_RELATIONS_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_PRIVATE_RELATIONS_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_BUSINESS_RPC_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_BANK_INTERNAL_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_CARD_INTERNAL_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_OBSERVATION_CRM_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_COMMERCIAL_INTERNAL_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_CORPORATE_REMAINING_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_UNIVERSAL_REMAINING_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_FINAL_DIRECT_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_G3_AUTHORITY_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_BUSINESS_MEMBERSHIP_SCOPE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_MANUAL_OBLIGATION_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_IMPORT_NEW_FACTS_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_RECONCILIATION_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_OAUTH_CHANNEL_NAO_APLICAR.sql
\endif
\echo FIN-MC all candidate definitions installed on representative schema
INSERT INTO public.financial_contexts(id,name,model,policy) VALUES ('10000000-0000-4000-8000-000000000002','Family fixture','family','standard');
INSERT INTO public.financial_context_members(context_id,auth_user_id,access_level) VALUES
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','owner');
INSERT INTO public.financial_accounts(id,context_id,name,type,initial_balance,current_balance,balance_opening_date)
VALUES ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','Family bank','banco',200,200,current_date-30);
INSERT INTO public.financial_categories(id,context_id,name,type) VALUES ('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','Family expense','pagar');
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000002',true);
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000002'; acc uuid:='30000000-0000-4000-8000-000000000002'; cat uuid:='40000000-0000-4000-8000-000000000002'; req uuid:='70000000-0000-4000-8000-000000000001'; res jsonb; entry_id uuid;
BEGIN
 IF (SELECT count(*) FROM public.financial_accounts)<>1 OR EXISTS(SELECT 1 FROM public.financial_entries) THEN RAISE EXCEPTION 'family visibility invalid'; END IF;
 BEGIN
  PERFORM public.reconcile_marketplace_settlement('{}'::jsonb,ARRAY[]::uuid[]);
  RAISE EXCEPTION 'family administrator inherited business settlement authority';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.create_economic_prediction_reconciliation(gen_random_uuid(),'pending',NULL,NULL,NULL,'{}','{}','{}','{}',NULL);
  RAISE EXCEPTION 'family administrator inherited business economic authority';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.list_fin_bank_account_management();
  RAISE EXCEPTION 'family administrator inherited corporate banking';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.list_fin_credit_card_management();
  RAISE EXCEPTION 'family administrator inherited corporate cards';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.record_fin_bank_account_observation('30000000-0000-4000-8000-000000000001',current_date-2,'fixture',80,'end_of_day');
  RAISE EXCEPTION 'family administrator wrote corporate observation';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 res:=public.fin_mc_record_manual_obligation_v1(ctx,req,'pagar','Family obligation',30,current_date-2,acc,cat);
 entry_id:=(res->>'entry_id')::uuid;
 IF res->>'replayed'<>'false' THEN RAISE EXCEPTION 'manual writer did not create'; END IF;
 res:=public.fin_mc_record_manual_obligation_v1(ctx,req,'pagar','Family obligation',30,current_date-2,acc,cat);
 IF res->>'replayed'<>'true' THEN RAISE EXCEPTION 'manual replay invalid'; END IF;
 res:=public.fin_mc_reconcile_bank_fact_v1(ctx,acc,'entry',entry_id,'family.ofx','ofx',repeat('a',64),'family-payment-1','pagar','Family payment',30,current_date-2);
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=acc)<>170 OR (SELECT value_paid FROM public.financial_entries WHERE id=entry_id)<>30 THEN RAISE EXCEPTION 'family reconciliation or canonical trigger invalid'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT current_balance FROM public.financial_accounts WHERE id='30000000-0000-4000-8000-000000000001')<>80 THEN RAISE EXCEPTION 'corporate balance changed'; END IF;
 BEGIN
  INSERT INTO public.fin_bank_account_observations(account_id,observed_on,source,observed_balance,cutoff_kind,recorded_by)
  VALUES ('30000000-0000-4000-8000-000000000002',current_date-2,'fixture',170,'end_of_day','20000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'family data accepted by legacy observation';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END $$;
-- Verify existing G3 capability cannot become a context bypass, even if the
-- fixture explicitly gives the family administrator a capability.
DO $$ BEGIN
 -- Move the single synthetic designation temporarily; never create a second G3 owner.
 UPDATE public.app_admin_capabilities SET auth_user_id='20000000-0000-4000-8000-000000000002' WHERE capability='finance_g3_owner';
 PERFORM set_config('fixture.uid','20000000-0000-4000-8000-000000000002',true);
 IF fin_e3_card_private.session_admin() OR fin_e3_card_private.owner_capability_id() IS NOT NULL THEN RAISE EXCEPTION 'G3 inherited by family administrator'; END IF;
 UPDATE public.app_admin_capabilities SET auth_user_id='20000000-0000-4000-8000-000000000001' WHERE capability='finance_g3_owner';
 PERFORM set_config('fixture.uid','20000000-0000-4000-8000-000000000001',true);
 IF NOT fin_e3_card_private.session_admin() OR fin_e3_card_private.owner_capability_id() IS NULL THEN RAISE EXCEPTION 'corporate G3 authority lost'; END IF;
 PERFORM set_config('fixture.jwt','{"role":"authenticated","client_id":"90000000-0000-4000-8000-000000000001"}',true);
 IF fin_e3_card_private.session_admin() OR fin_e3_card_private.owner_capability_id() IS NOT NULL THEN RAISE EXCEPTION 'OAuth inherited human G3'; END IF;
 PERFORM set_config('fixture.jwt','{"role":"authenticated"}',true);
END $$;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF jsonb_array_length(public.list_fin_bank_account_management())<>1 THEN RAISE EXCEPTION 'business banking availability lost'; END IF;
END $$;
RESET ROLE;

-- Existing owner bootstrap and deactivated corporate profile must both be verified.
DO $$ BEGIN
 IF (SELECT count(*) FROM public.financial_context_members WHERE context_id='10000000-0000-4000-8000-000000000001')<>1 THEN RAISE EXCEPTION 'unexpected corporate member grants'; END IF;
 UPDATE public.app_users SET is_active=false WHERE auth_user_id='20000000-0000-4000-8000-000000000001';
 PERFORM set_config('fixture.uid','20000000-0000-4000-8000-000000000001',true);
 IF public.fin_mc_can_access('10000000-0000-4000-8000-000000000001',false) THEN RAISE EXCEPTION 'inactive corporate profile still has access'; END IF;
 UPDATE public.app_users SET is_active=true WHERE auth_user_id='20000000-0000-4000-8000-000000000001';
 IF NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001',true) THEN RAISE EXCEPTION 'active owner lost access'; END IF;
END $$;

-- OAuth delegated access on the reconstructed Auth schema, not only the minimal fixture.
INSERT INTO auth.oauth_clients(id,registration_type,redirect_uris,grant_types,client_type,token_endpoint_auth_method)
VALUES ('90000000-0000-4000-8000-000000000001','manual','https://fixture.invalid/callback','authorization_code','public','none');
INSERT INTO auth.sessions(id,user_id,oauth_client_id,not_after) VALUES
 ('91000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','90000000-0000-4000-8000-000000000001',now()+interval '1 hour');
INSERT INTO auth.oauth_consents(id,user_id,client_id,scopes) VALUES
 ('92000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','90000000-0000-4000-8000-000000000001','openid');
INSERT INTO fin_mc_private.oauth_agent_bindings(actor_id,oauth_client_id,agent_id)
VALUES ('20000000-0000-4000-8000-000000000002','90000000-0000-4000-8000-000000000001','80000000-0000-4000-8000-000000000001');
INSERT INTO fin_mc_private.agent_import_grants(agent_id,context_id,account_id,granted_by,allow_bank)
VALUES ('80000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000002',true);
SELECT set_config('fixture.jwt','{"role":"authenticated","client_id":"90000000-0000-4000-8000-000000000001","session_id":"91000000-0000-4000-8000-000000000001"}',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000002'; acc uuid:='30000000-0000-4000-8000-000000000002'; d date:=current_date-3; rows jsonb; res jsonb;
BEGIN
 res:=public.fin_mc_oauth_references_v1();
 IF jsonb_array_length(res->'accounts')<>1 OR res#>>'{accounts,0,account_id}'<>acc::text THEN RAISE EXCEPTION 'OAuth references wrong'; END IF;
 rows:=jsonb_build_array(jsonb_build_object('external_id','family-daily-1','type','receber','description','Daily income','value','0.35','movement_date',d,'due_date',d));
 res:=public.fin_mc_oauth_import_new_v1(ctx,acc,'bank','family.csv','csv',repeat('b',64),rows);
 IF res->>'new_count'<>'1' OR (res->>'balance_after')::numeric<>170.35 THEN RAISE EXCEPTION 'OAuth daily 1 failed'; END IF;
 rows:=jsonb_build_array((rows->0)||jsonb_build_object('external_id','family-daily-2','movement_date',d+1,'due_date',d+1));
 res:=public.fin_mc_oauth_import_new_v1(ctx,acc,'bank','family-next.csv','csv',repeat('c',64),rows);
 IF res->>'new_count'<>'1' OR (res->>'balance_after')::numeric<>170.70 THEN RAISE EXCEPTION 'distinct day blocked'; END IF;
 res:=public.fin_mc_oauth_import_new_v1(ctx,acc,'bank','family-next.csv','csv',repeat('c',64),rows);
 IF res->>'new_count'<>'0' OR (res->>'balance_after')::numeric<>170.70 THEN RAISE EXCEPTION 'OAuth daily replay'; END IF;
 BEGIN
  PERFORM public.fin_mc_oauth_import_new_v1(ctx,acc,'bank','family-next.csv','csv',repeat('c',64),jsonb_build_array((rows->0)||jsonb_build_object('external_id','family-same-day')));
  RAISE EXCEPTION 'ambiguous same day accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 res:=public.fin_mc_oauth_account_state_v1(ctx,acc,'bank',current_date-10,current_date);
 IF (res->>'current_balance')::numeric<>170.70 OR jsonb_array_length(res->'movements')<>3 THEN RAISE EXCEPTION 'OAuth readback wrong'; END IF;
 BEGIN
  PERFORM public.fin_mc_oauth_account_state_v1('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','bank',current_date-10,current_date);
  RAISE EXCEPTION 'OAuth read crossed company';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE auth.oauth_consents SET revoked_at=now() WHERE client_id='90000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.fin_mc_oauth_references_v1(); RAISE EXCEPTION 'revoked consent accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT current_balance FROM public.financial_accounts WHERE id='30000000-0000-4000-8000-000000000001')<>80 OR (SELECT current_balance FROM public.financial_accounts WHERE id='30000000-0000-4000-8000-000000000002')<>170.70 THEN RAISE EXCEPTION 'integrated context balance mismatch'; END IF;
END $$;

\ir fin_mc_e02_personal_catalog.fixture.sql
\ir fin_mc_e02_family_consent.fixture.sql
\ir fin_mc_e02_global_admin.fixture.sql
\ir fin_mc_e02_composite_settlement.fixture.sql
\ir fin_mc_e02_personal_pdf.fixture.sql
\ir fin_mc_e03_personal_classification.fixture.sql
\ir fin_mc_e03_ofx_same_day_identity.fixture.sql
\ir fin_mc_e03_personal_opening.fixture.sql
\echo FIN-MC representative integrated test passed
\if :{?FIN_MC_CONCURRENCY}
COMMIT;
\else
ROLLBACK;
\endif
