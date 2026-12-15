-- FIN-MC B: CANDIDATE ONLY. Do not execute in production.
-- Requires the applied A schema and a reviewed member/consumer cutover.
SET LOCAL lock_timeout='3s';
--> statement-breakpoint
LOCK TABLE public.financial_accounts,public.financial_categories,public.financial_entries,public.financial_movements IN ACCESS EXCLUSIVE MODE;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_CONTEXT_FOUNDATION_NAO_APLICAR.sql
-- CANDIDATO E01.5, NÃO APLICAR EM PRODUÇÃO.
-- Executar somente em banco descartável até adaptação dos consumidores/RPCs.
-- Não criar autorização de proprietário por inferência. Sem default global.
-- Stage B: run ONLY after TRANSITION_A in the same disposable transaction.
-- It is not a production release. Legacy callers and privileged readers must
-- be scoped before releasing the hard singleton gate in any real environment.
DO $$
DECLARE t text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.financial_contexts'::regclass AND conname='fin_mc_stage_a_context_gate' AND convalidated)
 OR (SELECT count(*) FROM public.financial_contexts)<>1
 OR NOT EXISTS(SELECT 1 FROM public.financial_contexts WHERE id='10000000-0000-4000-8000-000000000001'::uuid AND model='business' AND policy='g3' AND active)
 THEN RAISE EXCEPTION 'Transition A missing or divergent'; END IF;
 FOREACH t IN ARRAY ARRAY['financial_accounts','financial_categories','financial_entries','financial_movements'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=format('public.%I',t)::regclass AND conname='fin_mc_stage_a_business_only' AND convalidated)
  OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=format('public.%I',t)::regclass AND conname='fin_mc_stage_a_context_fk' AND convalidated)
  THEN RAISE EXCEPTION 'Stage A invariant absent on %',t; END IF;
 END LOOP;
END $$;
--> statement-breakpoint
CREATE TABLE public.financial_context_members (
 context_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 auth_user_id uuid NOT NULL REFERENCES auth.users(id),
 access_level text NOT NULL CHECK (access_level IN ('owner','editor','viewer')),
 active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(context_id, auth_user_id)
);
--> statement-breakpoint
ALTER TABLE public.financial_contexts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.financial_context_members ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.financial_contexts,public.financial_context_members FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT SELECT ON public.financial_contexts TO authenticated;
--> statement-breakpoint
-- Membership is administered only by a separately authorized server contract.
-- Security definer reads membership, never accepts caller identity as an argument.
CREATE FUNCTION public.fin_mc_can_access(p_context uuid,p_write boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog,pg_temp
AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
   SELECT 1 FROM public.financial_context_members m
   JOIN public.financial_contexts c ON c.id=m.context_id
   JOIN auth.users u ON u.id=m.auth_user_id
   WHERE m.context_id=p_context AND m.auth_user_id=auth.uid()
   AND m.active AND c.active AND u.is_anonymous IS FALSE
   AND (nullif(auth.jwt()->>'client_id','') IS NULL OR (c.id='10000000-0000-4000-8000-000000000001'::uuid AND NOT p_write))
   AND (NOT p_write OR m.access_level IN ('owner','editor'))
 )
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_can_access(uuid,boolean) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_can_access(uuid,boolean) TO authenticated;
--> statement-breakpoint
CREATE POLICY fin_mc_context_select ON public.financial_contexts FOR SELECT TO authenticated USING (public.fin_mc_can_access(id,false));
--> statement-breakpoint

-- Context and existing rows already assigned without UPDATE in stage A.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['financial_accounts','financial_categories','financial_entries','financial_movements'] LOOP
  EXECUTE format('ALTER TABLE public.%I ALTER COLUMN context_id DROP DEFAULT',t);
  EXECUTE format('ALTER TABLE public.%I ADD UNIQUE(context_id,id)',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 END LOOP;
END $$;
--> statement-breakpoint
-- Existing single-ID foreign keys are preserved. Composite keys add scope consistency.
ALTER TABLE public.financial_entries ADD CONSTRAINT fin_mc_entry_account_fk FOREIGN KEY(context_id,account_id) REFERENCES public.financial_accounts(context_id,id);
--> statement-breakpoint
ALTER TABLE public.financial_entries ADD CONSTRAINT fin_mc_entry_category_fk FOREIGN KEY(context_id,category_id) REFERENCES public.financial_categories(context_id,id);
--> statement-breakpoint
ALTER TABLE public.financial_entries ADD CONSTRAINT fin_mc_entry_parent_fk FOREIGN KEY(context_id,parent_entry_id) REFERENCES public.financial_entries(context_id,id) ON DELETE SET NULL (parent_entry_id);
--> statement-breakpoint
ALTER TABLE public.financial_movements ADD CONSTRAINT fin_mc_movement_entry_fk FOREIGN KEY(context_id,entry_id) REFERENCES public.financial_entries(context_id,id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE public.financial_movements ADD CONSTRAINT fin_mc_movement_account_fk FOREIGN KEY(context_id,account_id) REFERENCES public.financial_accounts(context_id,id);
--> statement-breakpoint

CREATE FUNCTION public.fin_mc_prevent_context_change() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.context_id IS DISTINCT FROM OLD.context_id THEN
  RAISE EXCEPTION 'Contexto financeiro imutável' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
-- Replace ONLY the known legacy policies. Abort on unexpected policy instead of weakening it.
DO $$
DECLARE p record; t text; allowed text[];
BEGIN
 FOREACH t IN ARRAY ARRAY['financial_accounts','financial_categories','financial_entries','financial_movements'] LOOP
  allowed:=CASE t WHEN 'financial_accounts' THEN ARRAY['Allow all on financial_accounts']
   WHEN 'financial_categories' THEN ARRAY['Allow all on financial_categories']
   WHEN 'financial_movements' THEN ARRAY['Allow all on financial_movements']
   ELSE ARRAY['Active financial entries are readable','Financial entries can be deleted','Financial entries can be inserted','Financial entries can be updated'] END;
  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=t LOOP
   IF NOT p.policyname=ANY(allowed) THEN RAISE EXCEPTION 'Unexpected existing policy: %.%',t,p.policyname; END IF;
   EXECUTE format('DROP POLICY %I ON public.%I',p.policyname,t);
  END LOOP;
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon',t);
  -- Preserve active-entry visibility for normal users.
  EXECUTE format('CREATE POLICY fin_mc_select ON public.%I FOR SELECT TO authenticated USING (public.fin_mc_can_access(context_id,false)%s)',t,
   CASE WHEN t='financial_entries' THEN ' AND lifecycle_status = ''active''' ELSE '' END);
  -- Preserve the existing business UI mutation contract only for explicitly
  -- authorized business members; no generic writes in the new contexts.
  EXECUTE format('CREATE POLICY fin_mc_business_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (context_id=%L::uuid AND public.fin_mc_can_access(context_id,true))',t,'10000000-0000-4000-8000-000000000001');
  EXECUTE format('CREATE POLICY fin_mc_business_update ON public.%I FOR UPDATE TO authenticated USING (context_id=%L::uuid AND public.fin_mc_can_access(context_id,true)) WITH CHECK (context_id=%L::uuid AND public.fin_mc_can_access(context_id,true))',t,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
  EXECUTE format('CREATE POLICY fin_mc_business_delete ON public.%I FOR DELETE TO authenticated USING (context_id=%L::uuid AND public.fin_mc_can_access(context_id,true))',t,'10000000-0000-4000-8000-000000000001');
  EXECUTE format('CREATE TRIGGER fin_mc_context_immutable BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fin_mc_prevent_context_change()',t);
 END LOOP;
END $$;
--> statement-breakpoint
-- Only business-member CRUD policies are present. New contexts use scoped writers.
-- Not deployable until all company consumers and privileged paths are migrated.
-- G3 remains unchanged. SECURITY DEFINER gateway and derived relations not yet scoped:
-- do not insert real personal data or activate this candidate on production.

-- Release stage A gates only after the disposable stage B security shape exists.
-- No legacy implicit default remains. Production cutover requires complete
-- reader/writer adaptation, not just this schema.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['financial_accounts','financial_categories','financial_entries','financial_movements'] LOOP
  EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT fin_mc_stage_a_business_only',t);
  EXECUTE format('ALTER TABLE public.%I RENAME CONSTRAINT fin_mc_stage_a_context_fk TO fin_mc_context_fk',t);
 END LOOP;
END $$;
--> statement-breakpoint
ALTER TABLE public.financial_contexts DROP CONSTRAINT fin_mc_stage_a_context_gate;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_IMPORT_SCOPE_NAO_APLICAR.sql
-- FIN-MC V1.2 candidate, disposable database only.
-- One server-side import scope for UI and the authorized chat channel.
-- This is eligibility/authorization, not an import writer or permission to
-- call a legacy unscoped writer. No G3 changes and no real grants seeded.
CREATE SCHEMA fin_mc_private;
--> statement-breakpoint
REVOKE ALL ON SCHEMA fin_mc_private FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE TABLE fin_mc_private.agent_import_grants (
 agent_id uuid NOT NULL,
 context_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 account_id uuid NOT NULL,
 granted_by uuid NOT NULL REFERENCES auth.users(id),
 allow_bank boolean NOT NULL DEFAULT false,
 allow_card boolean NOT NULL DEFAULT false,
 active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(agent_id,context_id,account_id),
 FOREIGN KEY(context_id,account_id) REFERENCES public.financial_accounts(context_id,id),
 CHECK(allow_bank OR allow_card)
);
--> statement-breakpoint
ALTER TABLE fin_mc_private.agent_import_grants ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON fin_mc_private.agent_import_grants FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

-- Private common resolver; the outer trusted server channel supplies agent_id
-- only after authenticating its credential and resolving its actual identity.
-- Never use a user/agent ID supplied by an arbitrary chat payload.
CREATE FUNCTION fin_mc_private.import_scope(
 p_context uuid,p_account uuid,p_kind text,p_agent uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_actor uuid:=auth.uid(); v_context public.financial_contexts%ROWTYPE; v_account public.financial_accounts%ROWTYPE;
BEGIN
 IF p_context IS NULL OR p_account IS NULL OR p_kind IS NULL OR p_kind NOT IN ('bank','card') THEN
  RAISE EXCEPTION 'Contexto, conta ou origem inválida' USING ERRCODE='22023';
 END IF;
 SELECT * INTO v_context FROM public.financial_contexts WHERE id=p_context AND active FOR SHARE;
 IF NOT FOUND OR v_context.policy<>'standard' OR v_context.model='business' THEN
  RAISE EXCEPTION 'Contexto não habilitado neste canal' USING ERRCODE='42501';
 END IF;
 SELECT * INTO v_account FROM public.financial_accounts
 WHERE id=p_account AND context_id=p_context AND is_active FOR SHARE;
 IF NOT FOUND OR v_account.type IS DISTINCT FROM (CASE WHEN p_kind='bank' THEN 'banco' ELSE 'cartao' END) THEN
  RAISE EXCEPTION 'Conta não autorizada para esta importação' USING ERRCODE='42501';
 END IF;
 IF p_agent IS NULL THEN
  IF nullif(auth.jwt()->>'client_id','') IS NOT NULL THEN RAISE EXCEPTION 'Use o canal OAuth autorizado' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.financial_context_members m JOIN auth.users u ON u.id=m.auth_user_id
  WHERE m.context_id=p_context AND m.auth_user_id=v_actor AND m.active
   AND m.access_level IN ('owner','editor') AND u.is_anonymous IS FALSE
  FOR SHARE OF m,u;
 ELSE
  -- Grant is specific to an agent, context, account and source kind;
  -- revoked grants and former grantor membership never authorize a replay.
  PERFORM 1 FROM fin_mc_private.agent_import_grants g
  JOIN public.financial_context_members m ON m.context_id=g.context_id AND m.auth_user_id=g.granted_by
  JOIN auth.users u ON u.id=m.auth_user_id
  WHERE g.agent_id=p_agent AND g.context_id=p_context AND g.account_id=p_account AND g.active
   AND m.active AND m.access_level='owner' AND u.is_anonymous IS FALSE
   AND CASE WHEN p_kind='bank' THEN g.allow_bank ELSE g.allow_card END
  FOR SHARE OF g,m,u;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Importação não autorizada neste contexto' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('context_id',p_context,'account_id',p_account,'kind',p_kind,
  'policy','standard','authorization_confirmed',true,'writer_enabled',false);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.import_scope(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

-- UI preflight only. Agent identity cannot be supplied here.
CREATE FUNCTION public.fin_mc_import_scope_v1(p_context uuid,p_account uuid,p_kind text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT fin_mc_private.import_scope(p_context,p_account,p_kind,NULL::uuid)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_import_scope_v1(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_import_scope_v1(uuid,uuid,text) TO authenticated;
--> statement-breakpoint

-- Next: the agent gateway must authenticate its own identity, use this private
-- resolver in the SAME transaction as the scoped import kernel, and log
-- agent identity separately from grantor. No service endpoint exposed here.
-- The future writer must repeat the check under lock, not rely on the UI preview.

-- SOURCE docs/architecture/proposals/FIN_MC_E01_COMMERCIAL_RELATIONS_NAO_APLICAR.sql
-- Candidate after B. Restrict existing commercial/production relations to the
-- company. Do not change existing FK names or PostgREST embeddings.
-- All newly scoped personal contacts/operations require their own later contract.
ALTER TABLE public.financial_entries ADD CONSTRAINT fin_mc_commercial_entry_context CHECK (
 context_id='10000000-0000-4000-8000-000000000001'::uuid OR (
 contact_id IS NULL AND order_id IS NULL AND purchase_order_id IS NULL
 AND external_freight_purchase_order_id IS NULL AND platform_id IS NULL
 AND channel_account_id IS NULL AND sales_channel IS NULL AND marketplace_account IS NULL
 )
);
--> statement-breakpoint
CREATE FUNCTION fin_mc_private.require_business_financial_reference()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE target_id uuid;
BEGIN
 IF TG_NARGS<>2 OR TG_ARGV[0] NOT IN('account','entry') THEN RAISE EXCEPTION 'Invalid commercial reference guard'; END IF;
 target_id:=(to_jsonb(NEW)->>TG_ARGV[1])::uuid;
 IF target_id IS NULL THEN RETURN NEW; END IF;
 IF TG_ARGV[0]='account' THEN
  PERFORM 1 FROM public.financial_accounts WHERE id=target_id AND context_id='10000000-0000-4000-8000-000000000001'::uuid FOR SHARE;
 ELSE
  PERFORM 1 FROM public.financial_entries WHERE id=target_id AND context_id='10000000-0000-4000-8000-000000000001'::uuid FOR SHARE;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Referência financeira não empresarial' USING ERRCODE='23503'; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.require_business_financial_reference() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
DO $$
DECLARE r record; invalid boolean; target_table text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('orders','financial_account_id','account'),
 ('marketplace_settlements','financial_account_id','account'),
 ('financial_order_links','financial_entry_id','entry'),
 ('production_closing_financial_entries','financial_entry_id','entry'),
 ('production_salary_card_allocations','source_entry_id','entry'),
 ('production_salary_card_allocations','target_entry_id','entry'),
 ('economic_financial_attributions','financial_entry_id','entry'),
 ('economic_prediction_reconciliations','financial_entry_id','entry')
 ) x(relation,col,kind) LOOP
  target_table:=CASE r.kind WHEN 'account' THEN 'financial_accounts' ELSE 'financial_entries' END;
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I x WHERE x.%I IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.%I f WHERE f.id=x.%I AND f.context_id=%L::uuid))',
   r.relation,r.col,target_table,r.col,'10000000-0000-4000-8000-000000000001') INTO invalid;
  IF invalid THEN RAISE EXCEPTION 'Existing commercial reference out of scope: %.%',r.relation,r.col; END IF;
  EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I ON public.%I FOR EACH ROW EXECUTE FUNCTION fin_mc_private.require_business_financial_reference(%L,%L)',
   'fin_mc_'||r.col,r.col,r.relation,r.kind,r.col);
 END LOOP;
END $$;
--> statement-breakpoint
-- Does not cover private G3/settlement relations, contextual observations,
-- contact models, or every privileged legacy function. Not deployable alone.

-- SOURCE docs/architecture/proposals/FIN_MC_E01_PRIVATE_RELATIONS_SCOPE_NAO_APLICAR.sql
-- Candidate B extension. Existing G3 and documentary/historical relations
-- remain enterprise-only. New-context evidence has its own scoped receipts.
-- Requires the canonical composite relationships and immutable context.
CREATE FUNCTION fin_mc_private.require_legacy_business_reference()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE target_id uuid; target_table text; valid boolean;
BEGIN
 IF TG_NARGS<>2 OR TG_ARGV[0] NOT IN('account','entry','movement') THEN RAISE EXCEPTION 'Invalid legacy financial reference guard'; END IF;
 target_id:=(to_jsonb(NEW)->>TG_ARGV[1])::uuid;
 IF target_id IS NULL THEN RETURN NEW; END IF;
 target_table:=CASE TG_ARGV[0] WHEN 'account' THEN 'financial_accounts' WHEN 'entry' THEN 'financial_entries' ELSE 'financial_movements' END;
 EXECUTE format('SELECT true FROM public.%I WHERE id=$1 AND context_id=$2 FOR SHARE',target_table) INTO valid
 USING target_id,'10000000-0000-4000-8000-000000000001'::uuid;
 IF valid IS DISTINCT FROM true THEN RAISE EXCEPTION 'Referência financeira legada fora do contexto empresarial' USING ERRCODE='23503'; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.require_legacy_business_reference() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
DO $$
DECLARE r record; invalid boolean; target_table text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('fin_e3_card_private','authorization_requests','account_id','account'),
 ('fin_e3_card_private','authorizations','account_id','account'),
 ('fin_e3_card_private','reviewed_residuals','account_id','account'),
 ('fin_settlement_private','historical_purchase_settlements','entry_id','entry'),
 ('fin_settlement_private','historical_purchase_settlements','source_entry_id','entry'),
 ('fin_settlement_private','supplier_credits','entry_id','entry'),
 ('public','fin_bank_account_observations','account_id','account'),
 ('public','fin_credit_card_observations','account_id','account'),
 ('public','fin_bank_statement_evidence_groups','account_id','account'),
 ('public','fin_bank_statement_evidence_movements','movement_id','movement')
 ) x(schema_name,relation,col,kind) LOOP
  target_table:=CASE r.kind WHEN 'account' THEN 'financial_accounts' WHEN 'entry' THEN 'financial_entries' ELSE 'financial_movements' END;
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I x WHERE x.%I IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.%I f WHERE f.id=x.%I AND f.context_id=%L::uuid))',
   r.schema_name,r.relation,r.col,target_table,r.col,'10000000-0000-4000-8000-000000000001') INTO invalid;
  IF invalid THEN RAISE EXCEPTION 'Existing legacy reference out of scope: %.%.%',r.schema_name,r.relation,r.col; END IF;
  EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I ON %I.%I FOR EACH ROW EXECUTE FUNCTION fin_mc_private.require_legacy_business_reference(%L,%L)',
   'fin_mc_legacy_'||r.col,r.col,r.schema_name,r.relation,r.kind,r.col);
 END LOOP;
END $$;
--> statement-breakpoint
-- Not a replacement for authorization or evidence validation. Preserve all
-- original foreign keys, evidence hashes, account constraints and G3 rules.

-- SOURCE docs/architecture/proposals/FIN_MC_E01_BUSINESS_RPC_SCOPE_NAO_APLICAR.sql
-- Candidate after stage A, exact source hash guard; no production deployment.
-- Preserves legacy G3 authorization and receipt contracts. Nested G3 routines still require full validation.

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='finance_agent_dispatch_v1' AND md5(pg_get_functiondef(p.oid))='0326ab254b2be4cdafe101079c085fc8') THEN RAISE EXCEPTION 'Legacy definition drift: finance_agent_dispatch_v1'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.finance_agent_dispatch_v1(p_actor uuid, p_action text, p_payload jsonb, p_idempotency_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE cap uuid; req text; prior finance_agent_private.actions%ROWTYPE; result jsonb; affected int:=0;
 item record; e public.financial_entries%ROWTYPE; a public.financial_accounts%ROWTYPE;
 rows_json jsonb; rid uuid; tid uuid; n int; lim int; offst int;
BEGIN
 cap:=finance_agent_private.lock_owner(p_actor);
 IF p_action IS NULL OR p_action NOT IN ('list_reference_data','query_uncategorized','batch_update_categories','create_transaction','link_card_obligation')
 OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid action or payload'; END IF;
 IF p_idempotency_key IS NOT NULL AND (length(p_idempotency_key) NOT BETWEEN 8 AND 128 OR p_idempotency_key !~ '^[A-Za-z0-9_.:-]+$')
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid idempotency key'; END IF;
 IF p_action IN ('create_transaction','link_card_obligation') AND p_idempotency_key IS NULL
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='idempotency key required'; END IF;
 IF p_action IN ('batch_update_categories','create_transaction','link_card_obligation') THEN
  req:=encode(sha256(convert_to(jsonb_build_object('action',p_action,'payload',p_payload)::text,'UTF8')),'hex');
  IF p_idempotency_key IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text||p_idempotency_key,0));
   SELECT * INTO prior FROM finance_agent_private.actions WHERE actor_id=p_actor AND idempotency_key=p_idempotency_key;
   IF prior.id IS NOT NULL THEN
    IF prior.action<>p_action OR prior.request_hash<>req THEN RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='idempotency conflict'; END IF;
    RETURN prior.receipt||jsonb_build_object('replayed',true);
   END IF;
  END IF;
 END IF;
 lim:=coalesce((p_payload->>'limit')::int,100); offst:=coalesce((p_payload->>'offset')::int,0);
 IF lim NOT BETWEEN 1 AND 500 OR offst NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid pagination'; END IF;
 IF p_action='list_reference_data' THEN
  SELECT jsonb_build_object('accounts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'type',type,'owner_ready',type='cartao')),'[]') FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active),
   'categories',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'type',type)),'[]') FROM public.financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active),
   'open_obligations',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') FROM (
    SELECT f.id,f.description,f.value,f.due_date,f.account_id,f.category_id,f.purchase_order_id,f.purchase_installment_number,p.internal_purchase_number
    FROM public.financial_entries f LEFT JOIN public.purchase_orders p ON p.id=f.purchase_order_id
    WHERE f.context_id='10000000-0000-4000-8000-000000000001'::uuid AND f.lifecycle_status='active' AND f.type='pagar' AND f.value_paid=0 AND f.payment_date IS NULL AND NOT f.is_conciliated
     AND f.import_hash IS NULL AND NOT EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.entry_id=f.id)
    ORDER BY f.due_date,f.id LIMIT lim OFFSET offst) x),'limit',lim,'offset',offst) INTO result;
  RETURN result;
 ELSIF p_action='query_uncategorized' THEN
  IF p_payload->>'from_date' IS NOT NULL AND p_payload->>'to_date' IS NOT NULL AND (p_payload->>'from_date')::date>(p_payload->>'to_date')::date
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid date range'; END IF;
  SELECT jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(x)),'[]'),'limit',lim,'offset',offst) INTO result FROM (
   SELECT id,due_date,import_transaction_date,description,value,type,account_id FROM public.financial_entries
   WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND category_id IS NULL AND lifecycle_status='active'
    AND (p_payload->>'from_date' IS NULL OR due_date>=(p_payload->>'from_date')::date)
    AND (p_payload->>'to_date' IS NULL OR due_date<=(p_payload->>'to_date')::date)
    AND (p_payload->>'account_id' IS NULL OR account_id=(p_payload->>'account_id')::uuid)
   ORDER BY due_date,id LIMIT lim OFFSET offst) x;
  RETURN result;
 ELSIF p_action='batch_update_categories' THEN
  IF jsonb_typeof(p_payload->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='items required'; END IF;
  n:=jsonb_array_length(p_payload->'items');
  IF n NOT BETWEEN 1 AND 300 OR (SELECT count(DISTINCT transaction_id) FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid))<>n
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid or duplicate batch'; END IF;
  -- Same ordering and lock mode as G3: excludes legacy writers and category deactivation.
  LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.financial_categories IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  FOR item IN SELECT * FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,category_id uuid,context text) ORDER BY transaction_id LOOP
   SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=item.transaction_id FOR UPDATE;
   IF e.id IS NULL OR e.lifecycle_status<>'active' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid transaction'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=item.category_id AND is_active AND type IN(e.type,'ambos'))
   THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid category'; END IF;
   -- Categorization must not invalidate the G3 import identity or settled facts.
   IF e.import_source='extrato_cartao' OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
    OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id)
   THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='protected or settled transaction'; END IF;
  END LOOP;
  UPDATE public.financial_entries f SET category_id=x.category_id,updated_at=now()
   FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,category_id uuid) WHERE f.context_id='10000000-0000-4000-8000-000000000001'::uuid AND f.id=x.transaction_id;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>n THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='batch readback count mismatch'; END IF;
  result:=jsonb_build_object('affected_count',affected,'replayed',false);
 ELSIF p_action='create_transaction' THEN
  LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.financial_categories IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  SELECT * INTO a FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=(p_payload->>'account_id')::uuid;
  IF a.id IS NULL OR NOT a.is_active OR a.type='cartao' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='active non-card account required'; END IF;
  IF p_payload->>'type' IS NULL OR p_payload->>'type' NOT IN('pagar','receber') OR nullif(btrim(p_payload->>'description'),'') IS NULL
   OR length(p_payload->>'description')>1000 OR (p_payload->>'amount')::numeric IS NULL OR (p_payload->>'amount')::numeric<=0
   OR (p_payload->>'amount')::numeric>999999999.99 OR (p_payload->>'amount')::numeric<>round((p_payload->>'amount')::numeric,2)
   OR (p_payload->>'due_date')::date IS NULL
   OR NOT EXISTS(SELECT 1 FROM public.financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=(p_payload->>'category_id')::uuid AND is_active AND type IN(p_payload->>'type','ambos'))
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid transaction fields'; END IF;
  IF EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND lifecycle_status='active' AND account_id=a.id AND type=p_payload->>'type'
    AND value=(p_payload->>'amount')::numeric AND due_date=(p_payload->>'due_date')::date AND lower(btrim(description))=lower(btrim(p_payload->>'description')))
  THEN RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='possible duplicate transaction'; END IF;
  INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id)
   VALUES('10000000-0000-4000-8000-000000000001'::uuid,p_payload->>'type',p_payload->>'description',(p_payload->>'amount')::numeric,0,(p_payload->>'due_date')::date,(p_payload->>'due_date')::date,a.id,(p_payload->>'category_id')::uuid) RETURNING id INTO tid;
  affected:=1; result:=jsonb_build_object('transaction_id',tid,'affected_count',1,'replayed',false);
 ELSE
  IF jsonb_typeof(p_payload->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='items required'; END IF;
  n:=jsonb_array_length(p_payload->'items');
  IF n NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid link batch'; END IF;
  LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts,public.financial_categories IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  -- Only existing obligations, never mode=new/date, and no caller-controlled hashes.
  SELECT jsonb_agg(jsonb_build_object('mode','link','entry_id',x.transaction_id,'category_id',x.category_id,'source_date',x.source_date,
    'amount',x.amount,'description',x.description,'external_id',x.external_id,'due_date',x.due_date,
    'hash',fin_e3_card_private.statement_hash((p_payload->>'account_id')::uuid,x.source_date,x.amount,'pagar',x.description,x.external_id)))
   INTO rows_json FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,category_id uuid,source_date date,amount numeric,description text,external_id text,due_date date);
  -- Require caller's reviewed due date, positive cent amount and explicit target for every row.
  IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,due_date date,source_date date,amount numeric)
    WHERE transaction_id IS NULL OR due_date IS NULL OR source_date IS NULL OR amount IS NULL OR amount<=0 OR amount>999999999.99 OR amount<>round(amount,2))
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid obligation target'; END IF;
  -- Do not pass foreign-context identifiers into the legacy G3 internals.
  IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=(p_payload->>'account_id')::uuid)
  OR EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload->'items') x(transaction_id uuid,category_id uuid)
    WHERE NOT EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.id=x.transaction_id)
    OR NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=x.category_id))
  THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='business context required'; END IF;
  rid:=gen_random_uuid();
  PERFORM fin_e3_card_private.agent_prepare_owner_residual(p_actor,rid,(p_payload->>'account_id')::uuid,p_payload->>'file_name',p_payload->>'file_digest',rows_json);
  result:=fin_e3_card_private.agent_apply_reviewed_residual(p_actor,rid);
  affected:=n; result:=result||jsonb_build_object('affected_count',n);
 END IF;
 -- Audit and idempotent receipt commit atomically with the mutation. No secrets or full descriptions.
 INSERT INTO finance_agent_private.actions(actor_id,action,idempotency_key,request_hash,summary,affected_count,receipt)
 VALUES(p_actor,p_action,p_idempotency_key,req,jsonb_build_object('item_count',affected,'account_id',p_payload->>'account_id'),affected,result);
 RETURN result;
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='list_fin_bank_account_management' AND md5(pg_get_functiondef(p.oid))='49171e3f248eb02844b588061acfc86f') THEN RAISE EXCEPTION 'Legacy definition drift: list_fin_bank_account_management'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.list_fin_bank_account_management()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador'
 OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,false)
 OR nullif(auth.jwt()->>'client_id','') IS NOT NULL THEN
  RAISE EXCEPTION 'bank_position_admin_required' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.name,b.id),'[]'::jsonb) INTO v_result
 FROM (
  SELECT a.id,a.name,a.current_balance::text AS current_balance,a.balance_opening_date,
   (CASE WHEN o.id IS NOT NULL THEN jsonb_build_object('id',o.id,'observed_on',o.observed_on,'source',o.source,'observed_balance',o.observed_balance::text,
      'cutoff_kind',o.cutoff_kind,'recorded_at',o.recorded_at) END) AS observation,
   CASE WHEN status.reason='comparable' THEN (a.initial_balance+m.net_at_date)::text END AS internal_at_date,
   CASE WHEN status.reason='comparable' THEN (o.observed_balance-a.initial_balance-m.net_at_date)::text END AS difference,
   status.reason AS comparison_status,
   h.total AS observation_count,h.recent AS history
  FROM public.financial_accounts a
  LEFT JOIN LATERAL (SELECT * FROM public.fin_bank_account_observations WHERE account_id=a.id ORDER BY observed_on DESC,recorded_at DESC,id DESC LIMIT 1) o ON true
  CROSS JOIN LATERAL (
   SELECT coalesce(sum(CASE WHEN e.type='receber' THEN m.value WHEN e.type='pagar' THEN -m.value END)
    FILTER(WHERE m.movement_date>=a.balance_opening_date),0) AS net_all,
    coalesce(sum(CASE WHEN e.type='receber' THEN m.value WHEN e.type='pagar' THEN -m.value END)
    FILTER(WHERE m.movement_date>=a.balance_opening_date AND m.movement_date<=o.observed_on),0) AS net_at_date,
    count(*) FILTER(WHERE (m.movement_date IS NULL OR m.movement_date>=a.balance_opening_date) AND
     (m.movement_date IS NULL OR e.type IS NULL OR e.type NOT IN ('receber','pagar') OR m.value IS NULL)) AS invalid
   FROM public.financial_movements m LEFT JOIN public.financial_entries e ON e.id=m.entry_id AND e.context_id=a.context_id WHERE m.account_id=a.id AND m.context_id=a.context_id
  ) m
  CROSS JOIN LATERAL (SELECT CASE
    WHEN o.id IS NULL THEN 'no_observation'
    WHEN o.cutoff_kind<>'end_of_day' THEN 'intraday'
    WHEN a.balance_opening_date IS NULL OR a.initial_balance IS NULL OR o.observed_on<a.balance_opening_date THEN 'no_baseline'
    WHEN m.invalid<>0 OR a.current_balance IS DISTINCT FROM a.initial_balance+m.net_all THEN 'ledger_drift'
    ELSE 'comparable' END AS reason) status
  CROSS JOIN LATERAL (
    SELECT (SELECT count(*) FROM public.fin_bank_account_observations WHERE account_id=a.id) AS total,
    coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.observed_on DESC,x.recorded_at DESC,x.id DESC),'[]'::jsonb) AS recent
    FROM (SELECT id,observed_on,source,observed_balance::text AS observed_balance,cutoff_kind,recorded_at
     FROM public.fin_bank_account_observations WHERE account_id=a.id ORDER BY observed_on DESC,recorded_at DESC,id DESC LIMIT 30) x
  ) h
  WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.type='banco' AND a.is_active
 ) b;
 RETURN v_result;
END; $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='list_fin_credit_card_management' AND md5(pg_get_functiondef(p.oid))='162458b0eec71c20f4baa2451d2e4853') THEN RAISE EXCEPTION 'Legacy definition drift: list_fin_credit_card_management'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.list_fin_credit_card_management()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador'
 OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,false)
 OR nullif(auth.jwt()->>'client_id','') IS NOT NULL THEN
   RAISE EXCEPTION 'credit_card_admin_required' USING ERRCODE='42501';
 END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(card) ORDER BY card.name,card.id),'[]'::jsonb) INTO v_result
 FROM (
   SELECT a.id,a.name,
     (SELECT jsonb_build_object(
       'id',o.id,'observed_on',o.observed_on,'source',o.source,'total_limit',o.total_limit::text,
       'available_limit',o.available_limit::text,'observed_invoice_amount',o.observed_invoice_amount::text,
       'invoice_state',o.invoice_state,'closing_date',o.closing_date,'due_date',o.due_date,'recorded_at',o.recorded_at
     ) FROM public.fin_credit_card_observations o WHERE o.account_id=a.id
     ORDER BY o.observed_on DESC,o.recorded_at DESC,o.id DESC LIMIT 1) AS observation,
     COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.due_date)
     FROM (SELECT e.due_date,count(*) AS entries,sum(e.value)::text AS principal,
       sum(coalesce(e.value_paid,0))::text AS paid,
       sum(coalesce(e.value_supplier_credit,0))::text AS credit,
       sum(e.value-coalesce(e.value_paid,0)-coalesce(e.value_supplier_credit,0))::text AS remaining
       FROM public.financial_entries e
       WHERE e.context_id=a.context_id AND e.account_id=a.id AND e.type='pagar' AND e.lifecycle_status='active'
       GROUP BY e.due_date
       HAVING sum(e.value-coalesce(e.value_paid,0)-coalesce(e.value_supplier_credit,0))<>0
       OR e.due_date >= ((now() AT TIME ZONE 'America/Sao_Paulo')::date - 90)
     ) c),'[]'::jsonb) AS cycles
   FROM public.financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.type='cartao' AND a.is_active
 ) card;
 RETURN v_result;
