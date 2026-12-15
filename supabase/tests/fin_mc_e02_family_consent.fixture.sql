-- Candidate E02.2 tests, inside the representative transaction only.
\ir ../../docs/architecture/proposals/FIN_MC_E02_FAMILY_CONSENT_NAO_APLICAR.sql
-- Restore synthetic owner modified by preceding catalog negative test.
UPDATE public.financial_context_members SET access_level='owner' WHERE context_id='10000000-0000-4000-8000-000000000003';
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000002',true);
DO $$
DECLARE family uuid:='10000000-0000-4000-8000-000000000002'; own uuid:='10000000-0000-4000-8000-000000000004';
BEGIN
 IF public.fin_mc_create_private_context_v1(own,'Second personal','personal')<>own THEN RAISE EXCEPTION 'self provisioning failed'; END IF;
 IF public.fin_mc_create_private_context_v1(own,'Second personal','personal')<>own THEN RAISE EXCEPTION 'replay failed'; END IF;
 PERFORM public.fin_mc_personal_create_account_v1(own,'30000000-0000-4000-8000-000000000005','Second bank','banco',50,current_date-1,'Fixture');
 PERFORM public.fin_mc_family_invite_v1(family,'20000000-0000-4000-8000-000000000001');
 PERFORM public.fin_mc_family_share_cash_v1(family,own,true);
 IF (public.fin_mc_family_cash_position_v1(family)->>'registered_cash')::numeric<>220.70 THEN RAISE EXCEPTION 'family own share incorrect'; END IF;
 BEGIN PERFORM public.fin_mc_family_share_cash_v1(family,'10000000-0000-4000-8000-000000000003',true); RAISE EXCEPTION 'other personal share accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fin_mc_family_share_cash_v1(family,'10000000-0000-4000-8000-000000000001',true); RAISE EXCEPTION 'corporate share accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000001',true);
DO $$
DECLARE family uuid:='10000000-0000-4000-8000-000000000002'; own uuid:='10000000-0000-4000-8000-000000000003';
BEGIN
 BEGIN PERFORM public.fin_mc_family_cash_position_v1(family); RAISE EXCEPTION 'invitation already grants access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (SELECT count(*) FROM public.fin_mc_family_pending_invites_v1())<>1 THEN RAISE EXCEPTION 'target invitation missing'; END IF;
 PERFORM public.fin_mc_family_accept_v1(family);
 PERFORM public.fin_mc_family_share_cash_v1(family,own,true);
 PERFORM public.fin_mc_family_share_cash_v1(family,own,true);
 IF (public.fin_mc_family_cash_position_v1(family)->>'registered_cash')::numeric<>346.45 THEN RAISE EXCEPTION 'consolidated cash wrong or duplicate'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000004') THEN RAISE EXCEPTION 'aggregate sharing granted raw account access'; END IF;
 PERFORM public.fin_mc_family_share_cash_v1(family,own,false);
 IF (public.fin_mc_family_cash_position_v1(family)->>'registered_cash')::numeric<>220.70 THEN RAISE EXCEPTION 'share revocation failed'; END IF;
END $$;
-- Revoke membership and ensure a subsequent invitation cannot restore old sharing.
DO $$ BEGIN
 PERFORM public.fin_mc_family_share_cash_v1('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003',true);
END $$;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN
 PERFORM public.fin_mc_family_remove_v1('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001');
 IF (public.fin_mc_family_cash_position_v1('10000000-0000-4000-8000-000000000002')->>'registered_cash')::numeric<>220.70 THEN RAISE EXCEPTION 'removed member cash still visible'; END IF;
 PERFORM public.fin_mc_family_invite_v1('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001');
 PERFORM public.fin_mc_family_remove_v1('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001');
END $$;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
 BEGIN PERFORM public.fin_mc_family_accept_v1('10000000-0000-4000-8000-000000000002'); RAISE EXCEPTION 'cancelled invite accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fin_mc_family_cash_position_v1('10000000-0000-4000-8000-000000000002'); RAISE EXCEPTION 'removed member still authorized'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('fixture.jwt','{"client_id":"90000000-0000-4000-8000-000000000001"}',true);
DO $$ BEGIN
 BEGIN PERFORM public.fin_mc_family_cash_position_v1('10000000-0000-4000-8000-000000000002'); RAISE EXCEPTION 'OAuth access accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT current_balance FROM public.financial_accounts WHERE id='30000000-0000-4000-8000-000000000001')<>80 THEN RAISE EXCEPTION 'corporate balance changed'; END IF;
 IF has_function_privilege('anon','public.fin_mc_family_cash_position_v1(uuid)','EXECUTE') THEN RAISE EXCEPTION 'anon access'; END IF;
END $$;
\echo FIN-MC E02 family consent candidate passed
