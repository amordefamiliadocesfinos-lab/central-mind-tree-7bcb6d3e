CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('fixture.uid',true),'')::uuid$$;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql STABLE AS $$SELECT current_setting('fixture.role',true)$$;
CREATE FUNCTION public.assert_operational_incident_manager() RETURNS void LANGUAGE plpgsql AS $$BEGIN IF public.current_app_user_role() NOT IN ('Administrador','LIDER PRODUÇÃO') THEN RAISE EXCEPTION 'operational_incident_manager_required'; END IF; END$$;
CREATE TABLE public.products(id uuid PRIMARY KEY,name text,category text,unit text,variation_mode text,is_active boolean,deleted_at timestamptz);
CREATE TABLE public.product_variants(id uuid PRIMARY KEY,product_id uuid REFERENCES products(id),variant_name text,unit text,is_active boolean);
CREATE TABLE public.production_facts(id uuid PRIMARY KEY,product_id uuid,variant_id uuid,quantity numeric,status text,batch_recipe_id uuid);
CREATE TABLE public.production_fact_consumptions(id uuid PRIMARY KEY,production_fact_id uuid REFERENCES production_facts(id),component_id uuid REFERENCES products(id),variant_id uuid,quantity_consumed numeric,quantity_applied numeric,qty_per_unit_snapshot numeric,unit_snapshot text,adjustment_status text);
CREATE TABLE public.inventory_movements(id uuid PRIMARY KEY,reference_id uuid,product_id uuid,quantity numeric);
CREATE TABLE public.operational_incidents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),area text,incident_type text,status text,severity text,title text,description text,source_type text,source_id uuid,source_item_id uuid,product_id uuid,variant_id uuid,expected_quantity numeric,applied_quantity numeric,pending_quantity numeric,unit text,event_key text UNIQUE,metadata jsonb,updated_at timestamptz,resolved_at timestamptz,resolved_by uuid,resolution_note text);
-- Trigger original: 20261003190000, sem adaptar seu comportamento.
CREATE OR REPLACE FUNCTION public.sync_production_material_incident()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public
AS $$
DECLARE v_event_key text := 'production_material:'||NEW.id::text; v_name text; v_variant text;
BEGIN
  SELECT p.name, pv.variant_name INTO v_name,v_variant
  FROM public.products p LEFT JOIN public.product_variants pv ON pv.id=NEW.variant_id
  WHERE p.id=NEW.component_id;

  IF NEW.adjustment_status='pending' AND NEW.quantity_applied < NEW.quantity_consumed THEN
    INSERT INTO public.operational_incidents(
      area,incident_type,status,severity,title,description,source_type,source_id,source_item_id,
      product_id,variant_id,expected_quantity,applied_quantity,pending_quantity,unit,event_key,metadata,updated_at
    ) VALUES (
      'production','material_shortage','open','warning','Material de produção pendente',
      'Produção registrada; consumo sistêmico precisa ser regularizado.',
      'production_fact_consumption',NEW.production_fact_id,NEW.id,
      NEW.component_id,NEW.variant_id,NEW.quantity_consumed,NEW.quantity_applied,
      GREATEST(NEW.quantity_consumed-NEW.quantity_applied,0),NEW.unit_snapshot,v_event_key,
      jsonb_build_object('component_name',v_name,'variant_name',v_variant),now()
    ) ON CONFLICT(event_key) DO UPDATE SET
      status='open',resolved_at=NULL,resolved_by=NULL,
      expected_quantity=EXCLUDED.expected_quantity,
      applied_quantity=EXCLUDED.applied_quantity,
      pending_quantity=EXCLUDED.pending_quantity,
      metadata=EXCLUDED.metadata,updated_at=now();
  ELSE
    UPDATE public.operational_incidents SET
      status='resolved',pending_quantity=0,applied_quantity=COALESCE(NEW.quantity_applied,applied_quantity),
      resolved_at=COALESCE(resolved_at,now()),updated_at=now(),
      resolution_note=COALESCE(resolution_note,'Regularizado pelo ajuste de materiais da produção')
    WHERE event_key=v_event_key AND status IN ('open','in_review');
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_sync_production_material_incident ON public.production_fact_consumptions;
CREATE TRIGGER trg_sync_production_material_incident
AFTER INSERT OR UPDATE OF quantity_applied,adjustment_status ON public.production_fact_consumptions
FOR EACH ROW EXECUTE FUNCTION public.sync_production_material_incident();

\ir ../../drizzle/migrations/0109_ope_pending_material_correction.sql
BEGIN;
DO $test$
DECLARE f uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); applied_c uuid:=gen_random_uuid(); bis uuid:=gen_random_uuid(); output uuid:=gen_random_uuid();
 old uuid:=gen_random_uuid(); actual uuid:=gen_random_uuid(); other_unit uuid:=gen_random_uuid(); chocolate uuid:=gen_random_uuid(); req uuid:=gen_random_uuid();
 actor uuid:=gen_random_uuid(); inc uuid; applied_inc uuid; correction uuid;