END;
$function$;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_BANK_INTERNAL_SCOPE_NAO_APLICAR.sql
-- Candidate only. Exact live definitions + source hash guards.
-- Stage A required; B not authorized until all privileged consumers validated.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='bank_distinct_statement_entry' AND md5(pg_get_functiondef(p.oid))='c98b46046253e3f28c3f145033260929') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.bank_distinct_statement_entry'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.bank_distinct_statement_entry(p_entry uuid, p_account uuid, p_external text, p_file_type text, p_date date)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT p_file_type IN ('csv','ofx') AND nullif(btrim(p_external),'') IS NOT NULL AND EXISTS(
  SELECT 1 FROM public.financial_entries e JOIN public.financial_movements m ON m.entry_id=e.id AND m.context_id=e.context_id
  WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.id=p_entry AND e.lifecycle_status='active' AND e.account_id=p_account
    AND e.is_conciliated AND e.import_source='extrato_arquivo'
    AND e.value>0 AND e.value_paid=e.value AND e.value_supplier_credit=0
    AND e.order_id IS NULL AND e.purchase_order_id IS NULL AND e.external_freight_purchase_order_id IS NULL
    AND NOT EXISTS(SELECT 1 FROM public.production_closing_financial_entries z WHERE z.financial_entry_id=e.id)
    AND NOT EXISTS(SELECT 1 FROM public.financial_order_links z WHERE z.financial_entry_id=e.id)
    AND NOT EXISTS(SELECT 1 FROM public.production_salary_card_allocations z WHERE (z.source_entry_id=e.id OR z.target_entry_id=e.id) AND z.reversed_at IS NULL)
    AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
    AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
    AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
    AND m.import_hash ~ '^[a-f0-9]{64}$' AND m.imported_at IS NOT NULL
    AND nullif(btrim(m.import_external_id),'') IS NOT NULL AND m.import_external_id<>p_external
    AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=e.context_id AND x.entry_id=e.id)=1
    AND NOT EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements x WHERE x.movement_id=m.id)
 );
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_associate_statement_evidence_v1' AND md5(pg_get_functiondef(p.oid))='15f4fd70912cb109d6a6499703e16f01') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_associate_statement_evidence_v1'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fin_e3_associate_statement_evidence_v1(p_account uuid, p_file_name text, p_file_type text, p_groups jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE g jsonb; br jsonb; a public.financial_accounts%ROWTYPE; mid uuid; gid uuid; d date; n int; k int; bank_total numeric; ledger_total numeric; snapshot jsonb; bank_kind text; bank_value numeric; result jsonb:='[]'; ids uuid[]; hs text[]; existing_group uuid; matched int;
BEGIN
 IF fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'proprietário autorizado requerido' USING ERRCODE='42501'; END IF;
 IF p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR p_file_type IS NULL OR p_file_type NOT IN ('ofx','csv','xls','xlsx','txt','pdf') OR p_groups IS NULL OR jsonb_typeof(p_groups)<>'array' OR jsonb_array_length(p_groups) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid documentary batch'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO a FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'banco' OR a.balance_opening_date IS NULL THEN RAISE EXCEPTION 'invalid statement account'; END IF;
 FOR g IN SELECT value FROM jsonb_array_elements(p_groups) LOOP
  IF jsonb_typeof(g->'bank_rows') IS DISTINCT FROM 'array' OR jsonb_typeof(g->'movement_ids') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid evidence group'; END IF;
  n:=jsonb_array_length(g->'bank_rows'); k:=jsonb_array_length(g->'movement_ids');
  IF n NOT BETWEEN 1 AND 300 OR k NOT BETWEEN 1 AND 300 OR (n>1 AND n<>k) THEN RAISE EXCEPTION 'invalid group cardinality'; END IF;
  SELECT array_agg(v::uuid ORDER BY v::uuid) INTO ids FROM jsonb_array_elements_text(g->'movement_ids') t(v);
  IF cardinality(ids)<>(SELECT count(DISTINCT x) FROM unnest(ids) x) THEN RAISE EXCEPTION 'repeated movement in group'; END IF;
  d:=NULL;bank_total:=0;bank_kind:=NULL;bank_value:=NULL;hs:=ARRAY[]::text[];
  FOR br IN SELECT value FROM jsonb_array_elements(g->'bank_rows') LOOP
   IF br->>'hash' IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,(br->>'movement_date')::date,(br->>'value')::numeric,br->>'type',br->>'description',br->>'external_id') THEN RAISE EXCEPTION 'statement identity mismatch'; END IF;
   IF d IS NULL THEN d:=(br->>'movement_date')::date;bank_kind:=br->>'type';bank_value:=(br->>'value')::numeric; END IF;
   IF (br->>'movement_date')::date<>d OR d<a.balance_opening_date OR d>(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'invalid evidence date'; END IF;
   IF n>1 AND (br->>'type'<>bank_kind OR (br->>'value')::numeric<>bank_value OR nullif(br->>'external_id','') IS NULL) THEN RAISE EXCEPTION 'repeated group requires distinct documentary identities and equal direction/value'; END IF;
   hs:=array_append(hs,br->>'hash');
   bank_total:=bank_total+CASE WHEN br->>'type'='receber' THEN (br->>'value')::numeric ELSE -(br->>'value')::numeric END;
  END LOOP;
  IF cardinality(hs)<>(SELECT count(DISTINCT x) FROM unnest(hs) x) OR (n>1 AND n<>(SELECT count(DISTINCT x->>'external_id') FROM jsonb_array_elements(g->'bank_rows') x)) THEN RAISE EXCEPTION 'duplicate bank identity'; END IF;
  SELECT count(*),min(group_id::text)::uuid INTO matched,existing_group FROM public.fin_bank_statement_evidence_rows WHERE hash=ANY(hs);
  IF matched>0 THEN
   IF matched<>n OR (SELECT count(*) FROM public.fin_bank_statement_evidence_rows WHERE group_id=existing_group)<>n OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_rows WHERE hash=ANY(hs) AND group_id<>existing_group) OR NOT EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups WHERE id=existing_group AND account_id=p_account) OR (SELECT array_agg(movement_id ORDER BY movement_id) FROM public.fin_bank_statement_evidence_movements WHERE group_id=existing_group) IS DISTINCT FROM ids THEN RAISE EXCEPTION 'evidence replay conflict'; END IF;
   result:=result||jsonb_build_array(jsonb_build_object('group_id',existing_group,'hashes',to_jsonb(hs),'movement_ids',to_jsonb(ids),'replayed',true));CONTINUE;
  END IF;
  IF EXISTS(SELECT 1 FROM public.financial_movements WHERE import_hash=ANY(hs)) OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=ANY(hs)) OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements WHERE movement_id=ANY(ids)) THEN RAISE EXCEPTION 'evidence already linked'; END IF;
  SELECT count(*),coalesce(sum(CASE WHEN e.type='receber' THEN m.value ELSE -m.value END),0),
   jsonb_agg(jsonb_build_object('id',m.id,'entry_id',e.id,'date',m.movement_date,'type',e.type,'value',m.value,'description',e.description) ORDER BY m.id)
  INTO matched,ledger_total,snapshot
  FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id AND e.context_id=m.context_id
  WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.id=ANY(ids) AND m.account_id=p_account AND m.movement_date=d AND m.import_hash IS NULL AND e.lifecycle_status='active' AND e.type IN ('receber','pagar') AND m.value>0 AND m.value=round(m.value,2)
  AND (n=1 OR (e.type=bank_kind AND m.value=bank_value));
  IF matched<>k OR ledger_total<>bank_total THEN RAISE EXCEPTION 'incompatible movements or nonzero documentary difference'; END IF;
  INSERT INTO public.fin_bank_statement_evidence_groups(account_id,movement_date,file_name,file_type,created_by,bank_rows,movement_snapshot) VALUES(p_account,d,p_file_name,p_file_type,auth.uid(),g->'bank_rows',snapshot) RETURNING id INTO gid;
  INSERT INTO public.fin_bank_statement_evidence_rows(hash,group_id) SELECT x,gid FROM unnest(hs) x;
  INSERT INTO public.fin_bank_statement_evidence_movements(movement_id,group_id) SELECT x,gid FROM unnest(ids) x;
  -- Preserve the v1 metadata/reporting for one-to-one evidence only.
  IF n=1 AND k=1 THEN
   br:=g->'bank_rows'->0;
   UPDATE public.financial_movements SET import_hash=br->>'hash',import_source='extrato_arquivo',import_external_id=nullif(br->>'external_id',''),imported_at=now(),import_file_name=p_file_name,import_file_type=p_file_type,imported_by=auth.uid()::text WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=ids[1];
  END IF;
  result:=result||jsonb_build_array(jsonb_build_object('group_id',gid,'hashes',to_jsonb(hs),'movement_ids',to_jsonb(ids),'replayed',false));
 END LOOP;
 IF (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'evidence changed balance'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-evidence-v1','count',jsonb_array_length(result),'groups',result);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_bank_statement_batch_internal' AND md5(pg_get_functiondef(p.oid))='5f38b96825cd3563d0b67e16468a514f') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_bank_statement_batch_internal'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fin_e3_bank_statement_batch_internal(p_account uuid, p_file_name text, p_file_type text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE r record; a public.financial_accounts%ROWTYPE; n integer; result jsonb:='[]'::jsonb; item jsonb;
BEGIN
 IF p_account IS NULL OR p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'invalid statement batch'; END IF;
 n:=jsonb_array_length(p_rows);
 IF n NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid statement batch size'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x WHERE jsonb_typeof(x)<>'object') THEN RAISE EXCEPTION 'invalid statement row'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(mode text, type text, value numeric, movement_date date, hash text, description text, category_id uuid, contact_id uuid, external_id text, entry_id uuid, movement_id uuid, order_id uuid)
 WHERE mode IS NULL OR mode NOT IN ('new','entry','movement') OR type IS NULL OR type NOT IN ('pagar','receber') OR value IS NULL OR value::text IN ('NaN','Infinity','-Infinity') OR value<=0 OR value<>round(value,2) OR movement_date IS NULL OR hash IS NULL OR hash !~ '^[a-f0-9]{64}$' OR order_id IS NOT NULL
 OR (mode='new' AND (entry_id IS NOT NULL OR movement_id IS NOT NULL OR description IS NULL OR btrim(description)=''))
 OR (mode='entry' AND (entry_id IS NULL OR movement_id IS NOT NULL))
 OR (mode='movement' AND (entry_id IS NOT NULL OR movement_id IS NULL))) THEN RAISE EXCEPTION 'invalid statement row'; END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_rows) x(hash text))<>n THEN RAISE EXCEPTION 'duplicate statement hash'; END IF;
 -- Reject multiple selected rows touching the same existing obligation, even
 -- when one row selects a movement and another selects the parent entry.
 IF EXISTS(SELECT 1 FROM (
  SELECT CASE WHEN x.mode='entry' THEN x.entry_id ELSE m.entry_id END AS target
  FROM jsonb_to_recordset(p_rows) x(mode text,entry_id uuid,movement_id uuid)
  LEFT JOIN public.financial_movements m ON m.id=x.movement_id AND m.context_id='10000000-0000-4000-8000-000000000001'::uuid WHERE x.mode<>'new'
 ) q GROUP BY target HAVING target IS NULL OR count(*)>1) THEN RAISE EXCEPTION 'duplicate or missing statement target'; END IF;
 -- Take all hash locks in stable order before account lock; underlying
 -- candidate writers acquire the same locks. Mixed legacy writers are not certified.
 FOR r IN SELECT hash FROM jsonb_to_recordset(p_rows) x(hash text) ORDER BY hash LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||r.hash,0));
 END LOOP;
 SELECT * INTO a FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'banco' THEN RAISE EXCEPTION 'invalid statement account'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(mode text,type text,value numeric,movement_date date,hash text,description text,category_id uuid,contact_id uuid,external_id text,entry_id uuid,movement_id uuid,order_id uuid) ORDER BY hash LOOP
  IF a.type='cartao' AND (r.mode<>'new' OR r.type<>'pagar') THEN RAISE EXCEPTION 'invalid card statement row'; END IF;
  IF r.mode='new' THEN
   IF r.category_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN (r.type,'ambos')) THEN RAISE EXCEPTION 'invalid statement category'; END IF;
   item:=public.fin_e3_import_new_candidate(p_account,r.type,r.value,r.movement_date,r.hash,r.description,r.category_id,r.contact_id,r.external_id,p_file_name,p_file_type);
  ELSE
   item:=public.fin_e3_reconcile_candidate(r.mode,r.entry_id,r.movement_id,p_account,r.type,r.value,r.movement_date,r.hash,r.external_id,p_file_name,p_file_type);
  END IF;
  IF item->>'entry_id' IS NULL THEN RAISE EXCEPTION 'statement batch readback missing'; END IF;
  result:=result||jsonb_build_array(item||jsonb_build_object('hash',r.hash));
 END LOOP;
 RETURN jsonb_build_object('contract','fin-e3-statement-v1','count',n,'rows',result);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_import_new_candidate' AND md5(pg_get_functiondef(p.oid))='9d3b112ae14cc28b9bb264b0fb763a1e') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_import_new_candidate'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fin_e3_import_new_candidate(p_account uuid, p_type text, p_value numeric, p_date date, p_hash text, p_description text, p_category uuid, p_contact uuid, p_external text, p_file_name text, p_file_type text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE; eid uuid; mid uuid; src text; ext text; cash boolean; n integer;
BEGIN
 IF p_account IS NULL OR p_type IS NULL OR p_type NOT IN ('pagar','receber') OR p_date IS NULL OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR p_description IS NULL OR btrim(p_description)='' OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) THEN RAISE EXCEPTION 'invalid import'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||p_hash,0));
 SELECT * INTO a FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'banco' THEN RAISE EXCEPTION 'invalid import account'; END IF;
 IF p_category IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_category AND is_active AND type IN(p_type,'ambos')) THEN RAISE EXCEPTION 'invalid statement category'; END IF;
 cash:=a.type<>'cartao';src:=CASE WHEN cash THEN 'extrato_arquivo' ELSE 'extrato_cartao' END;
 ext:=CASE WHEN nullif(p_external,'') IS NULL THEN NULL ELSE p_hash END;
 SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND import_hash=p_hash FOR UPDATE;
 IF e.id IS NOT NULL THEN
  IF e.account_id IS DISTINCT FROM p_account OR e.type<>p_type OR e.value<>p_value OR e.due_date<>p_date OR e.description<>p_description OR e.category_id IS DISTINCT FROM p_category OR e.contact_id IS DISTINCT FROM p_contact OR e.order_id IS NOT NULL OR e.import_source IS DISTINCT FROM src OR e.import_external_id IS DISTINCT FROM ext OR e.lifecycle_status<>'active' THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  SELECT count(*) INTO n FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id;
  IF cash THEN
   SELECT id INTO mid FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id AND account_id=p_account AND value=p_value AND movement_date=p_date AND import_hash=p_hash AND import_source=src AND import_external_id IS NOT DISTINCT FROM nullif(p_external,'');
   IF n<>1 OR mid IS NULL OR e.value_paid<>p_value OR e.payment_date IS DISTINCT FROM p_date THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  ELSIF n<>0 OR e.value_paid<>0 OR e.payment_date IS NOT NULL THEN RAISE EXCEPTION 'import replay conflict'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'movement_id',mid,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_movements WHERE import_hash=p_hash) THEN RAISE EXCEPTION 'import already observed on movement'; END IF;
 INSERT INTO public.financial_entries(context_id,type,description,value,due_date,original_due_date,account_id,category_id,contact_id,notes,import_source,import_file_name,import_file_type,imported_at,import_hash,import_external_id,imported_by,import_transaction_date)
 VALUES('10000000-0000-4000-8000-000000000001'::uuid,p_type,p_description,p_value,p_date,p_date,p_account,p_category,p_contact,CASE WHEN cash THEN 'Importado via extrato' ELSE 'Compra no cartão — importada via extrato' END,src,p_file_name,p_file_type,now(),p_hash,ext,auth.uid()::text,p_date) RETURNING id INTO eid;
 IF cash THEN
  INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,notes,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
  VALUES('10000000-0000-4000-8000-000000000001'::uuid,eid,p_account,p_value,p_date,'Importado via extrato',p_hash,src,nullif(p_external,''),now(),p_file_name,p_file_type,auth.uid()::text) RETURNING id INTO mid;
  UPDATE public.financial_entries SET payment_date=p_date,is_conciliated=true,conciliated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=eid;
  IF (SELECT value_paid FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=eid) IS DISTINCT FROM p_value OR (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM (a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END) THEN RAISE EXCEPTION 'import readback mismatch'; END IF;
 ELSE
  IF (SELECT value_paid FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=eid)<>0 OR (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'card import readback mismatch'; END IF;
 END IF;
 RETURN jsonb_build_object('entry_id',eid,'movement_id',mid,'replayed',false);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_import_statement_batch_legacy_v1' AND md5(pg_get_functiondef(p.oid))='8fc56ee27e7ba267a738129d1dc64423') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_import_statement_batch_legacy_v1'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fin_e3_import_statement_batch_legacy_v1(p_account uuid, p_file_name text, p_file_type text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE r record; v_account public.financial_accounts%ROWTYPE;
BEGIN
 IF fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'Importação bancária: proprietário autorizado requerido.' USING ERRCODE='42501'; END IF;
 IF p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR p_file_type IS NULL OR p_file_type NOT IN ('ofx','csv','xls','xlsx','txt','pdf') THEN RAISE EXCEPTION 'Arquivo de extrato inválido.'; END IF;
 IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'invalid statement batch'; END IF;
 IF jsonb_array_length(p_rows) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid statement batch size'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(movement_date date,value numeric,type text,description text,external_id text,hash text) LOOP
  IF r.hash IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id) THEN RAISE EXCEPTION 'statement identity mismatch'; END IF;
 END LOOP;
 -- A bounded, conservative laboratory cut: do not wait behind old writers.
 -- These locks prevent concurrent DML through paths that do not take our hash locks.
 -- They do not prevent a later legacy writer from posting a duplicate after commit.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO v_account FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account;
 IF v_account.id IS NULL OR NOT v_account.is_active OR v_account.type<>'banco' OR v_account.balance_opening_date IS NULL THEN RAISE EXCEPTION 'Selecione conta bancária ativa com abertura definida.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(movement_date date) WHERE x.movement_date<v_account.balance_opening_date OR x.movement_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date) THEN RAISE EXCEPTION 'Confira data do extrato: fora do período de movimentação da conta.'; END IF;
 IF EXISTS(
  SELECT 1 FROM jsonb_array_elements(p_rows) WITH ORDINALITY a(item,n)
  JOIN jsonb_array_elements(p_rows) WITH ORDINALITY b(item,n) ON a.n<b.n
  WHERE (a.item->>'mode' IN ('new','entry') OR b.item->>'mode' IN ('new','entry'))
    AND a.item->>'type'=b.item->>'type' AND (a.item->>'value')::numeric=(b.item->>'value')::numeric
    AND abs((a.item->>'movement_date')::date-(b.item->>'movement_date')::date)<=7
    AND NOT (a.item->>'mode'='new' AND b.item->>'mode'='new' AND p_file_type IN ('csv','ofx')
      AND nullif(btrim(a.item->>'external_id'),'') IS NOT NULL AND nullif(btrim(b.item->>'external_id'),'') IS NOT NULL
      AND a.item->>'external_id'<>b.item->>'external_id' AND a.item->>'movement_date'<>b.item->>'movement_date')
 ) THEN RAISE EXCEPTION 'statement possible repeated batch fact requires review'; END IF;
 -- Original external identity is account-scoped, independent of hash changes.
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(external_id text) WHERE nullif(btrim(external_id),'') IS NOT NULL GROUP BY external_id HAVING count(*)>1) THEN RAISE EXCEPTION 'statement repeated external identity'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(external_id text,hash text) WHERE nullif(btrim(x.external_id),'') IS NOT NULL AND (
  EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.account_id=p_account AND m.import_external_id=x.external_id AND m.import_hash IS DISTINCT FROM x.hash)
  OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups g CROSS JOIN LATERAL jsonb_array_elements(g.bank_rows) br WHERE g.account_id=p_account AND br->>'external_id'=x.external_id)
 )) THEN RAISE EXCEPTION 'statement external identity already observed; review original'; END IF;
 -- Recheck the ledger on the server; a different format/description must not
 -- silently create another movement. Same-day equal-value facts may be legitimate,
 -- but require individual review. Never infer a duplicate or auto-link.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(mode text,type text,movement_date date,value numeric,hash text,entry_id uuid,movement_id uuid,external_id text) LOOP
  IF r.mode='new' AND NOT EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.import_hash=r.hash) THEN
   IF EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.lifecycle_status='active' AND e.type=r.type AND (e.account_id=p_account OR e.account_id IS NULL) AND e.due_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND (e.value=r.value OR e.value-e.value_paid=r.value)
     AND NOT fin_e3_card_private.bank_distinct_statement_entry(e.id,p_account,r.external_id,p_file_type,r.movement_date))
   OR EXISTS(SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id AND e.context_id=m.context_id WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.type=r.type AND (m.account_id=p_account OR m.account_id IS NULL) AND m.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND m.value=r.value
     AND NOT fin_e3_card_private.bank_distinct_statement_entry(e.id,p_account,r.external_id,p_file_type,r.movement_date))
   THEN RAISE EXCEPTION 'statement possible existing fact requires review'; END IF;
  ELSIF r.mode='entry' AND NOT EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.import_hash=r.hash) THEN
   IF EXISTS(SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id AND e.context_id=m.context_id WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.type=r.type AND (m.account_id=p_account OR m.account_id IS NULL) AND m.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND m.value=r.value)
   THEN RAISE EXCEPTION 'statement possible existing movement requires review'; END IF;
  END IF;
 END LOOP;
 RETURN public.fin_e3_bank_statement_batch_internal(p_account,p_file_name,p_file_type,p_rows);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_reconcile_candidate' AND md5(pg_get_functiondef(p.oid))='722a5e563192df46fad9f843e7b743ac') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_reconcile_candidate'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fin_e3_reconcile_candidate(p_mode text, p_entry uuid, p_movement uuid, p_account uuid, p_type text, p_value numeric, p_date date, p_hash text, p_external text, p_file_name text, p_file_type text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE; m public.financial_movements%ROWTYPE; eid uuid; mid uuid; total numeric; v_expected numeric;
BEGIN
 IF p_mode IS NULL OR p_mode NOT IN ('entry','movement') OR p_type IS NULL OR p_type NOT IN('pagar','receber') OR p_date IS NULL OR p_account IS NULL OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2)
 OR (p_mode='entry' AND (p_entry IS NULL OR p_movement IS NOT NULL)) OR (p_mode='movement' AND (p_movement IS NULL OR p_entry IS NOT NULL)) THEN RAISE EXCEPTION 'invalid reconciliation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:import:'||p_hash,0));
 SELECT * INTO a FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account FOR UPDATE;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'banco' THEN RAISE EXCEPTION 'invalid reconciliation account'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=p_hash) THEN RAISE EXCEPTION 'statement hash already on entry'; END IF;
 SELECT * INTO m FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND import_hash=p_hash;
 IF m.id IS NOT NULL THEN
  IF m.account_id IS DISTINCT FROM p_account OR m.import_source IS DISTINCT FROM 'extrato_arquivo' THEN RAISE EXCEPTION 'reconciliation replay conflict'; END IF;
  SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=m.entry_id;
  IF e.id IS NULL OR e.type<>p_type OR e.lifecycle_status<>'active' OR m.value<>p_value OR m.movement_date<>p_date OR m.import_external_id IS DISTINCT FROM nullif(p_external,'') OR (p_mode='entry' AND m.entry_id<>p_entry) OR (p_mode='movement' AND m.id<>p_movement) THEN RAISE EXCEPTION 'reconciliation replay conflict'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'movement_id',m.id,'replayed',true);
 END IF;
 IF p_mode='entry' THEN eid:=p_entry;
 ELSE SELECT entry_id INTO eid FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_movement; END IF;
 SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=eid FOR UPDATE;
 IF e.id IS NULL OR e.lifecycle_status<>'active' OR (p_mode='entry' AND e.is_conciliated) OR e.type<>p_type OR (e.account_id IS NOT NULL AND e.account_id<>p_account) OR e.value_supplier_credit<>0 OR e.order_id IS NOT NULL OR e.purchase_order_id IS NOT NULL OR e.external_freight_purchase_order_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.financial_order_links z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.production_salary_card_allocations z WHERE (z.source_entry_id=e.id OR z.target_entry_id=e.id) AND z.reversed_at IS NULL)
 OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR e.value_paid>e.value THEN RAISE EXCEPTION 'incompatible reconciliation entry'; END IF;
 SELECT coalesce(sum(value),0) INTO total FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id;
 IF total<>e.value_paid THEN RAISE EXCEPTION 'reconciliation source mismatch'; END IF;
 IF p_mode='entry' THEN
  IF p_value>e.value-e.value_paid THEN RAISE EXCEPTION 'reconciliation exceeds remaining'; END IF;
  INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,notes,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
  VALUES('10000000-0000-4000-8000-000000000001'::uuid,e.id,p_account,p_value,p_date,'Conciliado via importação de extrato',p_hash,'extrato_arquivo',nullif(p_external,''),now(),p_file_name,p_file_type,auth.uid()::text) RETURNING id INTO mid;
  v_expected:=e.value_paid+p_value;
  IF (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM (a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END) THEN RAISE EXCEPTION 'reconciliation balance mismatch'; END IF;
  IF v_expected=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id; END IF;
 ELSE
  SELECT * INTO m FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_movement FOR UPDATE;
  IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date<>p_date OR m.import_hash IS NOT NULL THEN RAISE EXCEPTION 'incompatible existing movement'; END IF;
  UPDATE public.financial_movements SET import_hash=p_hash,import_source='extrato_arquivo',import_external_id=nullif(p_external,''),imported_at=now(),import_file_name=p_file_name,import_file_type=p_file_type,imported_by=auth.uid()::text WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=m.id;
  mid:=m.id;v_expected:=e.value_paid;
  IF (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'existing movement changed balance'; END IF;
 END IF;
 IF (SELECT value_paid FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id) IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'reconciliation readback mismatch'; END IF;
 -- Full payment alone is not reconciliation. Every movement needs bank evidence.
 IF NOT e.is_conciliated AND v_expected=e.value AND NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id AND (import_hash IS NULL OR import_source IS DISTINCT FROM 'extrato_arquivo' OR account_id IS DISTINCT FROM p_account OR imported_at IS NULL OR value<=0 OR value<>round(value,2))) THEN
  UPDATE public.financial_entries SET is_conciliated=true,conciliated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
 END IF;
 RETURN jsonb_build_object('entry_id',e.id,'movement_id',mid,'replayed',false);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_statement_evidence_state_v1' AND md5(pg_get_functiondef(p.oid))='d7e986535cb77811b97c53e872b19a8d') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_statement_evidence_state_v1'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fin_e3_statement_evidence_state_v1(p_account uuid, p_hashes text[], p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
 IF fin_e3_card_private.owner_capability_id() IS NULL THEN RAISE EXCEPTION 'proprietário autorizado requerido' USING ERRCODE='42501'; END IF;
 IF p_account IS NULL OR p_hashes IS NULL OR cardinality(p_hashes)>300 OR p_start IS NULL OR p_end IS NULL OR p_end<p_start OR p_end-p_start>366 THEN RAISE EXCEPTION 'invalid evidence scope'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_account AND context_id='10000000-0000-4000-8000-000000000001'::uuid) THEN RAISE EXCEPTION 'business account required' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-evidence-v1',
 'hashes',coalesce((SELECT jsonb_agg(r.hash) FROM public.fin_bank_statement_evidence_rows r JOIN public.fin_bank_statement_evidence_groups g ON g.id=r.group_id WHERE g.account_id=p_account AND r.hash=ANY(p_hashes)),'[]'::jsonb),
 'movement_ids',coalesce((SELECT jsonb_agg(m.movement_id) FROM public.fin_bank_statement_evidence_movements m JOIN public.fin_bank_statement_evidence_groups g ON g.id=m.group_id WHERE g.account_id=p_account AND g.movement_date BETWEEN p_start AND p_end),'[]'::jsonb));
