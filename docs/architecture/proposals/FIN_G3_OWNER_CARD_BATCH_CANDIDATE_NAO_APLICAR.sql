-- #1523: LABORATORY CANDIDATE ONLY. NOT a native migration, no application in Core.
-- Separate ordinary card-purchase batch, not the existing general G3 grant.
-- No seed, no administrative approval or ACL changes to existing functions.
-- Owner/card authority must be separately reviewed and established through the competent channel.
CREATE TABLE fin_e3_card_private.owner_card_scopes(
 owner_id uuid NOT NULL REFERENCES auth.users(id),
 account_id uuid NOT NULL REFERENCES public.financial_accounts(id),
 authority_ref text NOT NULL CHECK(length(btrim(authority_ref)) BETWEEN 1 AND 500),
 enabled boolean NOT NULL DEFAULT false,
 valid_until timestamptz NOT NULL,
 PRIMARY KEY(owner_id,account_id)
);
ALTER TABLE fin_e3_card_private.owner_card_scopes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_card_private.owner_card_scopes FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE fin_e3_card_private.owner_card_batches(
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES auth.users(id),
 session_id uuid NOT NULL,
 account_id uuid NOT NULL REFERENCES public.financial_accounts(id),
 file_name text NOT NULL,
 rows jsonb NOT NULL,
 authority_ref text NOT NULL,
 requested_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 challenge_id uuid UNIQUE,
 challenge_factor_id uuid,
 challenge_bound_at timestamptz,
 CHECK((challenge_id IS NULL AND challenge_factor_id IS NULL AND challenge_bound_at IS NULL) OR
       (challenge_id IS NOT NULL AND challenge_factor_id IS NOT NULL AND challenge_bound_at IS NOT NULL)),
 mfa_epoch bigint,
 decided_at timestamptz,
 receipt jsonb,
 UNIQUE(owner_id,session_id,mfa_epoch),
 CHECK((receipt IS NULL AND mfa_epoch IS NULL AND decided_at IS NULL) OR
       (receipt IS NOT NULL AND mfa_epoch IS NOT NULL AND decided_at IS NOT NULL))
);
ALTER TABLE fin_e3_card_private.owner_card_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fin_e3_card_private.owner_card_batches FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX owner_card_batch_lookup ON fin_e3_card_private.owner_card_batches(owner_id,session_id,account_id,requested_at);
-- Internal writer copied from 0016 to preserve exact financial validation. This is
-- not exposed to any API role; review should consolidate the common body later if approved.
CREATE FUNCTION fin_e3_card_private.owner_batch_write(p_account uuid,p_file_name text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $card$
DECLARE r record; a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 output jsonb:='[]'; n integer; m_before bigint;
 new_count integer:=0; before_entries bigint; item_id uuid; replay boolean;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 -- Only the private caller below can invoke this function, after exact batch authorization.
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
   IF e.account_id IS DISTINCT FROM p_account OR e.type<>'pagar' OR e.value<>r.value OR coalesce(e.import_transaction_date,e.due_date)<>r.movement_date OR e.lifecycle_status<>'active' OR e.import_source IS DISTINCT FROM 'extrato_cartao' THEN RAISE EXCEPTION 'card hash conflict'; END IF;
  ELSIF EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.account_id IS NOT DISTINCT FROM p_account AND z.type='pagar' AND z.lifecycle_status='active' AND coalesce(z.import_transaction_date,z.due_date) BETWEEN r.movement_date-7 AND r.movement_date+7 AND z.value=r.value)
  THEN RAISE EXCEPTION 'possible existing card purchase requires review'; END IF;
 END LOOP;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(hash text,description text,external_id text,movement_date date,value numeric,category_id uuid) ORDER BY hash LOOP
  SELECT id INTO item_id FROM public.financial_entries WHERE import_hash=r.hash;
  replay:=item_id IS NOT NULL;
  IF NOT replay THEN
   INSERT INTO public.financial_entries(type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('pagar',r.description,r.value,0,r.movement_date,r.movement_date,p_account,r.category_id,'Compra no cartão — importada via extrato','extrato_cartao',p_file_name,'ofx',now(),auth.uid()::text,r.hash,r.hash,r.movement_date,r.movement_date)
   RETURNING id INTO item_id;
   IF NOT EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.id=item_id AND z.value=r.value AND z.value_paid=0 AND z.payment_date IS NULL AND NOT z.is_conciliated AND z.account_id=p_account AND z.category_id=r.category_id AND z.import_hash=r.hash) THEN RAISE EXCEPTION 'card purchase readback mismatch'; END IF;
   new_count:=new_count+1;
  END IF;
  output:=output||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'replayed',replay,'movement_id',NULL));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries)<>before_entries+new_count OR (SELECT count(*) FROM public.financial_movements)<>m_before OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'card batch changed cash or unexpected facts'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-card-v1','count',n,'new_count',new_count,'rows',output);
