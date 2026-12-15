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
CREATE TABLE public.financial_context_members (
 context_id uuid NOT NULL REFERENCES public.financial_contexts(id),
 auth_user_id uuid NOT NULL REFERENCES auth.users(id),
 access_level text NOT NULL CHECK (access_level IN ('owner','editor','viewer')),
 active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(context_id, auth_user_id)
);
ALTER TABLE public.financial_contexts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_context_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.financial_contexts,public.financial_context_members FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.financial_contexts TO authenticated;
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
REVOKE ALL ON FUNCTION public.fin_mc_can_access(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fin_mc_can_access(uuid,boolean) TO authenticated;
CREATE POLICY fin_mc_context_select ON public.financial_contexts FOR SELECT TO authenticated USING (public.fin_mc_can_access(id,false));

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
-- Existing single-ID foreign keys are preserved. Composite keys add scope consistency.
ALTER TABLE public.financial_entries ADD CONSTRAINT fin_mc_entry_account_fk FOREIGN KEY(context_id,account_id) REFERENCES public.financial_accounts(context_id,id);
ALTER TABLE public.financial_entries ADD CONSTRAINT fin_mc_entry_category_fk FOREIGN KEY(context_id,category_id) REFERENCES public.financial_categories(context_id,id);
ALTER TABLE public.financial_entries ADD CONSTRAINT fin_mc_entry_parent_fk FOREIGN KEY(context_id,parent_entry_id) REFERENCES public.financial_entries(context_id,id) ON DELETE SET NULL (parent_entry_id);
ALTER TABLE public.financial_movements ADD CONSTRAINT fin_mc_movement_entry_fk FOREIGN KEY(context_id,entry_id) REFERENCES public.financial_entries(context_id,id) ON DELETE CASCADE;
ALTER TABLE public.financial_movements ADD CONSTRAINT fin_mc_movement_account_fk FOREIGN KEY(context_id,account_id) REFERENCES public.financial_accounts(context_id,id);

CREATE FUNCTION public.fin_mc_prevent_context_change() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.context_id IS DISTINCT FROM OLD.context_id THEN
  RAISE EXCEPTION 'Contexto financeiro imutável' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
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
ALTER TABLE public.financial_contexts DROP CONSTRAINT fin_mc_stage_a_context_gate;
