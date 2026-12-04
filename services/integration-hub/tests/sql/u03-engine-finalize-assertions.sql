-- Disposable authenticated author: apply the exact incremental migration, no synthetic cutover receipt.
\ir u03-engine-finalize-candidate.sql
\ir u03-engine-admin-reader-candidate.sql
\ir ../../../../drizzle/migrations/0022_sho_u04_u05_simplify_cutover.sql
UPDATE public.app_admin_capabilities SET active=true,revoked_at=NULL WHERE auth_user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
UPDATE public.shopee_oauth_connections SET shop_status='NORMAL',authorization_expires_at=clock_timestamp()+interval '1 day'
 WHERE channel_account_id='b4027369-5abf-4ac1-ab24-862334fae892';
-- Actual existing authenticated policy author, now permitted only under
-- transitioning/D11 authority for the legacy account.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ DECLARE x jsonb; BEGIN
 x:=public.append_shopee_cycle_policy_revision('b4027369-5abf-4ac1-ab24-862334fae892',0,'30000000-0000-4000-8000-000000000001','configure',
 jsonb_build_object('capabilities',jsonb_build_object('discover',true,'intake',true,'ship',false,'label',false,'refresh',false),
 'page_size',5,'max_actions_per_cycle',1,'work_budget_ms',48000,'history_cutoff',floor(extract(epoch FROM clock_timestamp()))::bigint-60,
 'expires_at',clock_timestamp()+interval '1 day','fiscal_mode','cpf_no_invoice_step','shipping_mode','simple_dropoff',
 'shipping_evidence_ref','fixture/logistics','document_type','NORMAL_AIR_WAYBILL'),'fixture/policy');
 IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'authenticated transition policy refused: %',x; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF has_table_privilege('authenticated','shopee_engine_private.cutover_receipts','INSERT')
 OR has_table_privilege('service_role','shopee_engine_private.cutover_receipts','INSERT')
 OR has_table_privilege('d11_policy_author','shopee_engine_private.cutover_receipts','INSERT')
 OR has_function_privilege('service_role','public.finish_shopee_engine_transition(uuid,integer,uuid,uuid,text)','EXECUTE')
 THEN RAISE EXCEPTION 'independent receipt boundary failed'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
DO $$ BEGIN
 IF public.finish_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',2,'10000000-0000-4000-8000-000000000003',NULL,'fixture/final')->>'status' IS DISTINCT FROM 'generation_conflict'
 THEN RAISE EXCEPTION 'wrong generation accepted'; END IF;
END $$;
RESET ROLE;
INSERT INTO public.shopee_cycle_orders(channel_account_id,order_sn,state) VALUES('b4027369-5abf-4ac1-ab24-862334fae892','U03HISTORY01','complete'),
 ('b4027369-5abf-4ac1-ab24-862334fae892','U03PENDING01','pending');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.finish_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',1,'10000000-0000-4000-8000-000000000003',NULL,'fixture/final')->>'status' IS DISTINCT FROM 'drain_not_complete'
 THEN RAISE EXCEPTION 'pending queue accepted'; END IF;
END $$;
RESET ROLE;
UPDATE public.shopee_cycle_orders SET state='blocked',last_code='fixture_manual_quarantine' WHERE order_sn='U03PENDING01';
SET LOCAL ROLE authenticated;
DO $$ DECLARE x jsonb; BEGIN
 x:=public.finish_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',1,'10000000-0000-4000-8000-000000000003',NULL,'fixture/final');
 IF x->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'finalization refused: %',x; END IF;
 IF public.finish_shopee_engine_transition('b4027369-5abf-4ac1-ab24-862334fae892',1,'10000000-0000-4000-8000-000000000003',NULL,'fixture/final')->>'status' IS DISTINCT FROM 'already_recorded'
 THEN RAISE EXCEPTION 'finalization replay failed'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF public.read_shopee_engine_scope('b4027369-5abf-4ac1-ab24-862334fae892')->>'mode' IS DISTINCT FROM 'd11'
 OR NOT EXISTS(SELECT 1 FROM public.shopee_cycle_state v JOIN public.shopee_cycle_policy_revisions r USING(channel_account_id)
 WHERE v.channel_account_id='b4027369-5abf-4ac1-ab24-862334fae892' AND v.time_from=r.history_cutoff AND v.cursor IS NULL AND v.d11_next_discovery)
 OR EXISTS(SELECT 1 FROM shopee_engine_private.cutover_receipts)
 OR (SELECT count(*) FROM public.shopee_cycle_orders WHERE channel_account_id='b4027369-5abf-4ac1-ab24-862334fae892' AND state IN ('complete','blocked'))<>2
 THEN RAISE EXCEPTION 'cutover postcondition failed'; END IF;
END $$;
\echo SHO_U04_U05_NO_RECEIPT_FINALIZATION_PASS
