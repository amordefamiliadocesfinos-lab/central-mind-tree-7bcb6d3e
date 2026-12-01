-- E3: card purchases only. Laboratory candidate, no productive grants or migration.
-- Reuses canonical hash/admin helpers tested in FIN_E3_STATEMENT_AUTH_IDENTITY_CANDIDATE.
-- Unlike the generic cash writer, does not reference movement import metadata.
BEGIN;
CREATE SCHEMA fin_e3_card_private;
REVOKE ALL ON SCHEMA fin_e3_card_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE fin_e3_card_private.authorizations(
 actor_id uuid NOT NULL REFERENCES auth.users(id), account_id uuid NOT NULL REFERENCES public.financial_accounts(id),
 decision_ref text NOT NULL CHECK(btrim(decision_ref)<>''), expires_at timestamptz NOT NULL,
 enabled boolean NOT NULL DEFAULT false, PRIMARY KEY(actor_id,account_id)
);
ALTER TABLE fin_e3_card_private.authorizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_card_private.authorizations FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.fin_e3_card_writer_status_v1(p_account uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp
AS $$ SELECT jsonb_build_object('contract','fin-e3-card-v1','ready',false,'account_id',p_account) $$;
REVOKE ALL ON FUNCTION public.fin_e3_card_writer_status_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.fin_e3_import_card_purchases_v1(p_account uuid,p_file_name text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $card$
DECLARE r record; a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 approval fin_e3_card_private.authorizations%ROWTYPE; output jsonb:='[]'; n integer; m_before bigint;
 new_count integer:=0; before_entries bigint; item_id uuid; replay boolean;
BEGIN
 IF public.fin_e3_statement_admin_candidate() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 SELECT * INTO approval FROM fin_e3_card_private.authorizations WHERE actor_id=auth.uid() AND account_id=p_account AND enabled AND expires_at>clock_timestamp() FOR SHARE;
 IF approval.actor_id IS NULL THEN RAISE EXCEPTION 'protected card authorization required'; END IF;
 IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'invalid card batch'; END IF;
 n:=jsonb_array_length(p_rows);
 IF n NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid card batch size'; END IF;
 IF p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx' THEN RAISE EXCEPTION 'OFX filename required'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(type text,mode text,hash text,description text,external_id text,movement_date date,value numeric,category_id uuid,order_id uuid,entry_id uuid,movement_id uuid,contact_id uuid)
 WHERE type IS DISTINCT FROM 'pagar' OR mode IS DISTINCT FROM 'new' OR nullif(btrim(external_id),'') IS NULL OR length(external_id)>512 OR description IS NULL OR length(description)>1000 OR category_id IS NULL OR order_id IS NOT NULL OR entry_id IS NOT NULL OR movement_id IS NOT NULL OR contact_id IS NOT NULL
 OR hash IS DISTINCT FROM public.fin_e3_statement_hash_candidate(p_account,movement_date,value,'pagar',description,external_id)) THEN RAISE EXCEPTION 'invalid card purchase identity'; END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_rows) x(hash text))<>n THEN RAISE EXCEPTION 'duplicate card hash'; END IF;
 -- Protect the precheck from concurrent legacy writes. Do not wait; laboratory
 -- evidence does not prove the production latency or prevent later legacy writes.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'cartao' THEN RAISE EXCEPTION 'invalid card account'; END IF;
 SELECT count(*) INTO m_before FROM public.financial_movements;
 SELECT count(*) INTO before_entries FROM public.financial_entries;
 -- Validate every selected fact against the PREEXISTING ledger before inserting.
 -- Distinct valid FITIDs on same day/amount within a single OFX are not duplicates.
 -- Existing similar facts with different hashes are ambiguous across formats.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(hash text,description text,external_id text,movement_date date,value numeric,category_id uuid) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'invalid card category'; END IF;
  SELECT * INTO e FROM public.financial_entries WHERE import_hash=r.hash;
  IF e.id IS NOT NULL THEN
   IF e.account_id IS DISTINCT FROM p_account OR e.type<>'pagar' OR e.value<>r.value OR e.due_date<>r.movement_date OR e.lifecycle_status<>'active' OR e.import_source IS DISTINCT FROM 'extrato_cartao' THEN RAISE EXCEPTION 'card hash conflict'; END IF;
  ELSIF EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.account_id IS NOT DISTINCT FROM p_account AND z.type='pagar' AND z.lifecycle_status='active' AND z.due_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND z.value=r.value)
  THEN RAISE EXCEPTION 'possible existing card purchase requires review'; END IF;
 END LOOP;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(hash text,description text,external_id text,movement_date date,value numeric,category_id uuid) ORDER BY hash LOOP
  SELECT id INTO item_id FROM public.financial_entries WHERE import_hash=r.hash;
  replay:=item_id IS NOT NULL;
  IF NOT replay THEN
   INSERT INTO public.financial_entries(type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id)
   VALUES('pagar',r.description,r.value,0,r.movement_date,r.movement_date,p_account,r.category_id,'Compra no cartão — importada via extrato','extrato_cartao',p_file_name,'ofx',now(),auth.uid()::text,r.hash,r.hash)
   RETURNING id INTO item_id;
   IF NOT EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.id=item_id AND z.value=r.value AND z.value_paid=0 AND z.payment_date IS NULL AND NOT z.is_conciliated AND z.account_id=p_account AND z.category_id=r.category_id AND z.import_hash=r.hash) THEN RAISE EXCEPTION 'card purchase readback mismatch'; END IF;
   new_count:=new_count+1;
  END IF;
  output:=output||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'replayed',replay,'movement_id',NULL));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries)<>before_entries+new_count OR (SELECT count(*) FROM public.financial_movements)<>m_before OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'card batch changed cash or unexpected facts'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-card-v1','count',n,'new_count',new_count,'rows',output);
END $card$;
REVOKE ALL ON FUNCTION public.fin_e3_import_card_purchases_v1(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
-- No authorization seeded. Future production endpoint must use real session,
-- protected grant, native migration ledger, and verified role/ACL boundaries.
