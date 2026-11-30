-- U03.5 disposable F12 compatibility. Baseline bodies from the effective Core.
-- Same canonical account lock BEFORE touching the separate legacy F12 row.
-- Never discard the staged checkpoint; ACK still requires real reconciled orders.
CREATE OR REPLACE FUNCTION public.ack_shopee_adao_f12_discovery(p_channel_account_id uuid, p_lease_id uuid, p_generation bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
 v public.shopee_adao_f12_discovery_state%ROWTYPE;
 v_staged_count integer;
 v_reconciled_count integer;
 v_distinct_count integer;
BEGIN
 IF p_channel_account_id IS DISTINCT FROM 'b4027369-5abf-4ac1-ab24-862334fae892'::uuid
   OR coalesce(auth.jwt()->>'role','') IS DISTINCT FROM 'service_role' THEN
  RETURN jsonb_build_object('status','account_refused');
 END IF;
   PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.read_shopee_engine_scope(p_channel_account_id)->>'mode' IN ('legacy','transitioning'),false)
  THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
SELECT * INTO v FROM public.shopee_adao_f12_discovery_state
   WHERE channel_account_id=p_channel_account_id FOR UPDATE;
 IF NOT FOUND OR v.phase<>'staged' OR v.lease_id IS DISTINCT FROM p_lease_id
   OR v.generation IS DISTINCT FROM p_generation
   OR v.lease_expires_at <= clock_timestamp() THEN
  RETURN jsonb_build_object('status','stale_or_staged_requires_reconciliation');
 END IF;
 IF v.staged_pages IS NULL OR jsonb_typeof(v.staged_pages) IS DISTINCT FROM 'array' THEN
  RETURN jsonb_build_object('status','staged_pages_invalid');
 END IF;
 -- All staged IDs must be canonical orders, with exact Adão identity and
 -- non-tombstoned Shopee Open Platform provenance. A raw listing alone
 -- is not durable canonical reconciliation.
 WITH staged AS (
   SELECT id.value AS sn
     FROM jsonb_array_elements(v.staged_pages) AS pg(page)
     CROSS JOIN LATERAL jsonb_array_elements_text(pg.page) AS id(value)
 ), counts AS (
   SELECT
     count(*) AS staged_count,
     count(DISTINCT sn) AS distinct_count,
     count(*) FILTER (WHERE
       (SELECT count(*) FROM public.orders o
         WHERE o.channel_account_id=p_channel_account_id
           AND o.channel='shopee'
           AND o.order_number=staged.sn
           AND o.sale_origin='shopee_open_platform'
           AND o.deleted_at IS NULL) = 1) AS reconciled_count
   FROM staged
 )
 SELECT staged_count,distinct_count,reconciled_count
 INTO v_staged_count,v_distinct_count,v_reconciled_count FROM counts;
 IF v_staged_count IS NULL OR v_staged_count > 20
   OR v_staged_count IS DISTINCT FROM v_distinct_count
   OR v_reconciled_count IS DISTINCT FROM v_staged_count THEN
   RETURN jsonb_build_object('status','reconciliation_required',
     'expected',coalesce(v_staged_count,0),
     'confirmed',coalesce(v_reconciled_count,0));
 END IF;
 UPDATE public.shopee_adao_f12_discovery_state
 SET phase='idle',lease_id=NULL,lease_expires_at=NULL,
     staged_pages=NULL,staged_complete=false,updated_at=clock_timestamp()
 WHERE channel_account_id=p_channel_account_id;
 RETURN jsonb_build_object('status','acknowledged','completed',v.staged_complete,
   'reconciled',v_reconciled_count);
END $function$;

