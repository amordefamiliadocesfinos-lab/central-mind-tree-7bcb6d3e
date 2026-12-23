-- Configuração explícita do proprietário, separada da migration.
-- Não altera receita padrão, produtos, custos, estoque ou produção.
DO $config_doce_leite$
DECLARE
 g uuid; member_id uuid; line_id uuid;
 members uuid[]:=ARRAY['22669320-7e45-401f-aaa0-79522490ff23'::uuid,'d913f0f2-4893-4985-9976-fcd9119a57b1'::uuid];
 lines uuid[]:=ARRAY['cb22df7c-7135-4a3e-8343-54a3e14f6c94'::uuid,'903a3100-e672-413c-9cae-9730e242ab6c'::uuid];
BEGIN
 LOCK TABLE public.supply_groups,public.supply_group_product_links,public.bom_supply_group_links IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF (SELECT count(*) FROM public.products WHERE id=ANY(members) AND unit='g' AND variation_mode='sem_variacao' AND is_active AND deleted_at IS NULL)<>2
 OR NOT EXISTS(SELECT 1 FROM public.products WHERE id=members[1] AND name='DOCE DE LEITE ÁUREA')
 OR NOT EXISTS(SELECT 1 FROM public.products WHERE id=members[2] AND name ILIKE '%IVOTI%')
 THEN RAISE EXCEPTION 'Configuração doce de leite: identidade/unidade divergente'; END IF;
 IF (SELECT count(*) FROM public.product_components WHERE id=ANY(lines) AND product_id='62cf9f63-be04-4261-ad11-569028dd1125'::uuid
 AND component_id=members[2] AND variant_id IS NULL AND qty_per_unit=22
 AND product_variant_id IN ('d89e1dba-ca80-4136-b9f3-225fb80b6dfb'::uuid,'e4d756c8-f324-4ac0-b9ff-6adae24f5310'::uuid))<>2
 THEN RAISE EXCEPTION 'Configuração doce de leite: linhas de receita divergentes'; END IF;
 SELECT id INTO g FROM public.supply_groups WHERE lower(btrim(name))=lower('Recheios de doce de leite');
 IF NOT FOUND THEN
  INSERT INTO public.supply_groups(name,comparison_unit,is_active,notes)
  VALUES('Recheios de doce de leite','g',true,'Equivalência funcional Áurea/Ivoti confirmada pelo proprietário; consumo automático pelo saldo, sem mudar BOM.') RETURNING id INTO g;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM public.supply_groups WHERE id=g AND comparison_unit='g' AND is_active)
  OR EXISTS(SELECT 1 FROM public.supply_group_product_links WHERE supply_group_id=g AND (NOT is_active OR NOT(product_id=ANY(members)) OR variant_id IS NOT NULL))
  THEN RAISE EXCEPTION 'Configuração doce de leite: grupo existente diferente, conferir'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.bom_supply_group_links WHERE bom_component_id=ANY(lines) AND supply_group_id<>g)
 THEN RAISE EXCEPTION 'Configuração doce de leite: BOM já ligada a outro grupo'; END IF;
 FOREACH member_id IN ARRAY members LOOP
  IF NOT EXISTS(SELECT 1 FROM public.supply_group_product_links WHERE supply_group_id=g AND product_id=member_id AND variant_id IS NULL AND is_active) THEN
   INSERT INTO public.supply_group_product_links(supply_group_id,product_id,variant_id,is_active)
   VALUES(g,member_id,NULL,true);
  END IF;
 END LOOP;
 FOREACH line_id IN ARRAY lines LOOP
  INSERT INTO public.bom_supply_group_links(bom_component_id,supply_group_id) VALUES(line_id,g)
  ON CONFLICT(bom_component_id) DO NOTHING;
 END LOOP;
 IF (SELECT count(*) FROM public.supply_group_product_links WHERE supply_group_id=g AND is_active)<>2
 OR (SELECT count(*) FROM public.bom_supply_group_links WHERE supply_group_id=g AND bom_component_id=ANY(lines))<>2
 THEN RAISE EXCEPTION 'Configuração doce de leite: vínculos incompletos'; END IF;
END $config_doce_leite$;
