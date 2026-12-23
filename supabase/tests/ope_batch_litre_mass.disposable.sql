-- @PRIOR@
BEGIN;
ALTER TABLE products ADD COLUMN attributes jsonb;
INSERT INTO products(id,unit,is_active,is_manufactured,is_intermediate,variation_mode,name,attributes)
 VALUES('82e799a2-90db-437f-bb75-a044ea462843','g',true,false,false,'sem_variacao','Açúcar invertido','{"conversao_litro_kg":"pendente","uso":"preservar"}');
-- @0115@
COMMIT;
BEGIN;
DO $test$
DECLARE sugar uuid:='82e799a2-90db-437f-bb75-a044ea462843'; out_id uuid:=gen_random_uuid(); alt uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); loc uuid:=gen_random_uuid(); line uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); result jsonb; fact uuid; n int; attrs jsonb; snap jsonb;
BEGIN
 SELECT attributes INTO attrs FROM products WHERE id=sugar;
 IF attrs->>'uso'<>'preservar' OR attrs->'receita_litro_para_g'->>'grams_per_litre'<>'1380' THEN RAISE EXCEPTION 'seed provenance incorrect';END IF;
 IF has_function_privilege('authenticated','public.batch_recipe_stock_qty(numeric,text,text,uuid,jsonb)','EXECUTE') OR has_function_privilege('anon','public.register_intermediate_batch_fact(uuid,numeric,text,text,timestamptz)','EXECUTE') OR NOT has_function_privilege('authenticated','public.register_intermediate_batch_fact(uuid,numeric,text,text,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'ACL drift';END IF;
 IF public.batch_recipe_stock_qty(6,'L','g',NULL,attrs) IS DISTINCT FROM 8280::numeric OR public.batch_recipe_stock_qty(3000,'g','g',NULL,attrs) IS DISTINCT FROM 3000::numeric
 OR public.batch_recipe_stock_qty(6,'L','g',gen_random_uuid(),attrs) IS NOT NULL OR public.batch_recipe_stock_qty(6,'ml','g',NULL,attrs) IS NOT NULL
 OR public.batch_recipe_stock_qty(6,'L','g',NULL,'{}') IS NOT NULL OR public.batch_recipe_stock_qty(6,'L','g',NULL,jsonb_set(attrs,'{receita_litro_para_g,grams_per_litre}','0')) IS NOT NULL
 OR public.batch_recipe_stock_qty(6,'L','g',NULL,jsonb_set(attrs,'{receita_litro_para_g,grams_per_litre}','"1380"')) IS NOT NULL THEN RAISE EXCEPTION 'conversion guard failed'; END IF;
 INSERT INTO products(id,unit,is_active,is_manufactured,is_intermediate,variation_mode,name) VALUES(out_id,'g',true,true,true,'sem_variacao','Recheio'),(alt,'g',true,false,false,'sem_variacao','Outra marca');
 INSERT INTO storage_locations VALUES(loc,'Fábrica',true);
 INSERT INTO product_batch_recipes VALUES(r,out_id,NULL,'TEST-L','g');
 INSERT INTO product_batch_recipe_items VALUES(line,r,sugar,NULL,6,'L','mapeado','quantidade');
 INSERT INTO inventory(product_id,location,location_id,quantity) VALUES(sugar,'Fábrica',loc,20000),(alt,'Fábrica',loc,6000);
 result:=register_intermediate_batch_fact(r,34000,'density:first');fact:=(result->>'production_fact_id')::uuid;
 IF result->>'success'<>'true' OR (result->>'material_adjustment_required')::boolean OR (SELECT quantity FROM inventory WHERE product_id=sugar)<>11720
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND quantity_consumed=8280 AND quantity_applied=8280 AND unit_snapshot='g')
 OR (SELECT quantity FROM inventory WHERE product_id=out_id)<>34000 OR (SELECT qty FROM product_batch_recipe_items WHERE id=line)<>6 THEN RAISE EXCEPTION 'first lot failed %',result;END IF;
 SELECT material_selection_snapshot INTO snap FROM production_facts WHERE id=fact;
 IF snap->0->>'recipe_qty'<>'6' OR snap->0->>'recipe_unit'<>'L' OR snap->0->'unit_conversion'->>'status'<>'estimated' OR (snap->0->>'qty_per_batch')::numeric<>8280 THEN RAISE EXCEPTION 'snapshot lost %',snap;END IF;
 SELECT count(*) INTO n FROM inventory_movements;
 UPDATE products SET attributes=jsonb_set(attributes,'{receita_litro_para_g,grams_per_litre}','1400') WHERE id=sugar;
 result:=register_intermediate_batch_fact(r,34000,'density:first');
 IF result->>'already_processed'<>'true' OR result->'material_selection_snapshot'<>snap OR (SELECT count(*) FROM inventory_movements)<>n THEN RAISE EXCEPTION 'retry changed history';END IF;
 -- A grammatical recipe stays 3kg even after factor changes.
 UPDATE product_batch_recipe_items SET qty=3000,unit='g' WHERE id=line;
 result:=register_intermediate_batch_fact(r,33000,'density:grams');fact:=(result->>'production_fact_id')::uuid;
 IF result->>'success'<>'true' OR (SELECT quantity FROM inventory WHERE product_id=sugar)<>8720 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND quantity_applied=3000) THEN RAISE EXCEPTION 'gram recipe changed';END IF;
 -- New lot uses new factor, group can allocate normalized demand split; snapshot retains factor.
 UPDATE product_batch_recipe_items SET qty=6,unit='L' WHERE id=line;
 INSERT INTO supply_groups VALUES(g,'Açúcar invertido','g',true);
 INSERT INTO supply_group_product_links(supply_group_id,product_id,is_active) VALUES(g,sugar,true),(g,alt,true);
 UPDATE inventory SET quantity=3000 WHERE product_id=sugar;
 result:=register_intermediate_batch_fact(r,34000,'density:group');fact:=(result->>'production_fact_id')::uuid;
 IF (result->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=sugar AND quantity_applied=3000)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=alt AND quantity_applied=5400)
 OR (SELECT quantity FROM inventory WHERE product_id=alt)<>600 THEN RAISE EXCEPTION 'group conversion %',result;END IF;
 result:=register_intermediate_batch_fact(r,34000,'density:short');fact:=(result->>'production_fact_id')::uuid;
 IF NOT (result->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=sugar AND quantity_consumed=7800 AND quantity_applied=0 AND adjustment_status='pending')
 OR EXISTS(SELECT 1 FROM inventory WHERE quantity<0) THEN RAISE EXCEPTION 'shortage %',result;END IF;
 UPDATE products SET attributes='{}' WHERE id=sugar;
 SELECT count(*) INTO n FROM production_facts;
 result:=register_intermediate_batch_fact(r,34000,'density:missing');
 IF result->>'reason'<>'recipe_unit_incompatible' OR (SELECT count(*) FROM production_facts)<>n THEN RAISE EXCEPTION 'missing density wrote fact';END IF;
END $test$;
ROLLBACK;