END $function$;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_CARD_INTERNAL_SCOPE_NAO_APLICAR.sql
-- Candidate only. Exact live definitions + source hash guards. Preserve G3 authorization, review and receipt.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='agent_apply_reviewed_residual' AND md5(pg_get_functiondef(p.oid))='cb729920eb29cf256f176c01d5e74a1c') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.agent_apply_reviewed_residual'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.agent_apply_reviewed_residual(p_actor uuid, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE q fin_e3_card_private.reviewed_residuals%ROWTYPE; r record; e public.financial_entries%ROWTYPE; out_rows jsonb:='[]'; b jsonb; before_count bigint; before_moves bigint; new_count int:=0; item_id uuid;
BEGIN
 PERFORM finance_agent_private.lock_owner(p_actor);
 SELECT * INTO q FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id AND actor_id=p_actor AND session_id IS NULL AND owner_capability_id IS NOT NULL FOR UPDATE;
 IF q.id IS NULL THEN RAISE EXCEPTION 'protected residual approval required'; END IF;
 IF q.owner_capability_id IS NOT NULL THEN
  IF finance_agent_private.lock_owner(p_actor) IS DISTINCT FROM q.owner_capability_id THEN RAISE EXCEPTION 'owner financial authority required'; END IF;
 ELSE
  IF q.approved_until<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=q.actor_id AND g.account_id=q.account_id AND g.enabled AND g.expires_at=q.approved_until AND g.expires_at>clock_timestamp())
  THEN RAISE EXCEPTION 'protected residual approval required'; END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=q.account_id) THEN RAISE EXCEPTION 'business card required' USING ERRCODE='42501'; END IF;
 IF q.receipt IS NOT NULL THEN RETURN q.receipt||jsonb_build_object('replayed',true); END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=q.account_id AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 IF (CASE WHEN q.owner_capability_id IS NOT NULL THEN fin_e3_card_private.owner_residual_snapshot(q.account_id,q.payload) ELSE fin_e3_card_private.residual_snapshot(q.account_id,q.payload) END) IS DISTINCT FROM q.ledger_snapshot THEN RAISE EXCEPTION 'reviewed candidate snapshot changed'; END IF;
 SELECT count(*) INTO before_count FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 SELECT count(*) INTO before_moves FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 SELECT jsonb_object_agg(id,current_balance) INTO b FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 FOR r IN SELECT * FROM jsonb_to_recordset(q.payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'reviewed category changed'; END IF;
  IF r.mode='new' THEN
   INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',r.description,r.amount,0,coalesce(r.due_date,r.source_date),coalesce(r.due_date,r.source_date),q.account_id,r.category_id,'Compra OFX — revisão explícita aprovada','extrato_cartao',q.file_name,'ofx',clock_timestamp(),p_actor::text,r.hash,r.hash,r.source_date,r.source_date) RETURNING id INTO item_id;
   new_count:=new_count+1;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=r.entry_id FOR UPDATE;
   IF e.id IS NULL OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' THEN
    -- The explicit target is in the snapshot, but another identical manual
    -- obligation could have appeared outside the source-date window.
    IF e.purchase_order_id IS NULL AND (SELECT count(*) FROM public.financial_entries m
      WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=q.account_id
      AND m.purchase_order_id IS NULL AND m.order_id IS NULL
      AND m.import_hash IS NULL AND m.import_source IS NULL
      AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
      AND lower(btrim(m.description))=lower(btrim(r.description))
      AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
      AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=m.context_id AND fm.entry_id=m.id))<>1
    THEN RAISE EXCEPTION 'reviewed manual link no longer unique'; END IF;
    UPDATE public.financial_entries SET account_id=q.account_id,category_id=r.category_id,import_source='extrato_cartao',import_file_name=q.file_name,import_file_type='ofx',imported_at=clock_timestamp(),imported_by=p_actor::text,import_hash=r.hash,import_external_id=r.hash,import_transaction_date=r.source_date,updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
   ELSE
    UPDATE public.financial_entries SET due_date=r.due_date,import_transaction_date=r.source_date,competence_date=coalesce(e.competence_date,r.source_date),updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
   END IF;
   item_id:=e.id;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=item_id AND account_id=q.account_id AND import_hash=r.hash AND import_transaction_date=r.source_date AND value=r.amount AND value_paid=0 AND payment_date IS NULL AND NOT is_conciliated AND lifecycle_status='active' AND (r.due_date IS NULL OR due_date=r.due_date)) THEN RAISE EXCEPTION 'residual readback mismatch'; END IF;
  IF r.mode='link' AND NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=item_id AND purchase_order_id IS NOT DISTINCT FROM e.purchase_order_id AND order_id IS NOT DISTINCT FROM e.order_id AND description=e.description AND due_date=e.due_date) THEN RAISE EXCEPTION 'purchase link changed canonical obligation'; END IF;
  out_rows:=out_rows||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'mode',r.mode));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>before_count+new_count OR (SELECT count(*) FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>before_moves OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid) IS DISTINCT FROM b THEN RAISE EXCEPTION 'reviewed residual changed cash or unexpected facts'; END IF;
 q.receipt:=jsonb_build_object('contract','fin-op02-reviewed-v1','id',q.id,'rows',out_rows,'new_count',new_count,'replayed',false);
 IF q.owner_capability_id IS NOT NULL THEN
  q.receipt:=q.receipt||jsonb_build_object('confirmed_by',p_actor,'authority_kind','owner_capability','authority_id',q.owner_capability_id);
 END IF;
 UPDATE fin_e3_card_private.reviewed_residuals SET applied_at=clock_timestamp(),receipt=q.receipt WHERE id=q.id;
 RETURN q.receipt;
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='agent_prepare_owner_residual' AND md5(pg_get_functiondef(p.oid))='c49281c52f1047923785bc3542527813') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.agent_prepare_owner_residual'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.agent_prepare_owner_residual(p_actor uuid, p_id uuid, p_account uuid, p_file_name text, p_file_digest text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE cap uuid; prior fin_e3_card_private.reviewed_residuals%ROWTYPE; snap jsonb; r record; e public.financial_entries%ROWTYPE; sess uuid;
BEGIN
 cap:=finance_agent_private.lock_owner(p_actor);
 IF cap IS NULL THEN RAISE EXCEPTION 'owner financial authority required'; END IF;
 sess:=NULL;
 IF p_id IS NULL OR p_account IS NULL OR p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx'
 OR p_file_digest IS NULL OR p_file_digest !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_payload) IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'invalid reviewed residual request'; END IF;
 IF jsonb_array_length(p_payload) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid residual batch size'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 SELECT * INTO prior FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id FOR UPDATE;
 IF prior.id IS NOT NULL THEN
  IF prior.owner_capability_id IS DISTINCT FROM cap OR prior.actor_id IS DISTINCT FROM p_actor OR prior.session_id IS DISTINCT FROM sess OR prior.account_id IS DISTINCT FROM p_account
   OR prior.file_digest IS DISTINCT FROM p_file_digest OR prior.file_name IS DISTINCT FROM p_file_name OR prior.payload IS DISTINCT FROM p_payload
  THEN RAISE EXCEPTION 'reviewed residual request conflict'; END IF;
  RETURN jsonb_build_object('id',p_id,'replayed',true);
 END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_payload) x(hash text))<>jsonb_array_length(p_payload)
 OR EXISTS(SELECT entry_id FROM jsonb_to_recordset(p_payload) x(entry_id uuid) WHERE entry_id IS NOT NULL GROUP BY entry_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'duplicate reviewed residual identity'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) LOOP
  IF r.mode IS NULL OR r.mode NOT IN('new','link','date') OR nullif(btrim(r.external_id),'') IS NULL OR length(r.external_id)>512
  OR r.description IS NULL OR length(r.description)>1000 OR r.hash IS NULL OR r.hash IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,r.source_date,r.amount,'pagar',r.description,r.external_id)
  OR (r.due_date IS NOT NULL AND r.due_date<r.source_date) OR (r.mode IN('new','date') AND r.due_date IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos'))
  THEN RAISE EXCEPTION 'invalid reviewed residual identity'; END IF;
  IF r.mode='new' THEN
   IF r.entry_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash) THEN RAISE EXCEPTION 'existing reviewed identity'; END IF;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=r.entry_id;
   IF e.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>'pagar' OR e.value<>r.amount OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' AND (e.order_id IS NOT NULL OR (e.account_id IS NOT NULL AND e.account_id<>p_account)
    OR (e.purchase_order_id IS NULL AND (
      e.account_id IS DISTINCT FROM p_account
      OR e.category_id IS DISTINCT FROM r.category_id
      OR r.due_date IS NULL OR e.due_date IS DISTINCT FROM r.due_date
      OR lower(btrim(e.description)) IS DISTINCT FROM lower(btrim(r.description))
      OR (SELECT count(*) FROM public.financial_entries m
          WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=p_account
          AND m.purchase_order_id IS NULL AND m.order_id IS NULL
          AND m.import_hash IS NULL AND m.import_source IS NULL
          AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
          AND lower(btrim(m.description))=lower(btrim(r.description))
          AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
          AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=m.context_id AND fm.entry_id=m.id))<>1))
    OR e.import_hash IS NOT NULL OR e.import_source IS NOT NULL OR (e.category_id IS NOT NULL AND e.category_id<>r.category_id)
    OR (r.due_date IS NOT NULL AND r.due_date<>e.due_date) OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash))
   THEN RAISE EXCEPTION 'reviewed purchase link mismatch'; END IF;
   IF r.mode='date' AND (e.purchase_order_id IS NOT NULL OR e.account_id IS DISTINCT FROM p_account OR e.import_hash IS DISTINCT FROM r.hash OR e.import_source IS DISTINCT FROM 'extrato_cartao'
    OR coalesce(e.import_transaction_date,e.due_date)<>r.source_date OR e.category_id IS DISTINCT FROM r.category_id)
   THEN RAISE EXCEPTION 'reviewed due date target mismatch'; END IF;
  END IF;
 END LOOP;

 snap:=fin_e3_card_private.owner_residual_snapshot(p_account,p_payload);
 INSERT INTO fin_e3_card_private.reviewed_residuals(id,authorization_request_id,actor_id,session_id,account_id,file_name,file_digest,payload,ledger_snapshot,decision_ref,approved_until,owner_capability_id)
 VALUES(p_id,NULL,p_actor,sess,p_account,p_file_name,p_file_digest,p_payload,snap,'owner exact review proposal; confirmation at apply',NULL,cap);
 RETURN jsonb_build_object('id',p_id,'replayed',false);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='apply_reviewed_residual' AND md5(pg_get_functiondef(p.oid))='74a3c89864ffa1aa7a928cb7f1054aee') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.apply_reviewed_residual'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.apply_reviewed_residual(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE q fin_e3_card_private.reviewed_residuals%ROWTYPE; r record; e public.financial_entries%ROWTYPE; out_rows jsonb:='[]'; b jsonb; before_count bigint; before_moves bigint; new_count int:=0; item_id uuid;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 SELECT * INTO q FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id AND actor_id=auth.uid() AND session_id::text=auth.jwt()->>'session_id' FOR UPDATE;
 IF q.id IS NULL THEN RAISE EXCEPTION 'protected residual approval required'; END IF;
 IF q.owner_capability_id IS NOT NULL THEN
  IF fin_e3_card_private.lock_owner_capability() IS DISTINCT FROM q.owner_capability_id THEN RAISE EXCEPTION 'owner financial authority required'; END IF;
 ELSE
  IF q.approved_until<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=q.actor_id AND g.account_id=q.account_id AND g.enabled AND g.expires_at=q.approved_until AND g.expires_at>clock_timestamp())
  THEN RAISE EXCEPTION 'protected residual approval required'; END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=q.account_id) THEN RAISE EXCEPTION 'business card required' USING ERRCODE='42501'; END IF;
 IF q.receipt IS NOT NULL THEN RETURN q.receipt||jsonb_build_object('replayed',true); END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=q.account_id AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 IF (CASE WHEN q.owner_capability_id IS NOT NULL THEN fin_e3_card_private.owner_residual_snapshot(q.account_id,q.payload) ELSE fin_e3_card_private.residual_snapshot(q.account_id,q.payload) END) IS DISTINCT FROM q.ledger_snapshot THEN RAISE EXCEPTION 'reviewed candidate snapshot changed'; END IF;
 SELECT count(*) INTO before_count FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 SELECT count(*) INTO before_moves FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 SELECT jsonb_object_agg(id,current_balance) INTO b FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 FOR r IN SELECT * FROM jsonb_to_recordset(q.payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'reviewed category changed'; END IF;
  IF r.mode='new' THEN
   INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',r.description,r.amount,0,coalesce(r.due_date,r.source_date),coalesce(r.due_date,r.source_date),q.account_id,r.category_id,'Compra OFX — revisão explícita aprovada','extrato_cartao',q.file_name,'ofx',clock_timestamp(),auth.uid()::text,r.hash,r.hash,r.source_date,r.source_date) RETURNING id INTO item_id;
   new_count:=new_count+1;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=r.entry_id FOR UPDATE;
   IF e.id IS NULL OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' THEN
    -- The explicit target is in the snapshot, but another identical manual
    -- obligation could have appeared outside the source-date window.
    IF e.purchase_order_id IS NULL AND (SELECT count(*) FROM public.financial_entries m
      WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=q.account_id
      AND m.purchase_order_id IS NULL AND m.order_id IS NULL
      AND m.import_hash IS NULL AND m.import_source IS NULL
      AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
      AND lower(btrim(m.description))=lower(btrim(r.description))
      AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
      AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=m.context_id AND fm.entry_id=m.id))<>1
    THEN RAISE EXCEPTION 'reviewed manual link no longer unique'; END IF;
    -- Owner-reviewed correction of a purchase invoice due date, without changing value or structural identity.
    IF e.purchase_order_id IS NOT NULL AND r.due_date IS NOT NULL AND e.due_date<>r.due_date THEN
      IF q.owner_capability_id IS NULL OR abs(e.due_date-r.due_date)>45 THEN RAISE EXCEPTION 'purchase due date correction requires owner review'; END IF;
      PERFORM set_config('app.purchase_regularization_authorized','1',true);
      UPDATE public.financial_entries SET original_due_date=coalesce(original_due_date,due_date),due_date=r.due_date,
        notes=concat_ws(E'\n',notes,format('FIN-02: vencimento da parcela corrigido de %s para %s pela fatura confirmada.',e.due_date,r.due_date)) WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
      PERFORM set_config('app.purchase_regularization_authorized','0',true);
    END IF;
    UPDATE public.financial_entries SET account_id=q.account_id,payment_method=CASE WHEN purchase_order_id IS NOT NULL THEN 'cartao' ELSE payment_method END,category_id=r.category_id,import_source='extrato_cartao',import_file_name=q.file_name,import_file_type='ofx',imported_at=clock_timestamp(),imported_by=auth.uid()::text,import_hash=r.hash,import_external_id=r.hash,import_transaction_date=r.source_date,updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
   ELSE
    UPDATE public.financial_entries SET due_date=r.due_date,import_transaction_date=r.source_date,competence_date=coalesce(e.competence_date,r.source_date),updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
   END IF;
   item_id:=e.id;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=item_id AND account_id=q.account_id AND import_hash=r.hash AND import_transaction_date=r.source_date AND value=r.amount AND value_paid=0 AND payment_date IS NULL AND NOT is_conciliated AND lifecycle_status='active' AND (r.due_date IS NULL OR due_date=r.due_date)) THEN RAISE EXCEPTION 'residual readback mismatch'; END IF;
  IF r.mode='link' AND NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=item_id AND purchase_order_id IS NOT DISTINCT FROM e.purchase_order_id AND order_id IS NOT DISTINCT FROM e.order_id AND description=e.description AND due_date=coalesce(r.due_date,e.due_date)) THEN RAISE EXCEPTION 'purchase link changed canonical obligation'; END IF;
  out_rows:=out_rows||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'mode',r.mode));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>before_count+new_count OR (SELECT count(*) FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>before_moves OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid) IS DISTINCT FROM b THEN RAISE EXCEPTION 'reviewed residual changed cash or unexpected facts'; END IF;
 q.receipt:=jsonb_build_object('contract','fin-op02-reviewed-v1','id',q.id,'rows',out_rows,'new_count',new_count,'replayed',false);
 IF q.owner_capability_id IS NOT NULL THEN
  q.receipt:=q.receipt||jsonb_build_object('confirmed_by',auth.uid(),'authority_kind','owner_capability','authority_id',q.owner_capability_id);
 END IF;
 UPDATE fin_e3_card_private.reviewed_residuals SET applied_at=clock_timestamp(),receipt=q.receipt WHERE id=q.id;
 RETURN q.receipt;
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='approve_authorization_request' AND md5(pg_get_functiondef(p.oid))='a9ac8e0787403d4714b519e1b073f3a8') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.approve_authorization_request'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.approve_authorization_request(p_request uuid, p_expected_actor uuid, p_expected_account uuid, p_decision text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE v_request fin_e3_card_private.authorization_requests%ROWTYPE; v_now timestamptz; v_until timestamptz;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' THEN RAISE EXCEPTION 'trusted database administration required'; END IF;
 IF p_request IS NULL OR p_expected_actor IS NULL OR p_expected_account IS NULL OR p_decision IS NULL OR btrim(p_decision)='' OR length(p_decision)>500 THEN RAISE EXCEPTION 'explicit owner decision required'; END IF;
 SELECT * INTO v_request FROM fin_e3_card_private.authorization_requests WHERE id=p_request FOR UPDATE;
 IF v_request.id IS NULL OR v_request.actor_id IS DISTINCT FROM p_expected_actor OR v_request.account_id IS DISTINCT FROM p_expected_account THEN RAISE EXCEPTION 'authorization request scope mismatch'; END IF;
 IF v_request.approved_at IS NOT NULL THEN
  IF v_request.decision_ref IS DISTINCT FROM p_decision THEN RAISE EXCEPTION 'authorization decision mismatch'; END IF;
  RETURN jsonb_build_object('request_id',v_request.id,'account_id',v_request.account_id,'expires_at',v_request.approved_until,'replayed',true);
 END IF;
 v_now:=clock_timestamp(); v_until:=v_now+interval '1 hour';
 IF v_request.request_expires_at<=v_now OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=v_request.actor_id AND u.is_anonymous IS FALSE)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=v_request.session_id AND s.user_id=v_request.actor_id AND (s.not_after IS NULL OR s.not_after>v_now))
 OR (SELECT count(*) FROM public.app_users a WHERE a.auth_user_id=v_request.actor_id AND a.is_active)<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=v_request.actor_id AND a.is_active AND a.role='Administrador' AND a.access_model='legacy')
 OR NOT EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=v_request.account_id AND a.is_active AND a.type='cartao') THEN RAISE EXCEPTION 'authorization request no longer eligible'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:card-request:'||v_request.actor_id::text||':'||v_request.account_id::text,0));
 IF EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=v_request.actor_id AND g.account_id=v_request.account_id AND g.enabled AND g.expires_at>v_now) THEN RAISE EXCEPTION 'active authorization already exists'; END IF;
 INSERT INTO fin_e3_card_private.authorizations(actor_id,account_id,decision_ref,expires_at,enabled)
 VALUES(v_request.actor_id,v_request.account_id,p_decision,v_until,true)
 ON CONFLICT(actor_id,account_id) DO UPDATE SET decision_ref=EXCLUDED.decision_ref,expires_at=EXCLUDED.expires_at,enabled=true;
 UPDATE fin_e3_card_private.authorization_requests SET approved_at=v_now,approved_until=v_until,decision_ref=p_decision WHERE id=p_request;
 RETURN jsonb_build_object('request_id',v_request.id,'account_id',v_request.account_id,'expires_at',v_until,'replayed',false);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='import_purchases' AND md5(pg_get_functiondef(p.oid))='c1134aadd1f510d7d5125e3da0e36bc9') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.import_purchases'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.import_purchases(p_account uuid, p_file_name text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE r record; a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 owner_cap uuid; approval fin_e3_card_private.authorizations%ROWTYPE; output jsonb:='[]'; n integer; m_before bigint;
 new_count integer:=0; before_entries bigint; item_id uuid; replay boolean;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 owner_cap:=fin_e3_card_private.lock_owner_capability();
 IF owner_cap IS NULL THEN
  SELECT * INTO approval FROM fin_e3_card_private.authorizations WHERE actor_id=auth.uid() AND account_id=p_account AND enabled AND expires_at>clock_timestamp() FOR SHARE;
  IF approval.actor_id IS NULL THEN RAISE EXCEPTION 'protected card authorization required'; END IF;
 END IF;
 IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'invalid card batch'; END IF;
 n:=jsonb_array_length(p_rows);
 IF n NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid card batch size'; END IF;
 IF p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx' THEN RAISE EXCEPTION 'OFX filename required'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(type text,mode text,hash text,description text,external_id text,movement_date date,value numeric,category_id uuid,order_id uuid,entry_id uuid,movement_id uuid,contact_id uuid)
 WHERE type IS DISTINCT FROM 'pagar' OR mode IS DISTINCT FROM 'new' OR nullif(btrim(external_id),'') IS NULL OR length(external_id)>512 OR description IS NULL OR length(description)>1000 OR category_id IS NULL OR order_id IS NOT NULL OR entry_id IS NOT NULL OR movement_id IS NOT NULL OR contact_id IS NOT NULL
 OR hash IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,movement_date,value,'pagar',description,external_id)) THEN RAISE EXCEPTION 'invalid card purchase identity'; END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_rows) x(hash text))<>n THEN RAISE EXCEPTION 'duplicate card hash'; END IF;
 -- Protect the precheck from concurrent legacy writes. Do not wait; laboratory
 -- evidence does not prove the production latency or prevent later legacy writes.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO a FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'cartao' THEN RAISE EXCEPTION 'invalid card account'; END IF;
 SELECT count(*) INTO m_before FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 SELECT count(*) INTO before_entries FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid;
 -- Validate every selected fact against the PREEXISTING ledger before inserting.
 -- Distinct valid FITIDs on same day/amount within a single OFX are not duplicates.
 -- Existing similar facts with different hashes are ambiguous across formats.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(hash text,description text,external_id text,movement_date date,value numeric,category_id uuid) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'invalid card category'; END IF;
  SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND import_hash=r.hash;
  IF e.id IS NOT NULL THEN
   IF e.account_id IS DISTINCT FROM p_account OR e.type<>'pagar' OR e.value<>r.value OR coalesce(e.import_transaction_date,e.due_date)<>r.movement_date OR e.lifecycle_status<>'active' OR e.import_source IS DISTINCT FROM 'extrato_cartao' THEN RAISE EXCEPTION 'card hash conflict'; END IF;
  ELSIF EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.context_id='10000000-0000-4000-8000-000000000001'::uuid AND z.account_id IS NOT DISTINCT FROM p_account AND z.type='pagar' AND z.lifecycle_status='active' AND z.value=r.value AND (coalesce(z.import_transaction_date,z.due_date) BETWEEN r.movement_date-7 AND r.movement_date+7
   OR (z.import_hash IS NULL AND z.import_source IS NULL AND z.value_paid=0 AND z.payment_date IS NULL AND lower(btrim(z.description))=lower(btrim(r.description)))))
   OR EXISTS(SELECT 1 FROM public.financial_entries z
    WHERE z.context_id='10000000-0000-4000-8000-000000000001'::uuid AND (z.account_id IS NULL OR z.account_id=p_account) AND z.purchase_order_id IS NOT NULL
      AND z.type='pagar' AND z.lifecycle_status='active' AND z.value=r.value
      AND z.import_hash IS NULL AND z.import_source IS NULL AND z.value_paid=0 AND z.payment_date IS NULL)
  THEN RAISE EXCEPTION 'possible existing card purchase requires review'; END IF;
 END LOOP;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(hash text,description text,external_id text,movement_date date,value numeric,category_id uuid) ORDER BY hash LOOP
  SELECT id INTO item_id FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND import_hash=r.hash;
  replay:=item_id IS NOT NULL;
  IF NOT replay THEN
   INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',r.description,r.value,0,r.movement_date,r.movement_date,p_account,r.category_id,'Compra no cartão — importada via extrato','extrato_cartao',p_file_name,'ofx',now(),auth.uid()::text,r.hash,r.hash,r.movement_date,r.movement_date)
   RETURNING id INTO item_id;
   IF NOT EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.context_id='10000000-0000-4000-8000-000000000001'::uuid AND z.id=item_id AND z.value=r.value AND z.value_paid=0 AND z.payment_date IS NULL AND NOT z.is_conciliated AND z.account_id=p_account AND z.category_id=r.category_id AND z.import_hash=r.hash) THEN RAISE EXCEPTION 'card purchase readback mismatch'; END IF;
   new_count:=new_count+1;
  END IF;
  output:=output||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'replayed',replay,'movement_id',NULL));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>before_entries+new_count OR (SELECT count(*) FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid)<>m_before OR (SELECT current_balance FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'card batch changed cash or unexpected facts'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-card-v1','count',n,'new_count',new_count,'rows',output);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='owner_residual_snapshot' AND md5(pg_get_functiondef(p.oid))='ceca376007f47dc60f8f3fe7da91e8ec') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.owner_residual_snapshot'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.owner_residual_snapshot(p_account uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT coalesce(jsonb_agg(to_jsonb(e)-'context_id' ORDER BY e.id),'[]'::jsonb)
 FROM public.financial_entries e
 WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload) x(hash text,source_date date,due_date date,amount numeric,entry_id uuid)
 WHERE e.id=x.entry_id OR e.import_hash=x.hash OR
 (e.lifecycle_status='active' AND e.type='pagar' AND (e.account_id=p_account OR e.account_id IS NULL)
 AND e.value=x.amount AND (coalesce(e.import_transaction_date,e.due_date) BETWEEN x.source_date-7 AND x.source_date+7 OR e.due_date=x.due_date OR (e.purchase_order_id IS NOT NULL AND abs(e.due_date-x.due_date)<=45))));
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='prepare_owner_residual' AND md5(pg_get_functiondef(p.oid))='aeb5a5f66778409af3180cedeb78bfb3') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.prepare_owner_residual'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.prepare_owner_residual(p_id uuid, p_account uuid, p_file_name text, p_file_digest text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE cap uuid; prior fin_e3_card_private.reviewed_residuals%ROWTYPE; snap jsonb; r record; e public.financial_entries%ROWTYPE; sess uuid;
BEGIN
 cap:=fin_e3_card_private.lock_owner_capability();
 IF cap IS NULL THEN RAISE EXCEPTION 'owner financial authority required'; END IF;
 sess:=(auth.jwt()->>'session_id')::uuid;
 IF p_id IS NULL OR p_account IS NULL OR p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx'
 OR p_file_digest IS NULL OR p_file_digest !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_payload) IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'invalid reviewed residual request'; END IF;
 IF jsonb_array_length(p_payload) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid residual batch size'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 SELECT * INTO prior FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id FOR UPDATE;
 IF prior.id IS NOT NULL THEN
  IF prior.owner_capability_id IS DISTINCT FROM cap OR prior.actor_id IS DISTINCT FROM auth.uid() OR prior.session_id IS DISTINCT FROM sess OR prior.account_id IS DISTINCT FROM p_account
   OR prior.file_digest IS DISTINCT FROM p_file_digest OR prior.file_name IS DISTINCT FROM p_file_name OR prior.payload IS DISTINCT FROM p_payload
  THEN RAISE EXCEPTION 'reviewed residual request conflict'; END IF;
  RETURN jsonb_build_object('id',p_id,'replayed',true);
 END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_payload) x(hash text))<>jsonb_array_length(p_payload)
 OR EXISTS(SELECT entry_id FROM jsonb_to_recordset(p_payload) x(entry_id uuid) WHERE entry_id IS NOT NULL GROUP BY entry_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'duplicate reviewed residual identity'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) LOOP
  IF r.mode IS NULL OR r.mode NOT IN('new','link','date') OR nullif(btrim(r.external_id),'') IS NULL OR length(r.external_id)>512
  OR r.description IS NULL OR length(r.description)>1000 OR r.hash IS NULL OR r.hash IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,r.source_date,r.amount,'pagar',r.description,r.external_id)
  OR (r.due_date IS NOT NULL AND r.due_date<r.source_date) OR (r.mode IN('new','date') AND r.due_date IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos'))
  THEN RAISE EXCEPTION 'invalid reviewed residual identity'; END IF;
  IF r.mode='new' THEN
   IF r.entry_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash) THEN RAISE EXCEPTION 'existing reviewed identity'; END IF;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=r.entry_id;
   IF e.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>'pagar' OR e.value<>r.amount OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' AND (e.order_id IS NOT NULL OR (e.account_id IS NOT NULL AND e.account_id<>p_account)
    OR (e.purchase_order_id IS NULL AND (
      e.account_id IS DISTINCT FROM p_account
      OR e.category_id IS DISTINCT FROM r.category_id
      OR r.due_date IS NULL OR e.due_date IS DISTINCT FROM r.due_date
      OR lower(btrim(e.description)) IS DISTINCT FROM lower(btrim(r.description))
      OR (SELECT count(*) FROM public.financial_entries m
          WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=p_account
          AND m.purchase_order_id IS NULL AND m.order_id IS NULL
          AND m.import_hash IS NULL AND m.import_source IS NULL
          AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
          AND lower(btrim(m.description))=lower(btrim(r.description))
          AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
          AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=m.context_id AND fm.entry_id=m.id))<>1))
    OR e.import_hash IS NOT NULL OR e.import_source IS NOT NULL OR (e.category_id IS NOT NULL AND e.category_id<>r.category_id)
    OR (r.due_date IS NOT NULL AND r.due_date<>e.due_date AND (e.purchase_order_id IS NULL OR abs(e.due_date-r.due_date)>45)) OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash))
   THEN RAISE EXCEPTION 'reviewed purchase link mismatch'; END IF;
   IF r.mode='date' AND (e.purchase_order_id IS NOT NULL OR e.account_id IS DISTINCT FROM p_account OR e.import_hash IS DISTINCT FROM r.hash OR e.import_source IS DISTINCT FROM 'extrato_cartao'
    OR coalesce(e.import_transaction_date,e.due_date)<>r.source_date OR e.category_id IS DISTINCT FROM r.category_id)
   THEN RAISE EXCEPTION 'reviewed due date target mismatch'; END IF;
  END IF;
 END LOOP;

 snap:=fin_e3_card_private.owner_residual_snapshot(p_account,p_payload);
 INSERT INTO fin_e3_card_private.reviewed_residuals(id,authorization_request_id,actor_id,session_id,account_id,file_name,file_digest,payload,ledger_snapshot,decision_ref,approved_until,owner_capability_id)
 VALUES(p_id,NULL,auth.uid(),sess,p_account,p_file_name,p_file_digest,p_payload,snap,'owner exact review proposal; confirmation at apply',NULL,cap);
 RETURN jsonb_build_object('id',p_id,'replayed',false);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='prepare_reviewed_residual' AND md5(pg_get_functiondef(p.oid))='6e04482e3b834786a1cc6b1716685207') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.prepare_reviewed_residual'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.prepare_reviewed_residual(p_id uuid, p_authorization uuid, p_file_name text, p_file_digest text, p_payload jsonb, p_expected_snapshot_hash text, p_decision text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE a fin_e3_card_private.authorization_requests%ROWTYPE; prior fin_e3_card_private.reviewed_residuals%ROWTYPE; snap jsonb; r record; e public.financial_entries%ROWTYPE;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' THEN RAISE EXCEPTION 'trusted residual review required'; END IF;
 IF p_id IS NULL OR p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx'
 OR p_file_digest IS NULL OR p_file_digest !~ '^[0-9a-f]{64}$' OR p_decision IS NULL OR length(btrim(p_decision))<12 OR length(p_decision)>500
 OR p_expected_snapshot_hash IS NULL OR p_expected_snapshot_hash !~ '^[0-9a-f]{64}$'
 OR jsonb_typeof(p_payload) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid reviewed residual request'; END IF;
 IF jsonb_array_length(p_payload) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid residual batch size'; END IF;
 SELECT * INTO a FROM fin_e3_card_private.authorization_requests WHERE id=p_authorization FOR SHARE;
 IF a.id IS NULL OR a.approved_until IS NULL OR a.approved_until<=clock_timestamp()
 OR NOT EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=a.actor_id AND g.account_id=a.account_id AND g.enabled AND g.expires_at=a.approved_until AND g.decision_ref=a.decision_ref)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=a.session_id AND s.user_id=a.actor_id AND (s.not_after IS NULL OR s.not_after>clock_timestamp()))
 THEN RAISE EXCEPTION 'protected card authorization required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=a.account_id AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO prior FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id FOR UPDATE;
 IF prior.id IS NOT NULL THEN
  IF prior.authorization_request_id IS DISTINCT FROM p_authorization OR prior.file_digest IS DISTINCT FROM p_file_digest OR prior.file_name IS DISTINCT FROM p_file_name OR prior.payload IS DISTINCT FROM p_payload OR prior.decision_ref IS DISTINCT FROM p_decision
  OR encode(sha256(convert_to(prior.ledger_snapshot::text,'UTF8')),'hex') IS DISTINCT FROM p_expected_snapshot_hash THEN RAISE EXCEPTION 'reviewed residual request conflict'; END IF;
  RETURN jsonb_build_object('id',p_id,'replayed',true,'approved_until',prior.approved_until);
 END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_payload) x(hash text))<>jsonb_array_length(p_payload)
 OR EXISTS(SELECT entry_id FROM jsonb_to_recordset(p_payload) x(entry_id uuid) WHERE entry_id IS NOT NULL GROUP BY entry_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'duplicate reviewed residual identity'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) LOOP
  IF r.mode IS NULL OR r.mode NOT IN('new','link','date') OR nullif(btrim(r.external_id),'') IS NULL OR length(r.external_id)>512
  OR r.description IS NULL OR length(r.description)>1000 OR r.hash IS NULL OR r.hash IS DISTINCT FROM fin_e3_card_private.statement_hash(a.account_id,r.source_date,r.amount,'pagar',r.description,r.external_id)
  OR (r.due_date IS NOT NULL AND r.due_date<r.source_date) OR (r.mode IN('new','date') AND r.due_date IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.context_id='10000000-0000-4000-8000-000000000001'::uuid AND c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos'))
  THEN RAISE EXCEPTION 'invalid reviewed residual identity'; END IF;
  IF r.mode='new' THEN
   IF r.entry_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash) THEN RAISE EXCEPTION 'existing reviewed identity'; END IF;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=r.entry_id;
   IF e.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>'pagar' OR e.value<>r.amount OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' AND (e.order_id IS NOT NULL OR (e.account_id IS NOT NULL AND e.account_id<>a.account_id)
    OR (e.purchase_order_id IS NULL AND (
      e.account_id IS DISTINCT FROM a.account_id
      OR e.category_id IS DISTINCT FROM r.category_id
      OR r.due_date IS NULL OR e.due_date IS DISTINCT FROM r.due_date
      OR lower(btrim(e.description)) IS DISTINCT FROM lower(btrim(r.description))
      OR (SELECT count(*) FROM public.financial_entries m
          WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=a.account_id
          AND m.purchase_order_id IS NULL AND m.order_id IS NULL
          AND m.import_hash IS NULL AND m.import_source IS NULL
          AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
          AND lower(btrim(m.description))=lower(btrim(r.description))
          AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
          AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=m.context_id AND fm.entry_id=m.id))<>1))
    OR e.import_hash IS NOT NULL OR e.import_source IS NOT NULL OR (e.category_id IS NOT NULL AND e.category_id<>r.category_id)
    OR (r.due_date IS NOT NULL AND r.due_date<>e.due_date) OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash))
   THEN RAISE EXCEPTION 'reviewed purchase link mismatch'; END IF;
   IF r.mode='date' AND (e.purchase_order_id IS NOT NULL OR e.account_id IS DISTINCT FROM a.account_id OR e.import_hash IS DISTINCT FROM r.hash OR e.import_source IS DISTINCT FROM 'extrato_cartao'
    OR coalesce(e.import_transaction_date,e.due_date)<>r.source_date OR e.category_id IS DISTINCT FROM r.category_id)
   THEN RAISE EXCEPTION 'reviewed due date target mismatch'; END IF;
  END IF;
 END LOOP;
 snap:=fin_e3_card_private.residual_snapshot(a.account_id,p_payload);
 IF encode(sha256(convert_to(snap::text,'UTF8')),'hex') IS DISTINCT FROM p_expected_snapshot_hash THEN RAISE EXCEPTION 'reviewed candidate snapshot changed'; END IF;
 INSERT INTO fin_e3_card_private.reviewed_residuals(id,authorization_request_id,actor_id,session_id,account_id,file_name,file_digest,payload,ledger_snapshot,decision_ref,approved_until)
 VALUES(p_id,a.id,a.actor_id,a.session_id,a.account_id,p_file_name,p_file_digest,p_payload,snap,p_decision,a.approved_until);
 RETURN jsonb_build_object('id',p_id,'replayed',false,'approved_until',a.approved_until);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='request_authorization' AND md5(pg_get_functiondef(p.oid))='9217ef6eac584c4fa8124b0854525e6a') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.request_authorization'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.request_authorization(p_account uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_session uuid; v_request fin_e3_card_private.authorization_requests%ROWTYPE;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=p_account AND a.is_active AND a.type='cartao') THEN RAISE EXCEPTION 'invalid card account'; END IF;
 v_session:=(auth.jwt()->>'session_id')::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-E3:card-request:'||v_actor::text||':'||p_account::text,0));
 SELECT * INTO v_request FROM fin_e3_card_private.authorization_requests WHERE actor_id=v_actor AND account_id=p_account AND session_id=v_session AND approved_at IS NULL AND request_expires_at>clock_timestamp() ORDER BY requested_at DESC LIMIT 1;
 IF v_request.id IS NULL THEN
  INSERT INTO fin_e3_card_private.authorization_requests(actor_id,account_id,session_id) VALUES(v_actor,p_account,v_session) RETURNING * INTO v_request;
 END IF;
 RETURN jsonb_build_object('contract','fin-e3-card-request-v1','request_id',v_request.id,'account_id',p_account,'expires_at',v_request.request_expires_at,'state','pending');
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='residual_snapshot' AND md5(pg_get_functiondef(p.oid))='4e15376786a047397f4cc8206c10f563') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.residual_snapshot'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.residual_snapshot(p_account uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT coalesce(jsonb_agg(to_jsonb(e)-'context_id' ORDER BY e.id),'[]'::jsonb)
 FROM public.financial_entries e
 WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload) x(hash text,source_date date,amount numeric,entry_id uuid)
 WHERE e.id=x.entry_id OR e.import_hash=x.hash OR
 (e.lifecycle_status='active' AND e.type='pagar' AND (e.account_id=p_account OR e.account_id IS NULL)
 AND e.value=x.amount AND coalesce(e.import_transaction_date,e.due_date) BETWEEN x.source_date-7 AND x.source_date+7));
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='reviewed_residual_preview' AND md5(pg_get_functiondef(p.oid))='51b285d0ff6a81871de4354e60d6c179') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.reviewed_residual_preview'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.reviewed_residual_preview(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT jsonb_build_object('contract','fin-op02-reviewed-v1','id',r.id,'account_id',r.account_id,'file_name',r.file_name,'file_digest',r.file_digest,'rows',r.payload,'expires_at',r.approved_until,'receipt',r.receipt,'owner_review',r.owner_capability_id IS NOT NULL,
 'candidates',CASE WHEN r.owner_capability_id IS NOT NULL THEN (
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',e->>'id','description',e->>'description','value',e->>'value','due_date',e->>'due_date','import_transaction_date',e->>'import_transaction_date','purchase_order_id',e->>'purchase_order_id','category_id',e->>'category_id','value_paid',e->>'value_paid','payment_date',e->>'payment_date','is_conciliated',e->>'is_conciliated','account_id',e->>'account_id','import_hash',e->>'import_hash')),'[]'::jsonb)
 FROM jsonb_array_elements(r.ledger_snapshot) e
 ) ELSE '[]'::jsonb END)
 FROM fin_e3_card_private.reviewed_residuals r
 WHERE EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=r.account_id) AND r.id=p_id AND r.actor_id=auth.uid() AND r.session_id::text=auth.jwt()->>'session_id' AND fin_e3_card_private.session_admin() IS TRUE
 AND ((r.owner_capability_id IS NOT NULL AND r.owner_capability_id=fin_e3_card_private.owner_capability_id()
 AND EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=r.account_id AND a.type='cartao' AND a.is_active))
 OR (r.owner_capability_id IS NULL AND r.approved_until>now()
 AND EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=r.actor_id AND g.account_id=r.account_id AND g.enabled AND g.expires_at=r.approved_until AND g.expires_at>now())));
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='writer_status' AND md5(pg_get_functiondef(p.oid))='d0c6f3293dda2a8e6ba9b14222ca3b16') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.writer_status'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.writer_status(p_account uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 WITH flags AS (
 SELECT fin_e3_card_private.session_admin() IS TRUE AND EXISTS(
   SELECT 1 FROM public.financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=p_account AND a.is_active AND a.type='cartao'
 ) AS eligible,
 fin_e3_card_private.owner_capability_id() IS NOT NULL AS owner_authority,
 EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=auth.uid()
 AND g.account_id=p_account AND g.enabled AND g.expires_at>now()) AS temporary
 )
 SELECT jsonb_build_object('contract','fin-e3-card-v1','account_id',p_account,
 'ready',eligible AND temporary,
 'ordinary_ready',eligible AND (owner_authority OR temporary),
 'owner_ready',eligible AND owner_authority) FROM flags;
