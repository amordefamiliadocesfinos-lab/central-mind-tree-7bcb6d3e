-- E05: abertura estimada de caixa lacrada de biscoito por necessidade real da fabricação.
-- Fator de conversão operacional vem da apresentação aproximada vigente, não de custo de aquisição.
CREATE FUNCTION public.ensure_biscuit_production_material(
 p_production_fact_id uuid,p_unit_variant_id uuid,p_required numeric
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 v_product uuid:='c4580ad6-e53a-4a36-9696-a65f2a95da00';
 v_location text:='Fábrica';v_location_id uuid;v_boxes uuid[];v_box uuid;
 v_factor numeric;v_factor_count bigint;v_open numeric;v_short numeric;v_take integer;
 v_box_before numeric;v_unit_before numeric;v_units numeric;v_event text;v_note text;
BEGIN
 IF p_production_fact_id IS NULL OR p_unit_variant_id IS NULL OR p_required IS NULL OR p_required<=0
 OR p_required::text IN ('NaN','Infinity','-Infinity') THEN RETURN 0; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.production_facts WHERE id=p_production_fact_id AND status='confirmed')
 OR NOT EXISTS(SELECT 1 FROM public.production_fact_consumptions WHERE production_fact_id=p_production_fact_id
      AND component_id=v_product AND variant_id=p_unit_variant_id AND unit_snapshot='un'
      AND quantity_consumed-quantity_applied>=p_required)
 OR NOT EXISTS(SELECT 1 FROM public.product_variants WHERE id=p_unit_variant_id AND product_id=v_product AND unit='un' AND is_active)
 THEN RETURN 0; END IF;
 -- Locate the canonical sealed variant by its own physical metadata, never by a name match.
 SELECT array_agg(id) INTO v_boxes FROM public.product_variants
 WHERE product_id=v_product AND unit='cx' AND is_active
 AND attributes->>'physical_form'='sealed_supplier_box'
 AND attributes->>'source_unit_variant_id'=p_unit_variant_id::text;
 IF coalesce(cardinality(v_boxes),0)<>1 THEN RETURN 0; END IF;
 v_box:=v_boxes[1];
 -- Explicitly approximate, active catalog conversion. Ambiguity leaves the usual pending consumption.
 SELECT min(conversion_factor),count(DISTINCT conversion_factor) INTO v_factor,v_factor_count
 FROM public.purchase_presentations WHERE product_id=v_product AND variant_id=p_unit_variant_id
 AND is_active AND is_approximate AND lower(btrim(purchase_unit_label))='caixa' AND stock_unit_label='un'
 AND conversion_factor>0 AND conversion_factor::text NOT IN ('NaN','Infinity','-Infinity');
 IF v_factor_count<>1 OR v_factor IS NULL OR v_factor<>trunc(v_factor) THEN RETURN 0; END IF;
 SELECT id INTO v_location_id FROM public.storage_locations WHERE name=v_location AND is_active LIMIT 1;
 IF v_location_id IS NULL THEN RETURN 0; END IF;
 -- Same advisory lock as the existing manual opening/sealing writer. Row locks cover balances.
 PERFORM pg_advisory_xact_lock(hashtextextended('biscuit_box:'||p_unit_variant_id::text||':'||v_location,0));
 SELECT quantity INTO v_box_before FROM public.inventory WHERE product_id=v_product AND variant_id=v_box AND location=v_location FOR UPDATE;
 IF NOT FOUND OR v_box_before<1 THEN RETURN 0; END IF;
 -- The canonical consumption writer searches all available loose inventory.
 PERFORM 1 FROM public.inventory WHERE product_id=v_product AND variant_id=p_unit_variant_id ORDER BY id FOR UPDATE;
 SELECT coalesce(sum(greatest(quantity,0)),0) INTO v_open FROM public.inventory WHERE product_id=v_product AND variant_id=p_unit_variant_id;
 v_short:=greatest(p_required-v_open,0);
 IF v_short<=0 THEN RETURN 0; END IF;
 v_take:=least(ceil(v_short/v_factor),floor(v_box_before))::integer;
 IF v_take<=0 THEN RETURN 0; END IF;
 v_units:=v_take*v_factor;
 v_event:='biscuit:auto_open:'||p_production_fact_id::text||':'||p_unit_variant_id::text||':'||gen_random_uuid()::text;
 v_note:='Abertura automática estimada: '||v_take||' caixa(s) × '||v_factor||' un/caixa (referência aproximada; diferença sujeita à conferência física posterior).';
 INSERT INTO public.inventory(product_id,variant_id,location,location_id,quantity,updated_at)
 VALUES(v_product,p_unit_variant_id,v_location,v_location_id,0,now())
 ON CONFLICT(product_id,variant_id,location) DO NOTHING;
 SELECT quantity INTO v_unit_before FROM public.inventory
 WHERE product_id=v_product AND variant_id=p_unit_variant_id AND location=v_location FOR UPDATE;
 UPDATE public.inventory SET quantity=v_box_before-v_take,updated_at=now()
 WHERE product_id=v_product AND variant_id=v_box AND location=v_location;
 UPDATE public.inventory SET quantity=v_unit_before+v_units,updated_at=now()
 WHERE product_id=v_product AND variant_id=p_unit_variant_id AND location=v_location;
 INSERT INTO public.inventory_movements(product_id,variant_id,movement_type,quantity,previous_balance,new_balance,location,reference_type,reference_id,event_key,notes,created_by)
 VALUES(v_product,v_box,'out',v_take,v_box_before,v_box_before-v_take,v_location,'biscuit_box_auto_open',p_production_fact_id,v_event||':out',v_note,auth.uid()::text),
       (v_product,p_unit_variant_id,'in',v_units,v_unit_before,v_unit_before+v_units,v_location,'biscuit_box_auto_open',p_production_fact_id,v_event||':in',v_note,auth.uid()::text);
 RETURN v_take;
