-- Included by fin-mc-e01-context.disposable.sql; synthetic data only.
ALTER TABLE public.financial_accounts ADD COLUMN balance_opening_date date, ADD COLUMN updated_at timestamptz DEFAULT now();
UPDATE public.financial_accounts SET balance_opening_date='2025-01-01' WHERE type='banco';
ALTER TABLE public.financial_entries ADD COLUMN updated_at timestamptz DEFAULT now(),
 ADD COLUMN import_source text, ADD COLUMN import_file_name text, ADD COLUMN import_file_type text,
 ADD COLUMN imported_at timestamptz, ADD COLUMN imported_by text, ADD COLUMN import_hash text UNIQUE,
 ADD COLUMN import_external_id text, ADD COLUMN import_transaction_date date, ADD COLUMN competence_date date,
 ADD COLUMN payment_date date, ADD COLUMN conciliated_at timestamptz;
ALTER TABLE public.financial_movements ALTER COLUMN id SET DEFAULT gen_random_uuid(),
 ADD COLUMN movement_date date, ADD COLUMN import_hash text UNIQUE, ADD COLUMN import_source text,
 ADD COLUMN import_external_id text, ADD COLUMN imported_at timestamptz, ADD COLUMN import_file_name text,
 ADD COLUMN import_file_type text, ADD COLUMN imported_by text;
\ir fin-mc-e01-canonical-motor.fixture.sql
\ir ../docs/architecture/proposals/FIN_MC_E01_IMPORT_NEW_FACTS_NAO_APLICAR.sql
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000002',true);
DO $$
DECLARE res jsonb; replay jsonb; card jsonb; rows jsonb:='[
 {"external_id":"bank-fixture-1","type":"receber","description":"Crédito sintético","value":100,"movement_date":"2025-12-10","due_date":"2025-12-10"},
 {"external_id":"bank-fixture-2","type":"pagar","description":"Débito sintético","value":12.34,"movement_date":"2025-12-11","due_date":"2025-12-11"}
 ]';
BEGIN
 res:=public.fin_mc_import_new_facts_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','fixture.ofx','ofx',repeat('a',64),rows);
 replay:=public.fin_mc_import_new_facts_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','fixture.csv','csv',repeat('b',64),rows);
 IF res->>'new_count'<>'2' OR (res->>'balance_after')::numeric<>287.66 OR replay->>'new_count'<>'0' OR (replay->>'balance_after')::numeric<>287.66 OR (res#>>'{rows,0,entry_id}') IS DISTINCT FROM (replay#>>'{rows,0,entry_id}') THEN RAISE EXCEPTION 'bank import/replay failed: % %',res,replay; END IF;
 card:=public.fin_mc_import_new_facts_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003','card','card.ofx','ofx',repeat('c',64),'[{"external_id":"card-fixture-1","type":"pagar","description":"Compra sintética","value":34.56,"movement_date":"2025-12-11","due_date":"2026-01-10","category_id":"40000000-0000-4000-8000-000000000002"}]');
 IF card->>'new_count'<>'1' OR (card->>'balance_after')::numeric<>0 OR (card#>'{rows,0,movement_id}') IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'card cash effect: %',card; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=(card#>>'{rows,0,entry_id}')::uuid AND value=34.56 AND value_paid=0 AND due_date='2026-01-10' AND import_transaction_date='2025-12-11' AND NOT is_conciliated) THEN RAISE EXCEPTION 'card obligation semantics failed'; END IF;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','fixture.ofx','ofx',repeat('a',64),jsonb_build_array((rows->0)||'{"value":101}'::jsonb));
  RAISE EXCEPTION 'changed original accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','fixture.ofx','ofx',repeat('a',64),jsonb_build_array((rows->0)||'{"external_id":"possible-duplicate"}'::jsonb));
  RAISE EXCEPTION 'ambiguous fact accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','fixture.ofx','ofx',repeat('a',64),jsonb_build_array((rows->0)||'{"external_id":"invalid-cat","value":3,"category_id":"40000000-0000-4000-8000-000000000001"}'::jsonb));
  RAISE EXCEPTION 'cross category accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','fixture.ofx','ofx',repeat('a',64),jsonb_build_array((rows->0)||'{"external_id":"would-write","value":7}'::jsonb,(rows->1)||'{"external_id":"invalid-fraction","value":1.001}'::jsonb));
  RAISE EXCEPTION 'invalid batch accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF (SELECT count(*) FROM public.financial_entries)<>5 OR (SELECT count(*) FROM public.financial_movements)<>3 OR (SELECT sum(current_balance) FROM public.financial_accounts)<>287.66 THEN RAISE EXCEPTION 'human import totals or atomicity failed'; END IF;
END $$;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','bank','fixture.ofx','ofx',repeat('a',64),'[]');
  RAISE EXCEPTION 'business bypass accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (SELECT count(*) FROM public.financial_entries)<>2 OR (SELECT sum(current_balance) FROM public.financial_accounts)<>100 THEN RAISE EXCEPTION 'business changed'; END IF;
END $$;
SELECT set_config('fixture.user_id','20000000-0000-4000-8000-000000000003',true);
DO $$ BEGIN
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','fixture.ofx','ofx',repeat('a',64),'[]');
  RAISE EXCEPTION 'viewer import accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- Simulate only the private server-side call, not an authenticated ChatGPT session.
UPDATE fin_mc_private.agent_import_grants SET active=true;
DO $$
DECLARE res jsonb; rows jsonb:='[{"external_id":"agent-fixture-1","type":"receber","description":"Crédito sintético agente","value":20,"movement_date":"2025-12-12","due_date":"2025-12-12"}]';
BEGIN
 res:=fin_mc_private.import_new_facts('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','agent.ofx','ofx',repeat('d',64),rows,'80000000-0000-4000-8000-000000000001');
 IF res->>'new_count'<>'1' OR (res->>'balance_after')::numeric<>307.66 THEN RAISE EXCEPTION 'agent import failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM fin_mc_private.import_fact_receipts WHERE entry_id=(res#>>'{rows,0,entry_id}')::uuid AND actor_id IS NULL AND agent_id='80000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'agent receipt identity failed'; END IF;
 UPDATE fin_mc_private.agent_import_grants SET active=false;
 BEGIN
  PERFORM fin_mc_private.import_new_facts('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','bank','agent.ofx','ofx',repeat('d',64),rows,'80000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'revoked agent replay accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (SELECT count(*) FROM public.financial_entries)<>9 OR (SELECT count(*) FROM public.financial_movements)<>5 OR (SELECT sum(current_balance) FROM public.financial_accounts)<>407.66 OR (SELECT count(*) FROM fin_mc_private.import_fact_receipts)<>4 THEN RAISE EXCEPTION 'final synthetic ledger mismatch'; END IF;
END $$;