$function$;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_OBSERVATION_CRM_SCOPE_NAO_APLICAR.sql
-- Candidate only. Exact live definitions and source hash guards.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='recalculate_contact_payment_metrics' AND md5(pg_get_functiondef(p.oid))='b8f082f2986f6ff9a4d861ca1015bf6e') THEN RAISE EXCEPTION 'Legacy definition drift: public.recalculate_contact_payment_metrics'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.recalculate_contact_payment_metrics(p_contact_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_lifetime_value numeric(20,10) := 0;
  v_paid_orders_count integer := 0;
  v_last_payment_date date := NULL;
BEGIN
  IF p_contact_id IS NULL THEN RETURN; END IF;

  WITH paid_entries AS (
    SELECT fe.id, fe.order_id, fe.value, max(fm.movement_date) AS paid_at, sum(fm.value) AS total_paid
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id AND o.contact_id = p_contact_id
    JOIN public.financial_movements fm ON fm.entry_id = fe.id AND fm.context_id=fe.context_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.type = 'receber' AND fe.order_id IS NOT NULL
    GROUP BY fe.id, fe.order_id, fe.value
    HAVING sum(fm.value) >= fe.value
  ), paid_orders AS (
    SELECT order_id, sum(value) AS order_value, max(paid_at) AS paid_at
    FROM paid_entries
    GROUP BY order_id
  )
  SELECT COALESCE(sum(order_value), 0), count(*)::integer, max(paid_at)
  INTO v_lifetime_value, v_paid_orders_count, v_last_payment_date
  FROM paid_orders;

  UPDATE public.contacts
  SET lifetime_value = v_lifetime_value,
      paid_orders_count = v_paid_orders_count,
      last_payment_date = v_last_payment_date,
      client_classification = CASE WHEN v_paid_orders_count >= 5 THEN 'vip' ELSE client_classification END,
      updated_at = now()
  WHERE id = p_contact_id;
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='record_fin_bank_account_observation' AND md5(pg_get_functiondef(p.oid))='ddb523ca08926422357acbc5ad486568') THEN RAISE EXCEPTION 'Legacy definition drift: public.record_fin_bank_account_observation'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.record_fin_bank_account_observation(p_account_id uuid, p_observed_on date, p_source text, p_observed_balance numeric, p_cutoff_kind text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_id uuid; v_today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador'
 OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
 OR nullif(auth.jwt()->>'client_id','') IS NOT NULL THEN
  RAISE EXCEPTION 'bank_position_admin_required' USING ERRCODE='42501';
 END IF;
 IF p_observed_on IS NULL OR NOT isfinite(p_observed_on) OR p_observed_on>v_today
    OR (p_cutoff_kind='end_of_day' AND p_observed_on>=v_today) THEN
  RAISE EXCEPTION 'Informe a data real. Saldo final do dia exige um dia já encerrado.' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account_id AND type='banco' AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Conta bancária ativa não localizada.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.fin_bank_account_observations(account_id,observed_on,source,observed_balance,cutoff_kind,recorded_by)
 VALUES(p_account_id,p_observed_on,btrim(p_source),p_observed_balance,p_cutoff_kind,auth.uid()) RETURNING id INTO v_id;
 RETURN v_id;
END; $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='record_fin_credit_card_observation' AND md5(pg_get_functiondef(p.oid))='6bade615f723bb10a2fb7fc028082416') THEN RAISE EXCEPTION 'Legacy definition drift: public.record_fin_credit_card_observation'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.record_fin_credit_card_observation(p_account_id uuid, p_observed_on date, p_source text, p_total_limit numeric DEFAULT NULL::numeric, p_available_limit numeric DEFAULT NULL::numeric, p_observed_invoice_amount numeric DEFAULT NULL::numeric, p_invoice_state text DEFAULT 'unknown'::text, p_closing_date date DEFAULT NULL::date, p_due_date date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_id uuid;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador'
 OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
 OR nullif(auth.jwt()->>'client_id','') IS NOT NULL THEN
   RAISE EXCEPTION 'credit_card_admin_required' USING ERRCODE='42501';
 END IF;
 IF p_observed_on IS NULL OR NOT isfinite(p_observed_on) OR p_observed_on > (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
   RAISE EXCEPTION 'Informe a data real da observação, sem data futura.' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public.financial_accounts WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_account_id AND type='cartao' AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Cartão ativo não localizado.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.fin_credit_card_observations(account_id,observed_on,source,total_limit,available_limit,observed_invoice_amount,invoice_state,closing_date,due_date,recorded_by)
 VALUES(p_account_id,p_observed_on,btrim(p_source),p_total_limit,p_available_limit,p_observed_invoice_amount,p_invoice_state,p_closing_date,p_due_date,auth.uid())
 RETURNING id INTO v_id;
 RETURN v_id;
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='sync_contact_on_payment' AND md5(pg_get_functiondef(p.oid))='cb97b4f04f8a5517a4cc3899cabb8ca0') THEN RAISE EXCEPTION 'Legacy definition drift: public.sync_contact_on_payment'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.sync_contact_on_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_entry_id uuid;
  v_old_entry_id uuid;
  v_contact_id uuid;
  v_old_contact_id uuid;
BEGIN
  v_entry_id := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.entry_id END;
  v_old_entry_id := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.entry_id END;

  IF v_entry_id IS NOT NULL THEN
    SELECT o.contact_id INTO v_contact_id
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.id = v_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_contact_id);
  END IF;

  IF v_old_entry_id IS NOT NULL AND v_old_entry_id IS DISTINCT FROM v_entry_id THEN
    SELECT o.contact_id INTO v_old_contact_id
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.id = v_old_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_old_contact_id);
  ELSIF TG_OP = 'DELETE' AND v_old_entry_id IS NOT NULL THEN
    SELECT o.contact_id INTO v_old_contact_id
    FROM public.financial_entries fe
    JOIN public.orders o ON o.id = fe.order_id
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.id = v_old_entry_id AND fe.type = 'receber';
    PERFORM public.recalculate_contact_payment_metrics(v_old_contact_id);
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_COMMERCIAL_INTERNAL_SCOPE_NAO_APLICAR.sql
-- Candidate only. Exact live definitions + source hash guards.
-- Stage A required; B not authorized until all privileged consumers validated.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='confirm_production_closing' AND md5(pg_get_functiondef(p.oid))='83c597fa8a7a19e2f5eb9adadeb608ea') THEN RAISE EXCEPTION 'Legacy definition drift: public.confirm_production_closing'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.confirm_production_closing(p_closing_id uuid, p_due_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_closing public.production_closings%ROWTYPE;
  v_category_id uuid;
  v_entry_id uuid;
  v_contact_id uuid;
  v_unlinked_count integer := 0;
  v_count integer := 0;
  v_total numeric := 0;
  v_target_cents numeric := 0;
  v_floor_cents numeric := 0;
  v_delta_cents numeric := 0;
  v_entry_cents numeric := 0;
  v_entry_value numeric(18,2) := 0;
  v_integrity jsonb;
  v_integrity_reason text;
  r record;
BEGIN
  PERFORM public.assert_production_closing_manager();

  IF p_due_date IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'due_date_required');
  END IF;

  SELECT * INTO v_closing
  FROM public.production_closings
  WHERE id = p_closing_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'reason', 'closing_not_found');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.production_closing_financial_entries
    WHERE closing_id = p_closing_id
  ) THEN
    PERFORM public.refresh_production_closing_financial_status(p_closing_id);
    SELECT count(*), COALESCE(sum(fe.value), 0)
      INTO v_count, v_total
    FROM public.production_closing_financial_entries l
    JOIN public.financial_entries fe ON fe.id = l.financial_entry_id AND fe.context_id='10000000-0000-4000-8000-000000000001'::uuid
    WHERE l.closing_id = p_closing_id;

    RETURN jsonb_build_object(
      'success', true,
      'already_confirmed', true,
      'financial_entries', v_count,
      'total_value', v_total
    );
  END IF;

  IF v_closing.status <> 'aberto' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'closing_not_open');
  END IF;

  v_integrity := public.validate_production_closing_integrity(p_closing_id);
  IF COALESCE((v_integrity->>'valid')::boolean, false) = false THEN
    v_integrity_reason := COALESCE(v_integrity->>'reason', 'closing_integrity_mismatch');
    RETURN jsonb_build_object(
      'success', false,
      'reason', v_integrity_reason,
      'integrity', v_integrity
    );
  END IF;

  SELECT id INTO v_category_id
  FROM public.financial_categories
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active
    AND type = 'pagar'
    AND lower(btrim(name)) = 'salários'
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_category_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'salary_category_missing');
  END IF;

  -- Financial obligations have exactly two decimal places. Preserve precise
  -- source values for production and reconcile the rounding residue across
  -- operators using the largest fractional cent, then a stable name tie-break.
  -- Existing linked obligations above are returned unchanged (idempotency).
  v_target_cents := round(v_closing.total_value * 100, 0);
  SELECT COALESCE(sum(floor(employee_total * 100)), 0), count(*)
    INTO v_floor_cents, v_count
  FROM (
    SELECT sum(total_value) AS employee_total
    FROM public.production_closing_items
    WHERE closing_id = p_closing_id
    GROUP BY lower(btrim(employee_name))
    HAVING sum(total_value) > 0
  ) positive_employees;
  v_delta_cents := v_target_cents - v_floor_cents;
  IF v_delta_cents < 0 OR v_delta_cents > v_count THEN
    RAISE EXCEPTION 'production_closing_cent_allocation_invalid';
  END IF;
  v_count := 0;

  FOR r IN
    SELECT min(employee_name) AS employee_name,
           floor(sum(total_value) * 100) AS floor_cents,
           row_number() OVER (
             ORDER BY (sum(total_value) * 100 - floor(sum(total_value) * 100)) DESC,
                      lower(btrim(min(employee_name))) ASC
           ) AS residue_rank
    FROM public.production_closing_items
    WHERE closing_id = p_closing_id
    GROUP BY lower(btrim(employee_name))
    HAVING sum(total_value) > 0
  LOOP
    v_entry_cents := r.floor_cents + CASE WHEN r.residue_rank <= v_delta_cents THEN 1 ELSE 0 END;
    v_entry_value := v_entry_cents / 100;
    -- Resolve by the canonical source identity, never by name similarity or item MIN(uuid).
    -- Missing, mixed or unresolved identities leave the contact empty without stopping production.
    SELECT l.contact_id INTO v_contact_id
    FROM public.production_salary_contact_links l
    JOIN public.contacts c ON c.id=l.contact_id AND c.is_active
    WHERE l.employee_user_id = (
      SELECT CASE WHEN count(*) = count(s.employee_user_id)
                       AND count(DISTINCT s.employee_user_id)=1
                  THEN min(s.employee_user_id::text)::uuid END
      FROM public.production_closing_sources s
      WHERE s.closing_id=p_closing_id
        AND lower(btrim(s.employee_name))=lower(btrim(r.employee_name))
    );
    IF v_contact_id IS NULL THEN v_unlinked_count := v_unlinked_count + 1; END IF;
    INSERT INTO public.financial_entries(context_id,
      type, description, value, value_paid, due_date, category_id, contact_id, notes,
      issue_date, competence_date, lifecycle_status
    )
    VALUES (
      '10000000-0000-4000-8000-000000000001'::uuid,'pagar',
      format(
        'Mão de obra Produção — %s — Fechamento %s a %s',
        r.employee_name,
        to_char(v_closing.start_date, 'DD/MM/YYYY'),
        to_char(v_closing.end_date, 'DD/MM/YYYY')
      ),
      v_entry_value,
      0,
      p_due_date,
      v_category_id,
      v_contact_id,
      format('Gerado pelo Fechamento de Produção %s. Pagamento deve ser realizado no Financeiro.', p_closing_id),
      (now() AT TIME ZONE 'America/Sao_Paulo')::date,
      v_closing.end_date,
      'active'
    )
    RETURNING id INTO v_entry_id;

    INSERT INTO public.production_closing_financial_entries(
      closing_id, employee_name, financial_entry_id
    ) VALUES (p_closing_id, r.employee_name, v_entry_id);

    v_count := v_count + 1;
    v_total := v_total + v_entry_value;
  END LOOP;

  IF v_count = 0 THEN
    UPDATE public.production_closings
    SET status = 'fechado_sem_valor', closed_at = now()
    WHERE id = p_closing_id;

    RETURN jsonb_build_object(
      'success', true,
      'financial_entries', 0,
      'total_value', 0,
      'status', 'fechado_sem_valor'
    );
  END IF;

  IF v_total <> v_target_cents / 100 THEN
    RAISE EXCEPTION 'production_closing_cent_total_mismatch';
  END IF;

  PERFORM public.refresh_production_closing_financial_status(p_closing_id);
  RETURN jsonb_build_object(
    'success', true,
    'financial_entries', v_count,
    'total_value', v_total,
    'unlinked_salary_contacts', v_unlinked_count,
    'status', 'a_pagar'
  );
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='confirm_purchase_with_financial_entries' AND md5(pg_get_functiondef(p.oid))='4b47c2bac78ce5d40be809fd7640c9e0') THEN RAISE EXCEPTION 'Legacy definition drift: public.confirm_purchase_with_financial_entries'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.confirm_purchase_with_financial_entries(p_purchase_order_id uuid, p_installments jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_purchase public.purchase_orders%rowtype;
  v_supplier_name text;
  v_total numeric(20,2);
  v_installments_total numeric(20,2);
  v_installment_count integer;
  v_distinct_installment_count integer;
  v_min_installment integer;
  v_max_installment integer;
  v_existing_count integer;
  v_entry_ids jsonb;
begin
  if auth.uid() is null then
    raise exception 'Usuário autenticado é obrigatório para confirmar a compra.';
  end if;

  if p_installments is null or jsonb_typeof(p_installments) <> 'array' or jsonb_array_length(p_installments) = 0 then
    raise exception 'Informe ao menos uma parcela financeira.';
  end if;

  select *
    into v_purchase
    from public.purchase_orders
   where id = p_purchase_order_id
   for update;

  if not found then
    raise exception 'Pedido de compra não encontrado.';
  end if;

  if v_purchase.status = 'confirmado' then
    select count(*)
      into v_existing_count
      from public.financial_entries
     where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id
       and type = 'pagar';

    if v_existing_count > 0 then
      select coalesce(jsonb_agg(id order by purchase_installment_number), '[]'::jsonb)
        into v_entry_ids
        from public.financial_entries
       where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id
         and type = 'pagar';

      return jsonb_build_object(
        'purchase_order_id', p_purchase_order_id,
        'status', 'confirmado',
        'already_confirmed', true,
        'financial_entry_ids', v_entry_ids
      );
    end if;

    raise exception 'Compra já confirmada sem obrigações financeiras vinculadas. Regularização manual necessária.';
  end if;

  if v_purchase.status <> 'rascunho' then
    raise exception 'Somente compras em rascunho podem gerar obrigações financeiras.';
  end if;

  if not exists (
    select 1 from public.purchase_order_items where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id
  ) then
    raise exception 'A compra precisa ter ao menos um item antes da confirmação.';
  end if;

  if exists (
    select 1
      from public.purchase_order_items
     where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id
       and unit_price is null
  ) then
    raise exception 'Todos os itens da compra precisam ter preço comercial antes da confirmação.';
  end if;

  select round(
           coalesce(sum(ordered_purchase_qty * unit_price), 0)
           + coalesce(v_purchase.freight_amount, 0),
           2
         )
    into v_total
    from public.purchase_order_items
   where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id;

  if v_total <= 0 then
    raise exception 'O total comercial da compra deve ser maior que zero.';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_installments) as installment
     where (installment->>'installment_number') is null
        or (installment->>'value') is null
        or (installment->>'due_date') is null
        or (installment->>'installment_number') !~ '^[0-9]+$'
        or (installment->>'value') !~ '^[0-9]+([.][0-9]{1,2})?$'
        or (installment->>'due_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        or (installment->>'installment_number')::integer <= 0
        or (installment->>'value')::numeric <= 0
  ) then
    raise exception 'Parcelas inválidas. Informe número, valor positivo e vencimento válido.';
  end if;

  perform (installment->>'due_date')::date
    from jsonb_array_elements(p_installments) as installment;

  select
    count(*)::integer,
    count(distinct (installment->>'installment_number')::integer)::integer,
    min((installment->>'installment_number')::integer),
    max((installment->>'installment_number')::integer),
    round(sum((installment->>'value')::numeric), 2)
  into
    v_installment_count,
    v_distinct_installment_count,
    v_min_installment,
    v_max_installment,
    v_installments_total
  from jsonb_array_elements(p_installments) as installment;

  if v_distinct_installment_count <> v_installment_count
     or v_min_installment <> 1
     or v_max_installment <> v_installment_count then
    raise exception 'As parcelas devem ser numeradas sequencialmente a partir de 1, sem duplicidade.';
  end if;

  if v_installments_total <> v_total then
    raise exception 'A soma das parcelas (%) deve ser igual ao total comercial da compra (%).', v_installments_total, v_total;
  end if;

  select count(*)
    into v_existing_count
    from public.financial_entries
   where context_id='10000000-0000-4000-8000-000000000001'::uuid and purchase_order_id = p_purchase_order_id;

  if v_existing_count > 0 then
    raise exception 'Esta compra já possui obrigações financeiras vinculadas.';
  end if;

  select name
    into v_supplier_name
    from public.contacts
   where id = v_purchase.supplier_contact_id;

  with inserted as (
    insert into public.financial_entries (
      context_id,type,
      description,
      value,
      due_date,
      contact_id,
      document_number,
      notes,
      purchase_order_id,
      purchase_installment_number
    )
    select
      '10000000-0000-4000-8000-000000000001'::uuid,'pagar',
      format(
        'Compra %s — %s · Parcela %s/%s',
        coalesce(v_purchase.internal_purchase_number, left(v_purchase.id::text, 8)),
        coalesce(v_supplier_name, 'Fornecedor'),
        (installment->>'installment_number')::integer,
        v_installment_count
      ),
      round((installment->>'value')::numeric, 2),
      (installment->>'due_date')::date,
      v_purchase.supplier_contact_id,
      v_purchase.internal_purchase_number,
      'Gerado automaticamente na confirmação comercial da compra.',
      p_purchase_order_id,
      (installment->>'installment_number')::integer
    from jsonb_array_elements(p_installments) as installment
    order by (installment->>'installment_number')::integer
    returning id, purchase_installment_number
  )
  select coalesce(jsonb_agg(id order by purchase_installment_number), '[]'::jsonb)
    into v_entry_ids
    from inserted;

  update public.purchase_orders
     set status = 'confirmado',
         ordered_at = coalesce(ordered_at, now()),
         updated_at = now()
   where id = p_purchase_order_id;

  return jsonb_build_object(
    'purchase_order_id', p_purchase_order_id,
    'status', 'confirmado',
    'already_confirmed', false,
    'commercial_total', v_total,
    'financial_entry_ids', v_entry_ids
  );
end;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_unified_sale_unguarded_01b' AND md5(pg_get_functiondef(p.oid))='062c28d51539641e2b86b943603556af') THEN RAISE EXCEPTION 'Legacy definition drift: public.create_unified_sale_unguarded_01b'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.create_unified_sale_unguarded_01b(p_order jsonb, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order orders%ROWTYPE;
  v_item jsonb;
  v_total numeric := 0;
  v_subtotal numeric := 0;
  v_discount numeric := GREATEST(COALESCE((p_order->>'discount_amount')::numeric, 0), 0);
  v_shipping numeric := GREATEST(COALESCE((p_order->>'shipping_amount')::numeric, 0), 0);
  v_financial_id uuid;
  v_category_id uuid;
  v_payment_status text := COALESCE(NULLIF(p_order->>'payment_status', ''), 'pendente');
  v_financial_due date := COALESCE(NULLIF(p_order->>'financial_due_date', '')::date, current_date);
  v_sale_origin text := COALESCE(NULLIF(btrim(p_order->>'sale_origin'), ''), 'operacoes');
  v_sale_request_key uuid := NULLIF(btrim(p_order->>'sale_request_key'), '')::uuid;
  v_operational_destination text := NULLIF(btrim(p_order->>'operational_destination'), '');
  v_logistics_mode text := NULLIF(btrim(p_order->>'logistics_mode'), '');
  v_operational_destination_details jsonb := COALESCE(NULLIF(p_order->'operational_destination_details', 'null'::jsonb), '{}'::jsonb);
BEGIN
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Adicione ao menos um produto à venda.';
  END IF;
  IF v_payment_status NOT IN ('pendente', 'pago', 'parcial') THEN
    RAISE EXCEPTION 'Situação financeira inválida.';
  END IF;
  IF v_operational_destination IS NOT NULL AND v_operational_destination NOT IN (
    'retirada_fabrica', 'transportadora', 'entrega_propria', 'uber_entrega',
    'correios', 'marketplace_logistica', 'academia_ponto_logistico', 'outro'
  ) THEN
    RAISE EXCEPTION 'Destino operacional inválido.';
  END IF;
  IF jsonb_typeof(v_operational_destination_details) <> 'object' THEN
    RAISE EXCEPTION 'Detalhes do destino operacional inválidos.';
  END IF;

  IF v_sale_request_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('unified-sale:' || v_sale_request_key::text));
    SELECT * INTO v_order FROM public.orders WHERE sale_request_key = v_sale_request_key LIMIT 1;
    IF FOUND THEN
      SELECT id INTO v_financial_id
      FROM public.financial_entries
      WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND order_id = v_order.id AND type = 'receber'
      ORDER BY created_at
      LIMIT 1;
      RETURN jsonb_build_object(
        'order_id', v_order.id,
        'order_number', v_order.order_number,
        'financial_entry_id', v_financial_id,
        'total_value', v_order.total_value,
        'already_registered', true
      );
    END IF;
  END IF;

  SELECT COALESCE(sum(
    GREATEST(COALESCE((x->>'commercial_quantity')::numeric, (x->>'quantity')::numeric, 0), 0)
    * GREATEST(COALESCE((x->>'unit_price')::numeric, 0), 0)
  ), 0)
  INTO v_subtotal
  FROM jsonb_array_elements(p_items) x;

  v_total := round(GREATEST(v_subtotal - v_discount + v_shipping, 0), 2);
  IF v_total <= 0 THEN RAISE EXCEPTION 'O total da venda deve ser maior que zero.'; END IF;
  IF v_payment_status = 'pago' AND NULLIF(p_order->>'financial_account_id', '') IS NULL THEN
    RAISE EXCEPTION 'Selecione a conta que recebeu o pagamento.';
  END IF;

  INSERT INTO public.orders (
    order_number, customer_name, customer_contact, contact_id, channel, status,
    total_value, order_date, due_date, delivery_date, financial_due_date, notes,
    order_type, payment_status, payment_method, financial_account_id,
    discount_amount, shipping_amount, marketplace_account, channel_account_id,
    sale_origin, sale_request_key, operational_destination, logistics_mode,
    operational_destination_details
  ) VALUES (
    COALESCE(NULLIF(p_order->>'order_number', ''), 'PED-' || floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint),
    NULLIF(p_order->>'customer_name', ''),
    NULLIF(p_order->>'customer_contact', ''),
    NULLIF(p_order->>'contact_id', '')::uuid,
    COALESCE(NULLIF(p_order->>'channel', ''), 'direto'),
    'pendente',
    v_total,
    COALESCE(NULLIF(p_order->>'order_date', '')::date, current_date),
    NULLIF(p_order->>'delivery_date', '')::date,
    NULLIF(p_order->>'delivery_date', '')::date,
    v_financial_due,
    NULLIF(p_order->>'notes', ''),
    COALESCE(NULLIF(p_order->>'order_type', ''), 'production'),
    v_payment_status,
    NULLIF(p_order->>'payment_method', ''),
    NULLIF(p_order->>'financial_account_id', '')::uuid,
    v_discount,
    v_shipping,
    NULLIF(p_order->>'marketplace_account', ''),
    NULLIF(p_order->>'channel_account_id', '')::uuid,
    v_sale_origin,
    v_sale_request_key,
    v_operational_destination,
    v_logistics_mode,
    v_operational_destination_details
  )
  RETURNING * INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF NULLIF(v_item->>'product_id', '') IS NULL OR COALESCE((v_item->>'quantity')::numeric, 0) <= 0 THEN
      RAISE EXCEPTION 'Produto ou quantidade física inválida.';
    END IF;
    IF (v_item ? 'commercial_quantity') AND (
      COALESCE((v_item->>'commercial_quantity')::numeric, 0) <= 0
      OR COALESCE((v_item->>'commercial_conversion_factor')::numeric, 0) <= 0
      OR (v_item->>'commercial_presentation_name') IS NULL
      OR (v_item->>'commercial_unit_label') IS NULL
      OR (v_item->>'physical_unit_label') IS NULL
      OR (v_item->>'quantity')::numeric <> (v_item->>'commercial_quantity')::numeric * (v_item->>'commercial_conversion_factor')::numeric
    ) THEN
      RAISE EXCEPTION 'Snapshot comercial do item inválido.';
    END IF;

    INSERT INTO public.order_items(
      order_id, product_id, variant_id, quantity, unit_price, notes,
      commercial_presentation_id, commercial_group_id, commercial_presentation_name,
      commercial_unit_label, commercial_conversion_factor, commercial_quantity,
      physical_unit_label
    ) VALUES (
      v_order.id,
      (v_item->>'product_id')::uuid,
      NULLIF(v_item->>'variant_id', '')::uuid,
      (v_item->>'quantity')::numeric,
      COALESCE((v_item->>'unit_price')::numeric, 0),
      NULLIF(v_item->>'notes', ''),
      NULLIF(v_item->>'commercial_presentation_id', '')::uuid,
      NULLIF(v_item->>'commercial_group_id', '')::uuid,
      NULLIF(v_item->>'commercial_presentation_name', ''),
      NULLIF(v_item->>'commercial_unit_label', ''),
      NULLIF(v_item->>'commercial_conversion_factor', '')::numeric,
      NULLIF(v_item->>'commercial_quantity', '')::numeric,
      NULLIF(v_item->>'physical_unit_label', '')
    );
  END LOOP;

  SELECT id INTO v_category_id
  FROM public.financial_categories
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active = true
    AND type IN ('receber', 'ambos')
    AND lower(name) IN ('venda de produtos', 'vendas')
  ORDER BY CASE WHEN lower(name) = 'venda de produtos' THEN 0 ELSE 1 END
  LIMIT 1;

  INSERT INTO public.financial_entries (context_id,
    type, description, value, due_date, original_due_date, competence_date,
    order_id, contact_id, category_id, account_id, payment_method,
    sales_channel, marketplace_account, notes
  ) VALUES (
    '10000000-0000-4000-8000-000000000001'::uuid,'receber',
    'Pedido ' || v_order.order_number || ' - ' || COALESCE(v_order.customer_name, 'Cliente'),
    v_total,
    v_financial_due,
    v_financial_due,
    v_order.order_date,
    v_order.id,
    v_order.contact_id,
    v_category_id,
    v_order.financial_account_id,
    v_order.payment_method,
    v_order.channel,
    v_order.marketplace_account,
    'Gerado automaticamente pelo fluxo unificado de venda'
  )
  RETURNING id INTO v_financial_id;

  IF v_payment_status = 'pago' THEN
    INSERT INTO public.financial_movements(context_id,entry_id, account_id, value, movement_date, notes)
    VALUES (
      '10000000-0000-4000-8000-000000000001'::uuid,v_financial_id,
      v_order.financial_account_id,
      v_total,
      COALESCE(NULLIF(p_order->>'payment_date', '')::date, current_date),
      'Recebimento registrado na venda'
    );
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'financial_entry_id', v_financial_id,
    'total_value', v_total,
    'already_registered', false
  );
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='link_order_to_existing_financial_entry_unguarded_01b' AND md5(pg_get_functiondef(p.oid))='8e5f74625f150d9c69590c97ed7593ac') THEN RAISE EXCEPTION 'Legacy definition drift: public.link_order_to_existing_financial_entry_unguarded_01b'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.link_order_to_existing_financial_entry_unguarded_01b(p_order_id uuid, p_entry_id uuid, p_allocated_value numeric, p_sales_channel text, p_marketplace_account text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_link_id uuid;
  v_entry public.financial_entries%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_allocated numeric;
BEGIN
  IF auth.role() <> 'authenticated' THEN RAISE EXCEPTION 'UsuÃ¡rio nÃ£o autenticado.'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido nÃ£o encontrado.'; END IF;
  SELECT * INTO v_entry FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id = p_entry_id AND type = 'receber' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entrada financeira nÃ£o encontrada.'; END IF;
  IF EXISTS (SELECT 1 FROM public.financial_order_links WHERE order_id = p_order_id)
     OR EXISTS (SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND order_id = p_order_id AND type = 'receber') THEN
    RAISE EXCEPTION 'Este pedido jÃ¡ possui vÃ­nculo financeiro.';
  END IF;
  SELECT COALESCE(sum(allocated_value), 0) INTO v_allocated
    FROM public.financial_order_links WHERE financial_entry_id = p_entry_id;
  IF p_allocated_value <= 0 OR v_allocated + p_allocated_value > v_entry.value + 0.01 THEN
    RAISE EXCEPTION 'O valor vinculado ultrapassa o valor da entrada.';
  END IF;

  INSERT INTO public.financial_order_links(order_id, financial_entry_id, allocated_value)
  VALUES (p_order_id, p_entry_id, p_allocated_value) RETURNING id INTO v_link_id;

  UPDATE public.financial_entries SET
    sales_channel = NULLIF(p_sales_channel, ''),
    marketplace_account = NULLIF(p_marketplace_account, ''),
    contact_id = COALESCE(contact_id, v_order.contact_id),
    notes = concat_ws(E'\n', notes, 'Pedido vinculado: ' || COALESCE(v_order.order_number, v_order.id::text))
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id = p_entry_id;
  UPDATE public.orders SET
    channel = COALESCE(NULLIF(p_sales_channel, ''), channel),
    marketplace_account = COALESCE(NULLIF(p_marketplace_account, ''), marketplace_account)
  WHERE id = p_order_id;
  RETURN v_link_id;
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='reconcile_marketplace_settlement' AND md5(pg_get_functiondef(p.oid))='8a2bc7dcddd39bddb806bfc90eb4c42e') THEN RAISE EXCEPTION 'Legacy definition drift: public.reconcile_marketplace_settlement'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.reconcile_marketplace_settlement(p_payload jsonb, p_entry_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_settlement_id uuid;
  v_account_id uuid := NULLIF(p_payload->>'financial_account_id', '')::uuid;
  v_date date := COALESCE(NULLIF(p_payload->>'settlement_date', '')::date, current_date);
  v_fee numeric := GREATEST(COALESCE((p_payload->>'fee_value')::numeric, 0), 0);
  v_gross numeric;
  v_entry record;
  v_fee_entry uuid;
  v_fee_category uuid;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role' AND NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true) THEN RAISE EXCEPTION 'business settlement authority required' USING ERRCODE='42501'; END IF;
  IF v_account_id IS NULL THEN RAISE EXCEPTION 'Selecione a conta que recebeu o repasse.'; END IF;
  IF COALESCE(array_length(p_entry_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'Selecione ao menos um pedido.'; END IF;

  IF EXISTS(SELECT 1 FROM unnest(p_entry_ids) x(id) WHERE NOT EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.id=x.id AND e.context_id='10000000-0000-4000-8000-000000000001'::uuid)) THEN RAISE EXCEPTION 'business entries required' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=v_account_id AND context_id='10000000-0000-4000-8000-000000000001'::uuid) THEN RAISE EXCEPTION 'business account required' USING ERRCODE='42501'; END IF;
  SELECT sum(GREATEST(value - value_paid, 0)) INTO v_gross FROM financial_entries
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id = ANY(p_entry_ids) AND type = 'receber' AND order_id IS NOT NULL;
  IF COALESCE(v_gross, 0) <= 0 THEN RAISE EXCEPTION 'Os recebÃ­veis selecionados nÃ£o possuem saldo.'; END IF;
  IF v_fee > v_gross THEN RAISE EXCEPTION 'A taxa nÃ£o pode superar o valor bruto.'; END IF;

  INSERT INTO marketplace_settlements(marketplace, marketplace_account, financial_account_id,
    settlement_date, gross_value, fee_value, net_value, status, notes)
  VALUES (COALESCE(NULLIF(p_payload->>'marketplace', ''), 'Shopee'), NULLIF(p_payload->>'marketplace_account', ''),
    v_account_id, v_date, v_gross, v_fee, v_gross - v_fee, 'conciliado', NULLIF(p_payload->>'notes', ''))
  RETURNING id INTO v_settlement_id;

  FOR v_entry IN SELECT * FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id = ANY(p_entry_ids) FOR UPDATE LOOP
    INSERT INTO marketplace_settlement_orders(settlement_id, order_id, gross_value, fee_value, net_value)
    VALUES (v_settlement_id, v_entry.order_id, v_entry.value - v_entry.value_paid, 0, v_entry.value - v_entry.value_paid);
    INSERT INTO financial_movements(context_id,entry_id, account_id, value, movement_date, notes)
    VALUES ('10000000-0000-4000-8000-000000000001'::uuid,v_entry.id, v_account_id, v_entry.value - v_entry.value_paid, v_date,
      'Recebido no repasse ' || COALESCE(p_payload->>'marketplace', 'Shopee'));
  END LOOP;

  IF v_fee > 0 THEN
    SELECT id INTO v_fee_category FROM financial_categories
    WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active = true AND type IN ('pagar', 'ambos')
      AND lower(name) IN ('taxas de marketplace', 'outros pagamentos')
    ORDER BY CASE WHEN lower(name) = 'taxas de marketplace' THEN 0 ELSE 1 END LIMIT 1;
    INSERT INTO financial_entries(context_id,type, description, value, due_date, original_due_date, payment_date,
      category_id, account_id, notes)
    VALUES ('10000000-0000-4000-8000-000000000001'::uuid,'pagar', 'Taxas do repasse ' || COALESCE(p_payload->>'marketplace', 'Shopee'), v_fee,
      v_date, v_date, NULL, v_fee_category, v_account_id, 'Gerado pela conciliaÃ§Ã£o de marketplace')
    RETURNING id INTO v_fee_entry;
    INSERT INTO financial_movements(context_id,entry_id, account_id, value, movement_date, notes)
    VALUES ('10000000-0000-4000-8000-000000000001'::uuid,v_fee_entry, v_account_id, v_fee, v_date, 'Taxa descontada do repasse');
  END IF;
  RETURN v_settlement_id;
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='register_purchase_billing' AND md5(pg_get_functiondef(p.oid))='b38e3b042c07335a1fc85c01b598bea5') THEN RAISE EXCEPTION 'Legacy definition drift: public.register_purchase_billing'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.register_purchase_billing(p_purchase_order_id uuid, p_installments jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_purchase public.purchase_orders%ROWTYPE;
  v_supplier_name text;
  v_total numeric(20,2);
  v_installments_total numeric(20,2);
  v_installment_count integer;
  v_distinct_installment_count integer;
  v_min_installment integer;
  v_max_installment integer;
  v_existing_count integer;
  v_entry_ids jsonb;
  v_installment jsonb;
  v_entry public.financial_entries%ROWTYPE;
  v_entry_id uuid;
  v_card uuid;
  v_due date;
  v_amount numeric;
  v_number integer;
BEGIN
  IF auth.role() <> 'service_role'
     AND COALESCE(public.current_app_user_role(), '') NOT IN ('Administrador','VENDA','LIDER PRODUÇÃO') THEN
    RAISE EXCEPTION 'operations_order_write_required';
  END IF;

  IF p_installments IS NULL
     OR jsonb_typeof(p_installments) <> 'array'
     OR jsonb_array_length(p_installments) = 0 THEN
    RAISE EXCEPTION 'Informe ao menos uma parcela financeira.';
  END IF;

  SELECT * INTO v_purchase
  FROM public.purchase_orders
  WHERE id = p_purchase_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido de compra não encontrado.';
  END IF;

  IF v_purchase.status IN ('rascunho','cancelado') THEN
    RAISE EXCEPTION 'O pedido precisa estar confirmado e não cancelado antes do faturamento.';
  END IF;

  IF v_purchase.billing_status = 'invoiced' THEN
    SELECT coalesce(jsonb_agg(id ORDER BY purchase_installment_number), '[]'::jsonb)
    INTO v_entry_ids
    FROM public.financial_entries
    WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id
      AND type = 'pagar';

    RETURN jsonb_build_object(
      'purchase_order_id', p_purchase_order_id,
      'billing_status', 'invoiced',
      'already_invoiced', true,
      'billed_at', v_purchase.billed_at,
      'financial_entry_ids', v_entry_ids
    );
  END IF;

  -- Serialize with the existing card importer before examining obligations.
  LOCK TABLE public.financial_entries IN SHARE ROW EXCLUSIVE MODE;

  SELECT count(*) INTO v_existing_count
  FROM public.financial_entries
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id;

  -- Existing obligations are adopted explicitly by ID and installment number,
  -- never replaced, renumbered or silently omitted. Validate the complete set below.

  SELECT round(
    coalesce(sum(ordered_purchase_qty * unit_price),0)
      + coalesce(v_purchase.freight_amount,0),
    2
  )
  INTO v_total
  FROM public.purchase_order_items
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id;

  IF EXISTS (SELECT 1 FROM public.purchase_final_closures WHERE purchase_order_id=p_purchase_order_id) THEN
    SELECT effective_amount INTO v_total FROM public.purchase_final_closures WHERE purchase_order_id=p_purchase_order_id;
  END IF;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'O total comercial da compra deve ser maior que zero.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_installments) AS installment
    WHERE (installment->>'installment_number') IS NULL
       OR (installment->>'value') IS NULL
       OR (installment->>'due_date') IS NULL
       OR (installment->>'installment_number') !~ '^[0-9]+$'
       OR (installment->>'value') !~ '^[0-9]+([.][0-9]{1,2})?$'
       OR (installment->>'due_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       OR (installment->>'installment_number')::integer <= 0
       OR (installment->>'value')::numeric <= 0
  ) THEN
    RAISE EXCEPTION 'Parcelas inválidas. Informe número, valor positivo e vencimento válido.';
  END IF;

  PERFORM (installment->>'due_date')::date
  FROM jsonb_array_elements(p_installments) AS installment;

  SELECT
    count(*)::integer,
    count(DISTINCT (installment->>'installment_number')::integer)::integer,
    min((installment->>'installment_number')::integer),
    max((installment->>'installment_number')::integer),
    round(sum((installment->>'value')::numeric),2)
  INTO
    v_installment_count,
    v_distinct_installment_count,
    v_min_installment,
    v_max_installment,
    v_installments_total
  FROM jsonb_array_elements(p_installments) AS installment;

  IF v_distinct_installment_count <> v_installment_count
     OR v_min_installment <> 1
     OR v_max_installment <> v_installment_count THEN
    RAISE EXCEPTION 'As parcelas devem ser numeradas sequencialmente a partir de 1, sem duplicidade.';
  END IF;

  IF v_installments_total <> v_total THEN
    RAISE EXCEPTION 'A soma das parcelas (%) deve ser igual ao total comercial da compra (%).',
      v_installments_total, v_total;
  END IF;

  -- Explicit card selection is a contract, not an optional UI hint.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_installments) i
    WHERE (i ? 'payment_method' OR i ? 'account_id' OR i ? 'existing_entry_id' OR i ? 'distinct_card_purchase')
      AND (
        coalesce(i->>'payment_method','') <> 'cartao'
        OR coalesce(i->>'account_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      )
  ) THEN RAISE EXCEPTION 'Informe um cartão financeiro válido.'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_installments) i
    WHERE i->>'payment_method'='cartao' AND NOT EXISTS (
      SELECT 1 FROM public.financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=(i->>'account_id')::uuid AND a.type='cartao' AND a.is_active
    )
  ) THEN RAISE EXCEPTION 'Cartão financeiro inválido ou inativo.'; END IF;
  IF EXISTS (
    SELECT i->>'existing_entry_id' FROM jsonb_array_elements(p_installments) i
    WHERE nullif(i->>'existing_entry_id','') IS NOT NULL
    GROUP BY 1 HAVING count(*)>1
  ) THEN RAISE EXCEPTION 'A mesma obrigação não pode representar duas parcelas.'; END IF;

  IF v_existing_count > 0 AND (
    EXISTS (SELECT 1 FROM jsonb_array_elements(p_installments) i WHERE i->>'payment_method' IS DISTINCT FROM 'cartao')
    OR (SELECT count(DISTINCT i->>'account_id') FROM jsonb_array_elements(p_installments) i)<>1
  ) THEN RAISE EXCEPTION 'A complementação deve preservar o cartão já vinculado à compra.'; END IF;

  IF v_existing_count > 0 AND EXISTS (
    SELECT 1 FROM public.financial_entries e
    WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.purchase_order_id=p_purchase_order_id
    AND (e.type<>'pagar' OR e.lifecycle_status<>'active'
      OR e.purchase_installment_number IS NULL OR e.order_id IS NOT NULL
      OR NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_installments) i
        WHERE i->>'existing_entry_id'=e.id::text
          AND (i->>'installment_number')::integer=e.purchase_installment_number
          AND (i->>'value')::numeric=e.value
          AND (i->>'due_date')::date=e.due_date
          AND i->>'payment_method'='cartao'
          AND (i->>'account_id')::uuid=e.account_id
      ))
  ) THEN RAISE EXCEPTION 'Preserve todas as parcelas já vinculadas, com seus identificadores, valores, vencimentos e cartão.'; END IF;

  SELECT name INTO v_supplier_name
  FROM public.contacts
  WHERE id = v_purchase.supplier_contact_id;

  v_entry_ids := '[]'::jsonb;
  FOR v_installment IN SELECT i FROM jsonb_array_elements(p_installments) i ORDER BY (i->>'installment_number')::integer LOOP
    v_number := (v_installment->>'installment_number')::integer;
    v_amount := (v_installment->>'value')::numeric;
    v_due := (v_installment->>'due_date')::date;
    v_card := nullif(v_installment->>'account_id','')::uuid;
    v_entry_id := nullif(v_installment->>'existing_entry_id','')::uuid;

    IF v_entry_id IS NOT NULL THEN
      SELECT * INTO v_entry FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=v_entry_id FOR UPDATE;
      IF v_entry.purchase_order_id=p_purchase_order_id THEN
        IF v_entry.type<>'pagar' OR v_entry.lifecycle_status<>'active'
          OR v_entry.order_id IS NOT NULL OR v_card IS NULL
          OR v_entry.account_id IS DISTINCT FROM v_card
          OR v_entry.purchase_installment_number IS DISTINCT FROM v_number
          OR v_entry.value IS DISTINCT FROM v_amount OR v_entry.due_date IS DISTINCT FROM v_due
          OR (v_entry.payment_method IS NOT NULL AND v_entry.payment_method<>'cartao')
        THEN RAISE EXCEPTION 'Parcela já vinculada não corresponde às condições preservadas.'; END IF;
        -- Keep the original entry, import identity, payments and all movements.
        v_entry_ids:=v_entry_ids||jsonb_build_array(v_entry_id);
        CONTINUE;
      END IF;
      IF v_entry.id IS NULL OR v_entry.type<>'pagar' OR v_entry.lifecycle_status<>'active'
        OR v_entry.account_id IS DISTINCT FROM v_card OR v_entry.value<>v_amount
        OR v_entry.purchase_order_id IS NOT NULL OR v_entry.order_id IS NOT NULL
        OR v_entry.import_source IS DISTINCT FROM 'extrato_cartao' OR v_entry.import_hash IS NULL
        OR abs(v_entry.due_date-v_due)>45
        OR coalesce(v_entry.import_transaction_date,v_entry.due_date)>v_due
        OR (v_entry.due_date<>v_due AND (coalesce(v_entry.value_paid,0)<>0 OR v_entry.payment_date IS NOT NULL OR v_entry.is_conciliated
          OR EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.context_id='10000000-0000-4000-8000-000000000001'::uuid AND m.entry_id=v_entry.id)))
      THEN RAISE EXCEPTION 'Parcela de cartão selecionada mudou ou não corresponde à compra.'; END IF;

      UPDATE public.financial_entries SET
        purchase_order_id=p_purchase_order_id,
        purchase_installment_number=v_number,
        payment_method='cartao',
        contact_id=coalesce(contact_id,v_purchase.supplier_contact_id),
        original_due_date=coalesce(original_due_date,due_date),
        due_date=v_due,
        notes=concat_ws(E'\n',notes,format('FIN-02: parcela OFX existente vinculada à compra %s (%s/%s). Preservado identificador, valor e pagamentos.',v_purchase.internal_purchase_number,v_number,v_installment_count)),
        updated_at=now()
      WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=v_entry_id;
    ELSE
      IF v_card IS NOT NULL AND NOT coalesce((v_installment->>'distinct_card_purchase')::boolean,false)
        AND EXISTS(SELECT 1 FROM public.financial_entries e
          WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.type='pagar' AND e.lifecycle_status='active' AND e.account_id=v_card
          AND e.purchase_order_id IS NULL AND e.order_id IS NULL
          AND e.import_source='extrato_cartao' AND e.import_hash IS NOT NULL AND e.value=v_amount
          AND abs(e.due_date-v_due)<=45 AND coalesce(e.import_transaction_date,e.due_date)<=v_due)
      THEN RAISE EXCEPTION 'Já existe possível parcela no cartão. Vincule o lançamento ou confirme uma compra distinta.'; END IF;

      INSERT INTO public.financial_entries(context_id,type,description,value,due_date,contact_id,document_number,notes,purchase_order_id,purchase_installment_number,payment_method,account_id)
      VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',format('Compra %s — %s · Parcela %s/%s',coalesce(v_purchase.internal_purchase_number,left(v_purchase.id::text,8)),coalesce(v_supplier_name,'Fornecedor'),v_number,v_installment_count),
        v_amount,v_due,v_purchase.supplier_contact_id,v_purchase.internal_purchase_number,
        'Gerado automaticamente no faturamento da compra. Não representa pagamento.' ||
          CASE WHEN coalesce((v_installment->>'distinct_card_purchase')::boolean,false) THEN ' FIN-02: operador confirmou parcela distinta dos registros OFX apresentados.' ELSE '' END,
        p_purchase_order_id,v_number,CASE WHEN v_card IS NOT NULL THEN 'cartao' END,v_card)
      RETURNING id INTO v_entry_id;
    END IF;
    v_entry_ids:=v_entry_ids||jsonb_build_array(v_entry_id);
  END LOOP;

  PERFORM set_config('app.purchase_billing_authorized', '1', true);

  UPDATE public.purchase_orders
  SET billing_status = 'invoiced',
      billed_at = coalesce(billed_at, now()),
      updated_at = now()
  WHERE id = p_purchase_order_id
  RETURNING * INTO v_purchase;

  RETURN jsonb_build_object(
    'purchase_order_id', p_purchase_order_id,
    'billing_status', v_purchase.billing_status,
    'already_invoiced', false,
    'billed_at', v_purchase.billed_at,
    'commercial_total', v_total,
    'financial_entry_ids', v_entry_ids
  );
