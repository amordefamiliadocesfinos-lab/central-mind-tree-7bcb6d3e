-- Reuse previous batch and group tests, then actual Porto Gel helper (not a stub).
-- @PRIOR@
BEGIN;
-- @PORTOGEL@
-- @0114@
COMMIT;
BEGIN;
DO $test$
DECLARE out_id uuid:=gen_random_uuid(); p uuid:='6e757550-a9b6-4644-8164-8c802760e373'; bulk uuid:='fcf97062-683f-4921-b941-5236613c32fb'; ten uuid:='9173505d-7720-40b6-8040-84d68a3c2334'; three uuid:='5d4602ba-0db4-4095-8866-6e702fa192c5'; one uuid:='ae7c8013-de6c-4806-9450-abcab2202aa9'; loc uuid:=gen_random_uuid(); other_loc uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); line uuid:=gen_random_uuid(); result jsonb; fact uuid; n int;
BEGIN
 IF has_function_privilege('anon','public.register_intermediate_batch_fact(uuid,numeric,text,text,timestamptz)','EXECUTE') OR NOT has_function_privilege('authenticated','public.register_intermediate_batch_fact(uuid,numeric,text,text,timestamptz)','EXECUTE') OR has_function_privilege('authenticated','public.ensure_portogel_production_material(uuid,numeric)','EXECUTE') THEN RAISE EXCEPTION 'ACL drift'; END IF;
 INSERT INTO products(id,unit,is_active,is_manufactured,is_intermediate,variation_mode,name) VALUES(out_id,'g',true,true,true,'sem_variacao','Recheio'),(p,'g',true,false,false,'variacoes_fisicas','Porto Gel');
 INSERT INTO product_variants VALUES(bulk,p,'g',true,'Produção g'),(ten,p,'un',true,'10kg'),(three,p,'un',true,'3kg'),(one,p,'un',true,'1kg');
 INSERT INTO storage_locations VALUES(loc,'Fábrica',true),(other_loc,'Outro',true);
 INSERT INTO product_batch_recipes VALUES(r,out_id,NULL,'PORTO','g');
 INSERT INTO product_batch_recipe_items VALUES(line,r,p,bulk,1000,'g','mapeado','quantidade');
 -- Current-size scenario, isolated database. Canonical priority 10kg -> 3kg -> 1kg.
 INSERT INTO inventory(product_id,variant_id,location,location_id,quantity) VALUES(p,bulk,'Fábrica',loc,0),(p,ten,'Fábrica',loc,8),(p,three,'Fábrica',loc,4),(p,one,'Fábrica',loc,14);
 result:=register_intermediate_batch_fact(r,32000,'porto:open');fact:=(result->>'production_fact_id')::uuid;
 IF (result->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=p AND variant_id=bulk AND quantity_applied=1000 AND adjustment_status='applied')
 OR (SELECT quantity FROM inventory WHERE product_id=p AND variant_id=ten AND location='Fábrica')<>7
 OR (SELECT quantity FROM inventory WHERE product_id=p AND variant_id=bulk AND location='Fábrica')<>9000
 OR (SELECT quantity FROM inventory WHERE product_id=p AND variant_id=three AND location='Fábrica')<>4
 OR (SELECT quantity FROM inventory WHERE product_id=p AND variant_id=one AND location='Fábrica')<>14
 OR (SELECT count(*) FROM inventory_movements WHERE reference_id=fact AND reference_type='portogel_auto_open')<>2
 OR NOT EXISTS(SELECT 1 FROM inventory_movements WHERE reference_id=fact AND reference_type='portogel_auto_open' AND variant_id=ten AND movement_type='out' AND quantity=1)
 OR NOT EXISTS(SELECT 1 FROM inventory_movements WHERE reference_id=fact AND reference_type='portogel_auto_open' AND variant_id=bulk AND movement_type='in' AND quantity=10000)
 OR (SELECT quantity FROM inventory WHERE product_id=out_id)<>32000 THEN RAISE EXCEPTION 'automatic opening failed %',result; END IF;
 SELECT count(*) INTO n FROM inventory_movements;
 result:=register_intermediate_batch_fact(r,32000,'porto:open');
 IF NOT (result->>'already_processed')::boolean OR (SELECT count(*) FROM inventory_movements)<>n THEN RAISE EXCEPTION 'retry opened again';END IF;
 result:=register_intermediate_batch_fact(r,31000,'porto:available');fact:=(result->>'production_fact_id')::uuid;
 IF (result->>'material_adjustment_required')::boolean OR (SELECT quantity FROM inventory WHERE product_id=p AND variant_id=bulk AND location='Fábrica')<>8000
 OR EXISTS(SELECT 1 FROM inventory_movements WHERE reference_id=fact AND reference_type='portogel_auto_open') THEN RAISE EXCEPTION 'unnecessary opening';END IF;
 -- Only remaining 3kg allowed: 2.5kg need, 500g remainder.
 UPDATE inventory SET quantity=0 WHERE product_id=p AND variant_id IN (bulk,ten,one) AND location='Fábrica';
 UPDATE product_batch_recipe_items SET qty=2500 WHERE id=line;
 result:=register_intermediate_batch_fact(r,30000,'porto:3kg');fact:=(result->>'production_fact_id')::uuid;
 IF (result->>'material_adjustment_required')::boolean OR (SELECT quantity FROM inventory WHERE product_id=p AND variant_id=bulk AND location='Fábrica')<>500 OR (SELECT quantity FROM inventory WHERE product_id=p AND variant_id=three AND location='Fábrica')<>3 THEN RAISE EXCEPTION 'fallback size failed';END IF;
 -- One kg, no 3/10kg; 500g already open, 1kg need.
 UPDATE inventory SET quantity=0 WHERE product_id=p AND variant_id=three AND location='Fábrica';
 UPDATE inventory SET quantity=1 WHERE product_id=p AND variant_id=one AND location='Fábrica';
 UPDATE product_batch_recipe_items SET qty=1000 WHERE id=line;
 result:=register_intermediate_batch_fact(r,30000,'porto:1kg');fact:=(result->>'production_fact_id')::uuid;
 IF (result->>'material_adjustment_required')::boolean OR (SELECT quantity FROM inventory WHERE product_id=p AND variant_id=bulk AND location='Fábrica')<>500 OR (SELECT quantity FROM inventory WHERE product_id=p AND variant_id=one AND location='Fábrica')<>0 THEN RAISE EXCEPTION '1kg opening failed';END IF;
 -- No sealed packages in factory; other location must not be opened, genuine shortage pending.
 INSERT INTO inventory(product_id,variant_id,location,location_id,quantity) VALUES(p,ten,'Outro',other_loc,2);
 result:=register_intermediate_batch_fact(r,30000,'porto:short');fact:=(result->>'production_fact_id')::uuid;
 IF NOT (result->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND quantity_consumed=1000 AND quantity_applied=500 AND adjustment_status='pending')
 OR (SELECT quantity FROM inventory WHERE product_id=p AND variant_id=ten AND location='Outro')<>2
 OR EXISTS(SELECT 1 FROM inventory WHERE quantity<0) THEN RAISE EXCEPTION 'shortage / location failed %',result;END IF;
END $test$;
ROLLBACK;
