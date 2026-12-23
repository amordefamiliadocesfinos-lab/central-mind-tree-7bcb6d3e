-- Configuração administrativa separada de 0112; executar somente após aceite
-- de equivalência das marcas pelo gestor. Não mistura leite condensado com mistura láctea.
DO $dairy$
DECLARE spec jsonb; ids uuid[]; gid uuid; member uuid; label text; names jsonb;
BEGIN
 LOCK TABLE public.supply_groups,public.supply_group_product_links IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 FOR spec IN SELECT value FROM jsonb_array_elements('[
  {"name":"Leite condensado","members":["82e182f6-abed-4918-beab-73b23ee12dd7","f3d3c63a-0383-4182-8df1-5cda0bfb01ce"]},
  {"name":"Mistura láctea condensada","members":["0d1fb8c8-4938-4bbf-b8f0-b0a525c78d9b","2fd4ee11-792c-48c8-9ee0-30268fe3d6f6"]}
 ]'::jsonb) LOOP
  label:=spec->>'name';
  SELECT array_agg(value::uuid) INTO ids FROM jsonb_array_elements_text(spec->'members');
  IF (SELECT count(*) FROM public.products p WHERE p.id=ANY(ids) AND p.is_active AND p.deleted_at IS NULL AND p.unit='g' AND p.variation_mode='sem_variacao')<>cardinality(ids)
  THEN RAISE EXCEPTION 'Grupo %: identidade ou unidade divergente',label; END IF;
  IF (SELECT count(*) FROM public.supply_groups WHERE lower(name)=lower(label))>1 THEN RAISE EXCEPTION 'Grupo % ambíguo',label; END IF;
  SELECT id INTO gid FROM public.supply_groups WHERE lower(name)=lower(label);
  IF gid IS NULL THEN INSERT INTO public.supply_groups(name,comparison_unit,is_active) VALUES(label,'g',true) RETURNING id INTO gid; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.supply_groups WHERE id=gid AND is_active AND comparison_unit='g') OR
     EXISTS(SELECT 1 FROM public.supply_group_product_links WHERE supply_group_id=gid AND (NOT(product_id=ANY(ids)) OR variant_id IS NOT NULL OR NOT is_active)) OR
     EXISTS(SELECT 1 FROM public.supply_group_product_links l JOIN public.supply_groups s ON s.id=l.supply_group_id AND s.is_active WHERE l.product_id=ANY(ids) AND l.is_active AND s.id<>gid)
  THEN RAISE EXCEPTION 'Grupo %: configuração preexistente divergente; revisar manualmente',label; END IF;
  FOREACH member IN ARRAY ids LOOP
   IF NOT EXISTS(SELECT 1 FROM public.supply_group_product_links WHERE supply_group_id=gid AND product_id=member AND variant_id IS NULL AND is_active) THEN
    INSERT INTO public.supply_group_product_links(supply_group_id,product_id,variant_id,is_active) VALUES(gid,member,NULL,true);
   END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.supply_group_product_links WHERE supply_group_id=gid AND is_active)<>cardinality(ids) THEN RAISE EXCEPTION 'Grupo %: membros divergentes',label; END IF;
 END LOOP;
 -- Os dois cadastros reais devem herdar os grupos sem escrever a BOM.
 IF NOT EXISTS(SELECT 1 FROM public.effective_bom_supply_groups e JOIN public.supply_groups s ON s.id=e.effective_group_id WHERE e.bom_component_id='c959d8fc-cfeb-4de7-b3d4-b5154c02344f' AND s.name='Leite condensado') OR
 NOT EXISTS(SELECT 1 FROM public.effective_bom_supply_groups e JOIN public.supply_groups s ON s.id=e.effective_group_id WHERE e.bom_component_id='af6c6d45-3353-497a-8940-494f361ef884' AND s.name='Mistura láctea condensada')
 THEN RAISE EXCEPTION 'Linhas de BOM reais não herdam os grupos esperados'; END IF;
END $dairy$;
