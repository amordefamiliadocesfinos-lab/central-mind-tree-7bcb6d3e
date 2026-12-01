-- Disposable only: actual M2 catalog and D02 seed, no personal data.
DO $$
BEGIN
 IF (SELECT count(*) FROM public.health_foods f JOIN public.health_food_sources s ON s.id=f.source_id WHERE s.source_code='TACO_2011' AND f.is_active)<>22 THEN RAISE EXCEPTION 'initial reference coverage mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_foods f JOIN public.health_food_sources s ON s.id=f.source_id WHERE s.source_code='TACO_2011' AND f.source_food_key='3' AND f.basis_amount=100 AND f.basis_unit='g' AND f.energy_kcal=128 AND f.protein_g=2.5 AND f.carbohydrate_g=28.1 AND f.fat_g=.2 AND f.fiber_g=1.6) THEN RAISE EXCEPTION 'rice reference differs'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.health_foods f JOIN public.health_food_sources s ON s.id=f.source_id WHERE s.source_code='TACO_2011' AND f.source_food_key='411' AND f.energy_kcal=260 AND f.fiber_g IS NULL AND f.canonical_name LIKE '%assada') THEN RAISE EXCEPTION 'preparation or NA lost'; END IF;
 IF has_table_privilege('anon','public.health_foods','SELECT') OR has_table_privilege('authenticated','public.health_foods','INSERT') OR NOT has_table_privilege('authenticated','public.health_foods','SELECT') THEN RAISE EXCEPTION 'catalog ACL altered'; END IF;
END $$;
