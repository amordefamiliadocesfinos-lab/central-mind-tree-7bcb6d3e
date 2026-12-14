-- Synthetic OAuth claims only. Production trusts verified Auth JWT/session, not fixture settings.
CREATE TABLE auth.oauth_clients(id uuid PRIMARY KEY,deleted_at timestamptz);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,oauth_client_id uuid,not_after timestamptz);
CREATE TABLE auth.oauth_consents(id uuid PRIMARY KEY,user_id uuid NOT NULL,client_id uuid NOT NULL,revoked_at timestamptz);
ALTER TABLE public.financial_accounts ADD COLUMN name text NOT NULL DEFAULT 'Conta sintética';
\ir ../docs/architecture/proposals/FIN_MC_E01_OAUTH_CHANNEL_NAO_APLICAR.sql
INSERT INTO auth.oauth_clients VALUES ('90000000-0000-4000-8000-000000000001',NULL),('90000000-0000-4000-8000-000000000002',NULL);
INSERT INTO auth.sessions VALUES ('91000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','90000000-0000-4000-8000-000000000001',NULL),
 ('91000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','90000000-0000-4000-8000-000000000002',NULL);
INSERT INTO auth.oauth_consents VALUES ('92000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','90000000-0000-4000-8000-000000000001',NULL);
INSERT INTO fin_mc_private.oauth_agent_bindings(actor_id,oauth_client_id,agent_id) VALUES ('20000000-0000-4000-8000-000000000002','90000000-0000-4000-8000-000000000001','80000000-0000-4000-8000-000000000001');
UPDATE fin_mc_private.agent_import_grants SET active=true;
INSERT INTO public.financial_entries(id,context_id,type,description,value,value_paid,due_date,account_id,lifecycle_status,is_conciliated)
VALUES ('50000000-0000-4000-8000-000000000103','10000000-0000-4000-8000-000000000002','pagar','Obrigação OAuth sintética',6,0,'2025-12-24','30000000-0000-4000-8000-000000000002','active',false);
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000002',true);
SELECT set_config('fixture.jwt','{"client_id":"90000000-0000-4000-8000-000000000001","session_id":"91000000-0000-4000-8000-000000000001"}',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000002'; acc uuid:='30000000-0000-4000-8000-000000000002'; res jsonb;
BEGIN
 res:=public.fin_mc_oauth_references_v1();
 IF jsonb_array_length(res->'accounts')<>1 OR res#>>'{accounts,0,account_id}'<>acc::text THEN RAISE EXCEPTION 'OAuth references out of scope'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries) OR EXISTS(SELECT 1 FROM public.financial_accounts) THEN RAISE EXCEPTION 'OAuth inherited direct human read'; END IF;
 res:=public.fin_mc_oauth_import_new_v1(ctx,acc,'bank','oauth.ofx','ofx',repeat('1',64),'[{"external_id":"oauth-new","type":"receber","description":"OAuth sintético","value":5,"movement_date":"2025-12-23","due_date":"2025-12-23"}]');
 IF res->>'new_count'<>'1' OR (res->>'balance_after')::numeric<>258.66 THEN RAISE EXCEPTION 'OAuth import failed'; END IF;
 res:=public.fin_mc_oauth_reconcile_v1(ctx,acc,'entry','50000000-0000-4000-8000-000000000103','oauth.ofx','ofx',repeat('1',64),'oauth-settle','pagar','OAuth baixa',6,'2025-12-24');
 IF (res->>'balance_after')::numeric<>252.66 OR res->>'replayed'<>'false' THEN RAISE EXCEPTION 'OAuth reconciliation failed'; END IF;
 res:=public.fin_mc_oauth_account_state_v1(ctx,acc,'bank','2025-12-01','2025-12-31');
 IF (res->>'current_balance')::numeric<>252.66 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(res->'movements') x WHERE x->>'import_external_id'='oauth-settle') OR EXISTS(SELECT 1 FROM jsonb_array_elements(res->'entries') x WHERE x->>'id'='50000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'OAuth account state incorrect'; END IF;
 BEGIN
  PERFORM public.fin_mc_oauth_account_state_v1(ctx,'30000000-0000-4000-8000-000000000003','card','2025-12-01','2025-12-31');
  RAISE EXCEPTION 'ungranted account read'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,acc,'bank','oauth.ofx','ofx',repeat('1',64),'[]');
  RAISE EXCEPTION 'OAuth accepted human import path'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_record_manual_obligation_v1(ctx,'70000000-0000-4000-8000-000000000011','pagar','OAuth bypass',1,'2025-12-24');
  RAISE EXCEPTION 'OAuth accepted human writer'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_oauth_import_new_v1(ctx,'30000000-0000-4000-8000-000000000003','card','oauth.ofx','ofx',repeat('1',64),'[]');
  RAISE EXCEPTION 'ungranted card accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_oauth_import_new_v1('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','bank','oauth.ofx','ofx',repeat('1',64),'[]');
  RAISE EXCEPTION 'company accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('fixture.jwt','{"client_id":"90000000-0000-4000-8000-000000000002","session_id":"91000000-0000-4000-8000-000000000002"}',true);
DO $$ BEGIN
 BEGIN PERFORM public.fin_mc_oauth_references_v1(); RAISE EXCEPTION 'unknown OAuth client accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('fixture.jwt','{"client_id":"90000000-0000-4000-8000-000000000001","session_id":"91000000-0000-4000-8000-000000000002"}',true);
DO $$ BEGIN
 BEGIN PERFORM public.fin_mc_oauth_references_v1(); RAISE EXCEPTION 'mismatched OAuth session accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE auth.oauth_consents SET revoked_at=now();
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.jwt','{"client_id":"90000000-0000-4000-8000-000000000001","session_id":"91000000-0000-4000-8000-000000000001"}',true);
DO $$ BEGIN
 BEGIN PERFORM public.fin_mc_oauth_references_v1(); RAISE EXCEPTION 'revoked OAuth consent accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('fixture.jwt','{}',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.financial_entries)<>13 OR (SELECT count(*) FROM public.financial_movements)<>10 OR (SELECT sum(current_balance) FROM public.financial_accounts)<>352.66 OR (SELECT count(*) FROM fin_mc_private.import_fact_receipts)<>9 THEN RAISE EXCEPTION 'OAuth fixture final ledger mismatch'; END IF;
END $$;
