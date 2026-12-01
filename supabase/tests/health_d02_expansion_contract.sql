-- D02-D disposable catalog proof; no hosted data.
DO $$
BEGIN
 IF (SELECT count(*) FROM public.health_foods f JOIN public.health_food_sources s ON s.id=f.source_id WHERE s.source_code='TACO_2011' AND f.is_active)<>68 THEN RAISE EXCEPTION 'TACO expansion count mismatch'; END IF;
 IF (SELECT count(*) FROM public.health_foods f JOIN public.health_food_sources s ON s.id=f.source_id WHERE s.source_code='USDA_SR28' AND f.is_active)<>2 THEN RAISE EXCEPTION 'USDA expansion count mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_foods f JOIN public.health_food_sources s ON s.id=f.source_id WHERE s.source_code='TACO_2011' AND f.source_food_key='3' AND f.energy_kcal=128 AND f.protein_g=2.5) THEN RAISE EXCEPTION 'original changed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_foods f JOIN public.health_food_sources s ON s.id=f.source_id WHERE s.source_code='TACO_2011' AND f.source_food_key='91' AND f.fat_g IS NULL AND f.energy_kcal=52 AND f.data_type='TACO Table 1 p. 30') THEN RAISE EXCEPTION 'trace or provenance lost'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_foods f JOIN public.health_food_sources s ON s.id=f.source_id WHERE s.source_code='USDA_SR28' AND f.source_food_key='01256' AND f.source_version='USDA SR28 (2015)' AND f.protein_g=10.19 AND f.energy_kcal=59 AND f.sodium_mg=36) THEN RAISE EXCEPTION 'USDA provenance mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_foods f JOIN public.health_food_sources s ON s.id=f.source_id WHERE s.source_code='USDA_SR28' AND f.source_food_key='15262' AND f.energy_kcal=128 AND f.protein_g=26.15 AND f.fat_g=2.65) THEN RAISE EXCEPTION 'USDA fish reference mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.health_foods f JOIN public.health_food_sources s ON s.id=f.source_id WHERE s.source_code IN ('TACO_2011','USDA_SR28') AND (f.basis_amount<>100 OR f.basis_unit<>'g' OR f.energy_kcal IS NULL OR f.source_version IS NULL)) THEN RAISE EXCEPTION 'basis or traceability mismatch'; END IF;
 IF has_table_privilege('anon','public.health_foods','SELECT') OR has_table_privilege('authenticated','public.health_foods','INSERT') THEN RAISE EXCEPTION 'ACL changed'; END IF;
END $$;