END $card$;
REVOKE ALL ON FUNCTION fin_e3_card_private.owner_batch_write(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.fin_g3_owner_card_status_candidate_v1(p_account uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('contract','fin-g3-owner-batch-candidate-v1','account_id',p_account,
 'ready',fin_e3_card_private.session_admin() IS TRUE AND EXISTS(
 SELECT 1 FROM fin_e3_card_private.owner_card_scopes g JOIN public.financial_accounts a ON a.id=g.account_id
 WHERE g.owner_id=auth.uid() AND g.account_id=p_account AND g.enabled AND g.valid_until>statement_timestamp() AND a.is_active AND a.type='cartao'))
$$;
CREATE FUNCTION public.fin_g3_owner_card_prepare_candidate_v1(p_id uuid,p_account uuid,p_file_name text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); sess uuid; g fin_e3_card_private.owner_card_scopes%ROWTYPE; q fin_e3_card_private.owner_card_batches%ROWTYPE; t timestamptz:=clock_timestamp();
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'owner session required'; END IF;
 sess:=(auth.jwt()->>'session_id')::uuid;
 -- One outstanding review per actor/session across every card, not just this card.
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-G3-owner-batch:'||actor::text||':'||sess::text,0));
 t:=clock_timestamp();
 SELECT * INTO g FROM fin_e3_card_private.owner_card_scopes WHERE owner_id=actor AND account_id=p_account AND enabled AND valid_until>t FOR SHARE;
 IF g.owner_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.financial_accounts a WHERE a.id=p_account AND a.is_active AND a.type='cartao') THEN RAISE EXCEPTION 'owner card scope required'; END IF;
 IF p_id IS NULL OR p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx' OR p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'invalid card batch'; END IF;
 IF jsonb_array_length(p_rows) NOT BETWEEN 1 AND 300 OR octet_length(p_rows::text)>500000 THEN RAISE EXCEPTION 'invalid card batch size'; END IF;

 SELECT * INTO q FROM fin_e3_card_private.owner_card_batches WHERE id=p_id FOR UPDATE;
 IF q.id IS NOT NULL THEN
  IF q.owner_id IS DISTINCT FROM actor OR q.session_id IS DISTINCT FROM sess OR q.account_id IS DISTINCT FROM p_account OR q.file_name IS DISTINCT FROM p_file_name OR q.rows IS DISTINCT FROM p_rows OR q.authority_ref IS DISTINCT FROM g.authority_ref THEN RAISE EXCEPTION 'owner batch conflict'; END IF;
  IF q.expires_at<=t OR q.receipt IS NOT NULL THEN RAISE EXCEPTION 'owner batch closed'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM fin_e3_card_private.owner_card_batches z WHERE z.owner_id=actor AND z.session_id=sess AND z.receipt IS NULL AND z.expires_at>t) THEN RAISE EXCEPTION 'another owner batch pending'; END IF;
  IF (SELECT count(*) FROM fin_e3_card_private.owner_card_batches WHERE owner_id=actor AND session_id=sess AND requested_at>t-interval '5 minutes')>=10 THEN RAISE EXCEPTION 'too many pending batches'; END IF;
  INSERT INTO fin_e3_card_private.owner_card_batches(id,owner_id,session_id,account_id,file_name,rows,authority_ref,requested_at,expires_at)
  VALUES(p_id,actor,sess,p_account,p_file_name,p_rows,g.authority_ref,t,least(g.valid_until,t+interval '10 minutes')) RETURNING * INTO q;
 END IF;
 RETURN jsonb_build_object('contract','fin-g3-owner-batch-candidate-v1','request_id',q.id,'account_id',q.account_id,'file_name',q.file_name,'rows',q.rows,'expires_at',q.expires_at);
