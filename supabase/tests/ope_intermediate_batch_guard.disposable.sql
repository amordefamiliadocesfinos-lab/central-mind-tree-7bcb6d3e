-- Disposable PostgreSQL fixture, never production. Reuse actual original writer.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
CREATE TABLE public.products(id uuid PRIMARY KEY,unit text,is_active boolean,is_manufactured boolean,is_intermediate boolean,variation_mode text);
CREATE TABLE public.product_variants(id uuid PRIMARY KEY,product_id uuid REFERENCES products(id),unit text,is_active boolean,variant_name text);
ALTER TABLE products ADD COLUMN name text;
CREATE TABLE public.product_batch_recipes(id uuid PRIMARY KEY,output_product_id uuid REFERENCES products(id),output_variant_id uuid REFERENCES product_variants(id),code text,batch_output_unit text);
CREATE TABLE public.product_batch_recipe_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),recipe_id uuid REFERENCES product_batch_recipes(id),component_product_id uuid REFERENCES products(id),component_variant_id uuid REFERENCES product_variants(id),qty numeric,unit text,mapping_status text,relation text);
CREATE TABLE public.storage_locations(id uuid PRIMARY KEY,name text,is_active boolean);
CREATE TABLE public.production_facts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,variant_id uuid,quantity numeric,location text,location_id uuid,occurred_at timestamptz,source text,status text,event_key text UNIQUE,created_by uuid);
CREATE TABLE public.production_fact_consumptions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),production_fact_id uuid,component_id uuid,variant_id uuid,qty_per_unit_snapshot numeric,quantity_consumed numeric,quantity_applied numeric,adjustment_status text,unit_snapshot text);
CREATE TABLE public.inventory(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,variant_id uuid,location text,location_id uuid,quantity numeric,updated_at timestamptz,UNIQUE NULLS NOT DISTINCT(product_id,variant_id,location));
CREATE TABLE public.inventory_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,variant_id uuid,movement_type text,quantity numeric,previous_balance numeric,new_balance numeric,location text,reference_type text,reference_id uuid,event_key text UNIQUE,notes text);
CREATE FUNCTION public.assert_physical_identity(p_product_id uuid,p_variant_id uuid,p_context text) RETURNS void LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $$
DECLARE v_mode text; v_variant_product uuid;
BEGIN
 SELECT variation_mode INTO v_mode FROM public.products WHERE id=p_product_id;
 IF v_mode IS NULL THEN RAISE EXCEPTION 'Produto físico não encontrado para %.',p_context; END IF;
 IF v_mode='sem_variacao' AND p_variant_id IS NOT NULL THEN RAISE EXCEPTION 'Produto simples não aceita variante em %.',p_context; END IF;
 IF v_mode='variacoes_fisicas' AND p_variant_id IS NULL THEN RAISE EXCEPTION 'Produto Mestre exige variante física em %.',p_context; END IF;
 IF p_variant_id IS NOT NULL THEN SELECT product_id INTO v_variant_product FROM public.product_variants WHERE id=p_variant_id; IF v_variant_product IS DISTINCT FROM p_product_id THEN RAISE EXCEPTION 'A variante não pertence ao produto em %.',p_context; END IF; END IF;
END; $$;
\ir ../migrations/20261006123000_intermediate_batch_production.sql
BEGIN;
\ir ../../drizzle/migrations/0096_ope_can01_intermediate_batch_guard.sql
DO $test$
DECLARE
 out_id uuid:=gen_random_uuid(); in_id uuid:=gen_random_uuid(); acid_id uuid:=gen_random_uuid();
 r uuid:=gen_random_uuid(); loc uuid:=gen_random_uuid(); line uuid:=gen_random_uuid();
 result jsonb; fact uuid; n bigint;
