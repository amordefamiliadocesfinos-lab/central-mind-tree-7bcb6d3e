-- D02-D: verified additions, no overwriting of existing foods or historical snapshots.
-- NEPA/UNICAMP, TACO 4th ed. 2011, Table 1, printed page recorded per food.
-- NA, trace (Tr), and unavailable values are NULL, not zero; all values per 100 g edible part.
INSERT INTO public.health_foods(source_id,source_food_key,canonical_name,country_code,data_type,basis_amount,basis_unit,energy_kcal,protein_g,carbohydrate_g,fat_g,fiber_g,data_quality,source_version)
SELECT s.id,v.code,v.name,'BR','TACO Table 1 p. '||v.page,100,'g',v.kcal,v.protein,v.carbs,v.fat,v.fiber,'source_reported','TACO 4ª ed. 2011'
FROM public.health_food_sources s CROSS JOIN (VALUES
('52','Pão, trigo, forma, integral',253,9.4,49.9,3.7,6.9,28),
('53','Pão, trigo, francês',300,8,58.6,3.1,2.3,28),
('40','Macarrão, trigo, cru',371,10,77.9,1.3,2.9,28),
('45','Milho, verde, enlatado, drenado',98,3.2,17.1,2.4,4.6,28),
('62','Polenta, pré-cozida',103,2.3,23.3,0.3,2.4,28),
('70','Abobrinha, italiana, cozida',15,1.1,3,0.2,1.6,30),
('78','Alface, crespa, crua',11,1.3,1.7,0.2,1.8,30),
('86','Batata, baroa, cozida',80,0.9,18.9,0.2,1.8,30),
('91','Batata, inglesa, cozida',52,1.2,11.9,NULL,1.3,30),
('93','Batata, inglesa, frita',267,5,35.6,13.1,8.1,30),
('97','Beterraba, cozida',32,1.3,7.2,0.1,1.9,32),
('100','Brócolis, cozido',25,2.1,4.4,0.5,3.4,32),
('109','Cenoura, cozida',30,0.8,6.7,0.2,2.6,32),
('110','Cenoura, crua',34,1.3,7.7,0.2,3.2,32),
('116','Couve, manteiga, refogada',90,1.7,8.7,6.6,5.7,32),
('118','Couve-flor, cozida',19,1.2,3.9,0.3,2.1,32),
('129','Mandioca, cozida',125,0.6,30.1,0.3,1.6,34),
('140','Pão, de queijo, assado',363,5.1,34.2,24.6,0.6,34),
('142','Pepino, cru',10,0.9,2,NULL,1.1,34),
('157','Tomate, com semente, cru',15,1.1,3.1,0.2,1.2,34),
('163','Abacate, cru',96,1.2,6,8.4,6.3,36),
('164','Abacaxi, cru',48,0.9,12.3,0.1,1,36),
('168','Açaí, polpa, congelada',58,0.8,6.2,3.9,2.6,36),
('167','Açaí, polpa, com xarope de guaraná e glucose',110,0.7,21.5,3.7,1.7,36),
('200','Goiaba, vermelha, com casca, crua',54,1.1,13,0.4,6.2,38),
('214','Laranja, pêra, crua',37,1,8.9,0.1,0.8,38),
('256','Uva, Itália, crua',53,0.7,13.6,0.2,0.9,42),
('260','Azeite, de oliva, extra virgem',884,NULL,NULL,100,NULL,42),
('261','Manteiga, com sal',726,0.4,0.1,82.4,NULL,42),
('272','Óleo, de soja',884,NULL,NULL,100,NULL,42),
('277','Atum, conserva em óleo',166,26.2,0,6,NULL,42),
('284','Camarão, Rio Grande, grande, cozido',90,19,0,1,NULL,44),
('301','Merluza, filé, assado',122,26.6,0,0.9,NULL,44),
('374','Carne, bovina, paleta, sem gordura, cozida',194,29.7,0,7.4,NULL,50),
('383','Carne, bovina, picanha, sem gordura, grelhada',238,31.9,0,11.3,NULL,50),
('395','Frango, coração, grelhado',207,22.4,0.6,12.1,NULL,50),
('406','Frango, peito, com pele, assado',212,33.4,0,7.6,NULL,52),
('432','Porco, lombo, assado',210,35.7,0,6.4,NULL,52),
('448','Iogurte, natural',51,4.1,1.9,3,NULL,54),
('449','Iogurte, natural, desnatado',41,3.8,5.8,0.3,NULL,54),
('461','Queijo, minas, frescal',264,17.4,3.2,20.2,NULL,54),
('463','Queijo, mozarela',330,22.6,3,25.2,NULL,54),
('558','Amendoim, torrado, salgado',606,22.5,18.7,54,7.8,62),
('563','Feijão, fradinho, cozido',78,5.1,13.5,0.6,7.5,62),
('584','Soja, queijo (tofu)',64,6.6,2.1,4,0.8,64),
('589','Castanha-do-Brasil, crua',643,14.5,15.1,63.5,7.9,64)
) AS v(code,name,kcal,protein,carbs,fat,fiber,page) WHERE s.source_code='TACO_2011'
ON CONFLICT(source_id,source_food_key) DO NOTHING;
-- USDA National Nutrient Database for Standard Reference, Release 28 (2015).
-- Separate registry: not Foundation Foods nor FDC ID; keys are NDB numbers.
INSERT INTO public.health_food_sources(source_code,name,provider_type,country_code,reference_url,license_label,release_label)
VALUES('USDA_SR28','USDA National Nutrient Database for Standard Reference','official_database','US','https://www.ars.usda.gov/ARSUserFiles/80400525/Data/SR/SR28/','Dados USDA de domínio público','Release 28, 2015')
ON CONFLICT(source_code) DO NOTHING;
INSERT INTO public.health_foods(source_id,source_food_key,canonical_name,country_code,data_type,basis_amount,basis_unit,energy_kcal,protein_g,carbohydrate_g,fat_g,fiber_g,sodium_mg,data_quality,source_version)
SELECT s.id,v.code,v.name,'US',v.report,100,'g',v.kcal,v.protein,v.carbs,v.fat,v.fiber,v.sodium,'source_reported','USDA SR28 (2015)'
FROM public.health_food_sources s CROSS JOIN (VALUES
('01256','Iogurte, grego, natural, desnatado', 'sr28fg01.pdf p. 696 / NDB 01256',59,10.19,3.60,.39,0,36),
('15262','Tilápia, preparada com calor seco', 'sr28fg15.pdf p. 547 / NDB 15262',128,26.15,0,2.65,0,56)
) AS v(code,name,report,kcal,protein,carbs,fat,fiber,sodium) WHERE s.source_code='USDA_SR28'
ON CONFLICT(source_id,source_food_key) DO NOTHING;
