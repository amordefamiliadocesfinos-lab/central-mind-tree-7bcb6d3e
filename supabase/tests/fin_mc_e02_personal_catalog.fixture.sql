-- Executed only inside the representative test transaction, after B.
\ir ../../docs/architecture/proposals/FIN_MC_E02_PERSONAL_CATALOG_NAO_APLICAR.sql
INSERT INTO public.financial_contexts(id,name,model,policy) VALUES ('10000000-0000-4000-8000-000000000003','Personal fixture','personal','standard');
INSERT INTO public.financial_context_members(context_id,auth_user_id,access_level) VALUES ('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','owner');
CREATE TEMP TABLE personal_catalog_baseline AS SELECT (SELECT count(*) FROM public.financial_entries) AS entries,(SELECT count(*) FROM public.financial_movements) AS movements,(SELECT count(*) FROM fin_mc_private.agent_import_grants) AS grants,(SELECT current_balance FROM public.financial_accounts WHERE id='30000000-0000-4000-8000-000000000001') AS business_balance;
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000001',true);
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000003'; acc uuid:='30000000-0000-4000-8000-000000000003'; cat uuid:='40000000-0000-4000-8000-000000000003'; res jsonb;
BEGIN
 res:=public.fin_mc_personal_create_account_v1(ctx,acc,'Banco pessoal','banco',125.75,current_date-1,'Banco');
 IF res->>'replayed'<>'false' THEN RAISE EXCEPTION 'account create failed'; END IF;
 res:=public.fin_mc_personal_create_account_v1(ctx,acc,'Banco pessoal','banco',125.75,current_date-1,'Banco');
 IF res->>'replayed'<>'true' THEN RAISE EXCEPTION 'account replay failed'; END IF;
 BEGIN PERFORM public.fin_mc_personal_create_account_v1(ctx,acc,'Banco pessoal','banco',126,current_date-1,'Banco'); RAISE EXCEPTION 'changed retry accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM public.fin_mc_personal_create_account_v1(ctx,gen_random_uuid(),' banco pessoal ','banco',125.75,current_date-1,'Banco'); RAISE EXCEPTION 'duplicate account accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM public.fin_mc_personal_create_account_v1(ctx,'30000000-0000-4000-8000-000000000004','Cartão pessoal','cartao',0,NULL,'Banco');
 BEGIN PERFORM public.fin_mc_personal_create_account_v1(ctx,gen_random_uuid(),'Cartão inválido','cartao',25,NULL,'Banco'); RAISE EXCEPTION 'card debt seed accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.fin_mc_personal_create_account_v1(ctx,gen_random_uuid(),'Banco sem data','banco',0,NULL,NULL); RAISE EXCEPTION 'missing cutoff accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 res:=public.fin_mc_personal_create_category_v1(ctx,cat,'Alimentação','pagar');
 IF res->>'replayed'<>'false' THEN RAISE EXCEPTION 'category create failed'; END IF;
 res:=public.fin_mc_personal_create_category_v1(ctx,cat,'Alimentação','pagar');
 IF res->>'replayed'<>'true' THEN RAISE EXCEPTION 'category replay failed'; END IF;
 BEGIN PERFORM public.fin_mc_personal_create_category_v1(ctx,gen_random_uuid(),' alimentação ','pagar'); RAISE EXCEPTION 'duplicate category accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM public.fin_mc_personal_create_category_v1('10000000-0000-4000-8000-000000000001',gen_random_uuid(),'Não autorizado','pagar'); RAISE EXCEPTION 'business write accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fin_mc_personal_create_account_v1('10000000-0000-4000-8000-000000000002',gen_random_uuid(),'Não autorizado','banco',0,current_date,NULL); RAISE EXCEPTION 'family write accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=acc)<>125.75 OR (SELECT count(*) FROM public.financial_accounts WHERE context_id=ctx)<>2 OR (SELECT count(*) FROM public.financial_categories WHERE context_id=ctx)<>1 THEN RAISE EXCEPTION 'personal readback failed'; END IF;
END $$;
SELECT set_config('fixture.jwt','{"client_id":"90000000-0000-4000-8000-000000000001"}',true);
DO $$ BEGIN BEGIN PERFORM public.fin_mc_personal_create_category_v1('10000000-0000-4000-8000-000000000003',gen_random_uuid(),'OAuth','pagar'); RAISE EXCEPTION 'OAuth catalog write accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN BEGIN PERFORM public.fin_mc_personal_create_category_v1('10000000-0000-4000-8000-000000000003',gen_random_uuid(),'Other owner','pagar'); RAISE EXCEPTION 'other owner accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
RESET ROLE;
UPDATE public.financial_context_members SET access_level='viewer' WHERE context_id='10000000-0000-4000-8000-000000000003';
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN BEGIN PERFORM public.fin_mc_personal_create_category_v1('10000000-0000-4000-8000-000000000003',gen_random_uuid(),'Viewer','pagar'); RAISE EXCEPTION 'viewer accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
RESET ROLE;
DO $$ BEGIN
 IF has_function_privilege('anon','public.fin_mc_personal_create_account_v1(uuid,uuid,text,text,numeric,date,text)','EXECUTE')
 OR has_function_privilege('anon','public.fin_mc_personal_create_category_v1(uuid,uuid,text,text)','EXECUTE')
 OR has_function_privilege('authenticated','fin_mc_private.personal_catalog_owner(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'ACL exposure'; END IF;
 IF EXISTS(SELECT 1 FROM personal_catalog_baseline b WHERE b.entries<>(SELECT count(*) FROM public.financial_entries) OR b.movements<>(SELECT count(*) FROM public.financial_movements) OR b.grants<>(SELECT count(*) FROM fin_mc_private.agent_import_grants) OR b.business_balance<>(SELECT current_balance FROM public.financial_accounts WHERE id='30000000-0000-4000-8000-000000000001')) THEN RAISE EXCEPTION 'catalog changed existing financial facts'; END IF;
END $$;
\echo FIN-MC E02 personal catalog test passed
