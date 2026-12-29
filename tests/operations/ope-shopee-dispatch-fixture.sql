CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('test.uid',true),'')::uuid$$;
CREATE FUNCTION public.fin_mc_can_access(uuid,boolean) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT auth.uid() IS NOT NULL$$;
CREATE TABLE public.app_users(auth_user_id uuid,is_active boolean,role text);
INSERT INTO public.app_users VALUES('11111111-1111-4111-8111-111111111111',true,'Administrador'),('22222222-2222-4222-8222-222222222222',true,'VENDA');
CREATE SCHEMA ope_economic_private;
GRANT USAGE ON SCHEMA ope_economic_private TO authenticated;
CREATE SCHEMA cron;
CREATE TABLE cron.job(jobid bigserial PRIMARY KEY,jobname text UNIQUE,schedule text,command text,active boolean DEFAULT true);
CREATE FUNCTION cron.schedule(job_name text,schedule text,command text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job(jobname,schedule,command) VALUES(job_name,schedule,command) RETURNING jobid $$;
CREATE FUNCTION cron.alter_job(job_id bigint,schedule text DEFAULT NULL,command text DEFAULT NULL,database text DEFAULT NULL,username text DEFAULT NULL,active boolean DEFAULT NULL) RETURNS void LANGUAGE sql AS $$UPDATE cron.job j SET active=coalesce($6,j.active) WHERE j.jobid=$1$$;
CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,is_active boolean);
CREATE TABLE public.orders(id uuid PRIMARY KEY,channel text,channel_account_id uuid,order_number text,internal_order_number text UNIQUE,status text,operational_status text,created_at timestamptz,deleted_at timestamptz);
CREATE TABLE public.order_separation(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid UNIQUE,separation_status text,first_printed_at timestamptz,print_count int,finalized_at timestamptz,finalized_by uuid);
CREATE TABLE public.marketplace_raw_snapshots(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),source text,environment text,external_entity_type text,external_entity_id text,endpoint text,channel_account_id uuid,observed_at timestamptz,payload jsonb);
CREATE TABLE public.products(id uuid PRIMARY KEY,is_active boolean,deleted_at timestamptz,variation_mode text,unit text);
CREATE TABLE public.product_variants(id uuid PRIMARY KEY,product_id uuid,is_active boolean,unit text);
CREATE TABLE public.commercial_presentations(id uuid PRIMARY KEY,composition_mode text,conversion_factor numeric,commercial_unit_label text);
CREATE TABLE public.order_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid,product_id uuid,variant_id uuid,quantity numeric,notes text,physical_unit_label text,commercial_presentation_id uuid);
CREATE TABLE public.marketplace_product_mappings(id uuid PRIMARY KEY,marketplace text,channel_account_id uuid,external_item_id text,external_model_id text,product_id uuid,variant_id uuid,physical_multiplier numeric);
CREATE TABLE public.marketplace_product_mapping_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),mapping_id uuid,position int,product_id uuid,variant_id uuid,physical_multiplier numeric);
CREATE TABLE public.inventory(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid,variant_id uuid,quantity numeric);
CREATE TABLE public.inventory_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),reference_id uuid,reference_type text,event_key text,movement_type text,product_id uuid,variant_id uuid,quantity numeric,created_at timestamptz DEFAULT now());
CREATE TABLE public.chocolate_sealed_events(reference_id uuid,reference_type text);
CREATE TABLE public.glucodry_sealed_events(reference_id uuid,reference_type text);
CREATE TABLE public.maltodextrina_sealed_events(reference_id uuid,reference_type text);
CREATE TABLE public.trufa_pack_sealed_events(reference_id uuid,direction text);
CREATE TABLE public.amendoim_sealed_events(reference_id uuid,reference_type text);
CREATE TABLE public.p2_four_sealed_events(reference_id uuid,reference_type text);
CREATE TABLE public.operational_incidents(source_id uuid,source_type text);
-- Disposable canonical endpoint stub: deployment never replaces the real finalizer.
CREATE FUNCTION public.finalize_order_separation_unguarded_01b(p_order_id uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE i record; v_qty numeric; v_ref text;
BEGIN
 SELECT internal_order_number INTO v_ref FROM public.orders WHERE id=p_order_id;
 FOR i IN SELECT * FROM public.order_items WHERE order_id=p_order_id LOOP
  v_qty:=CASE WHEN v_ref='PED-00013' THEN i.quantity-1 ELSE i.quantity END;
  UPDATE public.inventory SET quantity=quantity-v_qty WHERE product_id=i.product_id AND variant_id IS NOT DISTINCT FROM i.variant_id;
  INSERT INTO public.inventory_movements(reference_id,reference_type,event_key,movement_type,product_id,variant_id,quantity)
  VALUES(p_order_id,'order_stock_event','order:'||p_order_id||':physical_out:'||i.id,'out',i.product_id,i.variant_id,v_qty);
 END LOOP;
 UPDATE public.orders SET operational_status='finalized' WHERE id=p_order_id;
 UPDATE public.order_separation SET separation_status='finalized',finalized_at=now(),finalized_by=auth.uid() WHERE order_id=p_order_id;
 RETURN '{"already_finalized":false,"stock_result":{"applied":true,"already_applied":false,"adjustment_required":false}}'::jsonb;
END $$;
INSERT INTO public.channel_accounts VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
INSERT INTO public.products VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true,null,'variacoes_fisicas','g');
INSERT INTO public.product_variants VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true,'g');
INSERT INTO public.marketplace_product_mappings VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','shopee','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','100','200','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc',1000);
INSERT INTO public.marketplace_product_mapping_items(mapping_id,position,product_id,variant_id,physical_multiplier) VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd',0,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc',1000);
INSERT INTO public.inventory(product_id,variant_id,quantity) VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc',15000);
DO $fixture$
DECLARE i integer; oid uuid; q integer; stockqty numeric; st text; created timestamptz; source_created timestamptz; expected_ref text; raw_list jsonb;
BEGIN
 FOR i IN 1..14 LOOP
  oid:=('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
  expected_ref:='PED-'||lpad(i::text,5,'0');
  created:=CASE WHEN i IN(6,9) THEN now()-interval '10 minutes' ELSE now()-interval '2 days' END;
  source_created:=CASE WHEN i=9 THEN now()-interval '3 days' ELSE created END;
  st:=CASE WHEN i=2 THEN 'PROCESSED' ELSE 'SHIPPED' END;
  q:=CASE WHEN i=4 THEN 50 ELSE 1 END;
  stockqty:=CASE WHEN i=3 THEN 999 ELSE q*1000 END;
  INSERT INTO public.orders VALUES(oid,'shopee','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','SN'||i,expected_ref,'pendente','preparing',created,null);
  INSERT INTO public.order_separation(order_id,separation_status,first_printed_at,print_count)
   VALUES(oid,'preparing',CASE WHEN i=10 THEN NULL ELSE created+interval '1 minute' END,CASE WHEN i=10 THEN 0 ELSE 1 END);
  INSERT INTO public.order_items(order_id,product_id,variant_id,quantity,notes,physical_unit_label,commercial_presentation_id)
   VALUES(oid,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc',stockqty,
   'Shopee Open Platform | item_id=100 | model_id=200 | mapping_id=dddddddd-dddd-4ddd-8ddd-dddddddddddd | composition_position=0 | commercial_quantity='||q||' | physical_multiplier=1000','g',
   CASE WHEN i=11 THEN '8dd3b126-36bd-4bb2-a695-bdbfefdc8507'::uuid ELSE NULL END);
  raw_list:=jsonb_build_array(jsonb_build_object('item_id',100,'model_id',200,'model_quantity_purchased',q));
  IF i=12 THEN raw_list:=raw_list||raw_list; END IF;
  INSERT INTO public.marketplace_raw_snapshots(source,environment,external_entity_type,external_entity_id,endpoint,channel_account_id,observed_at,payload)
   VALUES('shopee_open_platform','live','order','SN'||i,'/api/v2/order/get_order_detail','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now()-interval '1 minute',
    jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object('order_sn','SN'||i,'order_status',st,'create_time',extract(epoch from source_created)::bigint,'item_list',raw_list)))));
  IF i=8 THEN INSERT INTO public.marketplace_raw_snapshots(source,environment,external_entity_type,external_entity_id,endpoint,channel_account_id,observed_at,payload)
   VALUES('shopee_open_platform','live','order','SN'||i,'/api/v2/order/get_order_detail','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now(),
    jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object('order_sn','SN'||i,'order_status','CANCELLED','item_list',raw_list))))); END IF;
  IF i=14 THEN INSERT INTO public.marketplace_raw_snapshots(source,environment,external_entity_type,external_entity_id,endpoint,channel_account_id,observed_at,payload)
   VALUES('shopee_open_platform','live','order','SN'||i,'/api/v2/order/get_order_detail','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now()-interval '2 hours',
    jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object('order_sn','SN'||i,'order_status','PROCESSED','item_list',raw_list))))); END IF;
  IF i=5 THEN INSERT INTO public.glucodry_sealed_events VALUES(oid,'order_stock_event'); END IF;
 END LOOP;
END $fixture$;
