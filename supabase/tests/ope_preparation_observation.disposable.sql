CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('fixture.uid',true),'')::uuid $$;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('fixture.role',true) $$;
CREATE TABLE public.orders(id uuid PRIMARY KEY,created_at timestamptz,operational_status text,deleted_at timestamptz);
CREATE TABLE public.order_separation(id uuid PRIMARY KEY,order_id uuid UNIQUE REFERENCES orders(id),separation_status text);
CREATE TABLE public.products(id uuid PRIMARY KEY,name text,unit text,variation_mode text,is_active boolean,category text,deleted_at timestamptz);
CREATE TABLE public.product_variants(id uuid PRIMARY KEY,product_id uuid REFERENCES products(id),unit text,is_active boolean,variant_name text);
CREATE TABLE public.order_items(order_id uuid,product_id uuid,variant_id uuid);
CREATE TABLE public.product_components(product_id uuid,product_variant_id uuid,component_id uuid,variant_id uuid);
CREATE TABLE public.inventory_movements(id uuid PRIMARY KEY);
\ir ../../drizzle/migrations/0100_ope_preparation_observation.sql
\ir ../../drizzle/migrations/0108_ope_preparation_dispatch_supplies.sql
BEGIN;
DO $test$
DECLARE o uuid:=gen_random_uuid(); sep uuid:=gen_random_uuid(); box uuid:=gen_random_uuid(); output uuid:=gen_random_uuid(); primary_id uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); t timestamptz:=clock_timestamp(); payload jsonb; first_id uuid; second_id uuid; paper uuid:=gen_random_uuid(); ink uuid:=gen_random_uuid(); black uuid:=gen_random_uuid(); third_id uuid;
BEGIN
 PERFORM set_config('fixture.uid',gen_random_uuid()::text,true);
 PERFORM set_config('fixture.role','Administrador',true);
 IF has_function_privilege('anon','public.record_order_preparation_observation(uuid,uuid,uuid,timestamptz,integer,integer,jsonb,text)','EXECUTE')
 OR has_table_privilege('authenticated','public.order_preparation_observations','INSERT,UPDATE,DELETE')
 OR NOT has_table_privilege('authenticated','public.order_preparation_observations','SELECT') THEN RAISE EXCEPTION 'ACL'; END IF;
 INSERT INTO orders VALUES(o,t-interval '1 hour','preparing',NULL);
 INSERT INTO order_separation VALUES(sep,o,'preparing');
 INSERT INTO products VALUES(box,'Caixa','un','sem_variacao',true,'Embalagens',NULL),(output,'Alfajor','un','sem_variacao',true,'Produtos',NULL),(primary_id,'BOPP','g','sem_variacao',true,'Embalagens',NULL);
 INSERT INTO products VALUES(paper,'Folha A4','un','sem_variacao',true,'Insumos',NULL),(ink,'Tinta','un','variacoes_fisicas',true,'Insumos',NULL);
 INSERT INTO product_variants VALUES(black,ink,'l',true,'Preta');
 INSERT INTO order_items VALUES(o,output,NULL);
 INSERT INTO product_components VALUES(output,NULL,primary_id,NULL);
 payload:=jsonb_build_array(jsonb_build_object('block','B3','product_id',box,'variant_id',NULL,'quantity',2,'unit','un'));
 PERFORM set_config('fixture.role','VENDA',true);
 BEGIN PERFORM record_order_preparation_observation(o,req,NULL,t,2,90,payload,'observado'); RAISE EXCEPTION 'unauthorized accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'preparation_admin_required' THEN RAISE; END IF; END;
 PERFORM set_config('fixture.role','Administrador',true);
 BEGIN PERFORM record_order_preparation_observation(o,req,NULL,t,2,90,payload||payload,'observado'); RAISE EXCEPTION 'duplicate accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'preparation_duplicate_material' THEN RAISE; END IF; END;
 BEGIN PERFORM record_order_preparation_observation(o,req,NULL,t,2,90,jsonb_build_array(jsonb_build_object('block','B2','product_id',primary_id,'variant_id',NULL,'quantity',1,'unit','g')),'observado'); RAISE EXCEPTION 'B1 accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'preparation_material_already_in_product_or_sale' THEN RAISE; END IF; END;
 BEGIN PERFORM record_order_preparation_observation(o,req,NULL,t,2,90,jsonb_set(payload,'{0,unit}','"kg"'),'observado'); RAISE EXCEPTION 'unit accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'preparation_identity_invalid' THEN RAISE; END IF; END;
 first_id:=record_order_preparation_observation(o,req,NULL,t,2,90,payload,'observado');
 IF record_order_preparation_observation(o,req,NULL,t,2,90,payload,'observado') IS DISTINCT FROM first_id THEN RAISE EXCEPTION 'retry changed'; END IF;
 BEGIN PERFORM record_order_preparation_observation(o,req,NULL,t,3,90,payload,'observado'); RAISE EXCEPTION 'conflicting retry accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'preparation_request_conflict' THEN RAISE; END IF; END;
 BEGIN PERFORM record_order_preparation_observation(o,gen_random_uuid(),NULL,t,2,90,payload,'observado'); RAISE EXCEPTION 'stale revision accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'preparation_revision_conflict' THEN RAISE; END IF; END;
 second_id:=record_order_preparation_observation(o,gen_random_uuid(),first_id,t,2,95,payload,'correção medida');
 IF NOT EXISTS(SELECT 1 FROM order_preparation_observations WHERE id=first_id AND revision=1 AND preparation_seconds=90) OR NOT EXISTS(SELECT 1 FROM order_preparation_observations WHERE id=second_id AND revision=2 AND previous_id=first_id AND preparation_seconds=95) OR (SELECT count(*) FROM order_preparation_observations)<>2 OR EXISTS(SELECT 1 FROM inventory_movements) OR (SELECT separation_status FROM order_separation WHERE id=sep)<>'preparing' THEN RAISE EXCEPTION 'fact preservation'; END IF;
 -- Mixed material types go through the same observation and cost identity.
 payload:=payload||jsonb_build_array(jsonb_build_object('block','B3','product_id',paper,'variant_id',NULL,'quantity',2,'unit','un'),jsonb_build_object('block','B3','product_id',ink,'variant_id',black,'quantity',0.001,'unit','l'));
 BEGIN PERFORM record_order_preparation_observation(o,gen_random_uuid(),second_id,t,2,95,jsonb_set(payload,'{1,block}','"B2"'),'papel em B2'); RAISE EXCEPTION 'B2 supply accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'preparation_identity_invalid' THEN RAISE; END IF; END;
 BEGIN PERFORM record_order_preparation_observation(o,gen_random_uuid(),second_id,t,2,95,jsonb_set(payload,'{2,unit}','"un"'),'unidade errada'); RAISE EXCEPTION 'ink unit accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'preparation_identity_invalid' THEN RAISE; END IF; END;
 BEGIN PERFORM record_order_preparation_observation(o,gen_random_uuid(),second_id,t,2,95,payload||jsonb_build_array(jsonb_build_object('block','B3','product_id',paper,'variant_id',NULL,'quantity',1,'unit','un')),'duplicado'); RAISE EXCEPTION 'duplicate supply accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'preparation_duplicate_material' THEN RAISE; END IF; END;
 BEGIN PERFORM record_order_preparation_observation(o,gen_random_uuid(),second_id,t,2,95,jsonb_build_array(jsonb_build_object('block','B3','product_id',output,'variant_id',NULL,'quantity',1,'unit','un')),'produto'); RAISE EXCEPTION 'finished product accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'preparation_identity_invalid' THEN RAISE; END IF; END;
 req:=gen_random_uuid();
 third_id:=record_order_preparation_observation(o,req,second_id,t,2,95,payload,'impressão medida');
 IF record_order_preparation_observation(o,req,second_id,t,2,95,payload,'impressão medida') IS DISTINCT FROM third_id OR NOT EXISTS(SELECT 1 FROM order_preparation_observations WHERE id=third_id AND revision=3 AND previous_id=second_id AND jsonb_array_length(materials)=3 AND materials->1->>'name'='Folha A4' AND materials->2->>'variant_name'='Preta') OR (SELECT count(*) FROM order_preparation_observations)<>3 OR EXISTS(SELECT 1 FROM inventory_movements) THEN RAISE EXCEPTION 'dispatch supply preservation'; END IF;
END $test$;
ROLLBACK;
