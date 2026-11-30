-- U03.2 candidate only. No production receipt issuer, no cutover approval.
-- Receipt is independent of the requesting operator. A URL typed into a form
-- cannot authorize finalization. No application role may insert a receipt.
CREATE TABLE shopee_engine_private.cutover_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),
 generation integer NOT NULL CHECK(generation>0),
 policy_revision integer NOT NULL CHECK(policy_revision>0),
 history_cutoff bigint NOT NULL CHECK(history_cutoff>0),
 runtime_digest text NOT NULL CHECK(runtime_digest ~ '^[a-f0-9]{64}$'),
 evidence_ref text NOT NULL CHECK(length(evidence_ref) BETWEEN 1 AND 300 AND evidence_ref ~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$'),
 verified_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>verified_at AND expires_at<=verified_at+interval '15 minutes'),
 UNIQUE(channel_account_id,generation)
);
ALTER TABLE shopee_engine_private.cutover_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_engine_private.cutover_receipts FROM PUBLIC,anon,authenticated,service_role,d11_policy_author;
GRANT SELECT ON shopee_engine_private.cutover_receipts TO d11_policy_author;
CREATE POLICY engine_receipt_author_read ON shopee_engine_private.cutover_receipts FOR SELECT TO d11_policy_author USING(true);
-- Only metadata needed for drain checks, never ciphertext.
GRANT SELECT(channel_account_id,state) ON shopee_engine_private.refresh_attempts TO d11_policy_author;
GRANT SELECT(channel_account_id,state) ON public.shopee_shipping_arrangement_attempts,public.shopee_shipping_document_attempts,public.shopee_cycle_orders TO d11_policy_author;
CREATE POLICY engine_refresh_author_read ON shopee_engine_private.refresh_attempts FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY engine_ship_author_read ON public.shopee_shipping_arrangement_attempts FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY engine_label_author_read ON public.shopee_shipping_document_attempts FOR SELECT TO d11_policy_author USING(true);
CREATE POLICY engine_queue_author_read ON public.shopee_cycle_orders FOR SELECT TO d11_policy_author USING(true);
GRANT EXECUTE ON FUNCTION public.read_shopee_cycle_policy(uuid),public.admit_shopee_cycle_policy(uuid,text) TO d11_policy_author;
-- State cursor adjustment is allowed only via the finalizer below. Existing
-- policy-author role has no login; no user or role membership is added.
GRANT UPDATE(time_from,time_to,cursor,d11_next_discovery) ON public.shopee_cycle_state TO d11_policy_author;
CREATE POLICY engine_state_cutover_update ON public.shopee_cycle_state FOR UPDATE TO d11_policy_author
 USING(public.read_shopee_engine_scope(channel_account_id)->>'mode'='transitioning')
 WITH CHECK(public.read_shopee_engine_scope(channel_account_id)->>'mode'='transitioning' AND lease_id IS NULL
 AND lease_expires_at IS NULL AND candidate_order_sn IS NULL AND cursor IS NULL);
CREATE POLICY engine_author_finish ON shopee_engine_private.transitions FOR INSERT TO d11_policy_author
 WITH CHECK(authorized_by=(SELECT d11_policy_private.request_actor()) AND from_mode='transitioning' AND to_mode='d11'
 AND EXISTS(SELECT 1 FROM shopee_engine_private.cutover_receipts q
 WHERE q.channel_account_id=transitions.channel_account_id AND q.generation=transitions.generation-1
 AND q.evidence_ref=transitions.drain_evidence_ref AND q.expires_at>clock_timestamp()));

