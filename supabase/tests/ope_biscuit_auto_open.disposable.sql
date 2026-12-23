-- Generate this fixture with scripts/ope_biscuit_auto_open_fixture.py.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT '11111111-1111-4111-8111-111111111111'::uuid$$;
CREATE TABLE public.storage_locations(id uuid PRIMARY KEY,name text UNIQUE,is_active boolean);
CREATE TABLE public.products(id uuid PRIMARY KEY,name text,unit text,is_active boolean);
CREATE TABLE public.product_variants(id uuid PRIMARY KEY,product_id uuid,name text,variant_name text,unit text,is_active boolean,attributes jsonb);
CREATE TABLE public.purchase_presentations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,variant_id uuid,conversion_factor numeric,is_active boolean,is_approximate boolean,purchase_unit_label text,stock_unit_label text);
CREATE TABLE public.app_users(id uuid PRIMARY KEY,name text,is_active boolean);
CREATE TABLE public.production_orders(id uuid PRIMARY KEY,physical_flow_mode text,status text);
CREATE TABLE public.production_order_items(production_order_id uuid,product_id uuid,variant_id uuid);
CREATE TABLE public.product_components(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,product_variant_id uuid,component_id uuid,variant_id uuid,qty_per_unit numeric);
CREATE TABLE public.production_facts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,variant_id uuid,quantity numeric,location text,location_id uuid,operator_name text,operator_user_id uuid,occurred_at timestamptz,production_order_id uuid,source text,status text,event_key text UNIQUE,created_by uuid);
CREATE TABLE public.production_fact_consumptions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),production_fact_id uuid,component_id uuid,variant_id uuid,qty_per_unit_snapshot numeric,quantity_consumed numeric,quantity_applied numeric,adjustment_status text,unit_snapshot text);
CREATE TABLE public.inventory(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,variant_id uuid,location text,location_id uuid,quantity numeric,updated_at timestamptz,UNIQUE NULLS NOT DISTINCT(product_id,variant_id,location));
CREATE TABLE public.inventory_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,variant_id uuid,movement_type text,quantity numeric,previous_balance numeric,new_balance numeric,location text,reference_type text,reference_id uuid,event_key text UNIQUE,notes text,created_by text);
CREATE FUNCTION public.assert_physical_identity(p uuid,v uuid,context text) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF v IS NOT NULL AND NOT EXISTS(SELECT 1 FROM product_variants WHERE id=v AND product_id=p AND is_active) THEN RAISE EXCEPTION 'invalid fixture identity';END IF; END$$;
-- Other specialized material helpers must not be called for these biscuit-only scenarios.
CREATE FUNCTION public.ensure_portogel_production_material(uuid,numeric) RETURNS void LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'unexpected portogel';END$$;
CREATE FUNCTION public.ensure_chocolate_production_material(uuid,uuid,numeric,text) RETURNS void LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'unexpected chocolate';END$$;
CREATE FUNCTION public.ensure_trufa_pack_production_material(uuid,numeric,uuid,text) RETURNS void LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'unexpected trufa';END$$;
CREATE FUNCTION public.ensure_amendoim_production_material(uuid,numeric,text) RETURNS void LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'unexpected amendoim';END$$;
-- @CANONICAL_WRITERS@
-- @MIGRATION@
BEGIN;
DO $test$
DECLARE p uuid:='c4580ad6-e53a-4a36-9696-a65f2a95da00'; u uuid:='fa0814a0-9cd0-4d8a-b01d-2febdd1d7dcc'; uc uuid:='34188174-5906-4f92-a16d-4e5207f37dd5';
 box uuid:=gen_random_uuid(); boxc uuid:=gen_random_uuid(); f uuid; f2 uuid; f3 uuid; f4 uuid; result jsonb; loc uuid:=gen_random_uuid(); cd uuid:=gen_random_uuid(); output uuid:=gen_random_uuid(); opened_count int; moves int;
