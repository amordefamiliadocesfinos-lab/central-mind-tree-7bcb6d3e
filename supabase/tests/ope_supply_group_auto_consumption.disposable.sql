-- Uses previous BA3 fixture's canonical writers and migration, not stubs for production writes.
ALTER TABLE public.products ADD COLUMN variation_mode text DEFAULT 'sem_variacao', ADD COLUMN deleted_at timestamptz;
CREATE TABLE public.supply_groups(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,comparison_unit text,is_active boolean,notes text);
CREATE TABLE public.supply_group_product_links(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),supply_group_id uuid,product_id uuid,variant_id uuid,is_active boolean);
CREATE TABLE public.bom_supply_group_links(bom_component_id uuid PRIMARY KEY,supply_group_id uuid);
-- @MIGRATION@
COMMIT;
BEGIN;
DO $test$
DECLARE output uuid:=gen_random_uuid(); old uuid:=gen_random_uuid(); actual uuid:=gen_random_uuid(); incompatible uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); bom uuid:=gen_random_uuid(); loc uuid:=gen_random_uuid();
 fact1 uuid; fact2 uuid; fact3 uuid; fact4 uuid; fact5 uuid; result jsonb; count_before int;
BEGIN
 INSERT INTO storage_locations VALUES(loc,'Fábrica',true);
 INSERT INTO products(id,name,unit,is_active) VALUES(output,'Alfajor','un',true),(old,'Ivoti','g',true),(actual,'Áurea','g',true),(incompatible,'Outro','kg',true);
 INSERT INTO supply_groups(id,name,comparison_unit,is_active) VALUES(g,'Doce de leite','g',true);
 INSERT INTO supply_group_product_links(supply_group_id,product_id,variant_id,is_active) VALUES(g,old,NULL,true),(g,actual,NULL,true),(g,incompatible,NULL,true);
 INSERT INTO product_components(id,product_id,product_variant_id,component_id,variant_id,qty_per_unit) VALUES(bom,output,NULL,old,NULL,22);
 INSERT INTO bom_supply_group_links VALUES(bom,g);
 INSERT INTO inventory(product_id,variant_id,location,location_id,quantity) VALUES(old,NULL,'Fábrica',loc,0),(actual,NULL,'Fábrica',loc,166600),(incompatible,NULL,'Fábrica',loc,10000);
 IF has_function_privilege('anon','public.resolve_production_group_materials(uuid,uuid,numeric)','EXECUTE') OR has_function_privilege('authenticated','public.resolve_production_group_materials(uuid,uuid,numeric)','EXECUTE') THEN RAISE EXCEPTION 'planner externally executable';END IF;
 result:=register_production_fact(output,NULL,621,'auto:alternate');fact1:=(result->>'production_fact_id')::uuid;
 IF result#>>'{material_selection_snapshot,0,product_id}' IS DISTINCT FROM actual::text OR (result->>'material_adjustment_required')::boolean OR (SELECT quantity FROM inventory WHERE product_id=actual)<>152938
 OR (SELECT quantity FROM inventory WHERE product_id=old)<>0 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact1 AND component_id=actual AND quantity_applied=13662 AND qty_per_unit_snapshot=22)
 OR (SELECT count(*) FROM production_fact_consumptions WHERE production_fact_id=fact1)<>1 OR NOT EXISTS(SELECT 1 FROM production_facts WHERE id=fact1 AND material_selection_snapshot->0->>'basis'='automatic_group_available' AND material_selection_snapshot->0->>'standard_product_id'=old::text AND material_selection_snapshot->0->>'product_id'=actual::text)
 OR (SELECT component_id FROM product_components WHERE id=bom)<>old THEN RAISE EXCEPTION 'alternate selection / BOM preserved failed %',result; END IF;
 SELECT count(*) INTO count_before FROM inventory_movements;
 result:=register_production_fact(output,NULL,621,'auto:alternate');
 IF result#>>'{material_selection_snapshot,0,product_id}' IS DISTINCT FROM actual::text OR NOT (result->>'already_processed')::boolean OR (result->>'production_fact_id')::uuid<>fact1 OR (SELECT count(*) FROM inventory_movements)<>count_before THEN RAISE EXCEPTION 'duplicate production'; END IF;

 -- Both brands available but insufficient together: use both, preserve true shortage.
 UPDATE inventory SET quantity=1000 WHERE product_id=old;
 UPDATE inventory SET quantity=200 WHERE product_id=actual;
 result:=register_production_fact_flexible(output,NULL,100,'auto:split',NULL);fact2:=(result->>'production_fact_id')::uuid;
 IF NOT (result->>'material_adjustment_required')::boolean
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact2 AND component_id=old AND quantity_consumed=2000 AND quantity_applied=1000 AND adjustment_status='pending')
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact2 AND component_id=actual AND quantity_consumed=200 AND quantity_applied=200 AND adjustment_status='applied')
 OR EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact2 AND component_id=incompatible)
 OR (SELECT sum(quantity_consumed) FROM production_fact_consumptions WHERE production_fact_id=fact2)<>2200
 OR (SELECT quantity FROM inventory WHERE product_id=old)<>0 OR (SELECT quantity FROM inventory WHERE product_id=actual)<>0
 OR (SELECT quantity FROM inventory WHERE product_id=incompatible)<>10000 THEN RAISE EXCEPTION 'split/shortage/invalid unit failed %',result; END IF;

 -- Operator explicitly selects actual brand and an exceptional 25 g. Automatic group planning must not override.
 UPDATE inventory SET quantity=10000 WHERE product_id=old;
 UPDATE inventory SET quantity=200 WHERE product_id=actual;
 result:=register_production_fact_flexible(output,NULL,1,'auto:manual',jsonb_build_array(jsonb_build_object('product_id',actual,'variant_id',NULL,'quantity',25)));fact3:=(result->>'production_fact_id')::uuid;
 IF (result->>'material_adjustment_required')::boolean OR (SELECT quantity FROM inventory WHERE product_id=actual)<>175 OR (SELECT quantity FROM inventory WHERE product_id=old)<>10000
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact3 AND component_id=actual AND quantity_applied=25)
 OR (SELECT material_selection_snapshot FROM production_facts WHERE id=fact3) IS NOT NULL THEN RAISE EXCEPTION 'manual overridden'; END IF;

 -- Fixed line consuming same identity must be planned first; no duplicated availability across BOM lines.
 INSERT INTO product_components(product_id,product_variant_id,component_id,variant_id,qty_per_unit) VALUES(output,NULL,actual,NULL,10);
 UPDATE product_components SET qty_per_unit=20 WHERE id=bom;
 UPDATE inventory SET quantity=0 WHERE product_id=old;
 UPDATE inventory SET quantity=150 WHERE product_id=actual;
 result:=register_production_fact(output,NULL,10,'auto:shared');fact4:=(result->>'production_fact_id')::uuid;
 IF NOT (result->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact4 AND component_id=actual AND quantity_consumed=150 AND quantity_applied=150)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact4 AND component_id=old AND quantity_consumed=150 AND quantity_applied=0)
 OR (SELECT sum(quantity_consumed) FROM production_fact_consumptions WHERE production_fact_id=fact4)<>300 THEN RAISE EXCEPTION 'same stock planned twice %',result; END IF;

 -- Inactive group returns original BOM, not inference by category or product name.
 UPDATE supply_groups SET is_active=false WHERE id=g;
 UPDATE inventory SET quantity=10000 WHERE product_id=actual;
 result:=register_production_fact(output,NULL,1,'auto:inactive');fact5:=(result->>'production_fact_id')::uuid;
 IF NOT (result->>'material_adjustment_required')::boolean OR (SELECT material_selection_snapshot FROM production_facts WHERE id=fact5) IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact5 AND component_id=old AND quantity_consumed=20 AND quantity_applied=0)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact5 AND component_id=actual AND quantity_consumed=10 AND quantity_applied=10) THEN RAISE EXCEPTION 'inactive group fallback changed %',result; END IF;
