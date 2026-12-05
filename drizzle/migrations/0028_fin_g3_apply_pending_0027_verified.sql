DO $verify$
BEGIN
 IF EXISTS (
  SELECT 1 FROM (VALUES
   ('fin_e3_card_private','owner_capability_id','c06766177a66ba6b06689e6d0710c4af'),
   ('fin_e3_card_private','lock_owner_capability','39bdccb27dbe1dde1421fd40c56b1d26'),
   ('fin_e3_card_private','writer_status','2e3e21634f2412ba2844b2e64cb4c33a'),
   ('fin_e3_card_private','owner_residual_snapshot','171d0814b97a6a1038a0823489a04377'),
   ('fin_e3_card_private','prepare_reviewed_residual','a533216123b08955c2b8b0c1d9fa3548'),
   ('fin_e3_card_private','prepare_owner_residual','b9a4b3d1f5158234bcb6e315034e61b4'),
   ('fin_e3_card_private','reviewed_residual_preview','1bbb3a80fbb28248c74566a2b98aa6ae'),
   ('fin_e3_card_private','apply_reviewed_residual','62b784ed01109416e7734afd19c747ac'),
   ('fin_e3_card_private','import_purchases','e5922e6da2dc7f215c2197c9ea35fc8a'),
   ('public','fin_g3_prepare_owner_residual_v1','d5c715594287ae33996c557300fbd66c')
  ) expected(schema_name,function_name,body_hash)
  WHERE (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname=expected.schema_name AND p.proname=expected.function_name
   AND md5(p.prosrc)=expected.body_hash)<>1
 ) THEN RAISE EXCEPTION 'FIN G3 integrated 0027 function body mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE hash='6e80f849d32d66a0f01d555792549f6e0bc369682da0104f2b67b22597694832' AND created_at=1796420760000)
 THEN RAISE EXCEPTION 'FIN G3 integrated 0027 ledger missing'; END IF;
 IF (SELECT md5(string_agg(to_jsonb(l)::text,'|' ORDER BY l.id)) FROM drizzle.__drizzle_migrations l WHERE id<=29) IS DISTINCT FROM 'ad16fd16639d3955768e6dfbfc48f68c'
 THEN RAISE EXCEPTION 'FIN G3 previous migration history changed'; END IF;
 IF (SELECT count(*) FROM public.app_admin_capabilities WHERE capability='finance_g3_owner' AND auth_user_id='701c0612-a2da-4a8e-b9f1-4322d801ca8c' AND active AND revoked_at IS NULL)<>1
 THEN RAISE EXCEPTION 'FIN G3 confirmed owner designation unavailable'; END IF;
 IF (SELECT md5(string_agg(to_jsonb(e)::text,'|' ORDER BY e.id)) FROM public.financial_entries e) IS DISTINCT FROM '9d4e78b2eef4e0318c09f80cdba2132f'
 OR (SELECT md5(string_agg(to_jsonb(m)::text,'|' ORDER BY m.id)) FROM public.financial_movements m) IS DISTINCT FROM '6a7d3f1fa9eb223e0edb7b2d845a3a9d'
 OR (SELECT md5(string_agg(to_jsonb(a)::text,'|' ORDER BY a.id)) FROM public.financial_accounts a) IS DISTINCT FROM '6eba8e0391c9774d490c686e0b1f47d6'
 THEN RAISE EXCEPTION 'FIN G3 financial preflight snapshot changed'; END IF;
END $verify$;