BEGIN
 PERFORM set_config('fixture.uid',actor::text,true);
 PERFORM set_config('fixture.role','Administrador',true);
 INSERT INTO products VALUES(old,'Ivoti','MATÉRIA PRIMA','g','sem_variacao',true,NULL),(actual,'Áurea','MATÉRIA PRIMA','g','sem_variacao',true,NULL),
 (other_unit,'Outra unidade','MATÉRIA PRIMA','kg','sem_variacao',true,NULL),(chocolate,'Chocolate','MATÉRIA PRIMA','g','sem_variacao',true,NULL),
 (bis,'Biscoito','MATÉRIA PRIMA','un','sem_variacao',true,NULL),(output,'Alfajor','Produtos','un','sem_variacao',true,NULL);
 INSERT INTO production_facts VALUES(f,output,NULL,621,'confirmed',NULL);
 INSERT INTO production_fact_consumptions VALUES(c,f,old,NULL,13662,0,22,'g','pending'),(applied_c,f,chocolate,NULL,12420,12420,20,'g','applied'),(gen_random_uuid(),f,bis,NULL,1242,0,2,'un','pending');
 INSERT INTO inventory_movements VALUES(gen_random_uuid(),f,chocolate,12420),(gen_random_uuid(),f,output,621);
 SELECT id INTO inc FROM operational_incidents WHERE source_item_id=c;
 PERFORM set_config('fixture.role','VENDA',true);
 BEGIN PERFORM correct_pending_production_material(inc,req,old,NULL,13662,actual,NULL,13662,'marca confirmada');RAISE EXCEPTION 'unauthorized'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'operational_incident_manager_required' THEN RAISE; END IF; END;
 PERFORM set_config('fixture.role','Administrador',true);
 IF has_function_privilege('anon','public.correct_pending_production_material(uuid,uuid,uuid,uuid,numeric,uuid,uuid,numeric,text)','EXECUTE')
 OR has_table_privilege('authenticated','public.production_pending_material_corrections','INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'ACL'; END IF;
 BEGIN PERFORM correct_pending_production_material(inc,req,old,NULL,13662,other_unit,NULL,13662,'unidade errada');RAISE EXCEPTION 'wrong unit'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'pending_material_unit_mismatch' THEN RAISE; END IF; END;
 BEGIN PERFORM correct_pending_production_material(inc,req,old,NULL,13662,chocolate,NULL,13662,'duplicado');RAISE EXCEPTION 'duplicate accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'pending_material_duplicate_identity' THEN RAISE; END IF; END;
 BEGIN PERFORM correct_pending_production_material(inc,req,old,NULL,1,actual,NULL,13662,'stale');RAISE EXCEPTION 'stale accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'pending_material_changed_or_applied' THEN RAISE; END IF; END;
 correction:=correct_pending_production_material(inc,req,old,NULL,13662,actual,NULL,13662,'marca confirmada');
 IF correct_pending_production_material(inc,req,old,NULL,13662,actual,NULL,13662,'marca confirmada') IS DISTINCT FROM correction THEN RAISE EXCEPTION 'retry changed'; END IF;
 BEGIN PERFORM correct_pending_production_material(inc,req,old,NULL,13662,actual,NULL,13000,'different payload');RAISE EXCEPTION 'conflicting request accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'pending_material_request_conflict' THEN RAISE; END IF; END;
 IF NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE id=c AND component_id=actual AND quantity_applied=0 AND quantity_consumed=13662 AND qty_per_unit_snapshot=22 AND adjustment_status='pending')
 OR NOT EXISTS(SELECT 1 FROM operational_incidents WHERE id=inc AND product_id=actual AND pending_quantity=13662 AND status='open' AND metadata->>'component_name'='Áurea')
 OR NOT EXISTS(SELECT 1 FROM production_pending_material_corrections WHERE id=correction AND previous_material->>'product_id'=old::text AND corrected_material->>'product_id'=actual::text AND created_by=actor)
 OR NOT EXISTS(SELECT 1 FROM production_fact_consumptions WHERE id=applied_c AND component_id=chocolate AND quantity_applied=12420)
 OR (SELECT count(*) FROM inventory_movements)<>2 OR (SELECT count(*) FROM production_pending_material_corrections)<>1 THEN RAISE EXCEPTION 'preservation failed'; END IF;
 -- Simulate the existing writer applying the corrected material, which closes the existing incident.
 UPDATE production_fact_consumptions SET quantity_applied=13662,adjustment_status='applied' WHERE id=c;
 IF NOT EXISTS(SELECT 1 FROM operational_incidents WHERE id=inc AND product_id=actual AND status='resolved' AND pending_quantity=0) THEN RAISE EXCEPTION 'resolved incident mismatch'; END IF;
 BEGIN PERFORM correct_pending_production_material(inc,gen_random_uuid(),actual,NULL,13662,old,NULL,13662,'applied cannot edit');RAISE EXCEPTION 'applied accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'pending_material_changed_or_applied' THEN RAISE; END IF; END;
END $test$;
ROLLBACK;