END $test$;
ROLLBACK;

-- Test authorized configuration separately from stock transactions, two executions idempotent.
BEGIN;
INSERT INTO products(id,name,unit,is_active) VALUES
 ('22669320-7e45-401f-aaa0-79522490ff23','DOCE DE LEITE ÁUREA','g',true),
 ('d913f0f2-4893-4985-9976-fcd9119a57b1','DOCE IVOTI','g',true),
 ('62cf9f63-be04-4261-ad11-569028dd1125','ALFAJOR','un',true);
INSERT INTO product_components(id,product_id,product_variant_id,component_id,variant_id,qty_per_unit) VALUES
 ('cb22df7c-7135-4a3e-8343-54a3e14f6c94','62cf9f63-be04-4261-ad11-569028dd1125','d89e1dba-ca80-4136-b9f3-225fb80b6dfb','d913f0f2-4893-4985-9976-fcd9119a57b1',NULL,22),
 ('903a3100-e672-413c-9cae-9730e242ab6c','62cf9f63-be04-4261-ad11-569028dd1125','e4d756c8-f324-4ac0-b9ff-6adae24f5310','d913f0f2-4893-4985-9976-fcd9119a57b1',NULL,22);
-- @CONFIG@
-- @CONFIG@
DO $config_test$ BEGIN
 IF (SELECT count(*) FROM supply_groups)<>1 OR (SELECT count(*) FROM supply_group_product_links)<>2 OR (SELECT count(*) FROM bom_supply_group_links)<>2
 OR EXISTS(SELECT 1 FROM product_components WHERE qty_per_unit<>22 OR component_id<>'d913f0f2-4893-4985-9976-fcd9119a57b1')
 OR EXISTS(SELECT 1 FROM inventory_movements) THEN RAISE EXCEPTION 'configuration not idempotent / recipe changed'; END IF;
END $config_test$;
ROLLBACK;
