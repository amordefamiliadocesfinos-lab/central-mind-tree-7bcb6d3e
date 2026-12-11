-- R1.11: close only the technical queue on fresh exact terminal evidence.
CREATE OR REPLACE FUNCTION public.record_shopee_cycle_observation(p_account uuid, p_lease uuid, p_revision integer, p_shop bigint, p_order text, p_hash text, p_payload jsonb, p_request text, p_started timestamp with time zone, p_received timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_cycle_state%ROWTYPE; p jsonb; r public.marketplace_raw_snapshots%ROWTYPE;
 o jsonb; pkg jsonb; t timestamptz; obs uuid; n bigint; terminal boolean; finished jsonb;
BEGIN
 IF p_account IS NULL OR p_lease IS NULL OR p_revision IS NULL OR p_revision<1
   OR p_shop IS NULL OR p_shop<=0 OR coalesce(p_order,'') !~ '^[A-Za-z0-9]{8,100}$'
   OR coalesce(p_hash,'') !~ '^[0-9a-f]{64}$'
   OR coalesce(p_request,'') !~ '^[A-Za-z0-9_.:-]{1,160}$'
   OR p_payload IS NULL OR p_started IS NULL OR p_received IS NULL
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 SELECT * INTO v FROM public.shopee_cycle_state WHERE channel_account_id=p_account FOR UPDATE;
 IF NOT FOUND OR v.halted_code IS NOT NULL OR v.candidate_order_sn IS DISTINCT FROM p_order
   OR NOT public.check_shopee_cycle_policy_lease(p_account,p_lease,p_revision,'intake')
 THEN RETURN jsonb_build_object('status','observation_lease_refused'); END IF;
 p:=public.admit_shopee_cycle_policy(p_account,'intake');
 IF p IS NULL OR (p->>'revision')::integer IS DISTINCT FROM p_revision
    OR (p->>'shop_id')::bigint IS DISTINCT FROM p_shop
 THEN RETURN jsonb_build_object('status','observation_policy_refused'); END IF;
 t:=clock_timestamp();
 IF p_started<v.updated_at OR p_received<p_started OR p_received>t
   OR t-p_received>interval '30 seconds'
   OR p_received-p_started>interval '48 seconds'
 THEN RETURN jsonb_build_object('status','observation_time_refused'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.shopee_cycle_orders
    WHERE channel_account_id=p_account AND order_sn=p_order AND state='pending')
 THEN RETURN jsonb_build_object('status','observation_candidate_refused'); END IF;
 IF jsonb_typeof(p_payload#>'{response,order_list}') IS DISTINCT FROM 'array'
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 IF jsonb_array_length(p_payload#>'{response,order_list}')<>1
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 o:=p_payload#>'{response,order_list,0}';
 terminal:=coalesce(o->>'order_status' IN ('SHIPPED','TO_CONFIRM_RECEIVE','COMPLETED','CANCELLED'),false);
 IF o->>'order_sn' IS DISTINCT FROM p_order
   OR jsonb_typeof(o->'create_time') IS DISTINCT FROM 'number'
   OR coalesce(o->>'create_time','') !~ '^[0-9]{1,12}$'
   OR coalesce(p_payload->>'error','')<>''
   OR (NOT terminal AND (jsonb_typeof(o->'split_up') IS DISTINCT FROM 'boolean'
   OR jsonb_typeof(o->'package_list') IS DISTINCT FROM 'array'))
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 IF (o->>'create_time')::bigint <= (p->>'history_cutoff')::bigint
   OR (o->>'create_time')::bigint > floor(extract(epoch FROM t))
   OR (NOT terminal AND jsonb_array_length(o->'package_list')<>1)
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 pkg:=o->'package_list'->0;
 IF NOT terminal AND (coalesce(pkg->>'package_number','') !~ '^[A-Za-z0-9_-]{1,100}$'
   OR NOT coalesce((o->>'order_status'='READY_TO_SHIP' AND pkg->>'logistics_status'='LOGISTICS_READY')
       OR (o->>'order_status'='PROCESSED' AND pkg->>'logistics_status'='LOGISTICS_REQUEST_CREATED'),false))
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 SELECT count(*) INTO n FROM public.marketplace_raw_snapshots WHERE
   channel_account_id=p_account AND source='shopee_open_platform' AND environment='live'
   AND external_entity_type='order' AND endpoint='/api/v2/order/get_order_detail'
   AND external_entity_id=p_order AND payload_hash=p_hash;
 IF n<>1 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 SELECT * INTO r FROM public.marketplace_raw_snapshots WHERE
   channel_account_id=p_account AND source='shopee_open_platform' AND environment='live'
   AND external_entity_type='order' AND endpoint='/api/v2/order/get_order_detail'
   AND external_entity_id=p_order AND payload_hash=p_hash;
 IF r.payload IS DISTINCT FROM p_payload OR r.observed_at>p_received
 THEN RETURN jsonb_build_object('status','observation_raw_refused'); END IF;
 IF terminal AND (EXISTS(SELECT 1 FROM public.marketplace_raw_snapshots z WHERE z.channel_account_id=p_account AND z.source='shopee_open_platform' AND z.environment='live' AND z.external_entity_type='order' AND z.endpoint='/api/v2/order/get_order_detail' AND z.external_entity_id=p_order AND z.id<>r.id AND z.observed_at>=p_received)
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=p_order AND z.state IN ('claimed','uncertain'))
 OR EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=p_order AND z.state IN ('claimed','uncertain')))
 THEN RETURN jsonb_build_object('status','observation_terminal_requires_review'); END IF;
 -- Never overwrite or renew an earlier receipt; out-of-order responses
 -- cannot replace more recently received evidence in the same lease.
 IF EXISTS(SELECT 1 FROM public.shopee_cycle_observations
   WHERE channel_account_id=p_account AND lease_id=p_lease AND response_received_at>=p_received)
 THEN RETURN jsonb_build_object('status','observation_replay_or_out_of_order'); END IF;
 INSERT INTO public.shopee_cycle_observations(channel_account_id,lease_id,policy_revision,shop_id,order_sn,
    raw_id,payload_hash,content_digest,official_request_id,request_started_at,response_received_at,recorded_at)
 VALUES(p_account,p_lease,p_revision,p_shop,p_order,r.id,p_hash,encode(sha256(convert_to(r.payload::text,'UTF8')),'hex'),p_request,p_started,p_received,t)
 ON CONFLICT(channel_account_id,shop_id,official_request_id) DO NOTHING RETURNING id INTO obs;
 IF obs IS NULL THEN RETURN jsonb_build_object('status','observation_replay_or_out_of_order'); END IF;
 IF terminal THEN
  -- Receipt and technical completion are atomic; no terminal receipt is ever
  -- available to intake or effect claims on an open lease.
  UPDATE public.shopee_cycle_state SET d11_next_discovery=true WHERE channel_account_id=p_account;
  finished:=public.finish_shopee_cycle(p_account,p_lease,NULL,p_order,'complete','external_order_terminal');
  IF finished->>'status' IS DISTINCT FROM 'finished' THEN RAISE EXCEPTION 'terminal_finish_failed'; END IF;
  RETURN jsonb_build_object('status','terminal_closed','observation_id',obs,'raw_id',r.id);
 END IF;
 RETURN jsonb_build_object('status','observation_recorded','observation_id',obs,'raw_id',r.id);
END $function$;
--> statement-breakpoint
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
 -- Do not alter commercial orders or reset blocked/completed queue entries.
 UPDATE public.shopee_cycle_orders SET state='complete',last_code='external_order_terminal',last_checked_at=clock_timestamp()
 WHERE channel_account_id=p_account AND state='pending' AND order_sn=ANY(terminal)
 AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_arrangement_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=shopee_cycle_orders.order_sn AND z.state IN ('claimed','uncertain'))
 AND NOT EXISTS(SELECT 1 FROM public.shopee_shipping_document_attempts z WHERE z.channel_account_id=p_account AND z.order_sn=shopee_cycle_orders.order_sn AND z.state IN ('claimed','uncertain'));
 UPDATE public.shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=p_account;
 RETURN jsonb_build_object('status','finished','listed',cardinality(seen),'eligible',cardinality(eligible));
END $function$;