CREATE OR REPLACE FUNCTION public.acquire_shopee_adao_f12_discovery(p_channel_account_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_adao_f12_discovery_state%ROWTYPE;
BEGIN
  IF p_channel_account_id IS DISTINCT FROM 'b4027369-5abf-4ac1-ab24-862334fae892'::uuid
     OR coalesce(auth.jwt()->>'role', '') IS DISTINCT FROM 'service_role' THEN
    RETURN jsonb_build_object('status','account_refused');
  END IF;
  INSERT INTO public.shopee_cycle_state(channel_account_id,time_from,time_to)
  VALUES(p_channel_account_id,floor(extract(epoch FROM clock_timestamp()))::bigint-604800,
    floor(extract(epoch FROM clock_timestamp()))::bigint-30) ON CONFLICT DO NOTHING;
  PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.read_shopee_engine_scope(p_channel_account_id)->>'mode' IN ('legacy'),false)
  THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
  INSERT INTO public.shopee_adao_f12_discovery_state(channel_account_id)
    VALUES(p_channel_account_id) ON CONFLICT DO NOTHING;
  SELECT * INTO v FROM public.shopee_adao_f12_discovery_state
    WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF v.phase='staged' THEN RETURN jsonb_build_object('status','staged_requires_ack'); END IF;
  IF v.lease_expires_at > clock_timestamp() THEN
    RETURN jsonb_build_object('status','busy');
  END IF;
  UPDATE public.shopee_adao_f12_discovery_state
    SET generation=generation+1,lease_id=gen_random_uuid(),
      lease_expires_at=clock_timestamp()+interval '3 minutes',
      phase='reading',updated_at=clock_timestamp()
    WHERE channel_account_id=p_channel_account_id RETURNING * INTO v;
  RETURN jsonb_build_object('status','acquired','lease_id',v.lease_id,
    'generation',v.generation,'checkpoint',v.checkpoint);
END $function$;

CREATE OR REPLACE FUNCTION public.resume_shopee_adao_f12_staged(p_channel_account_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_adao_f12_discovery_state%ROWTYPE;
BEGIN
  IF p_channel_account_id IS DISTINCT FROM 'b4027369-5abf-4ac1-ab24-862334fae892'::uuid
    OR coalesce(auth.jwt()->>'role','') IS DISTINCT FROM 'service_role' THEN
    RETURN jsonb_build_object('status','account_refused');
  END IF;
  PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.read_shopee_engine_scope(p_channel_account_id)->>'mode' IN ('legacy','transitioning'),false)
  THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
  SELECT * INTO v FROM public.shopee_adao_f12_discovery_state
    WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR v.phase IS DISTINCT FROM 'staged' THEN
    RETURN jsonb_build_object('status','nothing_staged');
  END IF;
  IF v.staged_pages IS NULL OR jsonb_typeof(v.staged_pages) IS DISTINCT FROM 'array'
    OR jsonb_array_length(v.staged_pages) NOT BETWEEN 1 AND 2 THEN
    RETURN jsonb_build_object('status','staged_pages_invalid');
  END IF;
  IF v.lease_expires_at > clock_timestamp() THEN
    RETURN jsonb_build_object('status','busy');
  END IF;
  UPDATE public.shopee_adao_f12_discovery_state
    SET generation=generation+1,lease_id=gen_random_uuid(),
      lease_expires_at=clock_timestamp()+interval '3 minutes',
      updated_at=clock_timestamp()
    WHERE channel_account_id=p_channel_account_id RETURNING * INTO v;
  RETURN jsonb_build_object('status','resumed','lease_id',v.lease_id,
    'generation',v.generation,'checkpoint',v.checkpoint,
    'staged_pages',v.staged_pages,'completed',v.staged_complete);
END $function$;