BEGIN
 IF has_function_privilege('anon','public.register_intermediate_batch_fact(uuid,numeric,text,text,timestamptz)','EXECUTE') OR NOT has_function_privilege('authenticated','public.register_intermediate_batch_fact(uuid,numeric,text,text,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'ACL drift'; END IF;
 INSERT INTO products VALUES(out_id,'g',true,true,true,'sem_variacao','Recheio'),(in_id,'g',true,false,false,'sem_variacao','Açúcar'),(acid_id,'g',true,false,false,'sem_variacao','Ácido');
 INSERT INTO storage_locations VALUES(loc,'Fábrica',true);
 INSERT INTO product_batch_recipes VALUES(r,out_id,NULL,'TEST','g');
 INSERT INTO product_batch_recipe_items VALUES(line,r,in_id,NULL,1,'L','mapeado','quantidade');
 INSERT INTO product_batch_recipe_items(recipe_id,component_product_id,qty,unit,mapping_status,relation) VALUES(r,acid_id,0,'g','mapeado','quantidade');
 INSERT INTO inventory(product_id,location,location_id,quantity) VALUES(in_id,'Fábrica',loc,2000);
 result:=register_intermediate_batch_fact(r,900,'unit-mismatch');
 IF result->>'reason' IS DISTINCT FROM 'recipe_unit_incompatible' THEN RAISE EXCEPTION 'unit failure: %',result; END IF;
 IF EXISTS(SELECT 1 FROM production_facts) OR EXISTS(SELECT 1 FROM inventory_movements) OR (SELECT quantity FROM inventory WHERE product_id=in_id)<>2000 THEN RAISE EXCEPTION 'unexpected effect'; END IF;
 UPDATE product_batch_recipe_items SET qty=NULL,unit='g' WHERE id=line;
 result:=register_intermediate_batch_fact(r,900,'null-qty');
 IF result->>'reason' IS DISTINCT FROM 'recipe_quantity_invalid' THEN RAISE EXCEPTION 'quantity failure: %',result; END IF;
 UPDATE product_batch_recipe_items SET qty=1000 WHERE id=line;
 UPDATE products SET variation_mode='variacoes_fisicas' WHERE id=in_id;
 result:=register_intermediate_batch_fact(r,900,'missing-variant');
 IF result->>'reason' IS DISTINCT FROM 'recipe_identity_incompatible' THEN RAISE EXCEPTION 'identity failure: %',result; END IF;
 UPDATE products SET variation_mode='sem_variacao' WHERE id=in_id;
 UPDATE product_batch_recipes SET batch_output_unit='kg' WHERE id=r;
 result:=register_intermediate_batch_fact(r,900,'output-mismatch');
 IF result->>'reason' IS DISTINCT FROM 'recipe_output_unit_incompatible' THEN RAISE EXCEPTION 'output failure: %',result; END IF;
 UPDATE product_batch_recipes SET batch_output_unit='g' WHERE id=r;
 IF EXISTS(SELECT 1 FROM production_facts) OR EXISTS(SELECT 1 FROM inventory_movements) THEN RAISE EXCEPTION 'failed guard wrote fact'; END IF;
 result:=register_intermediate_batch_fact(r,900,'valid');
 IF result->>'success' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'valid failure: %',result; END IF;
 fact:=(result->>'production_fact_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM production_facts WHERE id=fact AND quantity=900 AND batch_recipe_id=r AND output_unit_snapshot='g') THEN RAISE EXCEPTION 'provenance absent'; END IF;
 IF (SELECT count(*) FROM production_fact_consumptions WHERE production_fact_id=fact AND quantity_applied=1000 AND unit_snapshot='g')<>1 THEN RAISE EXCEPTION 'consumption'; END IF;
 IF (SELECT quantity FROM inventory WHERE product_id=in_id)<>1000 OR (SELECT quantity FROM inventory WHERE product_id=out_id)<>900 THEN RAISE EXCEPTION 'balance'; END IF;
 SELECT count(*) INTO n FROM inventory_movements;
 result:=register_intermediate_batch_fact(r,900,'valid');
 IF result->>'already_processed' IS DISTINCT FROM 'true' OR (SELECT count(*) FROM inventory_movements)<>n OR (SELECT count(*) FROM production_facts)<>1 THEN RAISE EXCEPTION 'retry duplicated'; END IF;
END $test$;
ROLLBACK;