END;
$function$;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_CORPORATE_REMAINING_SCOPE_NAO_APLICAR.sql
-- Candidate, not production. Live signatures and source hash guards.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='apply_salary_card_allocation' AND md5(pg_get_functiondef(p.oid))='5b892e2031be33fa9dedff6af934e1cf') THEN RAISE EXCEPTION 'Legacy definition drift: public.apply_salary_card_allocation'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.apply_salary_card_allocation(p_id uuid, p_target uuid, p_source uuid, p_amount numeric, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE t financial_entries%ROWTYPE; s financial_entries%ROWTYPE; l production_closing_financial_entries%ROWTYPE; c production_closings%ROWTYPE; old production_salary_card_allocations%ROWTYPE; used numeric; gross numeric; actual date; new_value numeric; evidence record;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_target IS NULL OR p_source IS NULL OR p_target=p_source OR p_amount IS NULL OR p_amount<=0 OR p_amount<>round(p_amount,2) OR p_amount>999999999999.99 OR nullif(btrim(p_reason),'') IS NULL THEN RAISE EXCEPTION 'salary_allocation_invalid'; END IF;
 SELECT * INTO l FROM production_closing_financial_entries WHERE financial_entry_id=p_target;
 IF NOT FOUND OR coalesce(l.salary_attribution_kind,'balance')<>'balance' THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 SELECT * INTO c FROM production_closings WHERE id=l.closing_id FOR UPDATE;
 PERFORM 1 FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id IN(p_target,p_source) ORDER BY id FOR UPDATE;
 SELECT * INTO old FROM production_salary_card_allocations WHERE id=p_id;
 IF FOUND THEN
  IF old.target_entry_id<>p_target OR old.source_entry_id<>p_source OR old.amount<>p_amount OR old.reason<>btrim(p_reason) THEN RAISE EXCEPTION 'salary_allocation_id_conflict'; END IF;
  RETURN jsonb_build_object('id',old.id,'already_applied',true,'reversed',old.reversed_at IS NOT NULL);
 END IF;
 SELECT * INTO t FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_target;
 SELECT * INTO s FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_source;
 IF t.id IS NULL OR s.id IS NULL OR t.type<>'pagar' OR s.type<>'pagar' OR t.lifecycle_status<>'active' OR s.lifecycle_status<>'active' OR t.contact_id IS NULL OR s.contact_id IS DISTINCT FROM t.contact_id OR t.value<>round(t.value,2) OR s.value<>round(s.value,2) OR t.value_paid<>round(t.value_paid,2) OR coalesce(t.value_supplier_credit,0)<>0 OR coalesce(s.value_supplier_credit,0)<>0 OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fc.id=t.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fc.id=s.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') OR EXISTS(SELECT 1 FROM production_closing_financial_entries WHERE financial_entry_id=s.id) THEN RAISE EXCEPTION 'salary_allocation_entries_invalid'; END IF;
 SELECT * INTO evidence FROM salary_allocation_source_evidence(s.id);
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_source_payment_unproven'; END IF;
 actual:=evidence.actual_date;
 -- Outside competence is allowed only by explicit selection and reason; keep actual date.
 SELECT coalesce(sum(amount),0) INTO used FROM production_salary_card_allocations WHERE source_entry_id=s.id AND reversed_at IS NULL;
 IF p_amount>evidence.budget-used OR p_amount>t.value-t.value_paid THEN RAISE EXCEPTION 'salary_allocation_exceeds_balance'; END IF;
 IF (SELECT coalesce(sum(value),0) FROM financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=t.id) IS DISTINCT FROM t.value_paid THEN RAISE EXCEPTION 'salary_target_payment_mismatch'; END IF;
 SELECT t.value+coalesce(sum(amount) FILTER(WHERE reversed_at IS NULL),0) INTO gross FROM production_salary_card_allocations WHERE target_entry_id=t.id;
 IF EXISTS(SELECT 1 FROM production_salary_card_allocations WHERE target_entry_id=t.id AND target_gross IS DISTINCT FROM gross) OR (l.salary_attribution_kind='balance' AND l.salary_attributed_value IS DISTINCT FROM gross) THEN RAISE EXCEPTION 'salary_target_principal_mismatch'; END IF;
 new_value:=t.value-p_amount;
 INSERT INTO production_salary_card_allocations(id,target_entry_id,source_entry_id,amount,target_gross,source_use_date,reason,created_by,source_kind)
 VALUES(p_id,t.id,s.id,p_amount,gross,actual,btrim(p_reason),auth.uid(),evidence.source_kind);
 UPDATE financial_entries SET value=new_value,payment_date=CASE WHEN new_value=value_paid AND value_paid>0 THEN (SELECT max(movement_date) FROM financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=t.id) ELSE NULL END WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=t.id;
 RETURN jsonb_build_object('id',p_id,'gross',gross,'attributed',p_amount,'remaining',new_value-t.value_paid,'status',refresh_production_closing_financial_status(c.id));
END; $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='assert_economic_financial_attribution' AND md5(pg_get_functiondef(p.oid))='9ad705428aba28a9738843f28b2179f1') THEN RAISE EXCEPTION 'Legacy definition drift: public.assert_economic_financial_attribution'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.assert_economic_financial_attribution()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_entry_value numeric;
  v_entry_status text;
  v_allocated numeric;
BEGIN
  IF NEW.block = 'B6' AND NEW.order_id IS NULL THEN
    RAISE EXCEPTION 'B6 exige Pedido para atribuição econômica direta.';
  END IF;

  IF NEW.block = 'B7' AND NEW.incident_id IS NULL THEN
    RAISE EXCEPTION 'B7 exige Incidente Operacional explícito.';
  END IF;

  SELECT abs(value), lifecycle_status
    INTO v_entry_value, v_entry_status
  FROM public.financial_entries
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id = NEW.financial_entry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lançamento financeiro não encontrado.';
  END IF;

  IF v_entry_status <> 'active' THEN
    RAISE EXCEPTION 'Não é permitido atribuir lançamento financeiro inativo/cancelado.';
  END IF;

  SELECT COALESCE(sum(allocated_value),0)
    INTO v_allocated
  FROM public.economic_financial_attributions
  WHERE financial_entry_id = NEW.financial_entry_id
    AND id IS DISTINCT FROM NEW.id;

  IF v_allocated + NEW.allocated_value > v_entry_value + 0.000001 THEN
    RAISE EXCEPTION 'Soma das atribuições econômicas excede o valor do lançamento financeiro.';
  END IF;

  RETURN NEW;
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='cancel_duplicate_received_purchase' AND md5(pg_get_functiondef(p.oid))='9cdc569eca6f8c2de7177dea777a7882') THEN RAISE EXCEPTION 'Legacy definition drift: public.cancel_duplicate_received_purchase'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.cancel_duplicate_received_purchase(p_duplicate_id uuid, p_canonical_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  dup public.purchase_orders%ROWTYPE;
  canon public.purchase_orders%ROWTYPE;
  dr public.purchase_receipts%ROWTYPE;
  cr public.purchase_receipts%ROWTYPE;
  m record;
  inv public.inventory%ROWTYPE;
  v_location text;
  v_lines integer;
  v_count integer:=0;
  v_result jsonb;
  v_duplicate_signature jsonb;
  v_canonical_signature jsonb;
  v_reason text;
BEGIN
  IF current_user <> 'postgres' OR session_user <> 'postgres' THEN
    RAISE EXCEPTION 'duplicate_purchase_administrative_writer_required';
  END IF;
  IF p_duplicate_id IS NULL OR p_canonical_id IS NULL OR p_duplicate_id=p_canonical_id
     OR NULLIF(btrim(p_reason),'') IS NULL THEN
    RAISE EXCEPTION 'duplicate_purchase_exact_pair_and_reason_required';
  END IF;
  v_reason:='Reversão de duplicidade; compra canônica '||p_canonical_id::text||'; '||btrim(p_reason);
  PERFORM 1 FROM public.purchase_orders WHERE id IN (p_duplicate_id,p_canonical_id) ORDER BY id FOR UPDATE;
  SELECT * INTO dup FROM public.purchase_orders WHERE id=p_duplicate_id;
  SELECT * INTO canon FROM public.purchase_orders WHERE id=p_canonical_id;
  IF dup.id IS NULL OR canon.id IS NULL OR canon.status<>'recebido'
     OR dup.status NOT IN ('recebido','cancelado')
     OR dup.supplier_contact_id IS NULL OR dup.supplier_contact_id IS DISTINCT FROM canon.supplier_contact_id
     OR dup.ordered_at::date IS DISTINCT FROM canon.ordered_at::date
     OR dup.freight_amount IS DISTINCT FROM canon.freight_amount THEN
    RAISE EXCEPTION 'duplicate_purchase_pair_not_equivalent';
  END IF;
  PERFORM 1 FROM public.purchase_receipts WHERE purchase_order_id IN (dup.id,canon.id) ORDER BY id FOR UPDATE;
  IF (SELECT count(*) FROM public.purchase_receipts WHERE purchase_order_id=dup.id)<>1
     OR (SELECT count(*) FROM public.purchase_receipts WHERE purchase_order_id=canon.id)<>1 THEN
    RAISE EXCEPTION 'duplicate_purchase_single_full_receipt_required';
  END IF;
  SELECT * INTO dr FROM public.purchase_receipts WHERE purchase_order_id=dup.id;
  SELECT * INTO cr FROM public.purchase_receipts WHERE purchase_order_id=canon.id;
  IF cr.status<>'confirmed' OR dr.storage_location_id IS DISTINCT FROM cr.storage_location_id
     OR dr.received_at::date IS DISTINCT FROM cr.received_at::date THEN
    RAISE EXCEPTION 'duplicate_purchase_receipt_not_equivalent';
  END IF;
  SELECT jsonb_agg(jsonb_build_array(i.product_id,i.variant_id,i.purchase_presentation_id,
    i.ordered_purchase_qty,i.conversion_factor,i.purchase_unit_label,i.stock_unit_label,i.unit_price,
    ri.received_purchase_qty,ri.operational_received_qty)
    ORDER BY i.product_id,i.variant_id,i.purchase_presentation_id,i.ordered_purchase_qty,
      i.conversion_factor,i.purchase_unit_label,i.stock_unit_label,i.unit_price,ri.received_purchase_qty,ri.operational_received_qty)
    INTO v_duplicate_signature
    FROM public.purchase_order_items i LEFT JOIN public.purchase_receipt_items ri
      ON ri.purchase_order_item_id=i.id AND ri.purchase_receipt_id=dr.id WHERE i.purchase_order_id=dup.id;
  SELECT jsonb_agg(jsonb_build_array(i.product_id,i.variant_id,i.purchase_presentation_id,
    i.ordered_purchase_qty,i.conversion_factor,i.purchase_unit_label,i.stock_unit_label,i.unit_price,
    ri.received_purchase_qty,ri.operational_received_qty)
    ORDER BY i.product_id,i.variant_id,i.purchase_presentation_id,i.ordered_purchase_qty,
      i.conversion_factor,i.purchase_unit_label,i.stock_unit_label,i.unit_price,ri.received_purchase_qty,ri.operational_received_qty)
    INTO v_canonical_signature
    FROM public.purchase_order_items i LEFT JOIN public.purchase_receipt_items ri
      ON ri.purchase_order_item_id=i.id AND ri.purchase_receipt_id=cr.id WHERE i.purchase_order_id=canon.id;
  IF v_duplicate_signature IS NULL OR v_duplicate_signature IS DISTINCT FROM v_canonical_signature THEN
    RAISE EXCEPTION 'duplicate_purchase_items_not_equivalent';
  END IF;
  PERFORM 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id IN (dup.id,canon.id) ORDER BY id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id=canon.id AND lifecycle_status='active')
     OR EXISTS (SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id=canon.id
       AND lifecycle_status='active' AND COALESCE(value_paid,0)<>value) THEN
    RAISE EXCEPTION 'duplicate_purchase_canonical_not_paid';
  END IF;
  IF EXISTS (SELECT 1 FROM public.financial_entries fe WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.purchase_order_id=dup.id
       AND (COALESCE(fe.value_paid,0)>0 OR EXISTS (SELECT 1 FROM public.financial_movements fm WHERE fm.context_id=fe.context_id AND fm.entry_id=fe.id))) THEN
    RAISE EXCEPTION 'duplicate_purchase_has_payment';
  END IF;
  IF dup.status='cancelado' THEN
    IF dr.status='cancelled'
       AND strpos(COALESCE(dr.notes,''),'compra canônica '||canon.id::text)>0
       AND EXISTS(SELECT 1 FROM public.inventory_movements WHERE reference_type='purchase_receipt_reversal' AND reference_id=dr.id)
       AND NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id=dup.id AND lifecycle_status='active') THEN
      RETURN jsonb_build_object('already_cancelled',true,'purchase_order_id',dup.id,'receipt_id',dr.id,'movement_count',0);
    END IF;
    RAISE EXCEPTION 'duplicate_purchase_cancelled_without_matching_reversal';
  END IF;
  IF dr.status<>'confirmed' OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id=dup.id AND lifecycle_status='active') THEN
    RAISE EXCEPTION 'duplicate_purchase_not_confirmed_or_unbilled';
  END IF;
  SELECT name INTO v_location FROM public.storage_locations WHERE id=dr.storage_location_id AND is_active;
  IF v_location IS NULL THEN RAISE EXCEPTION 'duplicate_purchase_location_invalid'; END IF;
  -- Only actual standard ledger receipts are supported by this path.
  IF EXISTS(SELECT 1 FROM public.chocolate_sealed_events WHERE reference_id=dr.id)
     OR EXISTS(SELECT 1 FROM public.glucodry_sealed_events WHERE reference_id=dr.id)
     OR EXISTS(SELECT 1 FROM public.maltodextrina_sealed_events WHERE reference_id=dr.id)
     OR EXISTS(SELECT 1 FROM public.trufa_pack_sealed_events WHERE reference_id=dr.id)
     OR EXISTS(SELECT 1 FROM public.amendoim_sealed_events WHERE reference_id=dr.id)
     OR EXISTS(SELECT 1 FROM public.p2_four_sealed_events WHERE reference_id=dr.id) THEN
    RAISE EXCEPTION 'duplicate_purchase_specialized_ledger_unsupported';
  END IF;
  SELECT count(*) INTO v_lines FROM public.purchase_order_items WHERE purchase_order_id=dup.id;
  IF v_lines=0
     OR (SELECT count(*) FROM public.purchase_receipt_items WHERE purchase_receipt_id=dr.id)<>v_lines
     OR (SELECT count(*) FROM public.inventory_movements WHERE reference_type='purchase_receipt' AND reference_id=dr.id)<>v_lines
     OR EXISTS (
       SELECT 1 FROM public.purchase_order_items i
       LEFT JOIN public.purchase_receipt_items ri ON ri.purchase_order_item_id=i.id AND ri.purchase_receipt_id=dr.id
       WHERE i.purchase_order_id=dup.id AND (
         ri.id IS NULL OR ri.received_purchase_qty IS DISTINCT FROM i.ordered_purchase_qty
         OR ri.operational_received_qty IS DISTINCT FROM i.ordered_purchase_qty*i.conversion_factor
         OR ri.operational_received_qty<=0
         OR NOT EXISTS (
           SELECT 1 FROM public.inventory_movements im
           WHERE im.reference_type='purchase_receipt' AND im.reference_id=dr.id
             AND im.event_key='purchase_receipt:'||dr.id::text||':'||ri.id::text||':'||dr.storage_location_id::text
             AND im.movement_type='in' AND im.product_id=i.product_id
             AND im.variant_id IS NOT DISTINCT FROM i.variant_id AND im.location=v_location
             AND im.quantity=ri.operational_received_qty AND im.new_balance-im.previous_balance=im.quantity
         )
       )
     )
     OR EXISTS(SELECT 1 FROM public.inventory_movements WHERE reference_type='purchase_receipt_reversal' AND reference_id=dr.id) THEN
    RAISE EXCEPTION 'duplicate_purchase_original_ledger_incomplete_or_reversed';
  END IF;
  -- Lock stock in deterministic order. No deletion or rewriting of original entries.
  FOR m IN SELECT * FROM public.inventory_movements
    WHERE reference_type='purchase_receipt' AND reference_id=dr.id ORDER BY product_id,variant_id,location,id
  LOOP
    SELECT * INTO inv FROM public.inventory WHERE product_id=m.product_id
      AND variant_id IS NOT DISTINCT FROM m.variant_id AND location=v_location AND location_id=dr.storage_location_id FOR UPDATE;
    IF NOT FOUND OR inv.quantity<m.quantity THEN
      RAISE EXCEPTION 'duplicate_purchase_insufficient_stock_for_reversal';
    END IF;
    UPDATE public.inventory SET quantity=inv.quantity-m.quantity,updated_at=now() WHERE id=inv.id;
    INSERT INTO public.inventory_movements(product_id,variant_id,movement_type,quantity,previous_balance,new_balance,
      location,reference_type,reference_id,event_key,notes,created_by)
    VALUES(m.product_id,m.variant_id,'out',m.quantity,inv.quantity,inv.quantity-m.quantity,
      v_location,'purchase_receipt_reversal',dr.id,'purchase_receipt_reversal:'||m.id::text,
      v_reason||'; movimento original '||m.id::text||'; execução administrativa',NULL);
    v_count:=v_count+1;
  END LOOP;
  PERFORM set_config('app.duplicate_receipt_reversal_id',dr.id::text,true);
  UPDATE public.purchase_receipts SET status='cancelled',notes=concat_ws(E'\n',NULLIF(notes,''),v_reason) WHERE id=dr.id;
  PERFORM set_config('app.duplicate_receipt_reversal_id','',true);
  PERFORM set_config('app.duplicate_purchase_cancel_id',dup.id::text,true);
  v_result:=public.cancel_purchase_with_financial_entries(dup.id,v_reason);
  PERFORM set_config('app.duplicate_purchase_cancel_id','',true);
  PERFORM set_config('app.purchase_cancel_authorized','',true);
  IF v_result->>'status'<>'cancelado' THEN RAISE EXCEPTION 'duplicate_purchase_cancel_failed'; END IF;
  RETURN v_result||jsonb_build_object('receipt_id',dr.id,'canonical_purchase_id',canon.id,'movement_count',v_count);
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='cancel_purchase_with_financial_entries' AND md5(pg_get_functiondef(p.oid))='1ecc2b66a79a66fa9dc0254306c24f33') THEN RAISE EXCEPTION 'Legacy definition drift: public.cancel_purchase_with_financial_entries'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.cancel_purchase_with_financial_entries(p_purchase_order_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_purchase public.purchase_orders%ROWTYPE;
  v_cancelled_count integer;
BEGIN
  IF auth.role() <> 'service_role'
     AND COALESCE(public.current_app_user_role(), '') NOT IN ('Administrador','VENDA','LIDER PRODUÇÃO') THEN
    RAISE EXCEPTION 'operations_order_write_required';
  END IF;

  SELECT * INTO v_purchase
  FROM public.purchase_orders
  WHERE id = p_purchase_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido de compra não encontrado.';
  END IF;

  IF v_purchase.status = 'cancelado' THEN
    RETURN jsonb_build_object(
      'purchase_order_id', p_purchase_order_id,
      'status', 'cancelado',
      'already_cancelled', true
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.purchase_receipts
    WHERE purchase_order_id = p_purchase_order_id
      AND status = 'confirmed'
  ) THEN
    RAISE EXCEPTION 'Compra com recebimento físico confirmado não pode ser cancelada sem reversão de estoque.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.financial_entries fe
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.purchase_order_id = p_purchase_order_id
      AND (
        coalesce(fe.value_paid,0) > 0
        OR EXISTS (
          SELECT 1 FROM public.financial_movements fm
          WHERE fm.context_id=fe.context_id AND fm.entry_id = fe.id
        )
      )
  ) THEN
    RAISE EXCEPTION 'Compra com pagamento parcial ou total exige regularização financeira antes do cancelamento.';
  END IF;

  PERFORM set_config('app.purchase_cancel_authorized', '1', true);

  UPDATE public.financial_entries
  SET lifecycle_status = 'cancelled',
      cancelled_at = now(),
      cancelled_reason = coalesce(nullif(trim(p_reason),''), 'Compra cancelada pela rotina canônica.'),
      updated_at = now()
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id
    AND lifecycle_status = 'active';
  GET DIAGNOSTICS v_cancelled_count = ROW_COUNT;

  UPDATE public.purchase_orders
  SET status = 'cancelado',
      updated_at = now()
  WHERE id = p_purchase_order_id;

  RETURN jsonb_build_object(
    'purchase_order_id', p_purchase_order_id,
    'status', 'cancelado',
    'already_cancelled', false,
    'cancelled_financial_entries', v_cancelled_count
  );
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='complement_salary_only_closing' AND md5(pg_get_functiondef(p.oid))='f3b9fb9cf89f3d84fa730124e899e4c6') THEN RAISE EXCEPTION 'Legacy definition drift: public.complement_salary_only_closing'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.complement_salary_only_closing(p_closing_id uuid, p_due_date date, p_request_id uuid, p_expected jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c production_closings%ROWTYPE; a production_salary_assessments%ROWTYPE; event jsonb;
 src jsonb; amounts jsonb:='[]'; plan jsonb; created jsonb:='[]'; r record; row_data jsonb;
 cat uuid; contact uuid; contact_name text; fixed boolean; previous numeric; delta numeric; eid uuid;
 total numeric; n integer; inserted integer; result_status text;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_due_date IS NULL OR NOT isfinite(p_due_date) THEN RAISE EXCEPTION 'salary_complement_inputs_invalid'; END IF;
 -- The same lock ordering as the canonical creation/confirmation path.
 IF p_expected IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('production-closing-create',0)); END IF;
 SELECT * INTO c FROM production_closings WHERE id=p_closing_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_closing_missing'; END IF;
 SELECT * INTO a FROM production_salary_assessments WHERE closing_id=c.id FOR UPDATE;
 IF NOT FOUND OR a.plan->>'salary_only' IS DISTINCT FROM 'true' OR c.status NOT IN ('a_pagar','parcialmente_pago','pago','fechado_sem_valor') THEN RAISE EXCEPTION 'salary_complement_requires_confirmed_salary_only'; END IF;
 SELECT x INTO event FROM jsonb_array_elements(a.complements) x WHERE x->>'request_id'=p_request_id::text;
 IF FOUND THEN
  IF p_expected IS DISTINCT FROM event->'plan' THEN RAISE EXCEPTION 'salary_complement_request_conflict'; END IF;
  RETURN jsonb_build_object('confirmed',true,'already_confirmed',true,'event',event);
 END IF;
 IF EXISTS(SELECT 1 FROM production_closings z WHERE z.id<>c.id AND z.start_date<=c.end_date AND z.end_date>=c.start_date) THEN RAISE EXCEPTION 'salary_overlapping_closing'; END IF;
 IF c.salary_only THEN
  IF c.total_value<>0 OR EXISTS(SELECT 1 FROM production_closing_sources WHERE closing_id=c.id) OR EXISTS(SELECT 1 FROM production_closing_items WHERE closing_id=c.id) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 ELSIF NOT c.salary_complemented OR NOT coalesce((validate_production_closing_integrity(c.id)->>'valid')::boolean,false) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.source_type,s.source_id),'[]'::jsonb),count(*),coalesce(sum(s.total_value),0)
 INTO src,n,total FROM public.unclosed_production_sources(c.start_date,c.end_date) s;
 IF n=0 THEN RETURN jsonb_build_object('confirmed',false,'no_sources',true,'history',a.complements); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(src) z(employee_user_id uuid,total_value numeric) WHERE z.total_value IS NULL OR z.total_value<0 OR (z.total_value>0 AND z.employee_user_id IS NULL)) THEN RAISE EXCEPTION 'salary_complement_source_invalid'; END IF;
 -- Positive production must have an unambiguous salary contact; zero logs need no fictitious employee.
 FOR r IN SELECT z.employee_user_id,min(z.employee_name) name,sum(z.total_value) exact_amount
  FROM jsonb_to_recordset(src) z(employee_user_id uuid,employee_name text,total_value numeric)
  GROUP BY z.employee_user_id HAVING sum(z.total_value)>0 ORDER BY z.employee_user_id
 LOOP
  SELECT l.contact_id,co.name INTO contact,contact_name FROM production_salary_contact_links l JOIN contacts co ON co.id=l.contact_id AND co.is_active WHERE l.employee_user_id=r.employee_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'salary_complement_contact_required: %',r.name; END IF;
  -- Preserve fixed remuneration as decided in the original assessment, even if terms later change.
  SELECT EXISTS(SELECT 1 FROM jsonb_array_elements(a.plan->'rows') z WHERE z->>'contact_id'=contact::text AND z->>'mode'='fixed') INTO fixed;
  IF NOT fixed AND (SELECT t.mode FROM financial_salary_terms t WHERE t.contact_id=contact AND t.effective_from<=a.competence_start ORDER BY t.effective_from DESC,t.revision DESC LIMIT 1)='fixed' THEN RAISE EXCEPTION 'salary_complement_term_conflict'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(a.complements) h CROSS JOIN LATERAL jsonb_array_elements(h->'plan'->'rows') z WHERE z->>'employee_user_id'=r.employee_user_id::text AND (z->>'contact_id' IS DISTINCT FROM contact::text OR z->>'mode' IS DISTINCT FROM CASE WHEN fixed THEN 'fixed' ELSE 'production' END)) THEN RAISE EXCEPTION 'salary_complement_identity_changed'; END IF;
  SELECT coalesce(sum(s.total_value),0) INTO previous FROM production_closing_sources s WHERE s.closing_id=c.id AND s.employee_user_id=r.employee_user_id;
  -- Cumulative rounding per employee prevents repeated sub-cent supplements from accumulating rounding drift.
  delta:=CASE WHEN fixed THEN 0 ELSE round(previous+r.exact_amount,2)-round(previous,2) END;
  amounts:=amounts||jsonb_build_array(jsonb_build_object('employee_user_id',r.employee_user_id,'name',r.name,'contact_id',contact,'contact_name',contact_name,'mode',CASE WHEN fixed THEN 'fixed' ELSE 'production' END,'previous_production',previous,'new_production',r.exact_amount,'amount',delta));
 END LOOP;
 plan:=jsonb_build_object('closing_id',c.id,'due_date',p_due_date,'competence_start',a.competence_start,'competence_end',c.end_date,'source_count',n,'production_delta',total,'sources',src,'rows',amounts,'salary_delta',(SELECT coalesce(sum((z->>'amount')::numeric),0) FROM jsonb_array_elements(amounts) z));
 IF p_expected IS NULL THEN RETURN jsonb_build_object('confirmed',false,'plan',plan,'history',a.complements); END IF;
 IF p_expected IS DISTINCT FROM plan THEN RAISE EXCEPTION 'salary_complement_preview_changed'; END IF;
 SELECT id INTO cat FROM financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active AND type='pagar' AND lower(btrim(name))='salários' ORDER BY created_at,id LIMIT 1;
 IF cat IS NULL AND (plan->>'salary_delta')::numeric>0 THEN RAISE EXCEPTION 'salary_category_missing'; END IF;
 INSERT INTO production_closing_sources(closing_id,source_type,source_id,source_date,employee_name,employee_user_id,process_id,process_name_snapshot,quantity,total_value)
 SELECT c.id,z.* FROM jsonb_to_recordset(src) z(source_type text,source_id uuid,source_date date,employee_name text,employee_user_id uuid,process_id uuid,process_name_snapshot text,quantity numeric,total_value numeric)
 ON CONFLICT(source_type,source_id) DO NOTHING;
 GET DIAGNOSTICS inserted=ROW_COUNT;
 IF inserted<>n THEN RAISE EXCEPTION 'salary_complement_preview_changed'; END IF;
 -- Items are the existing derived consolidation; exact old and new sources remain intact.
 DELETE FROM production_closing_items WHERE closing_id=c.id;
 INSERT INTO production_closing_items(closing_id,employee_name,employee_user_id,process_id,process_name_snapshot,total_quantity,total_value)
 SELECT c.id,min(employee_name),min(employee_user_id::text)::uuid,process_id,min(process_name_snapshot),sum(quantity),sum(total_value)
 FROM production_closing_sources WHERE closing_id=c.id GROUP BY lower(btrim(employee_name)),process_id,lower(btrim(process_name_snapshot));
 UPDATE production_closings SET salary_only=false,salary_complemented=true,total_value=(SELECT coalesce(sum(s.total_value),0) FROM production_closing_sources s WHERE s.closing_id=c.id) WHERE id=c.id;
 IF NOT coalesce((validate_production_closing_integrity(c.id)->>'valid')::boolean,false) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 FOR row_data IN SELECT z FROM jsonb_array_elements(amounts) z LOOP
  IF (row_data->>'amount')::numeric>0 THEN
   INSERT INTO financial_entries(context_id,type,description,value,value_paid,due_date,category_id,contact_id,notes,issue_date,competence_date,lifecycle_status)
   VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',format('Complemento de produção — %s — %s a %s',row_data->>'name',a.competence_start,c.end_date),(row_data->>'amount')::numeric,0,p_due_date,cat,(row_data->>'contact_id')::uuid,format('Complemento %s do fechamento %s. Não repete remuneração fixa nem baixas anteriores.',p_request_id,c.id),(now() AT TIME ZONE 'America/Sao_Paulo')::date,c.end_date,'active') RETURNING id INTO eid;
   INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id,salary_attribution_kind,salary_attributed_value)
   VALUES(c.id,row_data->>'name',eid,'balance',(row_data->>'amount')::numeric);
   created:=created||jsonb_build_array(jsonb_build_object('financial_entry_id',eid,'contact_id',row_data->>'contact_id','amount',row_data->'amount'));
  END IF;
 END LOOP;
 event:=jsonb_build_object('request_id',p_request_id,'confirmed_at',now(),'confirmed_by',auth.uid(),'plan',plan,'financial_entries',created);
 UPDATE production_salary_assessments SET complements=complements||jsonb_build_array(event) WHERE closing_id=c.id;
 result_status:=refresh_production_closing_financial_status(c.id);
 RETURN jsonb_build_object('confirmed',true,'already_confirmed',false,'event',event,'status',result_status);
END; $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_economic_prediction_reconciliation' AND md5(pg_get_functiondef(p.oid))='85c0da9df43d771d9699cfd1b95e5d7f') THEN RAISE EXCEPTION 'Legacy definition drift: public.create_economic_prediction_reconciliation'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.create_economic_prediction_reconciliation(p_prediction_snapshot_id uuid, p_status text, p_order_id uuid, p_marketplace_settlement_id uuid, p_financial_entry_id uuid, p_observed_snapshot jsonb, p_financial_snapshot jsonb, p_comparison_snapshot jsonb, p_pending_snapshot jsonb, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
  v_version integer;
  v_snapshot public.economic_prediction_snapshots%ROWTYPE;
  v_order public.orders%ROWTYPE;
