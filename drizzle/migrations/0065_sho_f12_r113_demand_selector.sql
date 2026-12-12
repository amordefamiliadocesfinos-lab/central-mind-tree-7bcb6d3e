-- SHO-F12 R1.13: bounded demand preference; preserve U03 admission and lease.
-- A pending queue advances the account's scheduling age by two minutes.
-- The finite bonus keeps idle-account discovery eligible as waiting age grows.
-- No priority for historical blocked/complete entries; no new writer or claim.
CREATE OR REPLACE FUNCTION public.select_shopee_engine_account()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE a uuid; d boolean;
BEGIN
 SELECT x.channel_account_id,coalesce(v.d11_next_discovery,true) INTO a,d
 FROM (SELECT DISTINCT channel_account_id FROM public.shopee_cycle_policy_revisions) x
 JOIN public.shopee_cycle_state v ON v.channel_account_id=x.channel_account_id
 WHERE public.read_shopee_engine_scope(x.channel_account_id)->>'mode'='d11'
 AND v.halted_code IS NULL AND (v.lease_expires_at IS NULL OR v.lease_expires_at<=clock_timestamp())
 AND public.admit_shopee_cycle_policy(x.channel_account_id,'intake') IS NOT NULL
 AND (public.admit_shopee_cycle_policy(x.channel_account_id,'discover')->>'expires_at')::timestamptz>clock_timestamp()+interval '90 seconds'
 ORDER BY v.updated_at - CASE WHEN EXISTS (
   SELECT 1 FROM public.shopee_cycle_orders q
   WHERE q.channel_account_id=x.channel_account_id AND q.state='pending'
 ) THEN interval '2 minutes' ELSE interval '0 seconds' END NULLS FIRST,
 v.updated_at NULLS FIRST,x.channel_account_id LIMIT 1;
 IF a IS NULL THEN RETURN jsonb_build_object('status','no_admitted_account'); END IF;
 RETURN jsonb_build_object('status','selected','account_id',a,'discovery_turn',d);
END $function$;
