-- FIN-MC E01 transition A — additive corporate singleton, no new context activation.
-- Draft migration, based on ledger predecessor 0073. No updates to existing facts.
-- Must be executed within the migration transaction; lock timeout protects live operation.
SET LOCAL lock_timeout='3s';
--> statement-breakpoint
LOCK TABLE public.financial_accounts,public.financial_categories,public.financial_entries,public.financial_movements IN ACCESS EXCLUSIVE MODE;
--> statement-breakpoint
DO $$
BEGIN
 IF to_regclass('public.financial_contexts') IS NOT NULL OR EXISTS(
 SELECT 1 FROM information_schema.columns WHERE table_schema='public'
 AND table_name IN ('financial_accounts','financial_categories','financial_entries','financial_movements') AND column_name='context_id')
 THEN RAISE EXCEPTION 'Schema já transicionado ou divergente'; END IF;
END $$;
--> statement-breakpoint
CREATE TABLE public.financial_contexts(
 id uuid PRIMARY KEY,
 name text NOT NULL CHECK(length(btrim(name))>0),
 model text NOT NULL CHECK(model IN ('business','personal','family','investment','other_income')),
 policy text NOT NULL CHECK(policy IN ('g3','standard')),
 active boolean NOT NULL DEFAULT true,
 CHECK(model='business' OR policy='standard'),
 CONSTRAINT fin_mc_stage_a_context_gate CHECK(id='10000000-0000-4000-8000-000000000001'::uuid AND model='business' AND policy='g3' AND active)
);
--> statement-breakpoint
ALTER TABLE public.financial_contexts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.financial_contexts FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
INSERT INTO public.financial_contexts(id,name,model,policy)
VALUES('10000000-0000-4000-8000-000000000001','Amor de Família','business','g3');
--> statement-breakpoint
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
