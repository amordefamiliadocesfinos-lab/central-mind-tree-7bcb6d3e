-- Prior migrations and test suite were applied by the canonical 0111 fixture.
BEGIN;
-- @MIGRATION@
COMMIT;
BEGIN;
DO $test$
DECLARE finished uuid:=gen_random_uuid(); intermediate uuid:=gen_random_uuid(); brand_a uuid:=gen_random_uuid(); brand_b uuid:=gen_random_uuid(); brand_c uuid:=gen_random_uuid(); unrelated uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); other_g uuid:=gen_random_uuid(); line1 uuid:=gen_random_uuid(); line2 uuid:=gen_random_uuid(); loc uuid:=gen_random_uuid(); fact uuid; r jsonb; before_count int;
BEGIN
 INSERT INTO storage_locations VALUES(loc,'Fábrica',true);
 INSERT INTO products(id,name,unit,is_active) VALUES(finished,'Trufa teste','un',true),(intermediate,'Base teste','g',true),(brand_a,'Leite A','g',true),(brand_b,'Leite B','g',true),(brand_c,'Leite C','g',true),(unrelated,'Mistura não equivalente','g',true);
 INSERT INTO supply_groups(id,name,comparison_unit,is_active) VALUES(g,'Leite condensado','g',true),(other_g,'Outra equivalência','g',true);
 INSERT INTO supply_group_product_links(supply_group_id,product_id,variant_id,is_active) VALUES(g,brand_a,NULL,true),(g,brand_b,NULL,true),(g,brand_c,NULL,true);
 INSERT INTO product_components(id,product_id,product_variant_id,component_id,variant_id,qty_per_unit) VALUES(line1,finished,NULL,brand_a,NULL,16),(line2,intermediate,NULL,brand_a,NULL,0.75);
 INSERT INTO inventory(product_id,variant_id,location,location_id,quantity) VALUES(brand_a,NULL,'Fábrica',loc,40),(brand_b,NULL,'Fábrica',loc,80),(brand_c,NULL,'Fábrica',loc,50),(unrelated,NULL,'Fábrica',loc,99999);
 IF (SELECT count(*) FROM effective_bom_supply_groups WHERE bom_component_id IN (line1,line2) AND effective_group_id=g AND selection_mode='automatic')<>2 THEN RAISE EXCEPTION 'Recipes did not inherit unique group';END IF;
 r:=register_production_fact(finished,NULL,10,'inherit:three');fact:=(r->>'production_fact_id')::uuid;
 IF (r->>'material_adjustment_required')::boolean OR (SELECT count(*) FROM production_fact_consumptions WHERE production_fact_id=fact AND adjustment_status='applied')<>3
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=brand_a AND quantity_applied=40)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=brand_b AND quantity_applied=80)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=brand_c AND quantity_applied=40)
 OR EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=unrelated) THEN RAISE EXCEPTION 'three-brand inherited consumption failed %',r; END IF;
 SELECT count(*) INTO before_count FROM inventory_movements;
 r:=register_production_fact(finished,NULL,10,'inherit:three');
 IF NOT (r->>'already_processed')::boolean OR (SELECT count(*) FROM inventory_movements)<>before_count THEN RAISE EXCEPTION 'retry duplicated';END IF;
 -- Recipe amendment affects the next batch, not prior fact; inherited group follows another recipe without new link.
 UPDATE product_components SET qty_per_unit=0.5 WHERE id=line2;
 r:=register_production_fact_flexible(intermediate,NULL,20,'inherit:intermediate',NULL);fact:=(r->>'production_fact_id')::uuid;
 IF (r->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=brand_c AND quantity_applied=10)
 OR (SELECT qty_per_unit FROM product_components WHERE id=line1)<>16 THEN RAISE EXCEPTION 'intermediate recipe failed %',r;END IF;
 -- Explicit fixed input and ambiguity never silently substitute, even with stock elsewhere.
 UPDATE inventory SET quantity=100 WHERE product_id=brand_b;
 INSERT INTO bom_supply_group_links VALUES(line1,NULL);
 IF (SELECT selection_mode FROM effective_bom_supply_groups WHERE bom_component_id=line1)<>'fixed' OR (SELECT effective_group_id FROM effective_bom_supply_groups WHERE bom_component_id=line1) IS NOT NULL THEN RAISE EXCEPTION 'fixed override ignored';END IF;
 r:=register_production_fact(finished,NULL,1,'inherit:fixed');fact:=(r->>'production_fact_id')::uuid;
 IF NOT (r->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=brand_a AND quantity_applied=0) THEN RAISE EXCEPTION 'fixed unexpectedly substituted';END IF;
 DELETE FROM bom_supply_group_links WHERE bom_component_id=line1;
 INSERT INTO supply_group_product_links(supply_group_id,product_id,variant_id,is_active) VALUES(other_g,brand_a,NULL,true);
 IF (SELECT effective_group_id FROM effective_bom_supply_groups WHERE bom_component_id=line1) IS NOT NULL THEN RAISE EXCEPTION 'ambiguous group silently selected';END IF;
 INSERT INTO bom_supply_group_links VALUES(line1,g);
 IF (SELECT effective_group_id FROM effective_bom_supply_groups WHERE bom_component_id=line1) IS DISTINCT FROM g THEN RAISE EXCEPTION 'explicit resolution ignored';END IF;
 -- A new valid member is picked without changing any BOM.
 UPDATE supply_group_product_links SET is_active=false WHERE product_id=brand_b;
 UPDATE inventory SET quantity=100 WHERE product_id=brand_c;
 r:=register_production_fact(finished,NULL,1,'inherit:dynamic');fact:=(r->>'production_fact_id')::uuid;
 IF (r->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=brand_c AND quantity_applied=16) THEN RAISE EXCEPTION 'member update ignored %',r;END IF;
 -- Manual add/edit/remove is independent: only explicitly selected composition is consumed.
 r:=register_production_fact_flexible(intermediate,NULL,1,'inherit:manual',jsonb_build_array(jsonb_build_object('product_id',unrelated,'variant_id',NULL,'quantity',7)));fact:=(r->>'production_fact_id')::uuid;
 IF (r->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=unrelated AND quantity_applied=7)
 OR (SELECT count(*) FROM production_fact_consumptions WHERE production_fact_id=fact)<>1 OR (SELECT material_selection_snapshot FROM production_facts WHERE id=fact) IS NOT NULL THEN RAISE EXCEPTION 'manual override ignored'; END IF;
 IF EXISTS(SELECT 1 FROM inventory WHERE quantity<0) THEN RAISE EXCEPTION 'negative inventory';END IF;
