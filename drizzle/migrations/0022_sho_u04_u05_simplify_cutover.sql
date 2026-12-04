-- SHO U04/U05: remove the independent cutover receipt requirement.
-- Existing authenticated writer, generation, state lock, operational drain,
-- policy admission, cutoff and effect claims remain. Disable old external
-- writers and verify no in-flight calls before finalization.
-- Keep the existing five-argument RPC for rolling UI compatibility;
-- p_receipt is now ignored, callers supply NULL. No receipt is created.
ALTER TABLE shopee_engine_private.transitions DROP CONSTRAINT transitions_check;
ALTER TABLE shopee_engine_private.transitions ADD CONSTRAINT transitions_check CHECK (
 (from_mode IN ('legacy','d11') AND to_mode='transitioning' AND drain_evidence_ref IS NULL)
 OR (from_mode='transitioning' AND to_mode='d11')
 OR (from_mode='transitioning' AND to_mode='legacy' AND drain_evidence_ref IS NOT NULL)
);
ALTER POLICY engine_author_finish ON shopee_engine_private.transitions
 WITH CHECK(authorized_by=(SELECT d11_policy_private.request_actor()) AND from_mode='transitioning'
 AND to_mode='d11' AND drain_evidence_ref IS NULL);
-- Replace the existing restricted functions under their existing owner.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'unexpected existing executor membership'; END IF;
  EXECUTE format('GRANT d11_policy_author TO %I WITH INHERIT FALSE, SET TRUE',current_user);
 END IF;
END $$;
GRANT CREATE ON SCHEMA d11_policy_private TO d11_policy_author;
SET LOCAL ROLE d11_policy_author;
CREATE OR REPLACE FUNCTION d11_policy_private.finish_engine_transition(
 p_account uuid,p_expected_generation integer,p_request uuid,p_receipt uuid,p_evidence text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=d11_policy_private.request_actor(); s jsonb; p jsonb; v public.shopee_cycle_state%ROWTYPE;
 prior shopee_engine_private.transitions%ROWTYPE; n bigint; epoch_now bigint;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities WHERE auth_user_id=actor
 AND capability='shopee_manage_cycle_policy' AND active AND revoked_at IS NULL)
 OR (SELECT count(*) FROM public.app_users WHERE auth_user_id=actor AND is_active)<>1
 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 IF p_account IS NULL OR p_account NOT IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892')
 OR p_expected_generation IS NULL OR p_expected_generation NOT BETWEEN 1 AND 2147483646
 OR p_request IS NULL OR p_evidence IS NULL OR length(p_evidence) NOT BETWEEN 1 AND 300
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
 SELECT * INTO prior FROM shopee_engine_private.transitions WHERE request_id=p_request;
 IF FOUND THEN
 IF prior.channel_account_id=p_account AND prior.authorized_by=actor AND prior.generation=p_expected_generation+1
 AND prior.to_mode='d11' AND prior.evidence_ref=p_evidence
 THEN RETURN jsonb_build_object('status','already_recorded','generation',prior.generation,'current_mode',s->>'mode'); END IF;
 RETURN jsonb_build_object('status','request_collision');
 END IF;
 IF s->>'mode' IS DISTINCT FROM 'transitioning' OR (s->>'generation')::integer<>p_expected_generation
 THEN RETURN jsonb_build_object('status','generation_conflict'); END IF;
 IF v.lease_id IS NOT NULL OR v.lease_expires_at IS NOT NULL OR v.candidate_order_sn IS NOT NULL OR v.halted_code IS NOT NULL
 OR EXISTS(SELECT 1 FROM shopee_engine_private.refresh_attempts WHERE channel_account_id=p_account AND state IN ('claimed','uncertain'))
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=p_account AND state='claimed')
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts WHERE channel_account_id=p_account AND state='claimed')
 OR EXISTS(SELECT 1 FROM public.shopee_cycle_orders WHERE channel_account_id=p_account AND state='pending')
 THEN RETURN jsonb_build_object('status','drain_not_complete'); END IF;
 p:=public.admit_shopee_cycle_policy(p_account,'discover');
 epoch_now:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF p IS NULL OR (p->>'revision')::integer IS NULL
 OR NOT coalesce((p->>'history_cutoff')::bigint BETWEEN epoch_now-86400 AND epoch_now-31,false)
 THEN RETURN jsonb_build_object('status','policy_cutoff_refused'); END IF;
 -- Keep every order, claim and mapping. Only the now-drained discovery
 -- cursor is reset, to a bounded current window strictly after the cutoff.
 UPDATE public.shopee_cycle_state SET time_from=(p->>'history_cutoff')::bigint,time_to=epoch_now-30,
 cursor=NULL,d11_next_discovery=true,updated_at=clock_timestamp() WHERE channel_account_id=p_account;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'cursor reset refused' USING ERRCODE='23514'; END IF;
 INSERT INTO shopee_engine_private.transitions(channel_account_id,generation,shop_id,partner_id,from_mode,to_mode,
 request_id,authorized_by,evidence_ref,drain_evidence_ref)
 VALUES(p_account,p_expected_generation+1,(s->>'shop_id')::bigint,(s->>'partner_id')::bigint,'transitioning','d11',
 p_request,actor,p_evidence,NULL);
 RETURN jsonb_build_object('status','recorded','generation',p_expected_generation+1,'current_mode','d11');
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('status','request_collision');
 WHEN check_violation OR foreign_key_violation THEN RETURN jsonb_build_object('status','transition_refused');