END $$;
--> statement-breakpoint
-- Internal helper: only canonical SECURITY DEFINER writers can execute.
REVOKE ALL ON FUNCTION public.ensure_biscuit_production_material(uuid,uuid,numeric) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
-- Reuse the current three canonical writers; avoid replacing unrelated logic or grants.
-- An absent/ambiguous anchor must stop the migration rather than silently omit a writer.
DO $patch_biscuit$
DECLARE sig text; def text; anchor text := E'    FOR v_inventory IN\n';
 needle text; inserted text;
BEGIN
 FOREACH sig IN ARRAY ARRAY[
 'public.register_production_fact(uuid,uuid,numeric,text,text,uuid,text,uuid,timestamptz)',
 'public.register_production_fact_flexible(uuid,uuid,numeric,text,jsonb,text,uuid,text,uuid,timestamptz)',
 'public.reconcile_production_fact_materials(uuid)'
 ] LOOP
  IF to_regprocedure(sig) IS NULL THEN RAISE EXCEPTION 'biscuit_writer_missing: %',sig; END IF;
  def:=pg_get_functiondef(to_regprocedure(sig));
  IF position('ensure_biscuit_production_material' IN def)>0 THEN RAISE EXCEPTION 'biscuit_writer_already_patched: %',sig; END IF;
  IF length(def)-length(replace(def,anchor,''))<>length(anchor) OR position('ensure_amendoim_production_material' IN def)=0 THEN RAISE EXCEPTION 'biscuit_writer_anchor_changed: %',sig; END IF;
  IF sig LIKE '%reconcile_production_fact_materials%' THEN
    needle:='v_consumption'; inserted:='p_production_fact_id';
  ELSE
    needle:='v_component'; inserted:='v_fact_id';
  END IF;
  def:=replace(def,anchor,format(E'    IF %s.component_id=''c4580ad6-e53a-4a36-9696-a65f2a95da00''::uuid AND %s.variant_id IS NOT NULL AND %s.unit_snapshot=''un'' THEN\n      PERFORM public.ensure_biscuit_production_material(%s,%s.variant_id,v_remaining);\n    END IF;\n\n',needle,needle,needle,inserted,needle)||anchor);
  EXECUTE def;
 END LOOP;
END $patch_biscuit$;
