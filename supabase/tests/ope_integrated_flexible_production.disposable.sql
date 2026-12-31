BEGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA IF NOT EXISTS ope_economic_private;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'authenticated'::text $$;
ALTER FUNCTION public.assert_physical_identity(uuid,uuid,text) SET search_path=public;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'PRODUÇÃO'::text $$;
ALTER TABLE public.products ADD COLUMN is_manufactured boolean DEFAULT false, ADD COLUMN is_intermediate boolean DEFAULT false,ADD COLUMN attributes jsonb;
ALTER TABLE public.production_facts ADD COLUMN batch_recipe_id uuid,ADD COLUMN output_unit_snapshot text,ADD COLUMN created_at timestamptz DEFAULT now(),ADD COLUMN reversal_of_id uuid,ADD COLUMN correction_of_id uuid;
ALTER TABLE public.inventory_movements ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE public.production_fact_consumptions ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE public.bom_supply_group_links ADD CONSTRAINT fixture_bom_group_fk FOREIGN KEY(bom_component_id) REFERENCES public.product_components(id) ON DELETE CASCADE;
CREATE TABLE public.product_batch_recipes(id uuid PRIMARY KEY,output_product_id uuid,output_variant_id uuid,code text,batch_output_unit text,batch_output_qty numeric,updated_at timestamptz DEFAULT now(),name text,status text,notes text);
CREATE TABLE public.product_batch_recipe_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),recipe_id uuid,component_product_id uuid,component_variant_id uuid,qty numeric,unit text,mapping_status text,relation text,component_label text,notes text,created_at timestamptz DEFAULT now());
-- @GROUP_VIEW@
-- @ALLOCATOR@
-- @BATCH_NORMALIZATION@
-- @0140@
-- @0140@
COMMIT;
BEGIN;
DO $test$
DECLARE out_id uuid:=gen_random_uuid(); filling uuid:=gen_random_uuid(); base_id uuid:=gen_random_uuid(); milk_a uuid:=gen_random_uuid(); milk_b uuid:=gen_random_uuid(); sugar uuid:=gen_random_uuid(); chocolate uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); rb uuid:=gen_random_uuid(); loc uuid:=gen_random_uuid(); group0 uuid:=gen_random_uuid(); fact uuid; result jsonb; n int; ed jsonb; line_id uuid:=gen_random_uuid(); last_updated timestamptz; direct_id uuid:=gen_random_uuid(); direct_line uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.storage_locations VALUES(loc,'Fábrica',true);
 INSERT INTO public.products(id,name,unit,is_active,is_manufactured,is_intermediate) VALUES
 (out_id,'Trufa fixture','un',true,true,false),(filling,'Recheio fixture','g',true,true,true),(base_id,'Base fixture','g',true,true,true),(milk_a,'Leite A','g',true,false,false),(milk_b,'Leite B','g',true,false,false),(sugar,'Açúcar','g',true,false,false),(chocolate,'Chocolate','g',true,false,false),(direct_id,'Produto direto','un',true,true,false);
 INSERT INTO public.product_components(product_id,component_id,qty_per_unit) VALUES(out_id,filling,16),(out_id,chocolate,24);
 INSERT INTO public.supply_groups(id,name,comparison_unit,is_active) VALUES(group0,'Leite','g',true);
 INSERT INTO public.supply_group_product_links(supply_group_id,product_id,is_active) VALUES(group0,milk_a,true),(group0,milk_b,true);
 INSERT INTO public.product_batch_recipes(id,output_product_id,code,batch_output_unit,name,status) VALUES(r,filling,'fill','g','Recheio','pendente_rendimento'),(rb,base_id,'base','g','Base','pendente_rendimento');
 INSERT INTO public.product_batch_recipe_items(id,recipe_id,component_product_id,qty,unit,mapping_status,relation,component_label)
 VALUES(line_id,r,milk_a,700,'g','mapeado','quantidade','Leite'),
 (gen_random_uuid(),r,sugar,300,'g','mapeado','quantidade','Açúcar'),(gen_random_uuid(),rb,sugar,1000,'g','mapeado','quantidade','Açúcar');
 INSERT INTO public.inventory(product_id,location,location_id,quantity) VALUES(filling,'Fábrica',loc,500),(milk_a,'Fábrica',loc,100),(milk_b,'Fábrica',loc,800),(sugar,'Fábrica',loc,1000),(chocolate,'Fábrica',loc,99999);
 result:=public.register_production_fact(out_id,NULL,100,'integrated:partial-ready');fact:=(result->>'production_fact_id')::uuid;
 IF result->>'material_adjustment_required'<>'false' OR result#>>'{integrated_consumption_snapshot,intermediates,0,yieldBasis}'<>'estimated_theoretical_input_mass'
 OR (result#>>'{integrated_consumption_snapshot,intermediates,0,readyQuantity}')::numeric<>500
 OR (result#>>'{integrated_consumption_snapshot,intermediates,0,outputQty}')::numeric<>1100
 OR (SELECT sum(quantity_applied) FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id IN(milk_a,milk_b))<>770
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=sugar AND quantity_applied=330)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=filling AND quantity_applied=500)
 OR (SELECT quantity FROM inventory WHERE product_id=filling)<>0 OR (SELECT quantity FROM inventory WHERE product_id=milk_a)<>0 OR (SELECT quantity FROM inventory WHERE product_id=milk_b)<>130
 OR (SELECT quantity FROM inventory WHERE product_id=out_id)<>100 OR (SELECT count(*) FROM production_facts)<>1
 OR EXISTS(SELECT 1 FROM inventory_movements WHERE reference_type='intermediate_batch_fact') THEN RAISE EXCEPTION 'partial integrated failed %',result; END IF;
 SELECT count(*) INTO n FROM inventory_movements;
 result:=public.register_production_fact(out_id,NULL,100,'integrated:partial-ready');
 IF result->>'already_processed'<>'true' OR (SELECT count(*) FROM inventory_movements)<>n OR result->'integrated_consumption_snapshot' IS NULL THEN RAISE EXCEPTION 'retry duplicated';END IF;
 -- Explicit configurable yield; genuine shortage in the ultimate ingredient, not another fill.
 UPDATE product_batch_recipes SET batch_output_qty=800,reference_yield_basis='estimated' WHERE id=r;
 UPDATE inventory SET quantity=50 WHERE product_id=milk_b;
 result:=public.register_production_fact(out_id,NULL,10,'integrated:raw-short');fact:=(result->>'production_fact_id')::uuid;
 IF result->>'material_adjustment_required'<>'true' OR result#>>'{integrated_consumption_snapshot,intermediates,0,yieldBasis}'<>'configured_estimate'
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=milk_a AND quantity_consumed=90 AND quantity_applied=0 AND adjustment_status='pending')
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=milk_b AND quantity_applied=50)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=sugar AND quantity_applied=60)
 OR EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=filling) THEN RAISE EXCEPTION 'raw shortage %',result;END IF;
 UPDATE inventory SET quantity=90 WHERE product_id=milk_a;
 result:=public.reconcile_production_fact_materials(fact);
 IF result->>'all_resolved'<>'true' OR (SELECT quantity FROM inventory WHERE product_id=milk_a)<>0 THEN RAISE EXCEPTION 'canonical reconciliation %',result;END IF;
 SELECT count(*) INTO n FROM inventory_movements; PERFORM public.reconcile_production_fact_materials(fact);
 IF (SELECT count(*) FROM inventory_movements)<>n THEN RAISE EXCEPTION 'reconcile duplicated';END IF;
 -- Invalid recipe remains a normal adjustment and final product still enters.
 UPDATE product_batch_recipe_items SET mapping_status='pendente_sabor' WHERE id=line_id;
 result:=public.register_production_fact(out_id,NULL,10,'integrated:mapping');fact:=(result->>'production_fact_id')::uuid;
 IF result->>'success'<>'true' OR result#>>'{integrated_consumption_snapshot,intermediates,0,reason}'<>'integrated_recipe_mapping_pending'
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=filling AND quantity_consumed=160 AND quantity_applied=0)
 OR EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id IN(milk_a,milk_b,sugar)) THEN RAISE EXCEPTION 'mapping guessed %',result;END IF;
 -- Edit last recipe: base→filling→trufa, no physical batch required.
 SELECT updated_at INTO last_updated FROM product_batch_recipes WHERE id=r;
 ed:=public.ope_save_batch_recipe(r,last_updated,NULL,NULL,jsonb_build_array(jsonb_build_object('id',line_id,'product_id',milk_a,'variant_id',NULL,'quantity',500,'unit','g'),jsonb_build_object('product_id',base_id,'variant_id',NULL,'quantity',500,'unit','g')));
 IF NOT (ed->>'success')::boolean OR (SELECT count(*) FROM product_batch_recipe_items WHERE recipe_id=r)<>2 OR (SELECT count(*) FROM ope_economic_private.recipe_revision_history WHERE recipe_id=r)<>1 THEN RAISE EXCEPTION 'recipe edit failed %',ed;END IF;
 UPDATE inventory SET quantity=1000 WHERE product_id=milk_a;
 UPDATE inventory SET quantity=1000 WHERE product_id=sugar;
 result:=public.register_production_fact(out_id,NULL,10,'integrated:nested');fact:=(result->>'production_fact_id')::uuid;
 IF result->>'material_adjustment_required'<>'false' OR result#>>'{integrated_consumption_snapshot,intermediates,0,dependencies,0,componentId}' IS DISTINCT FROM base_id::text
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=milk_a AND quantity_applied=80)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=sugar AND quantity_applied=80)
 OR EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id IN(filling,base_id)) THEN RAISE EXCEPTION 'nested chain %',result;END IF;
 -- Cycle cannot loop or debit raw twice.
 UPDATE product_batch_recipe_items SET component_product_id=filling WHERE recipe_id=rb;
 result:=public.register_production_fact(out_id,NULL,10,'integrated:cycle');fact:=(result->>'production_fact_id')::uuid;
 IF result->>'material_adjustment_required'<>'true' OR result#>>'{integrated_consumption_snapshot,intermediates,0,dependencies,0,reason}'<>'integrated_cycle_review' THEN RAISE EXCEPTION 'cycle unsafe %',result;END IF;
 UPDATE product_batch_recipe_items SET component_product_id=sugar WHERE recipe_id=rb;
 -- Dedicated real batch remains optional; actual measured output and full inputs, no fictional reentry.
 UPDATE inventory SET quantity=2500 WHERE product_id=sugar;
 result:=public.register_intermediate_batch_fact(rb,900,'integrated:real-batch');fact:=(result->>'production_fact_id')::uuid;
 IF result->>'success'<>'true' OR NOT EXISTS(SELECT 1 FROM production_facts WHERE id=fact AND source='intermediate_batch' AND quantity=900) OR result->>'material_adjustment_required'<>'false' OR (SELECT quantity FROM inventory WHERE product_id=base_id)<>900 THEN RAISE EXCEPTION 'dedicated batch %',result;END IF;
 -- More demand than this real base stock uses the measured 900 g yield to scale only the shortfall.
 UPDATE inventory SET quantity=5000 WHERE product_id=milk_a;
 result:=public.register_production_fact(out_id,NULL,200,'integrated:measured');fact:=(result->>'production_fact_id')::uuid;
 IF result#>>'{integrated_consumption_snapshot,intermediates,0,dependencies,0,yieldBasis}'<>'measured_batch_reference'
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=base_id AND quantity_applied=900)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=sugar AND quantity_consumed=round(700.0*1000/900,10)) THEN RAISE EXCEPTION 'measured yield not used %',result;END IF;
 -- User changes the default of a conventional BOM with explicit group; keep family link.
 INSERT INTO product_components(id,product_id,component_id,qty_per_unit) VALUES(direct_line,direct_id,milk_a,20);
 INSERT INTO bom_supply_group_links VALUES(direct_line,group0);
 UPDATE inventory SET quantity=1000 WHERE product_id=milk_b;
 result:=public.register_production_fact_flexible(direct_id,NULL,1,'integrated:default',jsonb_build_array(jsonb_build_object('bom_component_id',direct_line,'product_id',milk_b,'variant_id',NULL,'quantity',25,'persist_as_recipe',true)));fact:=(result->>'production_fact_id')::uuid;
 IF result->>'recipe_updated'<>'true' OR NOT EXISTS(SELECT 1 FROM product_components WHERE id=direct_line AND component_id=milk_a AND qty_per_unit=25)
 OR NOT EXISTS(SELECT 1 FROM bom_supply_group_links WHERE bom_component_id=direct_line AND supply_group_id=group0)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=milk_b AND quantity_applied=25)
 OR (SELECT count(*) FROM ope_economic_private.recipe_revision_history WHERE source_fact_id=fact)<>1 THEN RAISE EXCEPTION 'default/group persistence %',result;END IF;
 result:=public.register_production_fact(direct_id,NULL,1,'integrated:ordinary-after-edit');fact:=(result->>'production_fact_id')::uuid;
 IF result->>'material_adjustment_required'<>'false' OR result->'integrated_consumption_snapshot' IS DISTINCT FROM 'null'::jsonb OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE production_fact_id=fact AND component_id=milk_a AND quantity_applied=25) THEN RAISE EXCEPTION 'ordinary automatic root regression %',result;END IF;
 IF EXISTS(SELECT 1 FROM inventory WHERE quantity<0) OR has_function_privilege('anon','public.ope_save_batch_recipe(uuid,timestamptz,numeric,text,jsonb)','EXECUTE') OR has_function_privilege('authenticated','ope_economic_private.integrated_production_plan(uuid,uuid,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'stock/ACL';END IF;
END $test$;
ROLLBACK;
