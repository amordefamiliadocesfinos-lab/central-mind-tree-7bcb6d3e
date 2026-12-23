-- Existing guard scenario is executed first, with its real canonical writer.
-- @BASE@
BEGIN;
ALTER TABLE products ADD COLUMN deleted_at timestamptz;
ALTER TABLE production_facts ADD COLUMN material_selection_snapshot jsonb;
CREATE TABLE public.product_components(id uuid PRIMARY KEY,product_id uuid,product_variant_id uuid,component_id uuid,variant_id uuid,qty_per_unit numeric);
CREATE TABLE public.supply_groups(id uuid PRIMARY KEY,name text,comparison_unit text,is_active boolean);
CREATE TABLE public.supply_group_product_links(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),supply_group_id uuid,product_id uuid,variant_id uuid,is_active boolean);
CREATE TABLE public.bom_supply_group_links(bom_component_id uuid PRIMARY KEY,supply_group_id uuid NOT NULL);
-- The prior guard fixture wraps 0096 in rolled back transaction; reapply now.
-- @0096@
-- @0112@
-- @0113@
COMMIT;
BEGIN;
DO $test$
DECLARE out_id uuid:=gen_random_uuid(); out2 uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); fixed_id uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); r2 uuid:=gen_random_uuid(); loc uuid:=gen_random_uuid(); line uuid:=gen_random_uuid(); result jsonb; fact uuid; n int; plan jsonb;
BEGIN
 IF has_function_privilege('anon','public.resolve_batch_group_materials(uuid)','EXECUTE') OR has_function_privilege('authenticated','public.resolve_batch_group_materials(uuid)','EXECUTE') OR has_function_privilege('authenticated','public.allocate_production_supply_materials(uuid,jsonb,numeric)','EXECUTE') OR NOT has_function_privilege('authenticated','public.register_intermediate_batch_fact(uuid,numeric,text,text,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'ACL drift'; END IF;
 INSERT INTO products(id,unit,is_active,is_manufactured,is_intermediate,variation_mode,name) VALUES(out_id,'g',true,true,true,'sem_variacao','Base'),(out2,'g',true,true,true,'sem_variacao','Recheio'),(a,'g',true,false,false,'sem_variacao','Leite A'),(b,'g',true,false,false,'sem_variacao','Leite B'),(c,'g',true,false,false,'sem_variacao','Leite C'),(fixed_id,'g',true,false,false,'sem_variacao','Glucose');
 INSERT INTO storage_locations VALUES(loc,'Fábrica',true);
 INSERT INTO supply_groups VALUES(g,'Leite condensado','g',true),(other,'Outra função','g',true);
 INSERT INTO supply_group_product_links(supply_group_id,product_id,variant_id,is_active) VALUES(g,a,NULL,true),(g,b,NULL,true),(g,c,NULL,true);
 INSERT INTO product_batch_recipes VALUES(r,out_id,NULL,'BASE','g'),(r2,out2,NULL,'RECHEIO','g');
 INSERT INTO product_batch_recipe_items VALUES(line,r,a,NULL,25000,'g','mapeado','quantidade');
 INSERT INTO product_batch_recipe_items(recipe_id,component_product_id,qty,unit,mapping_status,relation) VALUES(r,fixed_id,3000,'g','mapeado','quantidade'),(r2,a,200,'g','mapeado','quantidade');
 INSERT INTO inventory(product_id,location,location_id,quantity) VALUES(a,'Fábrica',loc,5000),(b,'Fábrica',loc,12000),(c,'Fábrica',loc,9000),(fixed_id,'Fábrica',loc,3000);
 -- Actual output weight is 26000g. Ingredients remain one complete lot, not 26000x.
 result:=register_intermediate_batch_fact(r,26000,'batch:split');fact:=(result->>'production_fact_id')::uuid;
 IF result->>'success'<>'true' OR (result->>'material_adjustment_required')::boolean OR (result->>'consumption_count')::int<>4
 OR (SELECT sum(quantity_applied) FROM production_fact_consumptions WHERE production_fact_id=fact)<>28000
 OR (SELECT quantity FROM inventory WHERE product_id=out_id)<>26000
 OR (SELECT quantity FROM inventory WHERE product_id=a)<>0 OR (SELECT quantity FROM inventory WHERE product_id=b)<>0 OR (SELECT quantity FROM inventory WHERE product_id=c)<>1000
 OR (SELECT quantity FROM inventory WHERE product_id=fixed_id)<>0
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=c AND quantity_applied=8000 AND abs(qty_per_unit_snapshot-8000.0/26000)<1e-12)
 OR NOT EXISTS(SELECT 1 FROM production_facts WHERE id=fact AND batch_recipe_id=r AND output_unit_snapshot='g' AND quantity=26000 AND material_selection_snapshot IS NOT NULL)
 OR (SELECT qty FROM product_batch_recipe_items WHERE id=line)<>25000 THEN RAISE EXCEPTION 'batch split / yield failed %',result; END IF;
 SELECT count(*) INTO n FROM inventory_movements;
 result:=register_intermediate_batch_fact(r,26000,'batch:split');
 IF NOT (result->>'already_processed')::boolean OR (SELECT count(*) FROM inventory_movements)<>n OR result->'material_selection_snapshot' IS NULL THEN RAISE EXCEPTION 'retry failed';END IF;
 -- Same group, ordinary BOM still uses per-output-unit demand.
 INSERT INTO product_components VALUES(gen_random_uuid(),out2,NULL,a,NULL,2);
 plan:=resolve_production_group_materials(out2,NULL,10);
 IF (plan->0->>'product_id')::uuid<>c OR (plan->0->>'quantity')::numeric<>20 THEN RAISE EXCEPTION 'ordinary BOM regressed';END IF;
 -- Another recipe uses remaining material with no pre-existing group link.
 result:=register_intermediate_batch_fact(r2,180,'batch:second');fact:=(result->>'production_fact_id')::uuid;
 IF (result->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=c AND quantity_applied=200) THEN RAISE EXCEPTION 'cross recipe failed';END IF;
 -- Deficit is pending under standard identity, no negative stock or double applied.
 UPDATE product_batch_recipe_items SET qty=1000 WHERE recipe_id=r2;
 result:=register_intermediate_batch_fact(r2,900,'batch:short');fact:=(result->>'production_fact_id')::uuid;
 IF NOT (result->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=c AND quantity_applied=800)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=a AND quantity_consumed=200 AND quantity_applied=0 AND adjustment_status='pending') THEN RAISE EXCEPTION 'shortage failed %',result;END IF;
 -- Ambiguous group cannot infer equivalence; unit guards remain.
 INSERT INTO supply_group_product_links(supply_group_id,product_id,variant_id,is_active) VALUES(other,a,NULL,true);
 UPDATE inventory SET quantity=2000 WHERE product_id=b;
 result:=register_intermediate_batch_fact(r2,900,'batch:ambiguous');fact:=(result->>'production_fact_id')::uuid;
 IF NOT (result->>'material_adjustment_required')::boolean OR (SELECT quantity FROM inventory WHERE product_id=b)<>2000 OR (SELECT material_selection_snapshot FROM production_facts WHERE id=fact) IS NOT NULL THEN RAISE EXCEPTION 'ambiguous inferred';END IF;
 SELECT count(*) INTO n FROM production_facts;
 UPDATE product_batch_recipe_items SET unit='L' WHERE recipe_id=r2;
 result:=register_intermediate_batch_fact(r2,900,'batch:bad-unit');
 IF result->>'reason'<>'recipe_unit_incompatible' OR (SELECT count(*) FROM production_facts)<>n OR EXISTS(SELECT 1 FROM inventory WHERE quantity<0) THEN RAISE EXCEPTION 'legacy guard regression';END IF;
END $test$;
ROLLBACK;
