-- G3.3 candidate: atomic replay ledger for mutations; never apply ad hoc.
CREATE TABLE shopee_push_private.runtime_request (
 request_id uuid PRIMARY KEY,
 caller_role text NOT NULL CHECK(caller_role IN ('dispatch','worker')),
 request_ts bigint NOT NULL,
 action text NOT NULL CHECK(action IN ('claim','finish')),
 args jsonb NOT NULL,
 result jsonb,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE shopee_push_private.runtime_request ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON shopee_push_private.runtime_request FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT(request_id,caller_role,request_ts,action,args),UPDATE(result) ON shopee_push_private.runtime_request TO service_role;
CREATE INDEX push_runtime_request_recorded ON shopee_push_private.runtime_request(recorded_at);
CREATE FUNCTION public.shopee_push_runtime_call(p_role text,p_request uuid,p_timestamp bigint,p_action text,p_args jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb; prev shopee_push_private.runtime_request%ROWTYPE; n integer; expected text[]; actual text[];
BEGIN
 IF current_user<>'service_role' THEN RAISE EXCEPTION 'push_authority_denied' USING ERRCODE='42501'; END IF;
 IF p_role IS NULL OR p_action IS NULL OR p_request IS NULL OR p_timestamp IS NULL OR
 p_timestamp NOT BETWEEN floor(extract(epoch FROM clock_timestamp()))::bigint-60 AND floor(extract(epoch FROM clock_timestamp()))::bigint+60
 OR p_args IS NULL OR jsonb_typeof(p_args)<>'object' THEN RAISE EXCEPTION 'push_runtime_invalid'; END IF;
 expected:=CASE
 WHEN p_role='dispatch' AND p_action='claim' THEN ARRAY[]::text[]
 WHEN p_role='dispatch' AND p_action='finish' THEN ARRAY['generation','key','outcome']
 WHEN p_role='worker' AND p_action IN ('claim','event','admission','receipt') THEN ARRAY['key']
 WHEN p_role='worker' AND p_action='finish' THEN ARRAY['code','generation','key']
 ELSE NULL END;
 SELECT coalesce(array_agg(k ORDER BY k),ARRAY[]::text[]) INTO actual FROM jsonb_object_keys(p_args) k;
 IF expected IS NULL OR actual IS DISTINCT FROM expected OR
 (p_args?'key' AND coalesce(jsonb_typeof(p_args->'key')<>'string' OR p_args->>'key' !~ '^[0-9a-f]{64}$',true)) OR
 (p_args?'generation' AND coalesce(jsonb_typeof(p_args->'generation')<>'number' OR p_args->>'generation' !~ '^[1-9][0-9]{0,15}$',true)) OR
 (p_args?'outcome' AND coalesce(p_args->>'outcome' NOT IN ('accepted','retry','review'),true)) OR
 (p_args?'code' AND coalesce(p_args->>'code' NOT IN ('shadow_would_request_core_selection','shadow_not_admitted','shadow_busy','shadow_policy_unconfirmed','shadow_scope_mismatch','shadow_scope_changed','shadow_event_refused'),true))
 THEN RAISE EXCEPTION 'push_runtime_invalid'; END IF;
 IF p_action IN ('claim','finish') THEN
  INSERT INTO shopee_push_private.runtime_request(request_id,caller_role,request_ts,action,args)
  VALUES(p_request,p_role,p_timestamp,p_action,p_args) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n=0 THEN
   SELECT * INTO STRICT prev FROM shopee_push_private.runtime_request WHERE request_id=p_request;
   IF ROW(prev.caller_role,prev.request_ts,prev.action,prev.args) IS DISTINCT FROM ROW(p_role,p_timestamp,p_action,p_args) OR prev.result IS NULL
   THEN RAISE EXCEPTION 'push_runtime_replay_conflict'; END IF;
   RETURN prev.result;
  END IF;
 END IF;
 IF p_role='dispatch' AND p_action='claim' THEN r:=public.shopee_push_dispatch_claim();
 ELSIF p_role='dispatch' AND p_action='finish' THEN r:=to_jsonb(public.shopee_push_dispatch_finish(p_args->>'key',(p_args->>'generation')::bigint,p_args->>'outcome'));
 ELSIF p_action='claim' THEN r:=to_jsonb(public.shopee_push_worker_claim(p_args->>'key'));
 ELSIF p_action='finish' THEN r:=to_jsonb(public.shopee_push_worker_finish(p_args->>'key',(p_args->>'generation')::bigint,p_args->>'code'));
 ELSIF p_action='event' THEN r:=public.shopee_push_worker_event(p_args->>'key');
 ELSIF p_action='admission' THEN r:=public.shopee_push_worker_admission(p_args->>'key');
 ELSIF p_action='receipt' THEN r:=public.shopee_push_worker_receipt(p_args->>'key');
 ELSE RAISE EXCEPTION 'push_runtime_invalid'; END IF;
 r:=coalesce(r,'null'::jsonb);
 IF p_action IN ('claim','finish') THEN UPDATE shopee_push_private.runtime_request SET result=r WHERE request_id=p_request; END IF;
 RETURN r;
END; $$;
REVOKE ALL ON FUNCTION public.shopee_push_runtime_call(text,uuid,bigint,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.shopee_push_runtime_call(text,uuid,bigint,text,jsonb) TO service_role;
-- G3.4: bounded retention after replay horizon and operational review; no runtime DELETE.
