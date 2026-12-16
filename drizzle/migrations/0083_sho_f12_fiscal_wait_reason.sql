-- F01/F02: persist bounded fiscal diagnostic without changing claim authority or cadence.
ALTER TABLE public.shopee_cycle_orders DROP CONSTRAINT shopee_cycle_orders_d11_progress_reason_check;
ALTER TABLE public.shopee_cycle_orders ADD CONSTRAINT shopee_cycle_orders_d11_progress_reason_check CHECK (d11_progress_reason IN ('baseline_recorded','progress_observed','buyer_pickup_pending','external_release_pending','reconciliation_pending','effect_pending','preflight_pending','fiscal_wait_pending'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.finish_shopee_d11_preflight(p_account uuid, p_lease uuid, p_revision integer, p_candidate text, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_cycle_state%ROWTYPE; e jsonb; o uuid; pkg text; key text; n bigint;
 result jsonb; progress jsonb; prior public.shopee_cycle_orders%ROWTYPE; streak integer; reason text; delay_minutes integer;
BEGIN
 IF p_account IS NULL OR p_lease IS NULL OR p_revision IS NULL OR p_revision<1
   
   OR p_code IS NULL OR p_code NOT IN ('d11_preflight_verified_existing','d11_preflight_no_candidate',
     'd11_preflight_scope_refused','d11_preflight_budget_exhausted','d11_preflight_observation_refused',
     'd11_preflight_reconciliation_refused','d11_preflight_unavailable','d11_intake_written',
     'd11_effect_pending','invoice_pending_in_seller_center','fiscal_not_confirmed_by_shopee','fiscal_review_required','fiscal_profile_not_configured','d11_effect_requires_review','d11_label_available','d11_oauth_refreshed','d11_oauth_refresh_not_admitted','cycle_refresh_or_discovery_uncertain')
   OR (p_code NOT IN ('d11_oauth_refreshed','d11_oauth_refresh_not_admitted','cycle_refresh_or_discovery_uncertain')
      AND ((p_candidate IS NULL) IS DISTINCT FROM (p_code='d11_preflight_no_candidate')))
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR v.lease_id IS DISTINCT FROM p_lease OR v.lease_policy_revision IS DISTINCT FROM p_revision
   OR v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp()
   OR v.candidate_order_sn IS DISTINCT FROM p_candidate
 THEN RETURN jsonb_build_object('status','stale_lease'); END IF;
 IF p_code='d11_intake_written' AND NOT EXISTS(SELECT 1 FROM public.orders WHERE channel_account_id=p_account AND channel='shopee'
  AND order_number=p_candidate AND sale_origin='shopee_open_platform' AND deleted_at IS NULL)
 THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
 -- Release remains possible after policy pause. Cannot reset blocked/complete work.
 IF p_candidate IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders
   WHERE channel_account_id=p_account AND order_sn=p_candidate AND state='pending')
 THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
 -- Refresh is a separate round and preserves the next discovery turn. An
 -- uncertain rotation halts this account using the existing cycle contract.
 IF p_code IN ('d11_oauth_refreshed','d11_oauth_refresh_not_admitted','cycle_refresh_or_discovery_uncertain') THEN
  RETURN public.finish_shopee_cycle(p_account,p_lease,NULL,p_candidate,'pending',p_code);
 END IF;
 -- A completed processing turn gives discovery its next turn. This is the
 -- existing account state, not a new scheduler or a new queue.
 -- Complete only the integration queue, never the physical separation.
 IF p_code='d11_label_available' THEN
  e:=public.read_shopee_cycle_observation(p_account,p_lease,p_revision,'label');
  IF e IS NULL OR e->>'order_sn' IS DISTINCT FROM p_candidate
   OR e#>>'{payload,response,order_list,0,order_status}' IS DISTINCT FROM 'PROCESSED'
   OR e#>>'{payload,response,order_list,0,package_list,0,logistics_status}' IS DISTINCT FROM 'LOGISTICS_REQUEST_CREATED'
  THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
  pkg:=e#>>'{payload,response,order_list,0,package_list,0,package_number}';
  IF coalesce(pkg,'') !~ '^[A-Za-z0-9_-]{1,100}$' THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
  SELECT count(*) INTO n FROM public.orders WHERE channel_account_id=p_account AND channel='shopee' AND order_number=p_candidate;
  IF n<>1 THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
  SELECT id INTO o FROM public.orders WHERE channel_account_id=p_account AND channel='shopee' AND order_number=p_candidate
   AND sale_origin='shopee_open_platform' AND deleted_at IS NULL AND status NOT IN ('cancelado','finalizado')
   AND operational_status IN ('todo','preparing') FOR SHARE;
  IF o IS NULL THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
  key:=encode(sha256(convert_to(p_account::text||':'||(e->>'shop_id')||':'||p_candidate||':'||pkg,'UTF8')),'hex');
  SELECT count(*) INTO n FROM public.order_documents WHERE order_id=o AND document_type='shipping_label'
   AND source='shopee_open_platform' AND storage_bucket='shopee-labels'
   AND storage_path=o::text||'/shopee-'||key||'.pdf' AND mime_type='application/pdf'
   AND file_size BETWEEN 16 AND 4194304;
  IF n<>1 THEN RETURN jsonb_build_object('status','candidate_refused'); END IF;
  UPDATE public.shopee_cycle_state SET d11_next_discovery=true WHERE channel_account_id=p_account;
  RETURN public.finish_shopee_cycle(p_account,p_lease,NULL,p_candidate,'complete',p_code);
 END IF;
 UPDATE public.shopee_cycle_state SET d11_next_discovery=true WHERE channel_account_id=p_account;
 IF p_code='d11_effect_requires_review' THEN
  RETURN public.finish_shopee_cycle(p_account,p_lease,NULL,p_candidate,'blocked',p_code);
 END IF;
 result:=public.finish_shopee_cycle(p_account,p_lease,NULL,p_candidate,'pending',p_code);
 -- The original fenced release succeeded. Same transaction still holds account lock.
 IF result->>'status'='finished' AND p_candidate IS NOT NULL THEN
  SELECT * INTO prior FROM public.shopee_cycle_orders WHERE channel_account_id=p_account AND order_sn=p_candidate FOR UPDATE;
  progress:=shopee_engine_private.d11_progress_evidence(p_account,p_candidate);
  IF p_code='d11_intake_written' OR prior.d11_progress_hash IS DISTINCT FROM progress->>'hash' THEN
   streak:=0; reason:=CASE WHEN prior.d11_progress_hash IS NULL AND p_code<>'d11_intake_written' THEN 'baseline_recorded' ELSE 'progress_observed' END; delay_minutes:=0;
  ELSE
   streak:=least(prior.d11_no_progress_count+1,1000);
   reason:=CASE WHEN p_code='d11_effect_pending' AND lower(trim(coalesce(progress->>'carrier','')))='retirada pelo comprador' THEN 'buyer_pickup_pending'
     WHEN progress->>'logistics_status'='LOGISTICS_NOT_START' AND progress->>'order_status'='READY_TO_SHIP' THEN 'external_release_pending'
     WHEN p_code='d11_preflight_reconciliation_refused' THEN 'reconciliation_pending'
     WHEN p_code='d11_effect_pending' THEN 'effect_pending' ELSE 'preflight_pending' END;
   delay_minutes:=CASE streak WHEN 1 THEN 2 WHEN 2 THEN 5 WHEN 3 THEN 10 ELSE 15 END;
   IF reason='buyer_pickup_pending' AND streak>=4 THEN delay_minutes:=30; END IF;
  END IF;
  -- Fiscal outcomes are scheduling diagnostics only, never effect authorization.
  IF p_code IN ('invoice_pending_in_seller_center','fiscal_not_confirmed_by_shopee','fiscal_review_required','fiscal_profile_not_configured') THEN
   reason:='fiscal_wait_pending';
  END IF;
  UPDATE public.shopee_cycle_orders SET d11_progress_hash=progress->>'hash',d11_progress_reason=reason,
   d11_no_progress_count=streak,d11_next_check_at=CASE WHEN delay_minutes>0 THEN clock_timestamp()+make_interval(mins=>delay_minutes) ELSE NULL END
  WHERE channel_account_id=p_account AND order_sn=p_candidate AND state='pending';
 END IF;
 RETURN result;
END $function$;
