-- D02-A: curated initial subset of TACO, 4th ed., NEPA/UNICAMP, 2011.
-- Table 1 printed pages 26,30,36,50,52,56,62. Per 100 g edible portion.
-- NA/trace/unsupplied values are not invented; fiber NA remains NULL.
-- Source permits reproduction with attribution. No existing entries overwritten.
INSERT INTO public.health_food_sources(source_code,name,provider_type,country_code,reference_url,license_label,release_label)
VALUES('TACO_2011','Tabela Brasileira de Composição de Alimentos — NEPA/UNICAMP','official_database','BR','https://nepa.unicamp.br/wp-content/uploads/sites/27/2023/10/taco_4_edicao_ampliada_e_revisada.pdf','Reprodução permitida com citação da fonte','4ª edição revisada e ampliada, 2011')
ON CONFLICT(source_code) DO NOTHING;
INSERT INTO public.health_foods(source_id,source_food_key,canonical_name,country_code,data_type,basis_amount,basis_unit,energy_kcal,protein_g,carbohydrate_g,fat_g,fiber_g,data_quality,source_version)
SELECT s.id,v.code,v.name,'BR','TACO Table 1',100,'g',v.kcal,v.protein,v.carbs,v.fat,v.fiber,'source_reported','TACO 4ª ed. 2011' FROM public.health_food_sources s CROSS JOIN (VALUES
('1','Arroz, integral, cozido',124,2.6,25.8,1,2.7),
('3','Arroz, tipo 1, cozido',128,2.5,28.1,0.2,1.6),
('4','Arroz, tipo 1, cru',358,7.2,78.8,0.3,1.6),
('7','Aveia, flocos, crua',394,13.9,66.6,8.5,9.1),
('64','Abóbora, cabotian, cozida',48,1.4,10.8,0.7,2.5),
('88','Batata, doce, cozida',77,0.6,18.4,0.1,2.2),
('179','Banana, nanica, crua',92,1.4,23.8,0.1,1.9),
('182','Banana, prata, crua',98,1.3,26,0.1,2),
('377','Carne, bovina, patinho, sem gordura, grelhado',219,35.9,0,7.3,NULL),
('396','Frango, coxa, com pele, assada',215,28.5,0.1,10.4,NULL),
('398','Frango, coxa, sem pele, cozida',167,26.9,0,5.8,NULL),
('408','Frango, peito, sem pele, cozido',163,31.5,0,3.2,NULL),
('410','Frango, peito, sem pele, grelhado',159,32,0,2.5,NULL),
('411','Frango, sobrecoxa, com pele, assada',260,28.7,0,15.2,NULL),
('413','Frango, sobrecoxa, sem pele, assada',233,29.2,0,12,NULL),
('486','Ovo, de galinha, clara, cozida/10minutos',59,13.4,0,0.1,NULL),
('487','Ovo, de galinha, gema, cozida/10minutos',353,15.9,1.6,30.8,NULL),
('488','Ovo, de galinha, inteiro, cozido/10minutos',146,13.3,0.6,9.5,NULL),
('490','Ovo, de galinha, inteiro, frito',240,15.6,1.2,18.6,NULL),
('561','Feijão, carioca, cozido',76,4.8,13.6,0.5,8.5),
('567','Feijão, preto, cozido',77,4.5,14,0.5,8.4),
('577','Lentilha, cozida',93,6.3,16.3,0.5,7.9)
) AS v(code,name,kcal,protein,carbs,fat,fiber) WHERE s.source_code='TACO_2011'
ON CONFLICT(source_id,source_food_key) DO NOTHING;