CREATE FUNCTION d11_policy_private.finish_engine_transition(
 p_account uuid,p_expected_generation integer,p_request uuid,p_receipt uuid,p_evidence text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=d11_policy_private.request_actor(); s jsonb; p jsonb; v public.shopee_cycle_state%ROWTYPE;
 q shopee_engine_private.cutover_receipts%ROWTYPE; prior shopee_engine_private.transitions%ROWTYPE; n bigint; epoch_now bigint;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities WHERE auth_user_id=actor
 AND capability='shopee_manage_cycle_policy' AND active AND revoked_at IS NULL)
 OR (SELECT count(*) FROM public.app_users WHERE auth_user_id=actor AND is_active)<>1
 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 IF p_account IS NULL OR p_account NOT IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
 OR p_expected_generation IS NULL OR p_expected_generation NOT BETWEEN 1 AND 2147483646
 OR p_request IS NULL OR p_receipt IS NULL OR p_evidence IS NULL OR length(p_evidence) NOT BETWEEN 1 AND 300
 OR p_evidence !~ '^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]*$'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','account_state_missing'); END IF;
 PERFORM 1 FROM public.app_admin_capabilities WHERE auth_user_id=actor AND capability='shopee_manage_cycle_policy'
 AND active AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 PERFORM 1 FROM public.app_users WHERE auth_user_id=actor AND is_active FOR SHARE;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 s:=public.read_shopee_engine_scope(p_account);
 IF s IS NULL THEN RETURN jsonb_build_object('status','account_refused'); END IF;
 SELECT * INTO q FROM shopee_engine_private.cutover_receipts WHERE id=p_receipt AND channel_account_id=p_account
 AND generation=p_expected_generation;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','drain_receipt_required'); END IF;
 SELECT * INTO prior FROM shopee_engine_private.transitions WHERE request_id=p_request;
 IF FOUND THEN
 IF prior.channel_account_id=p_account AND prior.authorized_by=actor AND prior.generation=p_expected_generation+1
 AND prior.to_mode='d11' AND prior.evidence_ref=p_evidence AND prior.drain_evidence_ref=q.evidence_ref
 THEN RETURN jsonb_build_object('status','already_recorded','generation',prior.generation,'current_mode',s->>'mode'); END IF;
 RETURN jsonb_build_object('status','request_collision');
 END IF;
 IF s->>'mode' IS DISTINCT FROM 'transitioning' OR (s->>'generation')::integer<>p_expected_generation
 THEN RETURN jsonb_build_object('status','generation_conflict'); END IF;
 IF q.verified_at>clock_timestamp() OR q.expires_at<=clock_timestamp()
 OR NOT EXISTS(SELECT 1 FROM shopee_engine_private.transitions t WHERE t.channel_account_id=p_account
 AND t.generation=p_expected_generation AND t.to_mode='transitioning' AND t.recorded_at<=q.verified_at)
 THEN RETURN jsonb_build_object('status','drain_receipt_expired_or_stale'); END IF;
 IF v.lease_id IS NOT NULL OR v.lease_expires_at IS NOT NULL OR v.candidate_order_sn IS NOT NULL OR v.halted_code IS NOT NULL
 OR EXISTS(SELECT 1 FROM shopee_engine_private.refresh_attempts WHERE channel_account_id=p_account AND state IN ('claimed','uncertain'))
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=p_account AND state='claimed')
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts WHERE channel_account_id=p_account AND state='claimed')
 OR EXISTS(SELECT 1 FROM public.shopee_cycle_orders WHERE channel_account_id=p_account AND state='pending')
 THEN RETURN jsonb_build_object('status','drain_not_complete'); END IF;
 p:=public.admit_shopee_cycle_policy(p_account,'discover');
 epoch_now:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF p IS NULL OR (p->>'revision')::integer IS DISTINCT FROM q.policy_revision
 OR (p->>'history_cutoff')::bigint IS DISTINCT FROM q.history_cutoff
 OR q.history_cutoff NOT BETWEEN epoch_now-86400 AND epoch_now-31
 THEN RETURN jsonb_build_object('status','policy_cutoff_refused'); END IF;
 -- Keep every order, claim and mapping. Only the now-drained discovery
 -- cursor is reset, to a bounded current window strictly after the cutoff.
 UPDATE public.shopee_cycle_state SET time_from=q.history_cutoff,time_to=epoch_now-30,
 cursor=NULL,d11_next_discovery=true,updated_at=clock_timestamp() WHERE channel_account_id=p_account;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'cursor reset refused' USING ERRCODE='23514'; END IF;
 INSERT INTO shopee_engine_private.transitions(channel_account_id,generation,shop_id,partner_id,from_mode,to_mode,
 request_id,authorized_by,evidence_ref,drain_evidence_ref)
 VALUES(p_account,p_expected_generation+1,(s->>'shop_id')::bigint,(s->>'partner_id')::bigint,'transitioning','d11',
 p_request,actor,p_evidence,q.evidence_ref);
 RETURN jsonb_build_object('status','recorded','generation',p_expected_generation+1,'current_mode','d11');
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('status','request_collision');
 WHEN check_violation OR foreign_key_violation THEN RETURN jsonb_build_object('status','transition_refused');
END $$;
REVOKE ALL ON FUNCTION d11_policy_private.finish_engine_transition(uuid,integer,uuid,uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION d11_policy_private.finish_engine_transition(uuid,integer,uuid,uuid,text) TO authenticated;
-- PG16+ non-superuser migrator: only temporary SET, never INHERIT.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT d11_policy_author TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA d11_policy_private TO d11_policy_author;
ALTER FUNCTION d11_policy_private.finish_engine_transition(uuid,integer,uuid,uuid,text) OWNER TO d11_policy_author;
REVOKE CREATE ON SCHEMA d11_policy_private FROM d11_policy_author;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR d11_policy_author FROM %I',current_user);
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;
CREATE FUNCTION public.finish_shopee_engine_transition(p_account uuid,p_expected_generation integer,p_request uuid,p_receipt uuid,p_evidence text)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN auth.uid() IS NOT NULL AND auth.uid()=d11_policy_private.request_actor()
 THEN d11_policy_private.finish_engine_transition($1,$2,$3,$4,$5)
 ELSE jsonb_build_object('status','author_refused') END;
$$;
REVOKE ALL ON FUNCTION public.finish_shopee_engine_transition(uuid,integer,uuid,uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.finish_shopee_engine_transition(uuid,integer,uuid,uuid,text) TO authenticated;
-- Rollback-to-legacy authoring remains OFF until legacy cutoffs/fences exist.
-- No receipt issuer or deployment is authorized here. Tests synthesize proof.