END $$;

CREATE OR REPLACE FUNCTION d11_policy_private.read_engine_admin_accounts()
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=d11_policy_private.request_actor(); rows jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admin_capabilities WHERE auth_user_id=actor
 AND capability='shopee_manage_cycle_policy' AND active AND revoked_at IS NULL)
 OR (SELECT count(*) FROM public.app_users WHERE auth_user_id=actor AND is_active)<>1
 THEN RETURN jsonb_build_object('status','author_refused'); END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,
 'mode',coalesce(s.scope->>'mode','unknown'),'generation',(s.scope->>'generation')::integer,
 'shop_id',(s.scope->>'shop_id')::bigint,'policy_revision',p.revision,'enabled',p.enabled,'paused',p.paused,
 'expires_at',p.expires_at,'history_cutoff',p.history_cutoff,
 'fiscal_mode',p.fiscal_mode,'shipping_mode',p.shipping_mode,
 'lease_present',v.lease_id IS NOT NULL,'halted',v.halted_code IS NOT NULL,
 'pending_orders',coalesce(qs.pending,0),'open_refresh',coalesce(rs.open_count,0),
 'open_ship',coalesce(ss.open_count,0),'open_label',coalesce(ls.open_count,0),
 'access_current',coalesce(c.access_token_expires_at>clock_timestamp(),false),
 'refresh_current',coalesce(c.refresh_token_expires_at>clock_timestamp(),false),
 'authorization_current',coalesce(c.authorization_expires_at>clock_timestamp(),false)
 ) ORDER BY a.name),'[]'::jsonb) INTO rows
 FROM public.channel_accounts a JOIN public.digital_platforms d ON d.id=a.platform_id
 CROSS JOIN LATERAL(SELECT public.read_shopee_engine_scope(a.id) AS scope) s
 LEFT JOIN LATERAL(SELECT revision,enabled,paused,expires_at,history_cutoff,fiscal_mode,shipping_mode
 FROM public.shopee_cycle_policy_revisions WHERE channel_account_id=a.id ORDER BY revision DESC LIMIT 1)p ON true
 LEFT JOIN LATERAL(SELECT access_token_expires_at,refresh_token_expires_at,authorization_expires_at
 FROM public.shopee_oauth_connections WHERE channel_account_id=a.id AND environment='live'
 AND s.scope IS NOT NULL LIMIT 1)c ON true
 LEFT JOIN public.shopee_cycle_state v ON v.channel_account_id=a.id
 LEFT JOIN LATERAL(SELECT count(*) AS pending FROM public.shopee_cycle_orders WHERE channel_account_id=a.id AND state='pending')qs ON true
 LEFT JOIN LATERAL(SELECT count(*) AS open_count FROM shopee_engine_private.refresh_attempts WHERE channel_account_id=a.id AND state IN ('claimed','uncertain'))rs ON true
 LEFT JOIN LATERAL(SELECT count(*) AS open_count FROM public.shopee_shipping_arrangement_attempts WHERE channel_account_id=a.id AND state='claimed')ss ON true
 LEFT JOIN LATERAL(SELECT count(*) AS open_count FROM public.shopee_shipping_document_attempts WHERE channel_account_id=a.id AND state='claimed')ls ON true
 WHERE a.is_active AND d.is_active AND d.group_type='marketplace' AND d.parent_id IS NULL AND lower(d.name) LIKE 'shopee%';
 RETURN jsonb_build_object('status','ok','accounts',rows,'checked_at',clock_timestamp());
END $$;

RESET ROLE;
REVOKE CREATE ON SCHEMA d11_policy_private FROM d11_policy_author;
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
  EXECUTE format('REVOKE SET OPTION FOR d11_policy_author FROM %I',current_user);
  IF pg_has_role(current_user,'d11_policy_author','SET') OR pg_has_role(current_user,'d11_policy_author','USAGE') THEN RAISE EXCEPTION 'migration membership retained'; END IF;
 END IF;
END $$;
CREATE OR REPLACE FUNCTION public.finish_shopee_engine_transition(p_account uuid,p_expected_generation integer,p_request uuid,p_receipt uuid,p_evidence text)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN auth.uid() IS NOT NULL AND auth.uid()=d11_policy_private.request_actor()
 THEN d11_policy_private.finish_engine_transition($1,$2,$3,NULL::uuid,$5)
 ELSE jsonb_build_object('status','author_refused') END;
$$;

NOTIFY pgrst, 'reload schema';