END $test$;
ROLLBACK;
-- Separate operator-approved configuration: no BOM links/stock writes are needed.
BEGIN;
INSERT INTO products(id,name,unit,is_active) VALUES
 ('82e182f6-abed-4918-beab-73b23ee12dd7','Italac condensado','g',true),
 ('f3d3c63a-0383-4182-8df1-5cda0bfb01ce','Campos do Jordão','g',true),
 ('0d1fb8c8-4938-4bbf-b8f0-b0a525c78d9b','Italac mistura','g',true),
 ('2fd4ee11-792c-48c8-9ee0-30268fe3d6f6','Mococa mistura','g',true),
 ('11111111-1111-1111-1111-111111111111','BASE','g',true),
 ('22222222-2222-2222-2222-222222222222','TRUFA','un',true);
INSERT INTO product_components(id,product_id,product_variant_id,component_id,variant_id,qty_per_unit) VALUES
 ('c959d8fc-cfeb-4de7-b3d4-b5154c02344f','11111111-1111-1111-1111-111111111111',NULL,'82e182f6-abed-4918-beab-73b23ee12dd7',NULL,0.7555152614),
 ('af6c6d45-3353-497a-8940-494f361ef884','22222222-2222-2222-2222-222222222222',NULL,'0d1fb8c8-4938-4bbf-b8f0-b0a525c78d9b',NULL,16);
-- @CONFIG@
-- @CONFIG@
DO $check$ BEGIN
 IF (SELECT count(*) FROM supply_groups)<>2 OR (SELECT count(*) FROM supply_group_product_links)<>4
 OR EXISTS(SELECT 1 FROM bom_supply_group_links) OR EXISTS(SELECT 1 FROM inventory_movements)
 OR (SELECT count(*) FROM effective_bom_supply_groups WHERE selection_mode='automatic' AND effective_group_id IS NOT NULL)<>2
 THEN RAISE EXCEPTION 'config changed recipe / stock or failed idempotency';END IF;
END $check$;
ROLLBACK;