CREATE OR REPLACE FUNCTION public.stage_shopee_adao_f12_discovery(p_channel_account_id uuid, p_lease_id uuid, p_generation bigint, p_checkpoint jsonb, p_pages jsonb, p_completed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v public.shopee_adao_f12_discovery_state%ROWTYPE;
        page_item jsonb; sn text; total_count integer:=0;
        distinct_count integer:=0;
BEGIN
  IF p_channel_account_id IS DISTINCT FROM 'b4027369-5abf-4ac1-ab24-862334fae892'::uuid
     OR coalesce(auth.jwt()->>'role', '') IS DISTINCT FROM 'service_role' THEN
    RETURN jsonb_build_object('status','account_refused');
  END IF;
  PERFORM 1 FROM public.shopee_cycle_state WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.read_shopee_engine_scope(p_channel_account_id)->>'mode' IN ('legacy','transitioning'),false)
  THEN RETURN jsonb_build_object('status','engine_scope_refused'); END IF;
  SELECT * INTO v FROM public.shopee_adao_f12_discovery_state
    WHERE channel_account_id=p_channel_account_id FOR UPDATE;
  IF NOT FOUND OR v.phase<>'reading' OR v.lease_id IS DISTINCT FROM p_lease_id
    OR v.generation IS DISTINCT FROM p_generation OR v.lease_expires_at<=clock_timestamp()
    THEN RETURN jsonb_build_object('status','stale_lease'); END IF;
  -- Checkpoint must be the monotonic successor of the last ACKed state.
  -- Fail closed on SQL NULL / missing JSON keys and forged metadata.
  IF p_completed IS NULL OR (p_completed AND p_checkpoint IS NOT NULL)
    OR (NOT p_completed AND (
      p_checkpoint IS NULL
      OR jsonb_typeof(p_checkpoint) IS DISTINCT FROM 'object'
      OR (p_checkpoint->>'account') IS DISTINCT FROM p_channel_account_id::text
      OR (p_checkpoint->>'shop') IS DISTINCT FROM '1156446003'
      OR (p_checkpoint->>'version') IS DISTINCT FROM '1'
      OR COALESCE((p_checkpoint->>'timeFrom') ~ '^[0-9]{1,12}$',false)=false
      OR COALESCE((p_checkpoint->>'timeTo') ~ '^[0-9]{1,12}$',false)=false
      OR COALESCE((p_checkpoint->>'pages') ~ '^[0-9]{1,2}$',false)=false
      OR COALESCE((p_checkpoint->>'orders') ~ '^[0-9]{1,3}$',false)=false
      OR COALESCE((p_checkpoint->>'pages')::integer BETWEEN 1 AND 9,false)=false
      OR COALESCE((p_checkpoint->>'orders')::integer BETWEEN 0 AND 100,false)=false
      OR jsonb_typeof(p_checkpoint->'visited') IS DISTINCT FROM 'array'
      OR jsonb_typeof(p_checkpoint->'cursor') IS DISTINCT FROM 'string'
      OR COALESCE(length(p_checkpoint->>'cursor') BETWEEN 1 AND 2048,false)=false
      OR CASE WHEN jsonb_typeof(p_checkpoint->'visited')='array' THEN
        jsonb_array_length(p_checkpoint->'visited') IS DISTINCT FROM (p_checkpoint->>'pages')::integer
        ELSE true END
      OR (p_checkpoint->'visited'->>-1) IS DISTINCT FROM p_checkpoint->>'cursor'
      OR CASE WHEN jsonb_typeof(p_checkpoint->'visited')='array' THEN
        (SELECT count(*) FROM jsonb_array_elements_text(p_checkpoint->'visited')) IS DISTINCT FROM
        (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(p_checkpoint->'visited') AS v(value))
        ELSE true END
    )) THEN RETURN jsonb_build_object('status','invalid_checkpoint'); END IF;
  IF p_pages IS NULL OR jsonb_typeof(p_pages) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_pages) NOT BETWEEN 1 AND 2 THEN
    RETURN jsonb_build_object('status','invalid_pages'); END IF;
  FOR page_item IN SELECT value FROM jsonb_array_elements(p_pages) LOOP
    IF jsonb_typeof(page_item) IS DISTINCT FROM 'array'
       OR jsonb_array_length(page_item)>10 THEN
      RETURN jsonb_build_object('status','invalid_pages'); END IF;
    FOR sn IN SELECT value FROM jsonb_array_elements_text(page_item) LOOP
      IF coalesce(sn,'') !~ '^[A-Za-z0-9]{8,100}$' THEN
        RETURN jsonb_build_object('status','invalid_pages'); END IF;
      total_count:=total_count+1;
    END LOOP;
  END LOOP;
  SELECT count(DISTINCT item.value) INTO distinct_count
  FROM jsonb_array_elements(p_pages) AS page(value)
       CROSS JOIN LATERAL jsonb_array_elements_text(page.value) AS item(value);
  IF distinct_count IS DISTINCT FROM total_count THEN
    RETURN jsonb_build_object('status','invalid_pages'); END IF;
  IF p_completed=false AND (
    (v.checkpoint IS NULL AND (
      (p_checkpoint->>'pages')::integer IS DISTINCT FROM jsonb_array_length(p_pages)
      OR (p_checkpoint->>'orders')::integer IS DISTINCT FROM total_count))
    OR (v.checkpoint IS NOT NULL AND (
      (p_checkpoint->>'timeFrom') IS DISTINCT FROM v.checkpoint->>'timeFrom'
      OR (p_checkpoint->>'timeTo') IS DISTINCT FROM v.checkpoint->>'timeTo'
      OR (p_checkpoint->>'pages')::integer IS DISTINCT FROM
        (v.checkpoint->>'pages')::integer+jsonb_array_length(p_pages)
      OR (p_checkpoint->>'orders')::integer IS DISTINCT FROM
        (v.checkpoint->>'orders')::integer+total_count
      OR (p_checkpoint->'visited'->0) IS DISTINCT FROM (v.checkpoint->'visited'->0)
      OR (p_checkpoint->'visited') @> (v.checkpoint->'visited') IS NOT TRUE))
    ) THEN RETURN jsonb_build_object('status','checkpoint_not_monotonic'); END IF;
  IF p_completed=false AND (
    (p_checkpoint->>'timeTo')::bigint-(p_checkpoint->>'timeFrom')::bigint
       IS DISTINCT FROM 172800
    OR (p_checkpoint->>'timeTo')::bigint >
       floor(extract(epoch from clock_timestamp()))::bigint
    ) THEN RETURN jsonb_build_object('status','invalid_checkpoint'); END IF;
  UPDATE public.shopee_adao_f12_discovery_state
    SET phase='staged',checkpoint=p_checkpoint,staged_pages=p_pages,
      staged_complete=p_completed,updated_at=clock_timestamp()
    WHERE channel_account_id=p_channel_account_id;
  RETURN jsonb_build_object('status','staged','pages',jsonb_array_length(p_pages),
    'orders',total_count,'generation',v.generation);
END $function$;

-- Stop cutover until F12 is idle and free of staged/in-flight work.
GRANT SELECT(channel_account_id,phase,lease_id,lease_expires_at,staged_pages) ON public.shopee_adao_f12_discovery_state TO d11_policy_author;
CREATE POLICY u03_f12_author_read ON public.shopee_adao_f12_discovery_state FOR SELECT TO d11_policy_author USING(true);
CREATE FUNCTION shopee_engine_private.guard_f12_drain() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.from_mode='transitioning' AND EXISTS(SELECT 1 FROM public.shopee_adao_f12_discovery_state
 WHERE channel_account_id=NEW.channel_account_id AND (phase<>'idle' OR lease_id IS NOT NULL OR lease_expires_at IS NOT NULL OR staged_pages IS NOT NULL))
 THEN RAISE EXCEPTION 'F12 not drained' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION shopee_engine_private.guard_f12_drain() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER z_engine_f12_drain BEFORE INSERT ON shopee_engine_private.transitions FOR EACH ROW EXECUTE FUNCTION shopee_engine_private.guard_f12_drain();
