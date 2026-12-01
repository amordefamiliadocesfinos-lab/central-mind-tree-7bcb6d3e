-- Disposable D02-C contract. Extend the existing minimal food fixture with source identity.
CREATE TABLE public.health_food_sources(id uuid PRIMARY KEY,source_code text NOT NULL);
ALTER TABLE public.health_foods ADD COLUMN source_food_key text;
DO $$
DECLARE a uuid; u uuid; outsider uuid; s uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); otherfood uuid; original uuid; rejected uuid; req uuid:=gen_random_uuid(); ids uuid[]; parts jsonb; invalid jsonb; d date:=DATE '2026-12-07';
BEGIN
 SELECT id,owner_auth_user_id INTO a,u FROM public.health_athletes LIMIT 1;
 SELECT id INTO outsider FROM auth.users WHERE id<>u LIMIT 1;
 SELECT id INTO otherfood FROM public.health_foods WHERE canonical_name='Synthetic food' LIMIT 1;
 INSERT INTO public.health_food_sources(id,source_code) VALUES(s,'TACO_2011');
 INSERT INTO public.health_foods(id,source_id,source_food_key,canonical_name,source_version,basis_amount,basis_unit,energy_kcal,protein_g,carbohydrate_g,fat_g,fiber_g)
 VALUES(f,s,'3','Arroz, tipo 1, cozido','TACO 4ª ed. 2011',100,'g',128,2.5,28.1,.2,1.6);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 original:=public.health_d01_log_quick_meal_preparation(a,d,'lunch','3 colheres de arroz',gen_random_uuid(),'boiled','unknown');
 parts:=jsonb_build_array(jsonb_build_object('food_id',f,'grams',60,'origin','visual_estimate','method','boiled','fat','unknown','portion',jsonb_build_object('code','rice-white-spoon','count',3)));
 ids:=public.health_d02_confirm_composition(a,original,d,req,parts);
 IF cardinality(ids)<>1 OR public.health_d02_confirm_composition(a,original,d,req,parts)<>ids THEN RAISE EXCEPTION 'household replay failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_meal_items WHERE id=ids[1] AND status='active' AND quantity=60 AND energy_kcal_snapshot=76.8 AND estimation_method='visual_estimate' AND household_measure_text LIKE '%TBCA BRC0018A%') THEN RAISE EXCEPTION 'household provenance or nutrition lost'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_meal_item_events WHERE athlete_id=a AND client_event_id=req AND payload->'parts'=parts) THEN RAISE EXCEPTION 'household audit lost'; END IF;
 rejected:=public.health_d01_log_quick_meal_preparation(a,d,'lunch','Relato intacto',gen_random_uuid(),'unknown','unknown');
 invalid:=jsonb_set(parts,'{0,grams}','61');
 BEGIN PERFORM public.health_d02_confirm_composition(a,rejected,d,gen_random_uuid(),invalid); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'invalid household portion' THEN RAISE; END IF; END;
 invalid:=jsonb_set(parts,'{0,food_id}',to_jsonb(otherfood));
 BEGIN PERFORM public.health_d02_confirm_composition(a,rejected,d,gen_random_uuid(),invalid); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'invalid household portion' THEN RAISE; END IF; END;
 invalid:=jsonb_set(parts,'{0,origin}','"weighed"');
 BEGIN PERFORM public.health_d02_confirm_composition(a,rejected,d,gen_random_uuid(),invalid); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'invalid household portion' THEN RAISE; END IF; END;
 IF NOT EXISTS(SELECT 1 FROM public.health_meal_items WHERE id=rejected AND status='active') OR EXISTS(SELECT 1 FROM public.health_meal_items WHERE supersedes_item_id=rejected) THEN RAISE EXCEPTION 'invalid portion caused partial write'; END IF;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 BEGIN PERFORM public.health_d02_confirm_composition(a,rejected,d,gen_random_uuid(),parts); RAISE EXCEPTION 'expected rejection'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'not authorized for athlete' THEN RAISE; END IF; END;
 IF has_function_privilege('anon','public.health_d02_confirm_composition(uuid,uuid,date,uuid,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'ACL failure'; END IF;
END $$;