BEGIN
  IF auth.role() <> 'authenticated' THEN
    RAISE EXCEPTION 'Usuário não autenticado.';
  END IF;
  IF NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true) THEN RAISE EXCEPTION 'business reconciliation authority required' USING ERRCODE='42501'; END IF;

  IF p_status NOT IN ('pending', 'partial', 'reconciled', 'inconclusive') THEN
    RAISE EXCEPTION 'Status de reconciliação inválido.';
  END IF;

  SELECT * INTO v_snapshot
  FROM public.economic_prediction_snapshots
  WHERE id = p_prediction_snapshot_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Snapshot econômico não encontrado.';
  END IF;

  IF p_order_id IS NOT NULL THEN
    SELECT * INTO v_order
    FROM public.orders
    WHERE id = p_order_id
      AND deleted_at IS NULL
      AND lower(COALESCE(channel, '')) = 'shopee';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pedido Shopee não encontrado.';
    END IF;

    IF v_snapshot.channel_account_id IS NOT NULL
       AND v_order.channel_account_id IS DISTINCT FROM v_snapshot.channel_account_id THEN
      RAISE EXCEPTION 'Pedido pertence a outra Conta Shopee.';
    END IF;

    IF v_order.order_date < v_snapshot.created_at::date THEN
      RAISE EXCEPTION 'Pedido anterior ao congelamento não pode reconciliar previsão prospectiva.';
    END IF;

    IF v_snapshot.product_id IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.order_items oi
      WHERE oi.order_id = p_order_id
        AND oi.product_id = v_snapshot.product_id
        AND (
          v_snapshot.variant_id IS NULL
          OR oi.variant_id = v_snapshot.variant_id
        )
    ) THEN
      RAISE EXCEPTION 'Pedido não contém a identidade física do snapshot.';
    END IF;
  END IF;

  IF p_marketplace_settlement_id IS NOT NULL THEN
    IF p_order_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.marketplace_settlement_orders mso
      WHERE mso.settlement_id = p_marketplace_settlement_id
        AND mso.order_id = p_order_id
    ) THEN
      RAISE EXCEPTION 'Settlement não está vinculado ao Pedido selecionado.';
    END IF;
  END IF;

  IF p_financial_entry_id IS NOT NULL THEN
    IF p_order_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.financial_entries fe
      WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.id = p_financial_entry_id
        AND fe.type = 'receber'
        AND (
          fe.order_id = p_order_id
          OR EXISTS (
            SELECT 1
            FROM public.financial_order_links fol
            WHERE fol.financial_entry_id = fe.id
              AND fol.order_id = p_order_id
          )
        )
    ) THEN
      RAISE EXCEPTION 'Lançamento financeiro não está vinculado ao Pedido selecionado.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('economic-reconciliation:' || p_prediction_snapshot_id::text));

  SELECT COALESCE(max(reconciliation_version), 0) + 1
    INTO v_version
  FROM public.economic_prediction_reconciliations
  WHERE prediction_snapshot_id = p_prediction_snapshot_id;

  INSERT INTO public.economic_prediction_reconciliations (
    prediction_snapshot_id,
    reconciliation_version,
    status,
    order_id,
    marketplace_settlement_id,
    financial_entry_id,
    observed_snapshot,
    financial_snapshot,
    comparison_snapshot,
    pending_snapshot,
    notes,
    created_by
  )
  VALUES (
    p_prediction_snapshot_id,
    v_version,
    p_status,
    p_order_id,
    p_marketplace_settlement_id,
    p_financial_entry_id,
    COALESCE(p_observed_snapshot, '{}'::jsonb),
    COALESCE(p_financial_snapshot, '{}'::jsonb),
    COALESCE(p_comparison_snapshot, '{}'::jsonb),
    COALESCE(p_pending_snapshot, '[]'::jsonb),
    p_notes,
    auth.uid()
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='finalize_partial_purchase' AND md5(pg_get_functiondef(p.oid))='c1890a1d72db9136074aad654ffece58') THEN RAISE EXCEPTION 'Legacy definition drift: public.finalize_partial_purchase'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.finalize_partial_purchase(p_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_order public.purchase_orders%ROWTYPE; v_total numeric; v_missing numeric; v_received numeric;
BEGIN
 IF auth.role()<>'service_role' AND coalesce(public.current_app_user_role(),'') NOT IN ('Administrador','VENDA','LIDER PRODUÇÃO') THEN
   RAISE EXCEPTION 'operations_order_write_required';
 END IF;
 IF length(trim(coalesce(p_reason,'')))<5 THEN RAISE EXCEPTION 'Motivo obrigatorio.'; END IF;
 SELECT * INTO v_order FROM public.purchase_orders WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pedido inexistente.'; END IF;
 IF EXISTS (SELECT 1 FROM public.purchase_final_closures WHERE purchase_order_id=p_id) THEN
   RETURN jsonb_build_object('success',true,'already_finalized',true);
 END IF;
 IF v_order.status<>'parcialmente_recebido' OR v_order.billing_status<>'pending' OR coalesce(v_order.freight_amount,0)<>0 THEN
   RAISE EXCEPTION 'Requer compra parcialmente recebida, nao faturada e sem frete pendente.';
 END IF;
 IF EXISTS (SELECT 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id=p_id AND lifecycle_status='active') THEN
   RAISE EXCEPTION 'Regularize obrigacoes financeiras antes do encerramento.';
 END IF;
 IF EXISTS (SELECT 1 FROM public.purchase_receipts WHERE purchase_order_id=p_id AND status='draft') THEN
   RAISE EXCEPTION 'Resolva recebimentos em rascunho.';
 END IF;
 SELECT coalesce(sum(greatest(i.ordered_purchase_qty-coalesce(r.qty,0),0)),0),
        coalesce(sum(least(i.ordered_purchase_qty,coalesce(r.qty,0))*i.unit_price),0),
        coalesce(sum(coalesce(r.qty,0)),0)
 INTO v_missing,v_total,v_received
 FROM public.purchase_order_items i
 LEFT JOIN (SELECT ri.purchase_order_item_id,sum(ri.received_purchase_qty) qty
            FROM public.purchase_receipt_items ri JOIN public.purchase_receipts pr ON pr.id=ri.purchase_receipt_id
            WHERE pr.purchase_order_id=p_id AND pr.status='confirmed' GROUP BY ri.purchase_order_item_id) r
 ON r.purchase_order_item_id=i.id
 WHERE i.purchase_order_id=p_id;
 IF v_missing<=0 OR v_received<=0 OR v_total<=0 THEN RAISE EXCEPTION 'Saldo parcial invalido.'; END IF;
 INSERT INTO public.purchase_final_closures(purchase_order_id,reason,effective_amount)
 VALUES(p_id,trim(p_reason),round(v_total,2));
 INSERT INTO public.purchase_final_closure_items(purchase_order_item_id,purchase_order_id,ordered_qty,received_qty,not_delivered_qty,unit_price)
 SELECT i.id,p_id,i.ordered_purchase_qty,coalesce(r.qty,0),greatest(i.ordered_purchase_qty-coalesce(r.qty,0),0),i.unit_price
 FROM public.purchase_order_items i LEFT JOIN (
 SELECT ri.purchase_order_item_id,sum(ri.received_purchase_qty) qty
 FROM public.purchase_receipt_items ri JOIN public.purchase_receipts pr ON pr.id=ri.purchase_receipt_id
 WHERE pr.purchase_order_id=p_id AND pr.status='confirmed' GROUP BY ri.purchase_order_item_id
 ) r ON r.purchase_order_item_id=i.id WHERE i.purchase_order_id=p_id;
 RETURN jsonb_build_object('success',true,'already_finalized',false,'effective_amount',round(v_total,2));
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_purchase_status_transition' AND md5(pg_get_functiondef(p.oid))='c77c1646871644294d096011cf624693') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_purchase_status_transition'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_purchase_status_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_received_lines integer;
  v_fully_received_lines integer;
  v_item_count integer;
  v_cancel_authorized boolean;
  v_confirm_authorized boolean;
BEGIN
  IF new.status = old.status THEN
    RETURN new;
  END IF;

  v_cancel_authorized := coalesce(current_setting('app.purchase_cancel_authorized', true), '') = '1';
  v_confirm_authorized := coalesce(current_setting('app.purchase_confirm_authorized', true), '') = '1';

  IF old.status = 'rascunho' AND new.status = 'confirmado' THEN
    IF NOT v_confirm_authorized THEN
      RAISE EXCEPTION 'Compra em rascunho só pode ser confirmada pela rotina canônica de pedido.';
    END IF;
  ELSIF old.status = 'rascunho' AND new.status <> 'cancelado' THEN
    RAISE EXCEPTION 'Compra em rascunho deve ser confirmada antes de avançar.';
  ELSIF old.status = 'confirmado' AND new.status NOT IN ('em_transito','parcialmente_recebido','recebido','cancelado') THEN
    RAISE EXCEPTION 'Transição inválida para compra confirmada.';
  ELSIF old.status = 'em_transito' AND new.status NOT IN ('parcialmente_recebido','recebido','cancelado') THEN
    RAISE EXCEPTION 'Transição inválida para compra em trânsito.';
  ELSIF old.status = 'parcialmente_recebido' AND new.status <> 'recebido' THEN
    RAISE EXCEPTION 'Compra parcialmente recebida só pode avançar para recebido.';
  ELSIF old.status IN ('recebido','cancelado') AND NOT (
      old.status='recebido' AND new.status='cancelado' AND v_cancel_authorized
      AND COALESCE(current_setting('app.duplicate_purchase_cancel_id',true),'')=old.id::text
      AND EXISTS (
        SELECT 1 FROM public.purchase_receipts pr
        WHERE pr.purchase_order_id=old.id AND pr.status='cancelled'
        AND EXISTS (SELECT 1 FROM public.inventory_movements m
          WHERE m.reference_type='purchase_receipt_reversal' AND m.reference_id=pr.id)
      )
    ) THEN
    RAISE EXCEPTION 'Compra recebida ou cancelada não pode mudar de status.';
  END IF;

  -- Estados físicos dependem apenas de recebimentos confirmados, nunca de faturamento/pagamento.
  IF new.status IN ('parcialmente_recebido','recebido') THEN
    SELECT count(*) INTO v_item_count
    FROM public.purchase_order_items
    WHERE purchase_order_id = new.id;

    SELECT
      count(*) FILTER (WHERE coalesce(r.received_qty,0) > 0),
      count(*) FILTER (WHERE coalesce(r.received_qty,0) >= i.ordered_purchase_qty)
    INTO v_received_lines, v_fully_received_lines
    FROM public.purchase_order_items i
    LEFT JOIN (
      SELECT pri.purchase_order_item_id, sum(pri.received_purchase_qty) AS received_qty
      FROM public.purchase_receipt_items pri
      JOIN public.purchase_receipts pr
        ON pr.id = pri.purchase_receipt_id
       AND pr.status = 'confirmed'
      GROUP BY pri.purchase_order_item_id
    ) r ON r.purchase_order_item_id = i.id
    WHERE i.purchase_order_id = new.id;

    IF new.status = 'parcialmente_recebido' AND v_received_lines = 0 THEN
      RAISE EXCEPTION 'Status parcialmente recebido exige recebimento físico confirmado.';
    END IF;

    IF new.status = 'recebido' AND (v_item_count = 0 OR v_fully_received_lines <> v_item_count) THEN
      RAISE EXCEPTION 'Status recebido exige recebimento comercial total confirmado.';
    END IF;
  END IF;

  IF new.status = 'cancelado' AND old.status <> 'rascunho' THEN
    IF NOT v_cancel_authorized THEN
      RAISE EXCEPTION 'Compra confirmada só pode ser cancelada pela rotina canônica de cancelamento.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.purchase_receipts
      WHERE purchase_order_id = new.id
        AND status = 'confirmed'
    ) THEN
      RAISE EXCEPTION 'Compra com recebimento físico confirmado exige reversão antes do cancelamento.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.financial_entries
      WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = new.id
        AND lifecycle_status = 'active'
    ) THEN
      RAISE EXCEPTION 'Cancele as obrigações financeiras pela rotina canônica antes de cancelar a compra.';
    END IF;
  END IF;

  RETURN new;
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='integrated_salary_closing' AND md5(pg_get_functiondef(p.oid))='67949429de404f50a06bb5475bbaf234') THEN RAISE EXCEPTION 'Legacy definition drift: public.integrated_salary_closing'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.integrated_salary_closing(p_closing_id uuid, p_due_date date, p_first jsonb, p_prior uuid[], p_expected jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c production_closings%ROWTYPE; m date; cs date; ss date; ce date; cat uuid; r record; e financial_entries%ROWTYPE;
 rows jsonb:='[]'; prior jsonb; plan jsonb; existing jsonb; first_amount numeric; gross numeric; used numeric; kind text; entry_id uuid; eligibility text; selected_count int:=0; fixed_count int:=0; v_status text;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_due_date IS NULL OR p_first IS NULL OR jsonb_typeof(p_first)<>'object' OR p_prior IS NULL OR array_position(p_prior,NULL::uuid) IS NOT NULL OR cardinality(p_prior)<>(SELECT count(DISTINCT x) FROM unnest(p_prior) x) THEN RAISE EXCEPTION 'salary_inputs_invalid'; END IF;
 -- Serialize only actual confirmation with the existing production creation lock.
 IF p_expected IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('production-closing-create',0)); END IF;
 SELECT * INTO c FROM production_closings WHERE id=p_closing_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_closing_missing'; END IF;
 SELECT a.plan INTO existing FROM production_salary_assessments a WHERE a.closing_id=c.id;
 IF FOUND THEN RETURN jsonb_build_object('confirmed',true,'already_confirmed',true,'plan',existing); END IF;
 IF c.status<>'aberto' OR EXISTS(SELECT 1 FROM production_closing_financial_entries l WHERE l.closing_id=c.id) THEN RAISE EXCEPTION 'salary_closing_not_open'; END IF;
 m:=date_trunc('month',c.end_date)::date;
 cs:=CASE WHEN extract(day FROM c.end_date)<=15 THEN m ELSE m+15 END;
 ce:=CASE WHEN cs=m THEN m+14 ELSE least(m+29,(m+interval '1 month')::date-1) END;
 ss:=CASE WHEN cs=m AND extract(day FROM m-1)=31 THEN m-1 ELSE cs END;
 IF c.start_date<>ss OR c.end_date<>ce OR ce>(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'salary_period_not_complete'; END IF;
 IF EXISTS(SELECT 1 FROM production_closings x WHERE x.id<>c.id AND x.start_date<=ce AND x.end_date>=ss) THEN RAISE EXCEPTION 'salary_overlapping_closing'; END IF;
 IF c.salary_only THEN
  IF c.total_value<>0 OR EXISTS(SELECT 1 FROM production_closing_sources WHERE closing_id=c.id) OR EXISTS(SELECT 1 FROM production_closing_items WHERE closing_id=c.id) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
  IF public.salary_only_period_has_production(ss,ce) THEN RAISE EXCEPTION 'salary_only_late_production'; END IF;
  IF NOT public.salary_only_has_fixed_terms(cs) THEN RAISE EXCEPTION 'salary_only_fixed_terms_required'; END IF;
 ELSE
  IF NOT coalesce((validate_production_closing_integrity(c.id)->>'valid')::boolean,false) THEN RAISE EXCEPTION 'salary_production_integrity'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM production_closing_sources s WHERE s.closing_id=c.id GROUP BY lower(btrim(s.employee_name)) HAVING sum(s.total_value)>0 AND (count(s.employee_user_id)<>count(*) OR count(DISTINCT s.employee_user_id)<>1)) THEN RAISE EXCEPTION 'salary_source_identity_ambiguous'; END IF;
 IF EXISTS(SELECT 1 FROM production_closing_sources s WHERE s.closing_id=c.id AND s.total_value<0) THEN RAISE EXCEPTION 'salary_negative_production'; END IF;
 SELECT id INTO cat FROM financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND is_active AND type='pagar' AND lower(btrim(name))='salários' ORDER BY created_at,id LIMIT 1;
 IF cat IS NULL THEN RAISE EXCEPTION 'salary_category_missing'; END IF;
 IF p_expected IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM unnest(p_prior) x(id) WHERE NOT EXISTS(SELECT 1 FROM public.financial_entries f WHERE f.context_id='10000000-0000-4000-8000-000000000001'::uuid AND f.id=x.id)) THEN RAISE EXCEPTION 'business salary entries required'; END IF;
  PERFORM 1 FROM contacts WHERE id IN (SELECT contact_id FROM financial_salary_terms UNION SELECT contact_id FROM production_salary_contact_links) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=ANY(p_prior) ORDER BY id FOR UPDATE;
 END IF;
 IF EXISTS(SELECT 1 FROM financial_salary_terms t JOIN contacts co ON co.id=t.contact_id AND co.is_active WHERE t.effective_from>cs AND t.effective_from<=ce) THEN RAISE EXCEPTION 'salary_term_changes_mid_period'; END IF;
 IF EXISTS(SELECT 1 FROM financial_salary_terms t JOIN contacts co ON co.id=t.contact_id AND co.is_active WHERE t.mode='fixed' AND t.effective_from IS NULL AND NOT EXISTS(SELECT 1 FROM financial_salary_terms v WHERE v.contact_id=t.contact_id AND v.effective_from IS NOT NULL)) THEN RAISE EXCEPTION 'salary_fixed_effective_date_required'; END IF;
 FOR r IN
 WITH terms AS (
  SELECT DISTINCT ON(t.contact_id) t.* FROM financial_salary_terms t JOIN contacts co ON co.id=t.contact_id AND co.is_active WHERE t.effective_from<=cs ORDER BY t.contact_id,t.effective_from DESC,t.revision DESC
 ), src AS (
  SELECT s.employee_user_id,min(s.employee_name) name,sum(s.total_value) value FROM production_closing_sources s WHERE s.closing_id=c.id AND s.employee_user_id IS NOT NULL GROUP BY s.employee_user_id HAVING sum(s.total_value)>0
 ), vars AS (
  SELECT s.name,l.contact_id,t.revision,s.value FROM src s LEFT JOIN production_salary_contact_links l ON l.employee_user_id=s.employee_user_id LEFT JOIN terms t ON t.contact_id=l.contact_id WHERE coalesce(t.mode,'production')<>'fixed'
 ), cents AS (
  SELECT *,floor(value*100) low,row_number() OVER(ORDER BY value*100-floor(value*100) DESC,name,contact_id NULLS LAST) rank,round(sum(value) OVER()*100)-sum(floor(value*100)) OVER() extra FROM vars
 )
 SELECT name,contact_id,revision,'production'::text mode,(low+CASE WHEN rank<=extra THEN 1 ELSE 0 END)/100 variable,NULL::numeric monthly FROM cents
 UNION ALL
 SELECT co.name,t.contact_id,t.revision,'fixed',NULL::numeric,t.monthly_amount FROM terms t JOIN contacts co ON co.id=t.contact_id WHERE t.mode='fixed'
 ORDER BY 1,2
 LOOP
  first_amount:=NULL;
  IF r.mode='fixed' THEN
   fixed_count:=fixed_count+1;
   IF NOT (p_first ? r.contact_id::text) THEN RAISE EXCEPTION 'salary_fixed_split_required'; END IF;
   first_amount:=(p_first->>r.contact_id::text)::numeric;
   IF first_amount IS NULL OR first_amount<0 OR first_amount>r.monthly OR first_amount<>round(first_amount,2) THEN RAISE EXCEPTION 'salary_fixed_split_invalid'; END IF;
   -- The two halves of the same month must use the same agreed distribution and monthly value.
   IF EXISTS(SELECT 1 FROM production_salary_assessments a CROSS JOIN LATERAL jsonb_array_elements(a.plan->'rows') z WHERE a.competence_start BETWEEN m AND m+15 AND z->>'contact_id'=r.contact_id::text AND z->>'mode'='fixed' AND ((z->>'first')::numeric IS DISTINCT FROM first_amount OR (z->>'monthly')::numeric IS DISTINCT FROM r.monthly)) THEN RAISE EXCEPTION 'salary_monthly_split_conflict'; END IF;
   gross:=CASE WHEN cs=m THEN first_amount ELSE r.monthly-first_amount END;
  ELSE gross:=r.variable; END IF;
  prior:='[]';used:=0;
  FOR e IN SELECT * FROM financial_entries f WHERE f.context_id='10000000-0000-4000-8000-000000000001'::uuid AND f.id=ANY(p_prior) AND f.contact_id=r.contact_id ORDER BY f.id LOOP
   eligibility:=public.salary_closing_prior_eligibility(e.id,ss,ce);
   IF eligibility<>'eligible' THEN RAISE EXCEPTION '%',eligibility; END IF;
   kind:=CASE WHEN EXISTS(SELECT 1 FROM financial_accounts a WHERE a.context_id='10000000-0000-4000-8000-000000000001'::uuid AND a.id=e.account_id AND a.type='cartao') THEN 'card' ELSE 'cash' END;
   used:=used+e.value;selected_count:=selected_count+1;
   prior:=prior||jsonb_build_array(jsonb_build_object('id',e.id,'value',e.value,'kind',kind,'description',e.description));
  END LOOP;
  IF used>gross THEN RAISE EXCEPTION 'salary_prior_exceeds_gross'; END IF;
  rows:=rows||jsonb_build_array(jsonb_build_object('name',r.name,'contact_id',r.contact_id,'mode',r.mode,'revision',r.revision,'monthly',r.monthly,'first',first_amount,'gross',gross,'attributed',used,'remaining',gross-used,'prior',prior));
 END LOOP;
 IF selected_count<>cardinality(p_prior) OR fixed_count<>(SELECT count(*) FROM jsonb_object_keys(p_first)) THEN RAISE EXCEPTION 'salary_unmatched_inputs'; END IF;
 plan:=jsonb_build_object('closing_id',c.id,'salary_only',c.salary_only,'competence_start',cs,'competence_end',ce,'due_date',p_due_date,'rows',rows,'gross',(SELECT coalesce(sum((z->>'gross')::numeric),0) FROM jsonb_array_elements(rows) z),'attributed',(SELECT coalesce(sum((z->>'attributed')::numeric),0) FROM jsonb_array_elements(rows) z),'remaining',(SELECT coalesce(sum((z->>'remaining')::numeric),0) FROM jsonb_array_elements(rows) z));
 IF p_expected IS NULL THEN RETURN jsonb_build_object('confirmed',false,'plan',plan); END IF;
 IF p_expected IS DISTINCT FROM plan THEN RAISE EXCEPTION 'salary_preview_changed'; END IF;
 INSERT INTO production_salary_assessments(closing_id,competence_start,plan,confirmed_by) VALUES(c.id,cs,plan,auth.uid());
 FOR r IN SELECT z FROM jsonb_array_elements(rows) z LOOP
  INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id,salary_attribution_kind,salary_attributed_value)
   SELECT c.id,r.z->>'name',(x->>'id')::uuid,x->>'kind',(x->>'value')::numeric FROM jsonb_array_elements(r.z->'prior') x;
  IF (r.z->>'remaining')::numeric>0 THEN
   INSERT INTO financial_entries(context_id,type,description,value,value_paid,due_date,category_id,contact_id,notes,issue_date,competence_date,lifecycle_status)
   VALUES('10000000-0000-4000-8000-000000000001'::uuid,'pagar',format('Salário — %s — %s a %s',r.z->>'name',cs,ce),(r.z->>'remaining')::numeric,0,p_due_date,cat,(r.z->>'contact_id')::uuid,format('Saldo da apuração salarial do fechamento %s. Valores já atribuídos preservados.',c.id),(now() AT TIME ZONE 'America/Sao_Paulo')::date,ce,'active') RETURNING id INTO entry_id;
   INSERT INTO production_closing_financial_entries(closing_id,employee_name,financial_entry_id,salary_attribution_kind,salary_attributed_value) VALUES(c.id,r.z->>'name',entry_id,'balance',(r.z->>'remaining')::numeric);
  END IF;
 END LOOP;
 v_status:=refresh_production_closing_financial_status(c.id);
 RETURN jsonb_build_object('confirmed',true,'already_confirmed',false,'plan',plan,'status',v_status);
END; $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='list_salary_card_allocations' AND md5(pg_get_functiondef(p.oid))='c8dbb038ea46435f2ca5147d64a024bd') THEN RAISE EXCEPTION 'Legacy definition drift: public.list_salary_card_allocations'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.list_salary_card_allocations(p_target uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE t financial_entries%ROWTYPE; l production_closing_financial_entries%ROWTYPE; result jsonb; hist jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 SELECT * INTO l FROM production_closing_financial_entries WHERE financial_entry_id=p_target;
 IF NOT FOUND OR coalesce(l.salary_attribution_kind,'balance')<>'balance' THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 SELECT * INTO t FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_target;
 IF NOT FOUND OR t.contact_id IS NULL OR t.type<>'pagar' OR t.lifecycle_status<>'active' OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fc.id=t.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.use_date DESC,z.id),'[]'::jsonb) INTO result FROM (
 SELECT e.id,e.description,e.value,e.value_paid,e.due_date,ev.actual_date use_date,ev.source_kind,ev.legacy_cash,ev.budget-coalesce((SELECT sum(x.amount) FROM production_salary_card_allocations x WHERE x.source_entry_id=e.id AND x.reversed_at IS NULL),0) available
 FROM financial_entries e CROSS JOIN LATERAL salary_allocation_source_evidence(e.id) ev JOIN financial_categories fc ON fc.id=e.category_id AND fc.context_id=e.context_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários'
 WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.contact_id=t.contact_id AND e.id<>t.id AND e.type='pagar' AND e.lifecycle_status='active' AND coalesce(e.value_supplier_credit,0)=0
 AND NOT EXISTS(SELECT 1 FROM production_closing_financial_entries fl WHERE fl.financial_entry_id=e.id)
 ) z WHERE z.available>0;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'source_entry_id',x.source_entry_id,'description',e.description,'amount',x.amount,'use_date',x.source_use_date,'reason',x.reason,'reversed_at',x.reversed_at,'reversal_reason',x.reversal_reason,'source_status',e.lifecycle_status,'source_kind',x.source_kind) ORDER BY x.created_at,x.id),'[]'::jsonb)
 INTO hist FROM production_salary_card_allocations x JOIN financial_entries e ON e.id=x.source_entry_id AND e.context_id='10000000-0000-4000-8000-000000000001'::uuid WHERE x.target_entry_id=t.id;
 RETURN jsonb_build_object('target_id',t.id,'gross',t.value+coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL),0),'principal',t.value,'paid',t.value_paid,'remaining',greatest(0,t.value-t.value_paid-coalesce(t.value_supplier_credit,0)),'card_attributed',coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL AND source_kind='card'),0),'advance_attributed',coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL AND source_kind<>'card'),0),'candidates',result,'history',hist);
END; $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='list_salary_closing_candidates' AND md5(pg_get_functiondef(p.oid))='7f9bb97b3fa0977125582307124d9bc7') THEN RAISE EXCEPTION 'Legacy definition drift: public.list_salary_closing_candidates'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.list_salary_closing_candidates(p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF p_start IS NULL OR p_end IS NULL OR p_end<p_start OR p_end-p_start>31 THEN RAISE EXCEPTION 'salary_period_invalid'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.due_date NULLS LAST,z.id),'[]'::jsonb) INTO result
 FROM (
 SELECT e.id,e.contact_id,e.description,e.value,e.value_paid,e.competence_date,e.import_transaction_date,e.due_date,e.payment_date,e.account_id,
 public.salary_closing_prior_eligibility(e.id,p_start,p_end) eligibility,
 CASE WHEN a.type='cartao' THEN 'card' ELSE 'cash' END AS source_kind,
 EXISTS(SELECT 1 FROM financial_movements m JOIN financial_accounts ma ON ma.id=m.account_id AND ma.context_id=m.context_id WHERE m.context_id=e.context_id AND m.entry_id=e.id AND ma.type='caixa' AND ma.name ILIKE '%legado%') AS legacy_cash
 FROM financial_entries e JOIN contacts c ON c.id=e.contact_id AND c.is_active
 JOIN financial_categories fc ON fc.id=e.category_id AND fc.context_id=e.context_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários'
 LEFT JOIN financial_accounts a ON a.id=e.account_id AND a.context_id=e.context_id
 WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.type='pagar' AND e.lifecycle_status='active'
 AND EXISTS(SELECT 1 FROM financial_salary_terms t WHERE t.contact_id=e.contact_id)
 AND (e.competence_date BETWEEN p_start AND p_end OR e.import_transaction_date BETWEEN p_start AND p_end OR e.due_date BETWEEN p_start AND p_end OR e.payment_date BETWEEN p_start AND p_end
 OR EXISTS(SELECT 1 FROM financial_movements m WHERE m.context_id=e.context_id AND m.entry_id=e.id AND m.movement_date BETWEEN p_start AND p_end))
 ) z;
 RETURN result;