END $$;
-- Native challenge evidence, not a transaction signature. Internal Auth catalog compatibility
-- must be independently validated against the deployed Auth service before any activation.
-- Never read OTP codes, MFA secrets, or expose Auth table contents.
CREATE FUNCTION fin_e3_card_private.bind_owner_challenge(p_id uuid,p_factor uuid,p_challenge uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $bind$
DECLARE actor uuid:=auth.uid(); sess uuid; q fin_e3_card_private.owner_card_batches%ROWTYPE; g fin_e3_card_private.owner_card_scopes%ROWTYPE; t timestamptz;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'owner session required'; END IF;
 sess:=(auth.jwt()->>'session_id')::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-G3-owner-batch:'||actor::text||':'||sess::text,0));
 SELECT * INTO q FROM fin_e3_card_private.owner_card_batches WHERE id=p_id AND owner_id=actor AND session_id=sess;
 IF q.id IS NULL THEN RAISE EXCEPTION 'owner batch unavailable'; END IF;
 SELECT * INTO g FROM fin_e3_card_private.owner_card_scopes WHERE owner_id=actor AND account_id=q.account_id AND enabled AND valid_until>clock_timestamp() FOR SHARE;
 IF g.owner_id IS NULL OR g.authority_ref IS DISTINCT FROM q.authority_ref THEN RAISE EXCEPTION 'owner card scope required'; END IF;
 SELECT * INTO q FROM fin_e3_card_private.owner_card_batches WHERE id=p_id AND owner_id=actor AND session_id=sess FOR UPDATE;
 t:=clock_timestamp();
 IF q.receipt IS NOT NULL OR q.expires_at<=t OR g.valid_until<=t THEN RAISE EXCEPTION 'owner batch closed'; END IF;
 IF q.challenge_id IS NOT NULL THEN
  IF q.challenge_id IS DISTINCT FROM p_challenge OR q.challenge_factor_id IS DISTINCT FROM p_factor THEN RAISE EXCEPTION 'owner challenge already bound'; END IF;
 ELSE
  IF p_challenge IS NULL OR p_factor IS NULL OR NOT EXISTS(
    SELECT 1 FROM auth.mfa_challenges c JOIN auth.mfa_factors f ON f.id=c.factor_id
    WHERE c.id=p_challenge AND c.factor_id=p_factor AND f.user_id=actor AND f.factor_type='totp' AND f.status='verified'
      AND c.created_at>=q.requested_at AND c.created_at<=t AND c.verified_at IS NULL)
  THEN RAISE EXCEPTION 'fresh unverified owner challenge required'; END IF;
  IF EXISTS(SELECT 1 FROM fin_e3_card_private.owner_card_batches z WHERE z.challenge_id=p_challenge)
  THEN RAISE EXCEPTION 'owner challenge already used'; END IF;
  UPDATE fin_e3_card_private.owner_card_batches SET challenge_id=p_challenge,challenge_factor_id=p_factor,challenge_bound_at=t WHERE id=q.id;
 END IF;
 RETURN jsonb_build_object('contract','fin-g3-owner-challenge-candidate-v1','request_id',p_id,'challenge_id',p_challenge,'factor_id',p_factor);
END $bind$;
REVOKE ALL ON FUNCTION fin_e3_card_private.bind_owner_challenge(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fin_e3_card_private.bind_owner_challenge(uuid,uuid,uuid) TO authenticated;
CREATE FUNCTION public.fin_g3_owner_card_bind_candidate_v1(p_id uuid,p_factor uuid,p_challenge uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $bind_api$
 SELECT fin_e3_card_private.bind_owner_challenge(p_id,p_factor,p_challenge)
$bind_api$;
REVOKE ALL ON FUNCTION public.fin_g3_owner_card_bind_candidate_v1(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_g3_owner_card_bind_candidate_v1(uuid,uuid,uuid) TO authenticated;

CREATE FUNCTION public.fin_g3_owner_card_confirm_candidate_v1(p_id uuid,p_confirm boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=auth.uid(); sess uuid; q fin_e3_card_private.owner_card_batches%ROWTYPE; g fin_e3_card_private.owner_card_scopes%ROWTYPE; t timestamptz; proof bigint; amr jsonb; result jsonb;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true OR p_confirm IS DISTINCT FROM true THEN RAISE EXCEPTION 'explicit owner confirmation required'; END IF;
 sess:=(auth.jwt()->>'session_id')::uuid;
 -- Same per-session serialization as preparation; a second batch cannot compete for a proof.
 PERFORM pg_advisory_xact_lock(hashtextextended('FIN-G3-owner-batch:'||actor::text||':'||sess::text,0));
 -- Scope first, then batch: same lock ordering as preparation.
 SELECT * INTO q FROM fin_e3_card_private.owner_card_batches WHERE id=p_id AND owner_id=actor AND session_id=sess;
 IF q.id IS NULL THEN RAISE EXCEPTION 'owner batch unavailable'; END IF;
 SELECT * INTO g FROM fin_e3_card_private.owner_card_scopes WHERE owner_id=actor AND account_id=q.account_id AND enabled AND valid_until>clock_timestamp() FOR SHARE;
 IF g.owner_id IS NULL OR g.authority_ref IS DISTINCT FROM q.authority_ref THEN RAISE EXCEPTION 'owner card scope required'; END IF;
 SELECT * INTO q FROM fin_e3_card_private.owner_card_batches WHERE id=p_id AND owner_id=actor AND session_id=sess FOR UPDATE;
 IF q.id IS NULL THEN RAISE EXCEPTION 'owner batch unavailable'; END IF;
 IF q.receipt IS NOT NULL THEN RETURN q.receipt; END IF;
 t:=clock_timestamp();
 IF q.expires_at<=t OR g.valid_until<=t THEN RAISE EXCEPTION 'owner batch expired'; END IF;
 amr:=auth.jwt()->'amr';
 IF auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR jsonb_typeof(amr) IS DISTINCT FROM 'array'
 OR NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=actor AND f.factor_type='totp' AND f.status='verified') THEN RAISE EXCEPTION 'fresh owner authentication required'; END IF;
 SELECT max((v->>'timestamp')::bigint) INTO proof FROM jsonb_array_elements(amr) v WHERE v->>'method'='totp' AND v->>'timestamp' ~ '^[0-9]{1,12}$';
 IF proof IS NULL OR proof<=extract(epoch FROM q.requested_at) OR proof>extract(epoch FROM t) OR proof<=extract(epoch FROM t)-300 THEN RAISE EXCEPTION 'fresh owner authentication required'; END IF;
 IF EXISTS(SELECT 1 FROM fin_e3_card_private.owner_card_batches z WHERE z.owner_id=actor AND z.session_id=sess AND z.mfa_epoch=proof) THEN RAISE EXCEPTION 'owner authentication already used'; END IF;
 -- A different successful MFA challenge is not evidence for this batch.
 IF q.challenge_id IS NULL OR NOT EXISTS(
  SELECT 1 FROM auth.mfa_challenges c JOIN auth.mfa_factors f ON f.id=c.factor_id
  WHERE c.id=q.challenge_id AND c.factor_id=q.challenge_factor_id AND f.user_id=actor AND f.factor_type='totp' AND f.status='verified'
  AND c.created_at>=q.requested_at AND c.created_at<=q.challenge_bound_at
  AND c.verified_at>=q.challenge_bound_at AND c.verified_at<=t AND c.verified_at>t-interval '5 minutes'
  AND abs(extract(epoch FROM c.verified_at)-proof)<=5)
 THEN RAISE EXCEPTION 'bound owner challenge not verified'; END IF;
 -- Defense in depth against competing live requests, including imported historical test rows.
 IF EXISTS(SELECT 1 FROM fin_e3_card_private.owner_card_batches z WHERE z.owner_id=actor AND z.session_id=sess AND z.id<>q.id AND z.receipt IS NULL AND z.expires_at>t) THEN RAISE EXCEPTION 'another owner batch pending'; END IF;
 -- A native verified challenge is narrower than session AMR, but is not a transaction signature.
 -- The Auth challenge catalog does not itself identify a session. This candidate stays
 -- laboratory-only pending independent validation of session isolation and native Auth semantics.
 -- Atomic: reserve the proof and write the exact stored batch; any failure rolls back.
 UPDATE fin_e3_card_private.owner_card_batches SET mfa_epoch=proof,decided_at=t,receipt=jsonb_build_object('pending',true) WHERE id=q.id;
 result:=fin_e3_card_private.owner_batch_write(q.account_id,q.file_name,q.rows);
 result:=result||jsonb_build_object('request_id',q.id,'authorization','owner-batch');
 UPDATE fin_e3_card_private.owner_card_batches SET receipt=result WHERE id=q.id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.fin_g3_owner_card_status_candidate_v1(uuid),public.fin_g3_owner_card_prepare_candidate_v1(uuid,uuid,text,jsonb),public.fin_g3_owner_card_confirm_candidate_v1(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fin_g3_owner_card_status_candidate_v1(uuid),public.fin_g3_owner_card_prepare_candidate_v1(uuid,uuid,text,jsonb),public.fin_g3_owner_card_confirm_candidate_v1(uuid,boolean) TO authenticated;
-- Existing G3 tables, authorization requests, residual review, cash writers and ACL remain unchanged.