BEGIN
 INSERT INTO storage_locations VALUES(loc,'Fábrica',true),(cd,'CD01',true);
 INSERT INTO products VALUES(p,'Biscoito','un',true),(output,'Alfajor','un',true);
 INSERT INTO product_variants VALUES(u,p,'Tradicional','Tradicional','un',true,'{}'),(uc,p,'Chocolate','Chocolate','un',true,'{}'),
 (box,p,'Lacrada Tradicional','Lacrada Tradicional','cx',true,jsonb_build_object('physical_form','sealed_supplier_box','source_unit_variant_id',u)),
 (boxc,p,'Lacrada Chocolate','Lacrada Chocolate','cx',true,jsonb_build_object('physical_form','sealed_supplier_box','source_unit_variant_id',uc));
 INSERT INTO purchase_presentations(product_id,variant_id,conversion_factor,is_active,is_approximate,purchase_unit_label,stock_unit_label)
 VALUES(p,u,880,true,true,'caixa','un'),(p,uc,880,true,true,'caixa','un'),(p,box,1,true,false,'caixa','cx');
 INSERT INTO product_components(product_id,product_variant_id,component_id,variant_id,qty_per_unit) VALUES(output,NULL,p,u,2);
 INSERT INTO inventory(product_id,variant_id,location,location_id,quantity) VALUES(p,u,'Fábrica',loc,0),(p,box,'Fábrica',loc,20),(p,uc,'Fábrica',loc,100),(p,boxc,'Fábrica',loc,2);
 IF has_function_privilege('anon','public.ensure_biscuit_production_material(uuid,uuid,numeric)','EXECUTE') OR has_function_privilege('authenticated','public.ensure_biscuit_production_material(uuid,uuid,numeric)','EXECUTE') THEN RAISE EXCEPTION 'helper is externally executable'; END IF;
 result:=register_production_fact(output,NULL,621,'test:standard');
 f:=(result->>'production_fact_id')::uuid;
 IF (result->>'material_adjustment_required')::boolean OR (SELECT quantity FROM inventory WHERE variant_id=box)<>18 OR (SELECT quantity FROM inventory WHERE variant_id=u)<>518
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=f AND quantity_applied=1242 AND adjustment_status='applied')
 OR (SELECT count(*) FROM inventory_movements WHERE reference_type='biscuit_box_auto_open' AND reference_id=f)<>2
 OR NOT EXISTS(SELECT 1 FROM inventory_movements WHERE reference_id=f AND variant_id=box AND quantity=2 AND movement_type='out' AND notes LIKE '%estimada%')
 OR NOT EXISTS(SELECT 1 FROM inventory_movements WHERE reference_id=f AND variant_id=u AND quantity=1760 AND movement_type='in') THEN RAISE EXCEPTION 'standard two boxes / 518 remainder failed %',result; END IF;
 SELECT count(*) INTO moves FROM inventory_movements;
 result:=register_production_fact(output,NULL,621,'test:standard');
 IF NOT (result->>'already_processed')::boolean OR (result->>'production_fact_id')::uuid<>f OR (SELECT count(*) FROM inventory_movements)<>moves THEN RAISE EXCEPTION 'duplicate retry'; END IF;
 -- Flexible composition, different flavor, available loose stock first.
 result:=register_production_fact_flexible(output,NULL,50,'test:flex',jsonb_build_array(jsonb_build_object('product_id',p,'variant_id',uc,'quantity',100)));
 f2:=(result->>'production_fact_id')::uuid;
 IF (result->>'material_adjustment_required')::boolean OR (SELECT quantity FROM inventory WHERE variant_id=boxc)<>2 OR (SELECT quantity FROM inventory WHERE variant_id=uc)<>0 OR EXISTS(SELECT 1 FROM inventory_movements WHERE reference_id=f2 AND reference_type='biscuit_box_auto_open') THEN RAISE EXCEPTION 'flexible loose-only failed'; END IF;
 -- No available sealed: factual production remains confirmed and missing amount pending.
 UPDATE inventory SET quantity=0 WHERE variant_id=box; -- fixture condition only
 result:=register_production_fact(output,NULL,759,'test:short');
 f3:=(result->>'production_fact_id')::uuid;
 IF NOT (result->>'material_adjustment_required')::boolean OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=f3 AND quantity_applied=518 AND quantity_consumed=1518 AND adjustment_status='pending') THEN RAISE EXCEPTION 'insufficient sealed failed'; END IF;
 -- Reconciliation after one real box becomes available; 880 applied, 120 remain.
 UPDATE inventory SET quantity=1 WHERE variant_id=box;
 result:=reconcile_production_fact_materials(f3);
 IF (result->>'all_resolved')::boolean OR (SELECT quantity FROM inventory WHERE variant_id=box)<>0 OR (SELECT quantity FROM inventory WHERE variant_id=u)<>0
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=f3 AND quantity_applied=1398 AND adjustment_status='pending') THEN RAISE EXCEPTION 'partial reconciliation failed'; END IF;
 SELECT count(*) INTO moves FROM inventory_movements;
 PERFORM reconcile_production_fact_materials(f3);
 IF (SELECT count(*) FROM inventory_movements)<>moves THEN RAISE EXCEPTION 'retry reopened'; END IF;
 UPDATE inventory SET quantity=1 WHERE variant_id=box;
 result:=reconcile_production_fact_materials(f3);
 IF NOT (result->>'all_resolved')::boolean OR (SELECT quantity FROM inventory WHERE variant_id=box)<>0 OR (SELECT quantity FROM inventory WHERE variant_id=u)<>760
 OR (SELECT count(*) FROM inventory_movements WHERE reference_id=f3 AND reference_type='biscuit_box_auto_open')<>4 THEN RAISE EXCEPTION 'final reconciliation failed'; END IF;
 -- Ambiguous factor: no artificial conversion. Then change to a valid catalog factor and reconcile.
 INSERT INTO purchase_presentations(product_id,variant_id,conversion_factor,is_active,is_approximate,purchase_unit_label,stock_unit_label) VALUES(p,uc,900,true,true,'caixa','un');
 result:=register_production_fact_flexible(output,NULL,1,'test:factor',jsonb_build_array(jsonb_build_object('product_id',p,'variant_id',uc,'quantity',1)));
 f4:=(result->>'production_fact_id')::uuid;
 IF NOT (result->>'material_adjustment_required')::boolean OR (SELECT quantity FROM inventory WHERE variant_id=boxc)<>2 THEN RAISE EXCEPTION 'ambiguity opened box'; END IF;
 UPDATE purchase_presentations SET is_active=false WHERE variant_id=uc AND conversion_factor=880;
 result:=reconcile_production_fact_materials(f4);
 IF NOT (result->>'all_resolved')::boolean OR (SELECT quantity FROM inventory WHERE variant_id=boxc)<>1 OR (SELECT quantity FROM inventory WHERE variant_id=uc)<>899 THEN RAISE EXCEPTION 'catalog factor not reused'; END IF;
END $test$;
ROLLBACK;