END; $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='merge_contacts' AND md5(pg_get_functiondef(p.oid))='e7781cd933ef2d3462296a15b40b1152') THEN RAISE EXCEPTION 'Legacy definition drift: public.merge_contacts'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.merge_contacts(_primary_id uuid, _duplicate_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_p record;
  v_d record;
  v_moved jsonb := '{}'::jsonb;
  v_count int;
BEGIN
  IF _primary_id = _duplicate_id THEN
    RAISE EXCEPTION 'IDs iguais';
  END IF;

  SELECT * INTO v_p FROM public.contacts WHERE id = _primary_id;
  SELECT * INTO v_d FROM public.contacts WHERE id = _duplicate_id;
  IF v_p.id IS NULL OR v_d.id IS NULL THEN
    RAISE EXCEPTION 'Contato não encontrado';
  END IF;

  -- Reaponta FKs (todas tabelas que referenciam contact_id)
  UPDATE public.orders SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('orders', v_count);

  UPDATE public.financial_entries SET contact_id = _primary_id WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('financial_entries', v_count);

  UPDATE public.contact_history SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('contact_history', v_count);

  UPDATE public.contact_activities SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('contact_activities', v_count);

  UPDATE public.service_conversations SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('service_conversations', v_count);

  UPDATE public.delivery_stops SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('delivery_stops', v_count);

  UPDATE public.invoices SET contact_id = _primary_id WHERE contact_id = _duplicate_id;
  GET DIAGNOSTICS v_count = ROW_COUNT; v_moved := v_moved || jsonb_build_object('invoices', v_count);

  -- Tags: ignora duplicatas (par único contact_id+tag_id)
  INSERT INTO public.contact_tag_assignments (contact_id, tag_id)
  SELECT _primary_id, tag_id FROM public.contact_tag_assignments
   WHERE contact_id = _duplicate_id
     AND tag_id NOT IN (SELECT tag_id FROM public.contact_tag_assignments WHERE contact_id = _primary_id);
  DELETE FROM public.contact_tag_assignments WHERE contact_id = _duplicate_id;

  -- Mescla campos quantitativos e datas
  UPDATE public.contacts SET
    lifetime_value     = COALESCE(v_p.lifetime_value,0) + COALESCE(v_d.lifetime_value,0),
    paid_orders_count  = COALESCE(v_p.paid_orders_count,0) + COALESCE(v_d.paid_orders_count,0),
    last_purchase_date = GREATEST(v_p.last_purchase_date, v_d.last_purchase_date),
    last_payment_date  = GREATEST(v_p.last_payment_date, v_d.last_payment_date),
    ultimo_contato     = GREATEST(v_p.ultimo_contato, v_d.ultimo_contato),
    -- preenche campos vazios do principal com dados do duplicado
    email     = COALESCE(NULLIF(v_p.email,''), v_d.email),
    phone     = COALESCE(NULLIF(v_p.phone,''), v_d.phone),
    whatsapp  = COALESCE(NULLIF(v_p.whatsapp,''), v_d.whatsapp),
    mobile    = COALESCE(NULLIF(v_p.mobile,''), v_d.mobile),
    document  = COALESCE(NULLIF(v_p.document,''), v_d.document),
    address   = COALESCE(NULLIF(v_p.address,''), v_d.address),
    city      = COALESCE(NULLIF(v_p.city,''), v_d.city),
    state     = COALESCE(NULLIF(v_p.state,''), v_d.state),
    zip_code  = COALESCE(NULLIF(v_p.zip_code,''), v_d.zip_code),
    photo_url = COALESCE(NULLIF(v_p.photo_url,''), v_d.photo_url),
    notes     = trim(both E'\n' from concat_ws(E'\n---\n', NULLIF(v_p.notes,''), NULLIF(v_d.notes,''))),
    updated_at = now()
  WHERE id = _primary_id;

  -- Log da mesclagem
  INSERT INTO public.contact_history (contact_id, event_type, interaction_type, description)
  VALUES (_primary_id, 'merge', 'observacao',
          'Contato mesclado: "' || v_d.name || '" (id ' || _duplicate_id::text || ') foi unido a este. Movidos: ' || v_moved::text);

  -- Remove duplicado
  DELETE FROM public.contacts WHERE id = _duplicate_id;

  RETURN jsonb_build_object('ok', true, 'primary_id', _primary_id, 'moved', v_moved);
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='refresh_production_closing_financial_status' AND md5(pg_get_functiondef(p.oid))='6a5edd6528af167e7432d989e633b6b0') THEN RAISE EXCEPTION 'Legacy definition drift: public.refresh_production_closing_financial_status'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.refresh_production_closing_financial_status(p_closing_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE n integer; a integer; c integer; total numeric; paid numeric; st text; integrated boolean; alloc numeric; bad boolean;
BEGIN
 SELECT EXISTS(SELECT 1 FROM production_salary_assessments WHERE closing_id=p_closing_id) INTO integrated;
 SELECT coalesce(sum(x.amount),0),coalesce(bool_or(src.lifecycle_status<>'active' OR dst.lifecycle_status<>'active'),false)
 INTO alloc,bad FROM production_salary_card_allocations x JOIN production_closing_financial_entries l ON l.financial_entry_id=x.target_entry_id
 JOIN financial_entries src ON src.id=x.source_entry_id AND src.context_id='10000000-0000-4000-8000-000000000001'::uuid JOIN financial_entries dst ON dst.id=x.target_entry_id AND dst.context_id='10000000-0000-4000-8000-000000000001'::uuid
 WHERE l.closing_id=p_closing_id AND x.reversed_at IS NULL;
 SELECT count(*),count(*) FILTER(WHERE e.lifecycle_status='active'),count(*) FILTER(WHERE e.lifecycle_status='cancelled'),
 coalesce(sum(e.value) FILTER(WHERE e.lifecycle_status='active'),0),
 coalesce(sum(CASE WHEN l.salary_attribution_kind='card' THEN l.salary_attributed_value ELSE e.value_paid END) FILTER(WHERE e.lifecycle_status='active'),0)
 INTO n,a,c,total,paid FROM production_closing_financial_entries l JOIN financial_entries e ON e.id=l.financial_entry_id AND e.context_id='10000000-0000-4000-8000-000000000001'::uuid WHERE l.closing_id=p_closing_id;
 total:=total+alloc;paid:=paid+alloc;
 IF n=0 THEN IF NOT integrated THEN RETURN NULL; END IF; st:='fechado_sem_valor';
 ELSIF bad OR (integrated AND (c>0 OR EXISTS(
 SELECT 1 FROM production_closing_financial_entries l JOIN financial_entries e ON e.id=l.financial_entry_id AND e.context_id='10000000-0000-4000-8000-000000000001'::uuid WHERE l.closing_id=p_closing_id AND
 (e.value+coalesce((SELECT sum(x.amount) FROM production_salary_card_allocations x WHERE x.target_entry_id=e.id AND x.reversed_at IS NULL),0) IS DISTINCT FROM l.salary_attributed_value OR (l.salary_attribution_kind='cash' AND e.value_paid IS DISTINCT FROM e.value))
 ))) OR (a=0 AND c>0) THEN st:='revisao_financeira';
 ELSIF paid>=total AND (total>0 OR alloc>0) THEN st:='pago'; ELSIF paid<=0 THEN st:='a_pagar'; ELSE st:='parcialmente_pago'; END IF;
 UPDATE production_closings SET status=st,closed_at=CASE WHEN st IN ('pago','fechado_sem_valor') THEN coalesce(closed_at,now()) ELSE NULL END WHERE id=p_closing_id;
 RETURN st;
END; $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='register_historical_purchase_settlement' AND md5(pg_get_functiondef(p.oid))='2da70d984893131031fb881c72bced3f') THEN RAISE EXCEPTION 'Legacy definition drift: public.register_historical_purchase_settlement'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.register_historical_purchase_settlement(p_entry_id uuid, p_source_entry_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE actor uuid:=auth.uid(); t public.financial_entries%ROWTYPE; s public.financial_entries%ROWTYPE; old fin_settlement_private.historical_purchase_settlements%ROWTYPE; result_id uuid; actual numeric;
BEGIN
 IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required' USING ERRCODE='42501'; END IF;
 IF p_entry_id IS NULL OR p_entry_id=p_source_entry_id OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Informe a obrigação e a evidência da quitação.'; END IF;
 PERFORM 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id IN(p_entry_id,p_source_entry_id) ORDER BY id FOR UPDATE;
 SELECT * INTO t FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_entry_id;
 SELECT * INTO old FROM fin_settlement_private.historical_purchase_settlements WHERE entry_id=p_entry_id AND reversed_at IS NULL;
 IF FOUND THEN
  IF old.source_entry_id IS DISTINCT FROM p_source_entry_id OR old.reason IS DISTINCT FROM btrim(p_reason) OR t.value_historical_settlement IS DISTINCT FROM old.principal THEN RAISE EXCEPTION 'Regularização já existente; confira antes de repetir.'; END IF;
  RETURN jsonb_build_object('id',old.id,'entry_id',t.id,'historical',old.principal,'remaining',0,'already_applied',true);
 END IF;
 IF t.id IS NULL OR t.type<>'pagar' OR t.lifecycle_status<>'active' OR t.purchase_order_id IS NULL OR t.account_id IS NOT NULL OR t.order_id IS NOT NULL
 OR t.value<=0 OR t.value<>round(t.value,2) OR t.value_paid<>0 OR t.value_supplier_credit<>0 OR t.value_historical_settlement<>0 OR t.is_conciliated OR t.payment_date IS NOT NULL
 OR t.due_date IS NULL OR t.due_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=t.id)
 THEN RAISE EXCEPTION 'Somente parcelas de compras vencidas ou com vencimento hoje, sem conta vinculada, baixa ou crédito, podem ser regularizadas.'; END IF;
 IF p_source_entry_id IS NOT NULL THEN
  SELECT * INTO s FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_source_entry_id;
  SELECT coalesce(sum(value),0) INTO actual FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=p_source_entry_id;
  IF s.id IS NULL OR s.type<>'pagar' OR s.lifecycle_status<>'active' OR s.purchase_order_id IS NOT NULL OR s.order_id IS NOT NULL OR s.external_freight_purchase_order_id IS NOT NULL
   OR t.contact_id IS NULL OR s.contact_id IS DISTINCT FROM t.contact_id OR s.value_paid<>s.value OR s.value_supplier_credit<>0 OR s.value_historical_settlement<>0 OR actual<>s.value_paid
   OR s.value_paid<t.value OR s.value_paid-t.value>0.02 OR s.value_paid<>round(s.value_paid,2)
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=s.id AND (movement_date IS NULL OR movement_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date))
   OR EXISTS(SELECT 1 FROM public.financial_order_links WHERE financial_entry_id=s.id)
   OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries WHERE financial_entry_id=s.id)
   OR EXISTS(SELECT 1 FROM public.production_salary_card_allocations WHERE (source_entry_id=s.id OR target_entry_id=s.id) AND reversed_at IS NULL)
   OR EXISTS(SELECT 1 FROM public.financial_categories WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=s.category_id AND lower(btrim(name))='salários')
   OR EXISTS(SELECT 1 FROM fin_settlement_private.historical_purchase_settlements WHERE source_entry_id=s.id AND reversed_at IS NULL)
  THEN RAISE EXCEPTION 'Pagamento existente incompatível ou já utilizado. Confirme fornecedor, valor e vínculo.'; END IF;
 END IF;
 INSERT INTO fin_settlement_private.historical_purchase_settlements(entry_id,source_entry_id,principal,source_paid,reason,recorded_by)
 VALUES(t.id,p_source_entry_id,t.value,CASE WHEN p_source_entry_id IS NOT NULL THEN s.value_paid ELSE NULL END,btrim(p_reason),actor) RETURNING id INTO result_id;
 UPDATE public.financial_entries SET value_historical_settlement=t.value,notes=concat_ws(E'\n',nullif(notes,''),format('FIN — Quitação histórica %s: %s. %s. Sem nova movimentação nem conciliação bancária.',result_id,btrim(p_reason),CASE WHEN p_source_entry_id IS NULL THEN 'Declaração do proprietário; pagamento individual não identificado' ELSE format('Pagamento existente %s; valor %s; diferença documental %s',s.id,s.value_paid,s.value_paid-t.value) END)),updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=t.id;
 RETURN jsonb_build_object('id',result_id,'entry_id',t.id,'historical',t.value,'remaining',0,'already_applied',false);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='register_supplier_credit' AND md5(pg_get_functiondef(p.oid))='0fd5342fd3c7d3a8af306c20fffa2e75') THEN RAISE EXCEPTION 'Legacy definition drift: public.register_supplier_credit'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.register_supplier_credit(p_entry_id uuid, p_source_event_id uuid, p_value numeric, p_effective_date date, p_evidence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE actor uuid:=auth.uid(); e public.financial_entries%ROWTYPE; ev public.p2_four_sealed_events%ROWTYPE;
 c fin_settlement_private.supplier_credits%ROWTYPE; actual_cash numeric;
BEGIN
 IF actor IS NULL OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required'; END IF;
 IF p_entry_id IS NULL OR p_source_event_id IS NULL OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity')
 OR p_value<=0 OR p_value<>round(p_value,2) OR p_value>=1000000000000000000
 OR p_effective_date IS NULL OR p_effective_date>current_date OR nullif(btrim(p_evidence),'') IS NULL THEN
  RAISE EXCEPTION 'Informe crédito, data e evidência válidos.';
 END IF;
 SELECT * INTO STRICT ev FROM public.p2_four_sealed_events WHERE id=p_source_event_id FOR UPDATE;
 SELECT * INTO STRICT e FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_entry_id FOR UPDATE;
 SELECT * INTO c FROM fin_settlement_private.supplier_credits WHERE source_event_id=p_source_event_id;
 IF FOUND THEN
  IF ROW(c.entry_id,c.principal,c.effective_date,c.evidence) IS DISTINCT FROM ROW(p_entry_id,p_value,p_effective_date,btrim(p_evidence)) THEN
   RAISE EXCEPTION 'Crédito da devolução já utilizado.';
  END IF;
  IF e.value_supplier_credit IS DISTINCT FROM c.principal THEN RAISE EXCEPTION 'Projeção de crédito divergente.'; END IF;
  RETURN jsonb_build_object('entry_id',e.id,'source_event_id',c.source_event_id,'cash_paid',e.value_paid,'credit',c.principal,'remaining',0,'already_applied',true);
 END IF;
 IF e.type IS DISTINCT FROM 'pagar' OR e.lifecycle_status IS DISTINCT FROM 'active' OR e.purchase_order_id IS NULL
 OR e.value_supplier_credit<>0 OR ev.operation IS DISTINCT FROM 'dispatch' OR ev.reference_type IS DISTINCT FROM 'supplier_return'
 OR ev.reference_id IS DISTINCT FROM e.purchase_order_id OR ev.units IS NULL OR ev.units<=0
 OR ev.previous_balance-ev.new_balance IS DISTINCT FROM ev.units
 OR nullif(btrim(ev.physical_evidence_reference),'') IS NULL THEN RAISE EXCEPTION 'Devolução incompatível com a obrigação.'; END IF;
 SELECT coalesce(sum(value),0) INTO actual_cash FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=e.id;
 IF e.value_paid IS DISTINCT FROM actual_cash OR actual_cash<0 OR e.value IS NULL OR e.value<>round(e.value,2)
 OR actual_cash<>round(actual_cash,2) OR p_value IS DISTINCT FROM e.value-actual_cash THEN
  RAISE EXCEPTION 'O crédito confirmado deve liquidar exatamente o saldo restante, sem arredondamento.';
 END IF;
 INSERT INTO fin_settlement_private.supplier_credits(source_event_id,entry_id,principal,effective_date,evidence,recorded_by)
 VALUES(p_source_event_id,p_entry_id,p_value,p_effective_date,btrim(p_evidence),actor);
 UPDATE public.financial_entries SET value_supplier_credit=p_value,updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=e.id;
 RETURN jsonb_build_object('entry_id',e.id,'source_event_id',p_source_event_id,'cash_paid',actual_cash,'credit',p_value,'remaining',0,'already_applied',false);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='regularize_purchase_invoice_values' AND md5(pg_get_functiondef(p.oid))='281f6e558bb00f41ddfabef344465855') THEN RAISE EXCEPTION 'Legacy definition drift: public.regularize_purchase_invoice_values'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.regularize_purchase_invoice_values(p_purchase_order_id uuid, p_item_prices jsonb, p_installments jsonb, p_invoice_date date, p_invoice_number text, p_invoice_series text, p_access_key text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_purchase public.purchase_orders%ROWTYPE;
  v_item jsonb;
  v_installment jsonb;
  v_existing_financial_count integer;
  v_installment_count integer;
  v_total numeric(20,2);
  v_installments_total numeric(20,2);
  v_note text;
BEGIN
  IF auth.role() <> 'service_role'
     AND COALESCE(public.current_app_user_role(), '') NOT IN ('Administrador','LIDER PRODUÇÃO') THEN
    RAISE EXCEPTION 'purchase_regularization_manager_required';
  END IF;

  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'Informe o motivo da regularização.';
  END IF;

  IF p_invoice_date IS NULL THEN
    RAISE EXCEPTION 'Informe a data da NF-e.';
  END IF;

  IF p_item_prices IS NULL
     OR jsonb_typeof(p_item_prices) <> 'array'
     OR jsonb_array_length(p_item_prices) = 0 THEN
    RAISE EXCEPTION 'Informe os preços confirmados pela NF-e.';
  END IF;

  IF p_installments IS NULL
     OR jsonb_typeof(p_installments) <> 'array'
     OR jsonb_array_length(p_installments) = 0 THEN
    RAISE EXCEPTION 'Informe as parcelas confirmadas pela NF-e.';
  END IF;

  SELECT * INTO v_purchase
  FROM public.purchase_orders
  WHERE id = p_purchase_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido de compra não encontrado.';
  END IF;

  IF v_purchase.status IN ('rascunho','cancelado') THEN
    RAISE EXCEPTION 'A regularização exige compra confirmada e não cancelada.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.purchase_receipts
    WHERE purchase_order_id = p_purchase_order_id
      AND status = 'confirmed'
  ) THEN
    RAISE EXCEPTION 'Compra com recebimento físico confirmado não pode ter valores comerciais regularizados automaticamente.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.financial_entries fe
    WHERE fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.purchase_order_id = p_purchase_order_id
      AND (
        COALESCE(fe.value_paid,0) > 0
        OR fe.payment_date IS NOT NULL
        OR COALESCE(fe.is_conciliated,false) = true
        OR EXISTS (
          SELECT 1
          FROM public.financial_movements fm
          WHERE fm.context_id=fe.context_id AND fm.entry_id = fe.id
        )
      )
  ) THEN
    RAISE EXCEPTION 'Compra com pagamento ou conciliação registrada exige regularização financeira manual.';
  END IF;

  v_installment_count := jsonb_array_length(p_installments);

  SELECT count(*)
  INTO v_existing_financial_count
  FROM public.financial_entries
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id
    AND type = 'pagar'
    AND lifecycle_status = 'active';

  IF v_existing_financial_count <> v_installment_count THEN
    RAISE EXCEPTION 'A quantidade de parcelas da NF-e (%) difere das obrigações ativas atuais (%). Revisão manual necessária.',
      v_installment_count, v_existing_financial_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_item_prices) x
    LEFT JOIN public.purchase_order_items poi
      ON poi.id = (x->>'purchase_order_item_id')::uuid
     AND poi.purchase_order_id = p_purchase_order_id
    WHERE poi.id IS NULL
       OR (x->>'unit_price') IS NULL
       OR (x->>'unit_price') !~ '^[0-9]+([.][0-9]{1,10})?$'
       OR (x->>'unit_price')::numeric <= 0
  ) THEN
    RAISE EXCEPTION 'Itens/preços inválidos para esta compra.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_installments) x
    LEFT JOIN public.financial_entries fe
      ON fe.context_id='10000000-0000-4000-8000-000000000001'::uuid AND fe.purchase_order_id = p_purchase_order_id
     AND fe.purchase_installment_number = (x->>'installment_number')::integer
     AND fe.type = 'pagar'
     AND fe.lifecycle_status = 'active'
    WHERE fe.id IS NULL
       OR (x->>'installment_number') IS NULL
       OR (x->>'value') IS NULL
       OR (x->>'due_date') IS NULL
       OR (x->>'installment_number') !~ '^[0-9]+$'
       OR (x->>'value') !~ '^[0-9]+([.][0-9]{1,2})?$'
       OR (x->>'due_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       OR (x->>'value')::numeric <= 0
  ) THEN
    RAISE EXCEPTION 'Parcelas inválidas ou incompatíveis com as obrigações atuais.';
  END IF;

  PERFORM set_config('app.purchase_regularization_authorized', '1', true);
  PERFORM set_config('app.purchase_billing_authorized', '1', true);

  FOR v_item IN
    SELECT * FROM jsonb_array_elements(p_item_prices)
  LOOP
    UPDATE public.purchase_order_items
    SET unit_price = (v_item->>'unit_price')::numeric
    WHERE id = (v_item->>'purchase_order_item_id')::uuid
      AND purchase_order_id = p_purchase_order_id;
  END LOOP;

  SELECT round(
    COALESCE(sum(ordered_purchase_qty * unit_price),0)
      + COALESCE(v_purchase.freight_amount,0),
    2
  )
  INTO v_total
  FROM public.purchase_order_items
  WHERE purchase_order_id = p_purchase_order_id;

  SELECT round(sum((x->>'value')::numeric),2)
  INTO v_installments_total
  FROM jsonb_array_elements(p_installments) x;

  IF v_installments_total <> v_total THEN
    RAISE EXCEPTION 'A soma das parcelas da NF-e (%) deve ser igual ao total comercial corrigido (%).',
      v_installments_total, v_total;
  END IF;

  v_note := format(
    'Regularização pela NF-e %s%s em %s. Motivo: %s. Chave: %s.',
    COALESCE(NULLIF(btrim(p_invoice_number),''),'sem número'),
    CASE
      WHEN NULLIF(btrim(p_invoice_series),'') IS NULL THEN ''
      ELSE ' Série ' || btrim(p_invoice_series)
    END,
    to_char(p_invoice_date,'DD/MM/YYYY'),
    btrim(p_reason),
    COALESCE(NULLIF(btrim(p_access_key),''),'não informada')
  );

  FOR v_installment IN
    SELECT * FROM jsonb_array_elements(p_installments)
  LOOP
    UPDATE public.financial_entries
    SET value = round((v_installment->>'value')::numeric,2),
        due_date = (v_installment->>'due_date')::date,
        issue_date = p_invoice_date,
        notes = concat_ws(E'\n', nullif(notes,''), v_note),
        updated_at = now()
    WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND purchase_order_id = p_purchase_order_id
      AND type = 'pagar'
      AND lifecycle_status = 'active'
      AND purchase_installment_number = (v_installment->>'installment_number')::integer;
  END LOOP;

  UPDATE public.purchase_orders
  SET billed_at = (p_invoice_date::timestamp AT TIME ZONE 'America/Sao_Paulo'),
      notes = concat_ws(E'\n', nullif(notes,''), '[REGULARIZAÇÃO NF-e] ' || v_note),
      updated_at = now()
  WHERE id = p_purchase_order_id;

  RETURN jsonb_build_object(
    'success', true,
    'purchase_order_id', p_purchase_order_id,
    'commercial_total', v_total,
    'installments_total', v_installments_total,
    'invoice_date', p_invoice_date,
    'invoice_number', p_invoice_number,
    'invoice_series', p_invoice_series
  );
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='reverse_historical_purchase_settlement' AND md5(pg_get_functiondef(p.oid))='543f6b16b3cf18696c2e4e2656396c7c') THEN RAISE EXCEPTION 'Legacy definition drift: public.reverse_historical_purchase_settlement'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.reverse_historical_purchase_settlement(p_entry_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE actor uuid:=auth.uid(); h fin_settlement_private.historical_purchase_settlements%ROWTYPE; t public.financial_entries%ROWTYPE;
BEGIN
 IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'financial_admin_required' USING ERRCODE='42501'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Informe o motivo da reversão.'; END IF;
 SELECT * INTO h FROM fin_settlement_private.historical_purchase_settlements WHERE entry_id=p_entry_id AND reversed_at IS NULL;
 IF h.id IS NULL THEN RAISE EXCEPTION 'Nenhuma regularização histórica ativa.'; END IF;
 PERFORM 1 FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id IN(h.entry_id,h.source_entry_id) ORDER BY id FOR UPDATE;
 SELECT * INTO h FROM fin_settlement_private.historical_purchase_settlements WHERE id=h.id AND reversed_at IS NULL FOR UPDATE;
 IF h.id IS NULL THEN RAISE EXCEPTION 'Regularização alterada; atualize a consulta.'; END IF;
 SELECT * INTO t FROM public.financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=h.entry_id;
 IF t.value_historical_settlement IS DISTINCT FROM h.principal OR t.value_paid<>0 OR t.value_supplier_credit<>0 OR EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND entry_id=t.id) THEN RAISE EXCEPTION 'Regularização divergente.'; END IF;
 UPDATE fin_settlement_private.historical_purchase_settlements SET reversed_at=now(),reversed_by=actor,reversal_reason=btrim(p_reason) WHERE id=h.id;
 UPDATE public.financial_entries SET value_historical_settlement=0,notes=concat_ws(E'\n',nullif(notes,''),format('FIN — Regularização histórica %s revertida: %s. Sem movimentação de caixa.',h.id,btrim(p_reason))),updated_at=now() WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=t.id;
 RETURN jsonb_build_object('id',h.id,'entry_id',t.id,'historical',0,'remaining',t.value);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='reverse_salary_card_allocation' AND md5(pg_get_functiondef(p.oid))='5a5defd4da52f171abc830b0311a7a11') THEN RAISE EXCEPTION 'Legacy definition drift: public.reverse_salary_card_allocation'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.reverse_salary_card_allocation(p_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE x production_salary_card_allocations%ROWTYPE; t financial_entries%ROWTYPE; l production_closing_financial_entries%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR current_app_user_role() IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'salary_admin_required' USING ERRCODE='42501'; END IF;
 IF nullif(btrim(p_reason),'') IS NULL THEN RAISE EXCEPTION 'salary_reversal_reason_required'; END IF;
 SELECT * INTO x FROM production_salary_card_allocations WHERE id=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_allocation_missing'; END IF;
 SELECT * INTO l FROM production_closing_financial_entries WHERE financial_entry_id=x.target_entry_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'salary_target_invalid'; END IF;
 PERFORM 1 FROM production_closings WHERE id=l.closing_id FOR UPDATE;
 PERFORM 1 FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id IN(x.target_entry_id,x.source_entry_id) ORDER BY id FOR UPDATE;
 SELECT * INTO x FROM production_salary_card_allocations WHERE id=p_id FOR UPDATE;
 IF x.reversed_at IS NOT NULL THEN RETURN jsonb_build_object('id',x.id,'already_reversed',true); END IF;
 SELECT * INTO t FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=x.target_entry_id;
 IF t.lifecycle_status<>'active' OR coalesce(t.value_supplier_credit,0)<>0 OR t.value+coalesce((SELECT sum(amount) FROM production_salary_card_allocations WHERE target_entry_id=t.id AND reversed_at IS NULL),0) IS DISTINCT FROM x.target_gross THEN RAISE EXCEPTION 'salary_target_principal_mismatch'; END IF;
 UPDATE production_salary_card_allocations SET reversed_at=now(),reversed_by=auth.uid(),reversal_reason=btrim(p_reason) WHERE id=x.id;
 UPDATE financial_entries SET value=value+x.amount,payment_date=NULL WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=t.id;
 RETURN jsonb_build_object('id',x.id,'remaining',t.value+x.amount-t.value_paid,'status',refresh_production_closing_financial_status(l.closing_id));
END; $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='salary_allocation_source_evidence' AND md5(pg_get_functiondef(p.oid))='fdb02ee0b67e04ba85fd74b79def2165') THEN RAISE EXCEPTION 'Legacy definition drift: public.salary_allocation_source_evidence'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.salary_allocation_source_evidence(p_id uuid)
 RETURNS TABLE(source_kind text, actual_date date, budget numeric, legacy_cash boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT CASE WHEN a.type='cartao' THEN 'card' WHEN m.bank_count=m.n THEN 'bank' WHEN m.cash_count=m.n THEN 'cash' ELSE 'mixed' END,
 CASE WHEN a.type='cartao' THEN coalesce(e.import_transaction_date,e.competence_date) ELSE m.first_day END,
 e.value,coalesce(m.legacy,false)
 FROM financial_entries e LEFT JOIN financial_accounts a ON a.id=e.account_id AND a.context_id=e.context_id
 CROSS JOIN LATERAL (
 SELECT count(*) n,count(*) FILTER(WHERE ma.type='banco') bank_count,count(*) FILTER(WHERE ma.type='caixa') cash_count,
 sum(fm.value) total,min(fm.movement_date) AS first_day,max(fm.movement_date) last_day,
 count(*) FILTER(WHERE fm.value>0 AND fm.movement_date IS NOT NULL) positives,
 bool_or(ma.type='caixa' AND ma.name ILIKE '%legado%') legacy
 FROM financial_movements fm LEFT JOIN financial_accounts ma ON ma.id=fm.account_id AND ma.context_id=fm.context_id WHERE fm.context_id=e.context_id AND fm.entry_id=e.id
 ) m
 WHERE e.context_id='10000000-0000-4000-8000-000000000001'::uuid AND e.id=p_id AND e.type='pagar' AND e.lifecycle_status='active' AND e.value>0 AND e.value=round(e.value,2)
 AND coalesce(e.value_supplier_credit,0)=0
 AND ((a.type='cartao' AND coalesce(e.import_transaction_date,e.competence_date)<=(now() AT TIME ZONE 'America/Sao_Paulo')::date)
 OR (a.type IS DISTINCT FROM 'cartao' AND e.value_paid=e.value AND m.n>0 AND m.total=e.value AND m.positives=m.n
 AND m.bank_count+m.cash_count=m.n AND m.first_day=m.last_day AND m.first_day<=(now() AT TIME ZONE 'America/Sao_Paulo')::date));
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='salary_closing_prior_eligibility' AND md5(pg_get_functiondef(p.oid))='53b2459c5c1d9fe5c23a28c5451b0dc6') THEN RAISE EXCEPTION 'Legacy definition drift: public.salary_closing_prior_eligibility'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.salary_closing_prior_eligibility(p_entry uuid, p_start date, p_end date)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE e financial_entries%ROWTYPE;
BEGIN
 SELECT * INTO e FROM financial_entries WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id=p_entry;
 IF NOT FOUND OR e.type<>'pagar' OR e.lifecycle_status<>'active' OR e.value<=0 OR e.value<>round(e.value,2) OR coalesce(e.value_supplier_credit,0)<>0 OR NOT EXISTS(SELECT 1 FROM financial_categories fc WHERE fc.context_id=e.context_id AND fc.id=e.category_id AND fc.type='pagar' AND lower(btrim(fc.name))='salários') THEN RETURN 'salary_prior_entry_invalid'; END IF;
 IF EXISTS(SELECT 1 FROM production_closing_financial_entries l WHERE l.financial_entry_id=e.id) THEN RETURN 'salary_prior_already_linked'; END IF;
 IF EXISTS(SELECT 1 FROM production_salary_card_allocations x WHERE x.source_entry_id=e.id AND x.reversed_at IS NULL) THEN RETURN 'salary_prior_already_allocated'; END IF;
 IF EXISTS(SELECT 1 FROM financial_accounts a WHERE a.context_id=e.context_id AND a.id=e.account_id AND a.type='cartao') THEN
  IF coalesce(e.import_transaction_date,e.competence_date) IS NULL OR coalesce(e.import_transaction_date,e.competence_date) NOT BETWEEN p_start AND p_end THEN RETURN 'salary_card_use_date_invalid'; END IF;
 ELSE
  IF e.value_paid IS DISTINCT FROM e.value OR NOT EXISTS(SELECT 1 FROM financial_movements fm WHERE fm.context_id=e.context_id AND fm.entry_id=e.id) OR (SELECT coalesce(sum(fm.value),0) FROM financial_movements fm WHERE fm.context_id=e.context_id AND fm.entry_id=e.id)<>e.value OR EXISTS(SELECT 1 FROM financial_movements fm LEFT JOIN financial_accounts a ON a.id=fm.account_id AND a.context_id=fm.context_id WHERE fm.context_id=e.context_id AND fm.entry_id=e.id AND (coalesce(a.type,'') NOT IN ('banco','caixa') OR fm.movement_date IS NULL OR fm.movement_date NOT BETWEEN p_start AND p_end OR fm.value<=0)) THEN RETURN 'salary_cash_payment_unproven'; END IF;
 END IF;
 RETURN 'eligible';
END; $function$;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_UNIVERSAL_REMAINING_SCOPE_NAO_APLICAR.sql
-- Candidate, not production. Live signatures and source hash guards.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_cancelled_financial_payment' AND md5(pg_get_functiondef(p.oid))='ebc09622f95d9f2ce6714716a68a8cce') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_cancelled_financial_payment'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_cancelled_financial_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_lifecycle text;
begin
  select lifecycle_status into v_lifecycle from public.financial_entries where context_id = new.context_id and id = new.entry_id;
  if v_lifecycle = 'cancelled' then
    raise exception 'Obrigação cancelada não aceita baixa financeira.';
  end if;
  return new;
end;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_commercial_cash_account_v1' AND md5(pg_get_functiondef(p.oid))='0e3c3635e3da6f76fe899d795749975a') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_commercial_cash_account_v1'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_commercial_cash_account_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE target_account uuid;
DECLARE protected_context boolean;
BEGIN
  IF TG_TABLE_NAME = 'financial_entries' THEN
    target_account := NEW.account_id;
    protected_context := NEW.order_id IS NOT NULL AND
      (NEW.type = 'receber' OR (NEW.type = 'pagar' AND COALESCE(NEW.notes,'') LIKE '%FIN-F17:order-logistics%'));
    IF TG_OP = 'UPDATE' THEN
      IF NEW.account_id IS NOT DISTINCT FROM OLD.account_id
        AND NEW.order_id IS NOT DISTINCT FROM OLD.order_id
        AND NEW.type IS NOT DISTINCT FROM OLD.type
        AND NEW.notes IS NOT DISTINCT FROM OLD.notes THEN RETURN NEW; END IF;
    END IF;
  ELSE
    target_account := NEW.account_id;
    SELECT EXISTS (SELECT 1 FROM public.financial_entries e WHERE e.context_id=NEW.context_id AND e.id = NEW.entry_id
      AND e.order_id IS NOT NULL AND (e.type = 'receber' OR
      (e.type = 'pagar' AND COALESCE(e.notes,'') LIKE '%FIN-F17:order-logistics%'))) INTO protected_context;
  END IF;
  IF protected_context AND target_account IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.financial_accounts a WHERE a.context_id=NEW.context_id AND a.id = target_account AND a.is_active AND a.type IN ('banco','caixa')
  ) THEN
    RAISE EXCEPTION 'Conta comercial incompatível: selecione banco ou caixa ativo.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_purchase_financial_entry' AND md5(pg_get_functiondef(p.oid))='d60025e3fdd18898b43461a3dd7716b3') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_purchase_financial_entry'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_purchase_financial_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cancel_authorized boolean;
  v_regularization_authorized boolean;
BEGIN
  IF OLD.purchase_order_id IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Obrigação financeira vinculada a compra não pode ser excluída; o histórico deve ser preservado.';
  END IF;

  v_regularization_authorized :=
    COALESCE(current_setting('app.purchase_regularization_authorized', true), '') = '1';

  -- Vínculos estruturais permanecem imutáveis mesmo durante regularização.
  IF NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
     OR NEW.purchase_installment_number IS DISTINCT FROM OLD.purchase_installment_number
     OR NEW.type IS DISTINCT FROM OLD.type THEN
    RAISE EXCEPTION 'Vínculo estrutural da obrigação da compra não pode ser alterado.';
  END IF;

  -- Ordinary Finance edit: a due-date correction does not change the purchase.
  -- Preserve the existing canonical invoice regularization path.
  IF NOT v_regularization_authorized THEN
    IF NEW.value IS DISTINCT FROM OLD.value THEN
      RAISE EXCEPTION 'Valor da obrigação da compra exige regularização explícita.';
    END IF;
    IF NEW.due_date IS DISTINCT FROM OLD.due_date THEN
      IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated'
        OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
        RAISE EXCEPTION 'A correção do vencimento exige administrador autenticado.';
      END IF;
      IF OLD.type <> 'pagar' OR OLD.lifecycle_status <> 'active'
        OR NEW.lifecycle_status <> 'active' OR NEW.due_date IS NULL
        OR OLD.value_paid <> 0 OR NEW.value_paid <> 0
        OR COALESCE(OLD.value_supplier_credit,0) <> 0 OR COALESCE(NEW.value_supplier_credit,0) <> 0
        OR OLD.payment_date IS NOT NULL OR NEW.payment_date IS NOT NULL
        OR OLD.is_conciliated OR NEW.is_conciliated
        OR EXISTS (SELECT 1 FROM public.financial_movements WHERE context_id=OLD.context_id AND entry_id=OLD.id) THEN
        RAISE EXCEPTION 'Somente parcelas ativas, sem baixa, crédito ou conciliação podem ter o vencimento editado.';
      END IF;
      NEW.original_due_date := COALESCE(OLD.original_due_date, OLD.due_date);
      NEW.notes := concat_ws(E'\n', NULLIF(OLD.notes,''),
        CASE WHEN NEW.notes IS DISTINCT FROM OLD.notes THEN NULLIF(NEW.notes,'') END,
        format('FIN: correção de vencimento %s → %s | administrador %s | %s',
          OLD.due_date, NEW.due_date, auth.uid(), clock_timestamp()));
    END IF;
  END IF;

  IF OLD.lifecycle_status = 'active' AND NEW.lifecycle_status = 'cancelled' THEN
    v_cancel_authorized := COALESCE(current_setting('app.purchase_cancel_authorized', true), '') = '1';
    IF NOT v_cancel_authorized THEN
      RAISE EXCEPTION 'Obrigação vinculada a compra só pode ser cancelada pela rotina canônica da compra.';
    END IF;
    IF COALESCE(OLD.value_paid,0) > 0 OR EXISTS (
      SELECT 1
      FROM public.financial_movements
      WHERE context_id=OLD.context_id AND entry_id = OLD.id
    ) THEN
      RAISE EXCEPTION 'Obrigação com pagamento registrado não pode ser cancelada automaticamente.';
    END IF;
  END IF;

  IF OLD.lifecycle_status = 'cancelled'
     AND NEW.lifecycle_status <> OLD.lifecycle_status THEN
    RAISE EXCEPTION 'Obrigação cancelada não pode ser reativada sem regularização explícita.';
  END IF;

  RETURN NEW;
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_supplier_credit_movement' AND md5(pg_get_functiondef(p.oid))='1706196e1e203a6e94a9a056b47010c9') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_supplier_credit_movement'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_supplier_credit_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE old_id uuid; new_id uuid; e record;
BEGIN
 IF TG_OP<>'INSERT' THEN old_id:=OLD.entry_id; END IF;
 IF TG_OP<>'DELETE' THEN new_id:=NEW.entry_id; END IF;
 -- Serialize against credit registration, including a movement already starting.
 FOR e IN SELECT id,value_supplier_credit FROM public.financial_entries
  WHERE context_id='10000000-0000-4000-8000-000000000001'::uuid AND id IN(old_id,new_id) AND purchase_order_id IS NOT NULL ORDER BY id FOR UPDATE
 LOOP
  IF e.value_supplier_credit>0 THEN
   IF TG_OP='UPDATE' THEN
    IF ROW(NEW.entry_id,NEW.value,NEW.account_id,NEW.movement_date) IS NOT DISTINCT FROM ROW(OLD.entry_id,OLD.value,OLD.account_id,OLD.movement_date) THEN CONTINUE; END IF;
   END IF;
   RAISE EXCEPTION 'Obrigação liquidada por crédito: não registre nem altere baixa de caixa.';
  END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='update_account_balance' AND md5(pg_get_functiondef(p.oid))='56cfe87e60398bbbcf16dcf532b609b3') THEN RAISE EXCEPTION 'Legacy definition drift: public.update_account_balance'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.update_account_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance + (
      CASE WHEN (SELECT type FROM public.financial_entries WHERE context_id=NEW.context_id AND id=NEW.entry_id)='receber'
           THEN NEW.value ELSE -NEW.value END
    ), updated_at=now()
    WHERE context_id=NEW.context_id AND id=NEW.account_id AND
      (balance_opening_date IS NULL OR NEW.movement_date IS NULL OR NEW.movement_date >= balance_opening_date);
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance - (
      CASE WHEN (SELECT type FROM public.financial_entries WHERE context_id=OLD.context_id AND id=OLD.entry_id)='receber'
           THEN OLD.value ELSE -OLD.value END
    ), updated_at=now()
    WHERE context_id=OLD.context_id AND id=OLD.account_id AND
      (balance_opening_date IS NULL OR OLD.movement_date IS NULL OR OLD.movement_date >= balance_opening_date);
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='update_entry_value_paid' AND md5(pg_get_functiondef(p.oid))='b7ed983c74621123bd16b841434b86c5') THEN RAISE EXCEPTION 'Legacy definition drift: public.update_entry_value_paid'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.update_entry_value_paid()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    UPDATE public.financial_entries 
    SET value_paid = COALESCE((
      SELECT SUM(value) FROM public.financial_movements WHERE context_id=NEW.context_id AND entry_id = NEW.entry_id
    ), 0),
    updated_at = now()
    WHERE context_id=NEW.context_id AND id = NEW.entry_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.financial_entries 
    SET value_paid = COALESCE((
      SELECT SUM(value) FROM public.financial_movements WHERE context_id=OLD.context_id AND entry_id = OLD.entry_id
    ), 0),
    updated_at = now()
    WHERE context_id=OLD.context_id AND id = OLD.entry_id;
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_FINAL_DIRECT_SCOPE_NAO_APLICAR.sql
-- Candidate only. Requires A and B in disposable database. Preserve original authority and guards.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fin_e3_import_statement_batch_v1' AND md5(pg_get_functiondef(p.oid))='06fad455d37ee098be24ce661fb5e900') THEN RAISE EXCEPTION 'Legacy definition drift: public.fin_e3_import_statement_batch_v1'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fin_e3_import_statement_batch_v1(p_account uuid, p_file_name text, p_file_type text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
 IF fin_e3_card_private.lock_owner_capability() IS NULL THEN RAISE EXCEPTION 'proprietário autorizado requerido' USING ERRCODE='42501'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_account AND context_id='10000000-0000-4000-8000-000000000001'::uuid) THEN RAISE EXCEPTION 'business account required' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) r(hash text,movement_id uuid) WHERE EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_rows e WHERE e.hash=r.hash) OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements e WHERE e.movement_id=r.movement_id)) THEN RAISE EXCEPTION 'movimento ou documento já associado; releia o extrato'; END IF;
 RETURN public.fin_e3_import_statement_batch_legacy_v1(p_account,p_file_name,p_file_type,p_rows);
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_historical_purchase_movement' AND md5(pg_get_functiondef(p.oid))='d900d02df46bfa554a15386af8804c55') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_historical_purchase_movement'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_historical_purchase_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE ids uuid[];
BEGIN
 IF TG_OP='INSERT' THEN ids:=ARRAY[NEW.entry_id];
 ELSIF TG_OP='DELETE' THEN ids:=ARRAY[OLD.entry_id];
 ELSE
  IF ROW(NEW.entry_id,NEW.account_id,NEW.value,NEW.movement_date) IS NOT DISTINCT FROM ROW(OLD.entry_id,OLD.account_id,OLD.value,OLD.movement_date) THEN RETURN NEW; END IF;
  ids:=ARRAY[OLD.entry_id,NEW.entry_id];
 END IF;
 PERFORM 1 FROM public.financial_entries WHERE context_id=CASE WHEN TG_OP='DELETE' THEN OLD.context_id ELSE NEW.context_id END AND id=ANY(ids) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM fin_settlement_private.historical_purchase_settlements WHERE reversed_at IS NULL AND (entry_id=ANY(ids) OR source_entry_id=ANY(ids))) THEN
  RAISE EXCEPTION 'Quitação histórica vinculada: não criar nem alterar movimento. Reverta a regularização primeiro.';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $function$;
--> statement-breakpoint

DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_salary_advance_movement' AND md5(pg_get_functiondef(p.oid))='cea173d97322d8820051d4aeecc9350b') THEN RAISE EXCEPTION 'Legacy definition drift: public.guard_salary_advance_movement'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_salary_advance_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE ids uuid[];
BEGIN
 ids:=CASE TG_OP WHEN 'INSERT' THEN ARRAY[NEW.entry_id] WHEN 'DELETE' THEN ARRAY[OLD.entry_id] ELSE ARRAY[OLD.entry_id,NEW.entry_id] END;
 PERFORM 1 FROM financial_entries WHERE context_id=CASE WHEN TG_OP='DELETE' THEN OLD.context_id ELSE NEW.context_id END AND id=ANY(ids) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM production_salary_card_allocations x WHERE x.source_entry_id=ANY(ids) AND x.source_kind<>'card' AND x.reversed_at IS NULL) THEN
 RAISE EXCEPTION 'salary_advance_movement_allocated: desvincule a atribuição antes de corrigir a baixa';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END; $function$;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_G3_AUTHORITY_SCOPE_NAO_APLICAR.sql
-- Stage B candidate: the human G3 channel must remain corporate, not inherited by a personal/OAuth user.
-- Existing session_admin conditions remain intact; this adds context membership only.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='fin_e3_card_private' AND p.proname='session_admin' AND md5(pg_get_functiondef(p.oid))='368f430694791d5387775a53ab682233') THEN RAISE EXCEPTION 'Legacy definition drift: fin_e3_card_private.session_admin'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.session_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT auth.uid() IS NOT NULL AND coalesce(auth.jwt()->>'role','')='authenticated'
 AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.is_anonymous IS FALSE)
 AND public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,true)
 AND nullif(auth.jwt()->>'client_id','') IS NULL
 AND (SELECT count(*) FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active)=1
 AND EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active AND a.role='Administrador' AND a.access_model='legacy');
$function$;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_BUSINESS_MEMBERSHIP_SCOPE_NAO_APLICAR.sql
-- Candidate B only, after financial_context_members. Seed existing authority, never infer a new holder.
-- All other real member grants require their existing authorization contract to be verified.
DO $guard$
DECLARE owner_id uuid; n integer;
BEGIN
 SELECT count(*),min(c.auth_user_id::text)::uuid INTO n,owner_id
 FROM public.app_admin_capabilities c JOIN auth.users u ON u.id=c.auth_user_id
 JOIN public.app_users a ON a.auth_user_id=c.auth_user_id
 WHERE c.capability='finance_g3_owner' AND c.active AND c.revoked_at IS NULL
 AND u.is_anonymous IS FALSE AND a.is_active AND a.role='Administrador' AND a.access_model='legacy';
 IF n<>1 OR owner_id IS NULL THEN RAISE EXCEPTION 'Existing unique G3 owner identity not verified'; END IF;
 INSERT INTO public.financial_context_members(context_id,auth_user_id,access_level)
 VALUES ('10000000-0000-4000-8000-000000000001',owner_id,'owner');
END $guard$;
--> statement-breakpoint
-- Corporate access remains tied to a current active app profile.
CREATE OR REPLACE FUNCTION public.fin_mc_can_access(p_context uuid,p_write boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
 SELECT 1 FROM public.financial_context_members m
 JOIN public.financial_contexts c ON c.id=m.context_id
 JOIN auth.users u ON u.id=m.auth_user_id
 WHERE m.context_id=p_context AND m.auth_user_id=auth.uid()
 AND m.active AND c.active AND u.is_anonymous IS FALSE
 AND (c.model<>'business' OR EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active))
 AND (nullif(auth.jwt()->>'client_id','') IS NULL OR (
 c.id='10000000-0000-4000-8000-000000000001'::uuid AND NOT p_write
 AND EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active AND a.role='Administrador' AND a.access_model='legacy')))
 AND (NOT p_write OR m.access_level IN ('owner','editor'))
 );
$$;
--> statement-breakpoint
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='finance_agent_private' AND p.proname='lock_owner' AND md5(pg_get_functiondef(p.oid))='909a286ee392a4bccbb2c938672dc157') THEN RAISE EXCEPTION 'Legacy definition drift: finance_agent_private.lock_owner'; END IF;
END $guard$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION finance_agent_private.lock_owner(p_actor uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE cap uuid;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role'
 OR p_actor IS DISTINCT FROM '701c0612-a2da-4a8e-b9f1-4322d801ca8c'::uuid
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='server owner authority required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_actor AND is_anonymous IS FALSE)
 OR (SELECT count(*) FROM public.app_users WHERE auth_user_id=p_actor AND is_active)<>1
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=p_actor AND is_active AND role='Administrador' AND access_model='legacy')
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner identity inactive'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_context_members m JOIN public.financial_contexts c ON c.id=m.context_id
 WHERE m.auth_user_id=p_actor AND m.active AND m.access_level IN ('owner','editor') AND c.active AND c.model='business' AND c.policy='g3'
 AND c.id='10000000-0000-4000-8000-000000000001'::uuid)
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='business context membership required'; END IF;
 SELECT id INTO cap FROM public.app_admin_capabilities WHERE auth_user_id=p_actor
 AND capability='finance_g3_owner' AND active AND revoked_at IS NULL FOR SHARE;
 IF cap IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner capability inactive'; END IF;
 RETURN cap;
