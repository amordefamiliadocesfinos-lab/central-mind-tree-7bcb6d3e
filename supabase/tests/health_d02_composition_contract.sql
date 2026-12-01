-- D02-B disposable proof: existing M5 facts, atomic replacement, historical lineage and idempotency.
DO $$
DECLARE a uuid; u uuid; outsider uuid; original uuid; failed uuid; req uuid:=gen_random_uuid(); f uuid; ids uuid[]; parts jsonb; invalid jsonb; d date:=DATE '2026-12-06'; meal uuid;
BEGIN
 SELECT id,owner_auth_user_id INTO a,u FROM public.health_athletes LIMIT 1;
 SELECT id INTO outsider FROM auth.users WHERE id<>u LIMIT 1;
 SELECT id INTO f FROM public.health_foods WHERE canonical_name='Synthetic food' LIMIT 1;
 IF f IS NULL THEN RAISE EXCEPTION 'fixture food missing'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 original:=public.health_d01_log_quick_meal_preparation(a,d,'lunch','Relato original D02',gen_random_uuid(),'grilled','unknown');
 SELECT meal_log_id INTO meal FROM public.health_meal_items WHERE id=original;
 parts:=jsonb_build_array(jsonb_build_object('food_id',f,'grams',100,'origin','weighed','method','grilled','fat','none'),jsonb_build_object('food_id',f,'grams',50,'origin','visual_estimate','method','boiled','fat','unknown'));
 ids:=public.health_d02_confirm_composition(a,original,d,req,parts);
 IF cardinality(ids)<>2 OR public.health_d02_confirm_composition(a,original,d,req,parts)<>ids THEN RAISE EXCEPTION 'replay failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_meal_items WHERE id=original AND status='superseded' AND item_name_snapshot='Relato original D02' AND energy_kcal_snapshot IS NULL) THEN RAISE EXCEPTION 'original lost'; END IF;
 IF (SELECT count(*) FROM public.health_meal_items WHERE meal_log_id=meal AND status='active' AND supersedes_item_id=original)<>2 OR (SELECT sum(energy_kcal_snapshot) FROM public.health_meal_items WHERE meal_log_id=meal AND status='active')<>300 THEN RAISE EXCEPTION 'wrong totals or duplicate'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_meal_items WHERE id=ids[2] AND preparation_method='boiled' AND estimation_method='visual_estimate' AND quantity=50) THEN RAISE EXCEPTION 'part metadata lost'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_meal_item_events WHERE athlete_id=a AND client_event_id=req AND event_type='corrected' AND payload->'new_ids'=to_jsonb(ids)) THEN RAISE EXCEPTION 'audit lost'; END IF;
 BEGIN PERFORM public.health_d02_confirm_composition(a,original,d,req,jsonb_build_array(parts->0)); RAISE EXCEPTION 'expected conflict'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'request conflict' THEN RAISE; END IF; END;
 BEGIN PERFORM public.health_d02_confirm_composition(a,original,d,gen_random_uuid(),parts); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'original not eligible' THEN RAISE; END IF; END;
 failed:=public.health_d01_log_quick_meal_preparation(a,d,'lunch','Relato intacto',gen_random_uuid(),'unknown','unknown');
 SELECT meal_log_id INTO meal FROM public.health_meal_items WHERE id=failed;
 invalid:=jsonb_build_array(parts->0,jsonb_build_object('food_id',gen_random_uuid(),'grams',50,'origin','weighed','method','grilled','fat','none'));
 BEGIN PERFORM public.health_d02_confirm_composition(a,failed,d,gen_random_uuid(),invalid); RAISE EXCEPTION 'expected failure'; EXCEPTION WHEN OTHERS THEN IF SQLERRM='expected failure' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM public.health_meal_items WHERE meal_log_id=meal)<>1 OR NOT EXISTS(SELECT 1 FROM public.health_meal_items WHERE id=failed AND status='active') THEN RAISE EXCEPTION 'partial write'; END IF;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 BEGIN PERFORM public.health_d02_confirm_composition(a,failed,d,gen_random_uuid(),parts); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'not authorized for athlete' THEN RAISE; END IF; END;
 IF has_function_privilege('anon','public.health_d02_confirm_composition(uuid,uuid,date,uuid,jsonb)','EXECUTE') OR NOT has_function_privilege('authenticated','public.health_d02_confirm_composition(uuid,uuid,date,uuid,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'ACL failure'; END IF;
END $$;
