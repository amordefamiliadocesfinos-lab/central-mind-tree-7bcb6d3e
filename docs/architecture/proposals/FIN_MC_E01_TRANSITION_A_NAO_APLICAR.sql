-- FIN-MC E01 transition A: candidate only, not a Drizzle migration.
-- Alternative first step to the earlier all-at-once disposable foundation.
-- No new context or membership may be created in this stage. Legacy authorization,
-- G3, grants, existing foreign keys and triggers remain unchanged.
-- Run in a single transaction on a disposable clone. Never apply as-is to Core.
SET LOCAL lock_timeout='3s';
LOCK TABLE public.financial_accounts,public.financial_categories,public.financial_entries,public.financial_movements IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
 IF to_regclass('public.financial_contexts') IS NOT NULL OR EXISTS(
 SELECT 1 FROM information_schema.columns WHERE table_schema='public'
 AND table_name IN ('financial_accounts','financial_categories','financial_entries','financial_movements') AND column_name='context_id')
 THEN RAISE EXCEPTION 'Schema já transicionado ou divergente'; END IF;
END $$;
CREATE TABLE public.financial_contexts(
 id uuid PRIMARY KEY,
 name text NOT NULL CHECK(length(btrim(name))>0),
 model text NOT NULL CHECK(model IN ('business','personal','family','investment','other_income')),
 policy text NOT NULL CHECK(policy IN ('g3','standard')),
 active boolean NOT NULL DEFAULT true,
 CHECK(model='business' OR policy='standard'),
 CONSTRAINT fin_mc_stage_a_context_gate CHECK(id='10000000-0000-4000-8000-000000000001'::uuid AND model='business' AND policy='g3' AND active)
);
ALTER TABLE public.financial_contexts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.financial_contexts FROM PUBLIC,anon,authenticated;
INSERT INTO public.financial_contexts(id,name,model,policy)
VALUES('10000000-0000-4000-8000-000000000001','Amor de Família','business','g3');
-- Constant NOT NULL DEFAULT adds the legacy identity without rewriting business
-- values or firing per-row payment/salary/purchase triggers.
-- The default is safe ONLY while the singleton gate remains enforced.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['financial_accounts','financial_categories','financial_entries','financial_movements'] LOOP
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN context_id uuid NOT NULL DEFAULT %L::uuid',t,'10000000-0000-4000-8000-000000000001');
  EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT fin_mc_stage_a_business_only CHECK(context_id=%L::uuid)',t,'10000000-0000-4000-8000-000000000001');
  EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT fin_mc_stage_a_context_fk FOREIGN KEY(context_id) REFERENCES public.financial_contexts(id)',t);
 END LOOP;
END $$;
-- No composite relationships yet: preserve existing PostgREST embedding contract.
-- No membership, new context writer or MCP activation. Stage B must drop the
-- legacy default AND singleton constraints atomically with verified isolation,
-- explicit legacy scope, and validated membership. Never merely remove the gate.