END $function$;
--> statement-breakpoint

-- SOURCE docs/architecture/proposals/FIN_MC_E01_MANUAL_OBLIGATION_NAO_APLICAR.sql
-- E01.5 candidate only; requires disposable context foundation.
-- Thin authorized entry point to the SAME financial_entries table; no cash movement.
CREATE TABLE public.fin_mc_manual_receipts (
 context_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 request_id uuid NOT NULL,
 payload jsonb NOT NULL,
 entry_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(context_id,actor_id,request_id),
 FOREIGN KEY(context_id,entry_id) REFERENCES public.financial_entries(context_id,id)
);
--> statement-breakpoint
ALTER TABLE public.fin_mc_manual_receipts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.fin_mc_manual_receipts FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_record_manual_obligation_v1(
 p_context uuid,p_request uuid,p_type text,p_description text,p_value numeric,
 p_due date,p_account uuid DEFAULT NULL,p_category uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); payload jsonb; prior public.fin_mc_manual_receipts%ROWTYPE; new_id uuid;
BEGIN
 -- Authorization is determined on the server, never by UI policy or arbitrary actor ID.
 IF actor IS NULL OR nullif(auth.jwt()->>'client_id','') IS NOT NULL OR p_context IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Contexto ou autorização inválida' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.financial_contexts c JOIN public.financial_context_members m ON m.context_id=c.id
 JOIN auth.users u ON u.id=m.auth_user_id
 WHERE c.id=p_context AND c.active AND c.policy='standard' AND c.model<>'business'
 AND m.auth_user_id=actor AND m.active AND m.access_level IN ('owner','editor') AND u.is_anonymous IS FALSE
 FOR SHARE OF c,m,u;
 IF NOT FOUND THEN RAISE EXCEPTION 'Operação não autorizada neste contexto' USING ERRCODE='42501'; END IF;
 IF p_type IS NULL OR p_type NOT IN ('pagar','receber') OR p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 500
 OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value>999999999999.99 OR trunc(p_value,2)<>p_value
 OR p_due IS NULL OR NOT isfinite(p_due) THEN RAISE EXCEPTION 'Obrigação inválida' USING ERRCODE='22023'; END IF;
 payload:=jsonb_build_object('type',p_type,'description',btrim(p_description),'value',p_value,'due',p_due,'account',p_account,'category',p_category);
 PERFORM pg_advisory_xact_lock(hashtextextended(p_context::text||actor::text||p_request::text,0));
 SELECT * INTO prior FROM public.fin_mc_manual_receipts r WHERE r.context_id=p_context AND r.actor_id=actor AND r.request_id=p_request;
 IF FOUND THEN
  IF prior.payload<>payload THEN RAISE EXCEPTION 'Requisição já utilizada com outro conteúdo' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('entry_id',prior.entry_id,'context_id',p_context,'replayed',true);
 END IF;
 IF p_account IS NOT NULL THEN
  PERFORM 1 FROM public.financial_accounts a WHERE a.id=p_account AND a.context_id=p_context AND a.is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conta inválida para o contexto' USING ERRCODE='42501'; END IF;
 END IF;
 IF p_category IS NOT NULL THEN
  PERFORM 1 FROM public.financial_categories c WHERE c.id=p_category AND c.context_id=p_context AND c.is_active AND c.type IN(p_type,'ambos') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Categoria inválida para o contexto' USING ERRCODE='42501'; END IF;
 END IF;
 INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,lifecycle_status,is_conciliated)
 VALUES(p_context,p_type,btrim(p_description),p_value,0,p_due,p_due,p_account,p_category,'active',false) RETURNING id INTO new_id;
 INSERT INTO public.fin_mc_manual_receipts(context_id,actor_id,request_id,payload,entry_id) VALUES(p_context,actor,p_request,payload,new_id);
 RETURN jsonb_build_object('entry_id',new_id,'context_id',p_context,'replayed',false);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_record_manual_obligation_v1(uuid,uuid,text,text,numeric,date,uuid,uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_record_manual_obligation_v1(uuid,uuid,text,text,numeric,date,uuid,uuid) TO authenticated;
--> statement-breakpoint
-- No authorization or write to the existing business G3 path. No bank/card import,
-- settlement, payment, external action or new context creation in this increment.

-- SOURCE docs/architecture/proposals/FIN_MC_E01_IMPORT_NEW_FACTS_NAO_APLICAR.sql
-- FIN-MC E01.5 V1.2: candidate for NEW statement facts only.
-- Outside Drizzle migrations. Never execute on the official Core as-is.
-- Reuses the canonical statement_hash and existing balance/value_paid triggers.
-- This is not a legacy G3 bypass: import_scope rejects business contexts.
CREATE TABLE fin_mc_private.import_fact_receipts (
 context_id uuid NOT NULL,
 account_id uuid NOT NULL,
 external_id text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('bank','card')),
 mode text NOT NULL DEFAULT 'new' CHECK(mode IN ('new','entry','movement')),
 canonical_hash text NOT NULL CHECK(canonical_hash ~ '^[a-f0-9]{64}$'),
 file_digest text NOT NULL CHECK(file_digest ~ '^[a-f0-9]{64}$'),
 entry_id uuid NOT NULL,
 movement_id uuid,
 actor_id uuid REFERENCES auth.users(id),
 agent_id uuid,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(context_id,account_id,external_id),
 UNIQUE(canonical_hash),
 FOREIGN KEY(context_id,account_id) REFERENCES public.financial_accounts(context_id,id),
 FOREIGN KEY(context_id,entry_id) REFERENCES public.financial_entries(context_id,id),
 FOREIGN KEY(context_id,movement_id) REFERENCES public.financial_movements(context_id,id),
 CHECK((actor_id IS NOT NULL) <> (agent_id IS NOT NULL)),
 CHECK((kind='bank')=(movement_id IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE fin_mc_private.import_fact_receipts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON fin_mc_private.import_fact_receipts FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

-- Preserve the approved daily-distinct-identity behavior without calling G3.
-- Only a prior, fully reconciled standard-context receipt with a different
-- stable external ID and day in the same file format can disambiguate a fact.
CREATE FUNCTION fin_mc_private.distinct_standard_bank_entry(
 p_context uuid,p_entry uuid,p_account uuid,p_external text,p_file_type text,p_date date
) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT p_file_type IN ('csv','ofx') AND nullif(btrim(p_external),'') IS NOT NULL AND EXISTS(
  SELECT 1 FROM fin_mc_private.import_fact_receipts r
  JOIN public.financial_entries e ON e.context_id=r.context_id AND e.id=r.entry_id
  JOIN public.financial_movements m ON m.context_id=r.context_id AND m.id=r.movement_id AND m.entry_id=e.id
  WHERE r.context_id=p_context AND r.account_id=p_account AND r.entry_id=p_entry
  AND r.kind='bank' AND r.mode='new' AND e.lifecycle_status='active' AND e.account_id=p_account
  AND e.is_conciliated AND e.value>0 AND e.value_paid=e.value
  AND e.import_source='extrato_arquivo' AND e.import_hash=r.canonical_hash
  AND m.account_id=p_account AND m.value=e.value AND m.movement_date<>p_date
  AND e.due_date=m.movement_date AND e.payment_date=m.movement_date
  AND m.import_source='extrato_arquivo' AND m.import_file_type=p_file_type
  AND m.import_hash=r.canonical_hash AND m.imported_at IS NOT NULL
  AND m.import_external_id=r.external_id AND r.external_id<>p_external
  AND (SELECT count(*) FROM public.financial_movements x WHERE x.context_id=p_context AND x.entry_id=e.id)=1
 );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.distinct_standard_bank_entry(uuid,uuid,uuid,text,text,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

CREATE FUNCTION fin_mc_private.import_new_facts(
 p_context uuid,p_account uuid,p_kind text,p_file_name text,p_file_type text,
 p_file_digest text,p_rows jsonb,p_agent uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE r record; a public.financial_accounts%ROWTYPE; old fin_mc_private.import_fact_receipts%ROWTYPE;
 e public.financial_entries%ROWTYPE; m public.financial_movements%ROWTYPE;
 actor uuid; hash text; eid uuid; mid uuid; before_balance numeric;
 expected_balance numeric; result jsonb:='[]'::jsonb; n integer; created integer:=0;
BEGIN
 -- Acquire the same table lock order as the legacy bank import before row locks.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 PERFORM fin_mc_private.import_scope(p_context,p_account,p_kind,p_agent);
 actor:=CASE WHEN p_agent IS NULL THEN auth.uid() ELSE NULL END;
 IF p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR
  p_file_type IS NULL OR p_file_type NOT IN ('ofx','csv') OR
  (p_kind='card' AND p_file_type<>'ofx') OR
  p_file_digest IS NULL OR p_file_digest !~ '^[a-f0-9]{64}$' OR
  p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN
   RAISE EXCEPTION 'Documento ou lote inválido' USING ERRCODE='22023';
 END IF;
 n:=jsonb_array_length(p_rows);
 IF n NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'Lote inválido' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x WHERE jsonb_typeof(x)<>'object') THEN RAISE EXCEPTION 'Linha inválida' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x CROSS JOIN LATERAL jsonb_object_keys(x) k WHERE k NOT IN ('external_id','type','description','value','movement_date','due_date','category_id')) THEN
  RAISE EXCEPTION 'Campo fora do contrato de fato novo' USING ERRCODE='22023';
 END IF;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account AND context_id=p_context FOR UPDATE;
 before_balance:=a.current_balance;
 expected_balance:=before_balance;
 -- All rows are checked against the pre-existing ledger before inserting.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(external_id text,type text,description text,value numeric,movement_date date,due_date date,category_id uuid) ORDER BY external_id LOOP
  IF r.external_id IS NULL OR length(btrim(r.external_id)) NOT BETWEEN 1 AND 512 OR r.external_id<>btrim(r.external_id)
   OR r.type IS NULL OR r.type NOT IN ('pagar','receber') OR (p_kind='card' AND r.type<>'pagar')
   OR r.description IS NULL OR length(btrim(r.description)) NOT BETWEEN 1 AND 1000
   OR r.value IS NULL OR r.value::text IN ('NaN','Infinity','-Infinity') OR r.value<=0 OR r.value<>round(r.value,2)
   OR r.movement_date IS NULL OR NOT isfinite(r.movement_date) OR r.movement_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date
   OR r.due_date IS NULL OR NOT isfinite(r.due_date)
   OR (p_kind='bank' AND (a.balance_opening_date IS NULL OR r.movement_date<a.balance_opening_date OR r.due_date<>r.movement_date))
   OR (p_kind='card' AND (r.due_date<r.movement_date OR r.category_id IS NULL)) THEN
    RAISE EXCEPTION 'Fato de extrato inválido' USING ERRCODE='22023';
  END IF;
  IF r.category_id IS NOT NULL THEN
   PERFORM 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.context_id=p_context AND c.is_active AND c.type IN(r.type,'ambos') FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Categoria inválida para o contexto' USING ERRCODE='42501'; END IF;
  END IF;
  hash:=fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id);
  SELECT * INTO old FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_account AND x.external_id=r.external_id;
  IF FOUND THEN
   SELECT * INTO e FROM public.financial_entries x WHERE x.id=old.entry_id AND x.context_id=p_context;
   IF old.mode<>'new' OR old.canonical_hash IS DISTINCT FROM hash OR old.kind<>p_kind OR e.id IS NULL OR e.lifecycle_status<>'active' OR e.account_id IS DISTINCT FROM p_account OR e.type<>r.type OR e.value<>r.value OR e.due_date<>r.due_date OR e.import_hash IS DISTINCT FROM hash THEN
    RAISE EXCEPTION 'Identidade já registrada com fato diferente; conferir' USING ERRCODE='23505';
   END IF;
   IF p_kind='bank' THEN
    SELECT * INTO m FROM public.financial_movements x WHERE x.id=old.movement_id AND x.context_id=p_context;
    IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>r.value OR m.movement_date<>r.movement_date OR m.import_hash IS DISTINCT FROM hash OR m.import_external_id IS DISTINCT FROM r.external_id OR e.value_paid<>r.value THEN
     RAISE EXCEPTION 'Movimento anterior divergente; conferir' USING ERRCODE='23505';
    END IF;
   END IF;
  ELSE
   IF EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.import_hash=hash)
    OR EXISTS(SELECT 1 FROM public.financial_movements x WHERE x.import_hash=hash OR (x.context_id=p_context AND x.account_id=p_account AND x.import_external_id=r.external_id))
    OR EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.context_id=p_context AND x.lifecycle_status='active' AND x.type=r.type AND (x.account_id=p_account OR x.account_id IS NULL)
      AND coalesce(x.import_transaction_date,x.due_date) BETWEEN r.movement_date-7 AND r.movement_date+7 AND (x.value=r.value OR x.value-x.value_paid=r.value)
      AND NOT (p_kind='bank' AND fin_mc_private.distinct_standard_bank_entry(p_context,x.id,p_account,r.external_id,p_file_type,r.movement_date)))
    OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id
       WHERE x.context_id=p_context AND (x.account_id=p_account OR x.account_id IS NULL) AND y.type=r.type AND x.value=r.value AND x.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7
       AND NOT (p_kind='bank' AND fin_mc_private.distinct_standard_bank_entry(p_context,y.id,p_account,r.external_id,p_file_type,r.movement_date)))
   THEN RAISE EXCEPTION 'Possível fato existente; revisão necessária' USING ERRCODE='23505'; END IF;
  END IF;
 END LOOP;
 IF (SELECT count(DISTINCT x.external_id) FROM jsonb_to_recordset(p_rows) x(external_id text))<>n THEN
  RAISE EXCEPTION 'Identidade repetida no lote' USING ERRCODE='23505';
 END IF;
 -- Bank: preserve the established conservative near-match rule for same-day
 -- equal values. Card OFX: distinct stable FITIDs in one file are allowed.
 IF p_kind='bank' AND EXISTS(
  SELECT 1 FROM jsonb_array_elements(p_rows) WITH ORDINALITY x(item,n)
  JOIN jsonb_array_elements(p_rows) WITH ORDINALITY y(item,n) ON x.n<y.n
  WHERE x.item->>'type'=y.item->>'type' AND (x.item->>'value')::numeric=(y.item->>'value')::numeric
   AND (x.item->>'movement_date')::date=(y.item->>'movement_date')::date
 ) THEN RAISE EXCEPTION 'Fatos bancários semelhantes no lote; conferir' USING ERRCODE='23505'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(external_id text,type text,description text,value numeric,movement_date date,due_date date,category_id uuid) ORDER BY external_id LOOP
  hash:=fin_e3_card_private.statement_hash(p_account,r.movement_date,r.value,r.type,r.description,r.external_id);
  SELECT * INTO old FROM fin_mc_private.import_fact_receipts x WHERE x.context_id=p_context AND x.account_id=p_account AND x.external_id=r.external_id;
  IF FOUND THEN
   result:=result||jsonb_build_array(jsonb_build_object('hash',hash,'entry_id',old.entry_id,'movement_id',old.movement_id,'replayed',true));
   CONTINUE;
  END IF;
  INSERT INTO public.financial_entries(context_id,type,description,value,value_paid,due_date,original_due_date,account_id,category_id,
   lifecycle_status,is_conciliated,import_source,import_file_name,import_file_type,imported_at,import_hash,import_external_id,imported_by,import_transaction_date,competence_date)
  VALUES(p_context,r.type,r.description,r.value,0,r.due_date,r.due_date,p_account,r.category_id,'active',false,
   CASE WHEN p_kind='bank' THEN 'extrato_arquivo' ELSE 'extrato_cartao' END,p_file_name,p_file_type,now(),hash,hash,
   coalesce(actor::text,'agent:'||p_agent::text),r.movement_date,r.movement_date) RETURNING id INTO eid;
  mid:=NULL;
  IF p_kind='bank' THEN
   INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
   VALUES(p_context,eid,p_account,r.value,r.movement_date,hash,'extrato_arquivo',r.external_id,now(),p_file_name,p_file_type,coalesce(actor::text,'agent:'||p_agent::text)) RETURNING id INTO mid;
   UPDATE public.financial_entries SET payment_date=r.movement_date,is_conciliated=true,conciliated_at=now() WHERE context_id=p_context AND id=eid;
   expected_balance:=expected_balance+CASE WHEN r.type='receber' THEN r.value ELSE -r.value END;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries x WHERE x.id=eid AND x.context_id=p_context AND x.value_paid=CASE WHEN p_kind='bank' THEN r.value ELSE 0 END
     AND x.is_conciliated=(p_kind='bank') AND x.import_hash=hash AND x.payment_date IS NOT DISTINCT FROM CASE WHEN p_kind='bank' THEN r.movement_date ELSE NULL::date END)
    OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account AND context_id=p_context) IS DISTINCT FROM expected_balance
  THEN RAISE EXCEPTION 'Contraprova financeira divergente'; END IF;
  INSERT INTO fin_mc_private.import_fact_receipts(context_id,account_id,external_id,kind,canonical_hash,file_digest,entry_id,movement_id,actor_id,agent_id)
  VALUES(p_context,p_account,r.external_id,p_kind,hash,p_file_digest,eid,mid,actor,p_agent);
  created:=created+1;
  result:=result||jsonb_build_array(jsonb_build_object('hash',hash,'entry_id',eid,'movement_id',mid,'replayed',false));
 END LOOP;
 RETURN jsonb_build_object('contract','fin-mc-new-facts-v1','context_id',p_context,'account_id',p_account,'kind',p_kind,'count',n,'new_count',created,'balance_before',before_balance,'balance_after',expected_balance,'rows',result);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.import_new_facts(uuid,uuid,text,text,text,text,jsonb,uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
-- Candidate human endpoint; no client-supplied agent identity.
CREATE FUNCTION public.fin_mc_import_new_facts_v1(p_context uuid,p_account uuid,p_kind text,p_file_name text,p_file_type text,p_file_digest text,p_rows jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT fin_mc_private.import_new_facts(p_context,p_account,p_kind,p_file_name,p_file_type,p_file_digest,p_rows,NULL::uuid)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_import_new_facts_v1(uuid,uuid,text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_import_new_facts_v1(uuid,uuid,text,text,text,text,jsonb) TO authenticated;
--> statement-breakpoint
-- No external agent endpoint yet. Private kernel may be called only by the
-- future authenticated gateway after server-side resolution of agent identity.
-- Existing links, refunds, card credits/payments, unstably identified rows,
-- receipt matching, and pre-opening bank facts are outside this increment.

-- SOURCE docs/architecture/proposals/FIN_MC_E01_RECONCILIATION_NAO_APLICAR.sql
-- Candidate only, after context foundation, import scope and new-facts writer.
-- Preserve the FIN-E3 distinction between creating a movement for an obligation
-- and attaching bank evidence to an existing movement. No G3 business access.
CREATE FUNCTION fin_mc_private.reconcile_bank_fact(
 p_context uuid,p_account uuid,p_mode text,p_target uuid,
 p_file_name text,p_file_type text,p_file_digest text,p_external text,
 p_type text,p_description text,p_value numeric,p_date date,p_agent uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 m public.financial_movements%ROWTYPE; receipt fin_mc_private.import_fact_receipts%ROWTYPE;
 h text; eid uuid; mid uuid; actor uuid; total numeric; expected_paid numeric; expected_balance numeric;
BEGIN
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 PERFORM fin_mc_private.import_scope(p_context,p_account,'bank',p_agent);
 actor:=CASE WHEN p_agent IS NULL THEN auth.uid() ELSE NULL END;
 IF p_mode IS NULL OR p_mode NOT IN ('entry','movement') OR p_target IS NULL OR
 p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 255 OR p_file_type IS NULL OR p_file_type NOT IN ('ofx','csv') OR
 p_file_digest IS NULL OR p_file_digest !~ '^[a-f0-9]{64}$' OR
 p_external IS NULL OR length(btrim(p_external)) NOT BETWEEN 1 AND 512 OR p_external<>btrim(p_external) OR
 p_type IS NULL OR p_type NOT IN ('pagar','receber') OR
 p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 1 AND 1000 OR
 p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) OR
 p_date IS NULL OR NOT isfinite(p_date) OR p_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date
 THEN RAISE EXCEPTION 'Fato de conciliação inválido' USING ERRCODE='22023'; END IF;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account AND context_id=p_context FOR UPDATE;
 IF a.balance_opening_date IS NULL OR p_date<a.balance_opening_date THEN RAISE EXCEPTION 'Data anterior à abertura' USING ERRCODE='22023'; END IF;
 h:=fin_e3_card_private.statement_hash(p_account,p_date,p_value,p_type,p_description,p_external);
 SELECT * INTO receipt FROM fin_mc_private.import_fact_receipts WHERE context_id=p_context AND account_id=p_account AND external_id=p_external;
 IF FOUND THEN
  SELECT * INTO e FROM public.financial_entries WHERE id=receipt.entry_id AND context_id=p_context;
  SELECT * INTO m FROM public.financial_movements WHERE id=receipt.movement_id AND context_id=p_context;
  IF receipt.mode<>p_mode OR receipt.kind<>'bank' OR receipt.canonical_hash<>h OR e.id IS NULL OR m.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>p_type
   OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date IS DISTINCT FROM p_date
   OR m.import_hash IS DISTINCT FROM h OR m.import_external_id IS DISTINCT FROM p_external
   OR (p_mode='entry' AND e.id<>p_target) OR (p_mode='movement' AND m.id<>p_target)
  THEN RAISE EXCEPTION 'Conciliação anterior divergente' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('contract','fin-mc-reconcile-v1','entry_id',e.id,'movement_id',m.id,'replayed',true,'balance_after',a.current_balance);
 END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=h) OR
 EXISTS(SELECT 1 FROM public.financial_movements WHERE import_hash=h OR (context_id=p_context AND account_id=p_account AND import_external_id=p_external)) OR
 EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_groups g CROSS JOIN LATERAL jsonb_array_elements(g.bank_rows) br WHERE g.account_id=p_account AND br->>'external_id'=p_external)
 THEN RAISE EXCEPTION 'Identidade bancária já observada' USING ERRCODE='23505'; END IF;
 IF p_mode='entry' THEN eid:=p_target;
 ELSE SELECT entry_id INTO eid FROM public.financial_movements WHERE id=p_target AND context_id=p_context; END IF;
 SELECT * INTO e FROM public.financial_entries WHERE id=eid AND context_id=p_context FOR UPDATE;
 IF e.id IS NULL THEN RAISE EXCEPTION 'Obrigação fora do contexto' USING ERRCODE='42501'; END IF;
 IF e.lifecycle_status<>'active' OR e.type<>p_type OR (e.account_id IS NOT NULL AND e.account_id<>p_account)
 OR e.import_source='extrato_cartao' OR (p_mode='entry' AND e.is_conciliated)
 OR e.value_supplier_credit<>0 OR e.value_historical_settlement<>0
 OR e.order_id IS NOT NULL OR e.purchase_order_id IS NOT NULL OR e.external_freight_purchase_order_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.financial_order_links z WHERE z.financial_entry_id=e.id)
 OR EXISTS(SELECT 1 FROM public.production_salary_card_allocations z WHERE (z.source_entry_id=e.id OR z.target_entry_id=e.id) AND z.reversed_at IS NULL)
 OR e.value<>round(e.value,2) OR e.value_paid<>round(e.value_paid,2) OR e.value_paid<0 OR e.value_paid>e.value
 THEN RAISE EXCEPTION 'Obrigação incompatível com conciliação direta' USING ERRCODE='22023'; END IF;
 SELECT coalesce(sum(value),0) INTO total FROM public.financial_movements WHERE context_id=p_context AND entry_id=e.id;
 IF total<>e.value_paid THEN RAISE EXCEPTION 'Histórico da baixa divergente' USING ERRCODE='22023'; END IF;
 expected_paid:=e.value_paid; expected_balance:=a.current_balance;
 IF p_mode='entry' THEN
  IF p_value>e.value-e.value_paid OR EXISTS(SELECT 1 FROM public.financial_movements x JOIN public.financial_entries y ON y.id=x.entry_id AND y.context_id=x.context_id
   WHERE x.context_id=p_context AND (x.account_id=p_account OR x.account_id IS NULL) AND y.type=p_type AND x.value=p_value AND x.movement_date BETWEEN p_date-7 AND p_date+7)
  THEN RAISE EXCEPTION 'Baixa excedente ou movimento semelhante; conferir' USING ERRCODE='23505'; END IF;
  INSERT INTO public.financial_movements(context_id,entry_id,account_id,value,movement_date,import_hash,import_source,import_external_id,imported_at,import_file_name,import_file_type,imported_by)
  VALUES(p_context,e.id,p_account,p_value,p_date,h,'extrato_arquivo',p_external,now(),p_file_name,p_file_type,coalesce(actor::text,'agent:'||p_agent::text)) RETURNING id INTO mid;
  expected_paid:=e.value_paid+p_value;
  expected_balance:=a.current_balance+CASE WHEN p_type='receber' THEN p_value ELSE -p_value END;
  IF expected_paid=e.value THEN UPDATE public.financial_entries SET payment_date=p_date WHERE id=e.id AND context_id=p_context; END IF;
 ELSE
  SELECT * INTO m FROM public.financial_movements WHERE id=p_target AND context_id=p_context FOR UPDATE;
  IF m.id IS NULL OR m.entry_id<>e.id OR m.account_id IS DISTINCT FROM p_account OR m.value<>p_value OR m.movement_date IS DISTINCT FROM p_date OR m.import_hash IS NOT NULL
    OR EXISTS(SELECT 1 FROM public.fin_bank_statement_evidence_movements z WHERE z.movement_id=m.id)
  THEN RAISE EXCEPTION 'Movimento existente incompatível' USING ERRCODE='22023'; END IF;
  UPDATE public.financial_movements SET import_hash=h,import_source='extrato_arquivo',import_external_id=p_external,imported_at=now(),import_file_name=p_file_name,import_file_type=p_file_type,imported_by=coalesce(actor::text,'agent:'||p_agent::text) WHERE id=m.id AND context_id=p_context;
  mid:=m.id;
 END IF;
 IF (SELECT value_paid FROM public.financial_entries WHERE id=e.id AND context_id=p_context) IS DISTINCT FROM expected_paid OR
 (SELECT current_balance FROM public.financial_accounts WHERE id=p_account AND context_id=p_context) IS DISTINCT FROM expected_balance
 THEN RAISE EXCEPTION 'Contraprova de conciliação divergente'; END IF;
 IF NOT e.is_conciliated AND expected_paid=e.value AND NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE context_id=p_context AND entry_id=e.id
 AND (import_hash IS NULL OR import_source IS DISTINCT FROM 'extrato_arquivo' OR account_id IS DISTINCT FROM p_account OR imported_at IS NULL OR value<=0 OR value<>round(value,2)))
 THEN UPDATE public.financial_entries SET is_conciliated=true,conciliated_at=now() WHERE id=e.id AND context_id=p_context; END IF;
 INSERT INTO fin_mc_private.import_fact_receipts(context_id,account_id,external_id,kind,canonical_hash,file_digest,entry_id,movement_id,actor_id,agent_id,mode)
 VALUES(p_context,p_account,p_external,'bank',h,p_file_digest,e.id,mid,actor,p_agent,p_mode);
 RETURN jsonb_build_object('contract','fin-mc-reconcile-v1','entry_id',e.id,'movement_id',mid,'replayed',false,'balance_before',a.current_balance,'balance_after',expected_balance);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.reconcile_bank_fact(uuid,uuid,text,uuid,text,text,text,text,text,text,numeric,date,uuid) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_reconcile_bank_fact_v1(p_context uuid,p_account uuid,p_mode text,p_target uuid,p_file_name text,p_file_type text,p_file_digest text,p_external text,p_type text,p_description text,p_value numeric,p_date date)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT fin_mc_private.reconcile_bank_fact(p_context,p_account,p_mode,p_target,p_file_name,p_file_type,p_file_digest,p_external,p_type,p_description,p_value,p_date,NULL::uuid)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_reconcile_bank_fact_v1(uuid,uuid,text,uuid,text,text,text,text,text,text,numeric,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_reconcile_bank_fact_v1(uuid,uuid,text,uuid,text,text,text,text,text,text,numeric,date) TO authenticated;
--> statement-breakpoint
-- Explicitly selected bank facts only. Card invoice settlements and composite
-- evidence require the existing financial contracts to be adapted separately.

-- SOURCE docs/architecture/proposals/FIN_MC_E01_OAUTH_CHANNEL_NAO_APLICAR.sql
-- Candidate for the existing Painel Central OAuth/MCP channel. No production grants.
-- Apply only to a disposable fixture with the context/import/reconciliation candidates.
-- The OAuth client comes from the verified JWT and its Auth session, never tool arguments.
CREATE TABLE fin_mc_private.oauth_agent_bindings (
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 oauth_client_id uuid NOT NULL REFERENCES auth.oauth_clients(id),
 agent_id uuid NOT NULL UNIQUE,
 active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(actor_id,oauth_client_id)
);
--> statement-breakpoint
ALTER TABLE fin_mc_private.oauth_agent_bindings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON fin_mc_private.oauth_agent_bindings FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE FUNCTION fin_mc_private.oauth_agent_identity()
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); client uuid; session_uuid uuid; agent uuid;
BEGIN
 IF actor IS NULL OR nullif(auth.jwt()->>'client_id','') IS NULL OR nullif(auth.jwt()->>'session_id','') IS NULL
 THEN RAISE EXCEPTION 'Canal OAuth não autorizado' USING ERRCODE='42501'; END IF;
 BEGIN
  client:=(auth.jwt()->>'client_id')::uuid;
  session_uuid:=(auth.jwt()->>'session_id')::uuid;
 EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'Identidade OAuth inválida' USING ERRCODE='42501'; END;
 SELECT b.agent_id INTO agent FROM fin_mc_private.oauth_agent_bindings b
 JOIN auth.users u ON u.id=b.actor_id
 JOIN auth.oauth_clients c ON c.id=b.oauth_client_id
 JOIN auth.sessions s ON s.id=session_uuid AND s.user_id=b.actor_id AND s.oauth_client_id=b.oauth_client_id
 JOIN auth.oauth_consents o ON o.user_id=b.actor_id AND o.client_id=b.oauth_client_id
 WHERE b.actor_id=actor AND b.oauth_client_id=client AND b.active AND u.is_anonymous IS FALSE
 AND c.deleted_at IS NULL AND o.revoked_at IS NULL AND (s.not_after IS NULL OR s.not_after>now())
 FOR SHARE OF b,u,c,s,o;
 IF agent IS NULL THEN RAISE EXCEPTION 'Mandato OAuth indisponível' USING ERRCODE='42501'; END IF;
 RETURN agent;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.oauth_agent_identity() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

CREATE FUNCTION fin_mc_private.oauth_import_agent(p_context uuid,p_account uuid,p_kind text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE agent uuid;
BEGIN
 agent:=fin_mc_private.oauth_agent_identity();
 PERFORM 1 FROM public.financial_context_members m WHERE m.context_id=p_context AND m.auth_user_id=auth.uid()
 AND m.active AND m.access_level IN ('owner','editor') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Usuário delegado sem acesso ao contexto' USING ERRCODE='42501'; END IF;
 PERFORM fin_mc_private.import_scope(p_context,p_account,p_kind,agent);
 RETURN agent;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION fin_mc_private.oauth_import_agent(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

-- Read-only discovery of accounts delegated to the exact OAuth user/client.
CREATE FUNCTION public.fin_mc_oauth_references_v1()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE agent uuid; result jsonb;
BEGIN
 agent:=fin_mc_private.oauth_agent_identity();
 SELECT jsonb_build_object('accounts',coalesce(jsonb_agg(jsonb_build_object('context_id',c.id,'context_name',c.name,'account_id',a.id,'account_name',a.name,'type',a.type,'current_balance',a.current_balance::text,'allow_bank',g.allow_bank,'allow_card',g.allow_card) ORDER BY c.id,a.id),'[]'::jsonb))
 INTO result FROM fin_mc_private.agent_import_grants g
 JOIN public.financial_contexts c ON c.id=g.context_id AND c.active AND c.policy='standard' AND c.model<>'business'
 JOIN public.financial_accounts a ON a.id=g.account_id AND a.context_id=c.id AND a.is_active
 JOIN public.financial_context_members m ON m.context_id=c.id AND m.auth_user_id=auth.uid() AND m.active AND m.access_level IN ('owner','editor')
 JOIN public.financial_context_members owner_member ON owner_member.context_id=c.id AND owner_member.auth_user_id=g.granted_by AND owner_member.active AND owner_member.access_level='owner'
 JOIN auth.users grantor ON grantor.id=g.granted_by AND grantor.is_anonymous IS FALSE
 WHERE g.agent_id=agent AND g.active AND ((a.type='banco' AND g.allow_bank) OR (a.type='cartao' AND g.allow_card));
 RETURN result||jsonb_build_object('categories',(
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',cat.id,'name',cat.name,'type',cat.type,'context_id',cat.context_id) ORDER BY cat.context_id,cat.name,cat.id),'[]'::jsonb)
  FROM public.financial_categories cat WHERE cat.is_active AND EXISTS(
   SELECT 1 FROM jsonb_array_elements(result->'accounts') x WHERE (x->>'context_id')::uuid=cat.context_id)));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_oauth_references_v1() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_oauth_references_v1() TO authenticated;
--> statement-breakpoint

-- Human UI uses its original candidate functions; OAuth has a dedicated route.
-- The RPC resolves identity and delegates to the SAME kernel in one transaction.
CREATE FUNCTION public.fin_mc_oauth_import_new_v1(p_context uuid,p_account uuid,p_kind text,p_file_name text,p_file_type text,p_file_digest text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE agent uuid;
BEGIN
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 agent:=fin_mc_private.oauth_import_agent(p_context,p_account,p_kind);
 RETURN fin_mc_private.import_new_facts(p_context,p_account,p_kind,p_file_name,p_file_type,p_file_digest,p_rows,agent);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_oauth_import_new_v1(uuid,uuid,text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_oauth_import_new_v1(uuid,uuid,text,text,text,text,jsonb) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_oauth_reconcile_v1(p_context uuid,p_account uuid,p_mode text,p_target uuid,p_file_name text,p_file_type text,p_file_digest text,p_external text,p_type text,p_description text,p_value numeric,p_date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE agent uuid;
BEGIN
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 agent:=fin_mc_private.oauth_import_agent(p_context,p_account,'bank');
 RETURN fin_mc_private.reconcile_bank_fact(p_context,p_account,p_mode,p_target,p_file_name,p_file_type,p_file_digest,p_external,p_type,p_description,p_value,p_date,agent);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_oauth_reconcile_v1(uuid,uuid,text,uuid,text,text,text,text,text,text,numeric,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_oauth_reconcile_v1(uuid,uuid,text,uuid,text,text,text,text,text,text,numeric,date) TO authenticated;
--> statement-breakpoint
-- No OAuth binding, grant or client ID seeded here. Real account connection,
-- consent, membership and permission must be validated at activation.

-- Scoped ledger consultation, for comparing a statement to the selected account.
-- Date basis is obligation due date for entries and actual date for movements.
CREATE FUNCTION public.fin_mc_oauth_account_state_v1(p_context uuid,p_account uuid,p_kind text,p_from date,p_to date,p_limit integer DEFAULT 100,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE agent uuid; result jsonb;
BEGIN
 agent:=fin_mc_private.oauth_import_agent(p_context,p_account,p_kind);
 IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_to<p_from OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 300 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Recorte inválido' USING ERRCODE='22023'; END IF;
 SELECT jsonb_build_object('context_id',p_context,'account_id',p_account,'current_balance',a.current_balance::text,'from',p_from,'to',p_to,'limit',p_limit,'offset',p_offset,
 'entries',(SELECT coalesce(jsonb_agg(to_jsonb(e)),'[]'::jsonb) FROM (
 SELECT id,type,description,value::text,value_paid::text,due_date,payment_date,category_id,import_source,import_hash,import_transaction_date,is_conciliated
 FROM public.financial_entries WHERE context_id=p_context AND account_id=p_account AND lifecycle_status='active' AND due_date BETWEEN p_from AND p_to ORDER BY due_date,id LIMIT p_limit OFFSET p_offset) e),
 'movements',(SELECT coalesce(jsonb_agg(to_jsonb(m)),'[]'::jsonb) FROM (
 SELECT x.id,x.entry_id,e.type,x.value::text,x.movement_date,x.import_hash,x.import_external_id,x.import_source
 FROM public.financial_movements x JOIN public.financial_entries e ON e.id=x.entry_id AND e.context_id=x.context_id
 WHERE x.context_id=p_context AND x.account_id=p_account AND e.lifecycle_status='active' AND x.movement_date BETWEEN p_from AND p_to ORDER BY x.movement_date,x.id LIMIT p_limit OFFSET p_offset) m))
 INTO result FROM public.financial_accounts a WHERE a.id=p_account AND a.context_id=p_context;
 RETURN result;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_oauth_account_state_v1(uuid,uuid,text,date,date,integer,integer) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_oauth_account_state_v1(uuid,uuid,text,date,date,integer,integer) TO authenticated;
--> statement-breakpoint
