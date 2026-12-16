-- F06.4.2: one bounded directed read under the existing discovery lease.
ALTER TABLE public.shopee_cycle_orders
 ADD COLUMN d11_probe_last_at timestamptz,
 ADD COLUMN d11_probe_lease_id uuid,
 ADD COLUMN d11_probe_raw_id uuid;
--> statement-breakpoint
CREATE FUNCTION shopee_engine_private.reconcile_external_ship_proof(p_account uuid,p_revision integer,p_orders text[],p_hashes jsonb,p_started timestamptz)
RETURNS integer LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE n integer;
BEGIN
 UPDATE public.shopee_cycle_orders q SET state='pending',last_code='d11_reobserve',
  d11_external_recovery_raw_id=proof_raw.id,d11_external_recovered_at=clock_timestamp(),
  d11_next_check_at=NULL,d11_no_progress_count=0,d11_progress_hash=NULL,d11_progress_reason=NULL
 FROM public.shopee_shipping_arrangement_attempts a
 JOIN public.orders c ON c.id=a.order_id AND c.channel_account_id=a.channel_account_id AND c.order_number=a.order_sn
 JOIN public.shopee_cycle_observations e ON e.id=a.d11_observation_id AND e.channel_account_id=a.channel_account_id
  AND e.order_sn=a.order_sn AND e.shop_id=a.shop_id AND e.lease_id=a.d11_lease_id AND e.policy_revision=a.d11_policy_revision
 JOIN public.marketplace_raw_snapshots proof_raw ON proof_raw.channel_account_id=a.channel_account_id AND proof_raw.external_entity_id=a.order_sn
  AND proof_raw.source='shopee_open_platform' AND proof_raw.environment='live' AND proof_raw.external_entity_type='order'
  AND proof_raw.endpoint='/api/v2/order/get_order_detail' AND proof_raw.payload_hash=p_hashes->>a.order_sn
 CROSS JOIN LATERAL (SELECT public.admit_shopee_cycle_policy(p_account,'label') p) lp
 WHERE q.channel_account_id=p_account AND q.order_sn=ANY(p_orders)
  AND a.channel_account_id=q.channel_account_id AND a.order_sn=q.order_sn
  AND q.state='blocked' AND q.last_code='d11_effect_requires_review'
  AND q.recovery_lease IS NULL AND q.d11_external_recovery_raw_id IS NULL
  AND (
   (q.confirmation_missing_attempt=a.id AND q.confirmation_missing_effect='ship'
    AND q.confirmation_missing_evidence='transport_unknown'
    AND a.state='claimed' AND a.resolved_at IS NULL AND a.outcome_source IS NULL AND a.d11_evidence IS NULL)
   OR
   (q.confirmation_missing_attempt IS NULL AND q.confirmation_missing_effect IS NULL
    AND q.confirmation_missing_evidence IS NULL
    AND a.state='uncertain' AND a.resolved_at IS NOT NULL AND a.outcome_source='transport_uncertain'
    AND (a.d11_evidence IS NULL OR a.d11_evidence IN ('transport_unknown','negative_response','before_transport'))
    AND proof_raw.observed_at>a.resolved_at)
  )
  AND a.operation='ship_order' AND a.attempt_sequence=1
  AND a.d11_policy_revision=p_revision AND lp.p->>'revision'=p_revision::text
  AND lp.p->>'shop_id'=a.shop_id::text AND lp.p->>'document_type'='NORMAL_AIR_WAYBILL'
  AND public.admit_shopee_cycle_policy(p_account,'intake')->>'revision'=p_revision::text
  AND public.read_shopee_engine_scope(p_account)->>'mode'='d11'
  AND proof_raw.observed_at>=p_started AND proof_raw.observed_at>a.claimed_at AND proof_raw.observed_at<=clock_timestamp()
  AND proof_raw.payload#>>'{response,order_list,0,order_sn}'=q.order_sn
  AND proof_raw.payload#>>'{response,order_list,0,order_status}'='PROCESSED'
  AND jsonb_typeof(proof_raw.payload#>'{response,order_list,0,split_up}')='boolean'
  AND CASE WHEN jsonb_typeof(proof_raw.payload#>'{response,order_list,0,package_list}')='array'
      THEN jsonb_array_length(proof_raw.payload#>'{response,order_list,0,package_list}')=1 ELSE false END
  AND proof_raw.payload#>>'{response,order_list,0,package_list,0,package_number}'=a.package_number
  AND proof_raw.payload#>>'{response,order_list,0,package_list,0,logistics_status}'='LOGISTICS_REQUEST_CREATED'
  AND NOT EXISTS(SELECT FROM public.marketplace_raw_snapshots newer
   WHERE newer.channel_account_id=proof_raw.channel_account_id AND newer.external_entity_id=proof_raw.external_entity_id
    AND newer.source=proof_raw.source AND newer.environment=proof_raw.environment AND newer.external_entity_type=proof_raw.external_entity_type
    AND newer.endpoint=proof_raw.endpoint AND (newer.observed_at,newer.id)>(proof_raw.observed_at,proof_raw.id))
  AND c.channel='shopee' AND c.sale_origin='shopee_open_platform' AND c.deleted_at IS NULL
  AND c.status NOT IN ('cancelado','finalizado') AND c.operational_status IN ('todo','preparing')
  AND (SELECT count(*) FROM public.orders z WHERE z.channel_account_id=p_account AND z.order_number=q.order_sn AND z.channel='shopee')=1
  AND (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=q.order_sn)=1
  AND NOT EXISTS(SELECT FROM public.shopee_shipping_arrangement_recovery_approvals z WHERE z.original_attempt_id=a.id AND z.enabled AND NOT z.consumed)
  AND NOT EXISTS(SELECT FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=q.order_sn)
  AND NOT EXISTS(SELECT FROM public.order_documents z WHERE z.order_id=c.id AND z.document_type='shipping_label');

 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION shopee_engine_private.reconcile_external_ship_proof(uuid,integer,text[],jsonb,timestamptz) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION shopee_engine_private.reconcile_external_ship_proof(uuid,integer,text[],jsonb,timestamptz) TO service_role;
--> statement-breakpoint
-- F06.3: extend existing label-only reconciliation to resolved uncertain attempts.
-- No new shipping claim, no historical backfill, no attempt mutation.
CREATE OR REPLACE FUNCTION public.finish_shopee_d11_discovery(p_account uuid, p_lease uuid, p_revision integer, p_list_hash text, p_detail_hashes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_cycle_state%ROWTYPE; s jsonb; r public.marketplace_raw_snapshots%ROWTYPE;
 d public.marketplace_raw_snapshots%ROWTYPE; list jsonb; entry jsonb; o jsonb; sn text; window_id text;
 seen text[]:=ARRAY[]::text[]; eligible text[]:=ARRAY[]::text[]; terminal text[]:=ARRAY[]::text[]; next_cursor text; x jsonb;
BEGIN
 IF coalesce(p_list_hash,'') !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_detail_hashes) IS DISTINCT FROM 'object'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','stale_lease'); END IF;
 s:=public.read_shopee_d11_discovery_scope(p_account,p_lease,p_revision);
 IF s IS NULL THEN RETURN jsonb_build_object('status','discovery_scope_refused'); END IF;
 IF v.candidate_order_sn IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders
    WHERE channel_account_id=p_account AND order_sn=v.candidate_order_sn AND state='pending')
 THEN RETURN jsonb_build_object('status','discovery_candidate_refused'); END IF;
 window_id:='update_time:'||v.time_from||'-'||v.time_to||':cursor:'||coalesce(v.cursor,'root');
 SELECT * INTO r FROM public.marketplace_raw_snapshots WHERE channel_account_id=p_account
   AND source='shopee_open_platform' AND environment='live' AND external_entity_type='order_list'
   AND endpoint='/api/v2/order/get_order_list' AND external_entity_id=window_id AND payload_hash=p_list_hash;
 IF NOT FOUND OR r.observed_at IS NULL OR r.observed_at<v.updated_at OR r.observed_at>clock_timestamp()
   OR coalesce(r.payload->>'error','')<>'' OR jsonb_typeof(r.payload#>'{response,more}') IS DISTINCT FROM 'boolean'
   OR jsonb_typeof(r.payload#>'{response,order_list}') IS DISTINCT FROM 'array'
 THEN RETURN jsonb_build_object('status','discovery_list_refused'); END IF;
 list:=r.payload#>'{response,order_list}';
 IF jsonb_array_length(list)>(s->>'page_size')::integer THEN RETURN jsonb_build_object('status','discovery_list_refused'); END IF;
 IF (r.payload#>>'{response,more}')::boolean THEN
   next_cursor:=r.payload#>>'{response,next_cursor}';
   IF jsonb_typeof(r.payload#>'{response,next_cursor}') IS DISTINCT FROM 'string'
     OR coalesce(length(next_cursor),0) NOT BETWEEN 1 AND 2048 OR next_cursor IS NOT DISTINCT FROM v.cursor
   THEN RETURN jsonb_build_object('status','discovery_list_refused'); END IF;
 END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(list) LOOP
   sn:=entry->>'order_sn';
   IF coalesce(sn,'') !~ '^[A-Za-z0-9]{8,100}$' OR sn=ANY(seen)
     OR coalesce(p_detail_hashes->>sn,'') !~ '^[0-9a-f]{64}$'
   THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   seen:=array_append(seen,sn);
   SELECT * INTO d FROM public.marketplace_raw_snapshots WHERE channel_account_id=p_account
    AND source='shopee_open_platform' AND environment='live' AND external_entity_type='order'
    AND endpoint='/api/v2/order/get_order_detail' AND external_entity_id=sn AND payload_hash=p_detail_hashes->>sn;
   IF NOT FOUND OR d.observed_at IS NULL OR d.observed_at<v.updated_at OR d.observed_at>clock_timestamp()
     OR coalesce(d.payload->>'error','')<>'' OR jsonb_typeof(d.payload#>'{response,order_list}') IS DISTINCT FROM 'array'
   THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   IF jsonb_array_length(d.payload#>'{response,order_list}')<>1 THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   o:=d.payload#>'{response,order_list,0}';
   IF o->>'order_sn' IS DISTINCT FROM sn OR jsonb_typeof(o->'create_time') IS DISTINCT FROM 'number'
     OR coalesce(o->>'create_time','') !~ '^[0-9]{1,12}$' OR coalesce(o->>'order_status','')=''
     OR (o->>'create_time')::bigint>floor(extract(epoch FROM clock_timestamp()))
   THEN RETURN jsonb_build_object('status','discovery_detail_refused'); END IF;
   IF (o->>'create_time')::bigint>(s->>'history_cutoff')::bigint AND o->>'order_status' IN ('READY_TO_SHIP','PROCESSED')
   THEN eligible:=array_append(eligible,sn);
   ELSIF (o->>'create_time')::bigint>(s->>'history_cutoff')::bigint AND o->>'order_status' IN ('SHIPPED','TO_CONFIRM_RECEIVE','COMPLETED','CANCELLED')
   THEN terminal:=array_append(terminal,sn); END IF;
 END LOOP;
 IF (SELECT count(*) FROM jsonb_object_keys(p_detail_hashes))<>cardinality(seen)
   OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'discover')
 THEN RETURN jsonb_build_object('status','discovery_scope_refused'); END IF;
 x:=public.finish_shopee_cycle(p_account,p_lease,jsonb_build_object('order_sns',to_jsonb(eligible),'next_cursor',next_cursor),
   v.candidate_order_sn,'pending','d11_discovery_checkpointed');
 IF x->>'status' IS DISTINCT FROM 'finished' THEN RETURN x; END IF;
 -- Only fresh, exact, account-scoped official details from this validated page.
 -- Terminal closure does not reset blocked/completed queue entries.
 UPDATE public.shopee_cycle_orders SET state='complete',last_code='external_order_terminal',last_checked_at=clock_timestamp()
 WHERE channel_account_id=p_account AND state='pending' AND order_sn=ANY(terminal)
 AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=shopee_cycle_orders.order_sn AND z.state IN ('claimed','uncertain'))
 AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=shopee_cycle_orders.order_sn AND z.state IN ('claimed','uncertain'));
 -- F06.3: one automatic continuation per order from a successfully validated
 -- discovery page. Keep the original claim and unknown transport evidence.
 -- The marker permanently forbids any new D11 ship claim; label still needs
 -- an independent live receipt, canonical/fiscal checks and its own claim.
 PERFORM shopee_engine_private.reconcile_external_ship_proof(p_account,p_revision,eligible,p_detail_hashes,v.updated_at);
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false,
  -- A completed page may run faster than one turn per second. Do not
  -- manufacture future seconds. Retain the prior end and 300s overlap.
  time_to=CASE WHEN next_cursor IS NULL THEN
    greatest(v.time_to,least(time_to,floor(extract(epoch FROM clock_timestamp()))::bigint-30))
    ELSE time_to END
 WHERE channel_account_id=p_account;
 RETURN jsonb_build_object('status','finished','listed',cardinality(seen),'eligible',cardinality(eligible));
END $function$;


--> statement-breakpoint
CREATE FUNCTION public.reserve_shopee_d11_blocked_probe(p_account uuid,p_lease uuid,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; s jsonb; sn text; stamp timestamptz;
BEGIN
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 s:=public.read_shopee_d11_discovery_scope(p_account,p_lease,p_revision);
 IF s IS NULL THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.shopee_cycle_orders q WHERE q.channel_account_id=p_account
   AND (q.d11_probe_lease_id=p_lease OR q.d11_probe_last_at>clock_timestamp()-interval '5 minutes')) THEN RETURN NULL; END IF;
 SELECT q.order_sn INTO sn FROM public.shopee_cycle_orders q
 JOIN public.shopee_shipping_arrangement_attempts a ON a.channel_account_id=q.channel_account_id AND a.order_sn=q.order_sn
 JOIN public.orders c ON c.id=a.order_id AND c.channel_account_id=a.channel_account_id AND c.order_number=a.order_sn
 WHERE q.channel_account_id=p_account AND q.state='blocked' AND q.last_code='d11_effect_requires_review'
 AND q.recovery_lease IS NULL AND q.d11_external_recovery_raw_id IS NULL
 AND a.state='uncertain' AND a.resolved_at IS NOT NULL AND a.attempt_sequence=1 AND a.d11_observation_id IS NOT NULL
 AND a.d11_policy_revision=p_revision AND a.shop_id=(s->>'shop_id')::bigint
 AND c.deleted_at IS NULL AND c.status NOT IN ('cancelado','finalizado') AND c.operational_status IN ('todo','preparing')
 AND (SELECT count(*) FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=q.order_sn)=1
 AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=q.order_sn)
 ORDER BY q.d11_probe_last_at NULLS FIRST,a.claimed_at,q.order_sn LIMIT 1 FOR UPDATE OF q;
 IF sn IS NULL THEN RETURN NULL; END IF;
 stamp:=clock_timestamp();
 UPDATE public.shopee_cycle_orders SET d11_probe_last_at=stamp,d11_probe_lease_id=p_lease,d11_probe_raw_id=NULL
 WHERE channel_account_id=p_account AND order_sn=sn;
 RETURN s||jsonb_build_object('status','reserved','order_sn',sn,'reserved_at',stamp);
END $$;
--> statement-breakpoint
CREATE FUNCTION public.finish_shopee_d11_blocked_probe(p_account uuid,p_lease uuid,p_revision integer,p_order text,p_hash text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v public.shopee_cycle_state%ROWTYPE; q public.shopee_cycle_orders%ROWTYPE; r public.marketplace_raw_snapshots%ROWTYPE; s jsonb; o jsonb; n integer;
BEGIN
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 s:=public.read_shopee_d11_discovery_scope(p_account,p_lease,p_revision);
 IF s IS NULL OR coalesce(p_hash,'') !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 SELECT * INTO q FROM public.shopee_cycle_orders WHERE channel_account_id=p_account AND order_sn=p_order FOR UPDATE;
 IF NOT FOUND OR q.state<>'blocked' OR q.d11_probe_lease_id IS DISTINCT FROM p_lease OR q.d11_probe_last_at IS NULL OR q.d11_probe_raw_id IS NOT NULL THEN RETURN NULL; END IF;
 SELECT * INTO r FROM public.marketplace_raw_snapshots WHERE channel_account_id=p_account AND external_entity_id=p_order
 AND source='shopee_open_platform' AND environment='live' AND external_entity_type='order'
 AND endpoint='/api/v2/order/get_order_detail' AND payload_hash=p_hash;
 IF NOT FOUND OR r.observed_at<q.d11_probe_last_at OR r.observed_at>clock_timestamp() OR r.observed_at IS NULL
 OR coalesce(r.payload->>'request_id','') !~ '^[A-Za-z0-9_.:-]{1,160}$'
 OR coalesce(r.payload->>'error','')<>'' OR jsonb_typeof(r.payload#>'{response,order_list}') IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
 IF jsonb_array_length(r.payload#>'{response,order_list}')<>1 THEN RETURN NULL; END IF;
 o:=r.payload#>'{response,order_list,0}';
 IF o->>'order_sn' IS DISTINCT FROM p_order OR jsonb_typeof(o->'create_time') IS DISTINCT FROM 'number'
 OR coalesce(o->>'create_time','') !~ '^[0-9]{1,12}$' THEN RETURN NULL; END IF;
 IF (o->>'create_time')::bigint<=(s->>'history_cutoff')::bigint OR (o->>'create_time')::bigint>floor(extract(epoch FROM clock_timestamp())) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.marketplace_raw_snapshots z WHERE z.channel_account_id=p_account AND z.external_entity_id=p_order
 AND z.source=r.source AND z.environment=r.environment AND z.external_entity_type=r.external_entity_type AND z.endpoint=r.endpoint
 AND (z.observed_at,z.id)>(r.observed_at,r.id)) THEN RETURN NULL; END IF;
 UPDATE public.shopee_cycle_orders SET d11_probe_raw_id=r.id WHERE channel_account_id=p_account AND order_sn=p_order;
 n:=shopee_engine_private.reconcile_external_ship_proof(p_account,p_revision,ARRAY[p_order],jsonb_build_object(p_order,p_hash),q.d11_probe_last_at);
 RETURN jsonb_build_object('status','recorded','recovered',n);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.reserve_shopee_d11_blocked_probe(uuid,uuid,integer),public.finish_shopee_d11_blocked_probe(uuid,uuid,integer,text,text) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.reserve_shopee_d11_blocked_probe(uuid,uuid,integer),public.finish_shopee_d11_blocked_probe(uuid,uuid,integer,text,text) TO service_role;
