-- OPE-CAN01: duas apresentações comerciais confirmadas em 28/12/2026.
-- PED-00760: 3 pacotes de 1 kg. PED-00744: 6 apresentações de 18 (9 + 9).
-- Somente cadastro e B2 consultivo; sem alteração retroativa de pedido/mapping,
-- estoque, preço, D11, financeiro, observações ou B3. G11 continua pendente em B2.
DO $bundle$
DECLARE
 gd_product constant uuid := '92088a70-8cc0-40ef-a39d-564603df6866';
 alf_product constant uuid := '62cf9f63-be04-4261-ad11-569028dd1125';
 branco constant uuid := 'd89e1dba-ca80-4136-b9f3-225fb80b6dfb';
 preto constant uuid := 'e4d756c8-f324-4ac0-b9ff-6adae24f5310';
 gd_cp constant uuid := 'd29c40bf-f93a-4d35-9788-1a24d1e73f54';
 alf_cp constant uuid := 'b46b3f52-1fac-4fad-b12a-b8b798d6ff98';
 new_b2 constant uuid := '35ff7045-ddb9-433c-a4cc-afe1e6bb84b4';
 label_id constant uuid := '947a24c3-c1f2-49c2-91ea-c38ca9381c03';
 base_cp constant uuid := '1e82fe51-2aba-44e4-911a-7030f8a79671';
 source_b2 constant uuid := 'fcb2a3aa-e957-4644-9122-e9d5d9443613';
 label_product constant uuid := '0e1e0847-27c0-44b7-be72-1b4e031306bf';
 label_variant constant uuid := '267a1567-491a-444e-a8bb-1cd9b7463544';
 gd_mapping constant uuid := '6b03462f-f0c3-486e-b278-55a47d77ce76';
 alf_mapping constant uuid := '726eb5c6-2e12-45fa-a9ec-a0fff1338882';
 gd_name constant text := 'Kit 3 pacotes de 1 kg';
 alf_name constant text := 'Alfajor 60g — Kit 6 apresentações de 18 (9 Branco + 9 Meio Amargo)';
BEGIN
 IF NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1798467300000 AND hash='5d59c0865c96b022895b906bd6e78211291440338e401ae363245416fc134885') THEN
  RAISE EXCEPTION 'OPE 0117: conciliar journal 0116 antes da implantação';
 END IF;
 -- Existing identities and physical units, not a new SKU or stock quantity.
 IF NOT EXISTS (SELECT 1 FROM public.products WHERE id=gd_product AND unit='g' AND variation_mode='sem_variacao' AND is_active AND deleted_at IS NULL)
 OR NOT EXISTS (SELECT 1 FROM public.products WHERE id=alf_product AND unit='un' AND variation_mode='variacoes_fisicas' AND is_active AND deleted_at IS NULL)
 OR (SELECT count(*) FROM public.product_variants WHERE product_id=alf_product AND id IN(branco,preto) AND unit='un' AND is_active)<>2
 OR NOT EXISTS (SELECT 1 FROM public.commercial_presentations WHERE id='12aae767-df81-4f41-b39d-078424fade04' AND product_id=gd_product AND variant_id IS NULL AND is_active AND composition_mode='single' AND conversion_factor=1000)
 OR NOT EXISTS (SELECT 1 FROM public.commercial_presentations WHERE id=base_cp AND product_id=alf_product AND variant_id IS NULL AND is_active AND composition_mode='composite' AND conversion_factor=18)
 OR (SELECT count(*) FROM public.commercial_presentation_components WHERE presentation_id=base_cp)<>2
 OR (SELECT count(*) FROM public.commercial_presentation_components WHERE presentation_id=base_cp AND product_id=alf_product AND variant_id IN(branco,preto) AND quantity=9)<>2 THEN
  RAISE EXCEPTION 'OPE 0117: catálogo base ou unidade física mudou';
 END IF;
 -- Reconfirm exact source mapping (independent of product title).
 IF NOT EXISTS (SELECT 1 FROM public.marketplace_product_mappings m WHERE id=gd_mapping AND marketplace='shopee' AND product_id=gd_product AND variant_id IS NULL AND physical_multiplier=3000)
 OR EXISTS (SELECT 1 FROM public.marketplace_product_mapping_items WHERE mapping_id=gd_mapping)
 OR NOT EXISTS (SELECT 1 FROM public.marketplace_product_mappings m WHERE id=alf_mapping AND marketplace='shopee' AND product_id=alf_product)
 OR (SELECT count(*) FROM public.marketplace_product_mapping_items WHERE mapping_id=alf_mapping)<>2
 OR NOT EXISTS (SELECT 1 FROM public.marketplace_product_mapping_items WHERE mapping_id=alf_mapping AND product_id=alf_product AND variant_id=branco AND position=0 AND physical_multiplier=54)
 OR NOT EXISTS (SELECT 1 FROM public.marketplace_product_mapping_items WHERE mapping_id=alf_mapping AND product_id=alf_product AND variant_id=preto AND position=1 AND physical_multiplier=54) THEN
  RAISE EXCEPTION 'OPE 0117: mapping de origem diverge da confirmação';
 END IF;
 -- B2 from the exact A02 9+9 base: one label per 18, NOT H18.
 IF NOT EXISTS (SELECT 1 FROM public.economic_cost_configurations WHERE id=source_b2 AND block='B2' AND product_id=alf_product AND variant_id IS NULL AND commercial_presentation_id=base_cp AND code='B2-MATRIZ-V11-A02' AND is_active AND NOT is_zero_confirmed)
 OR (SELECT count(*) FROM public.economic_cost_configuration_components WHERE configuration_id=source_b2)<>1
 OR NOT EXISTS (SELECT 1 FROM public.economic_cost_configuration_components WHERE configuration_id=source_b2 AND component_product_id=label_product AND component_variant_id=label_variant AND quantity=1 AND incidence='I-A' AND subcategory='B2.ROTULO')
 OR NOT EXISTS (SELECT 1 FROM public.products p JOIN public.product_variants v ON v.product_id=p.id WHERE p.id=label_product AND v.id=label_variant AND p.is_active AND p.deleted_at IS NULL AND v.is_active AND coalesce(v.unit,p.unit)='un') THEN
  RAISE EXCEPTION 'OPE 0117: padrão B2 de bandeja mista alterado';
 END IF;
 -- Reject another equivalent active identity, not merely a matching total.
 IF EXISTS (SELECT 1 FROM public.commercial_presentations WHERE id<>gd_cp AND is_active AND product_id=gd_product AND variant_id IS NULL AND composition_mode='single' AND conversion_factor=3000)
 OR EXISTS (SELECT 1 FROM public.commercial_presentations p WHERE p.id<>alf_cp AND p.is_active AND p.product_id=alf_product AND p.variant_id IS NULL AND p.composition_mode='composite' AND p.conversion_factor=108
 AND (SELECT count(*) FROM public.commercial_presentation_components c WHERE c.presentation_id=p.id)=2
 AND (SELECT count(*) FROM public.commercial_presentation_components c WHERE c.presentation_id=p.id AND c.product_id=alf_product AND c.variant_id IN(branco,preto) AND c.quantity=54)=2) THEN
  RAISE EXCEPTION 'OPE 0117: apresentação equivalente já existe; não duplicar';
 END IF;
 INSERT INTO public.commercial_presentations(id,product_id,variant_id,name,commercial_unit_label,conversion_factor,composition_mode,is_active,notes)
 VALUES
 (gd_cp,gd_product,NULL,gd_name,'kit',3000,'single',true,'Confirmado pelo proprietário 28/12/2026: 3 pacotes de 1 kg, 3000 g de estoque por oferta. Sem presumir material/rótulo/custo B2 ou B3.'),
 (alf_cp,alf_product,NULL,alf_name,'kit',108,'composite',true,'Confirmado pelo proprietário 28/12/2026: 6 apresentações de 18; cada uma 9 Branco + 9 Meio Amargo. Total 54 + 54. H18 não automática.')
 ON CONFLICT(id) DO NOTHING;
 IF NOT EXISTS (SELECT 1 FROM public.commercial_presentations WHERE id=gd_cp AND product_id=gd_product AND variant_id IS NULL AND name=gd_name AND commercial_unit_label='kit' AND conversion_factor=3000 AND composition_mode='single' AND is_active)
 OR NOT EXISTS (SELECT 1 FROM public.commercial_presentations WHERE id=alf_cp AND product_id=alf_product AND variant_id IS NULL AND name=alf_name AND commercial_unit_label='kit' AND conversion_factor=108 AND composition_mode='composite' AND is_active) THEN
  RAISE EXCEPTION 'OPE 0117: identidade de destino divergente';
 END IF;
 INSERT INTO public.commercial_presentation_components(presentation_id,product_id,variant_id,quantity)
 VALUES(alf_cp,alf_product,branco,54),(alf_cp,alf_product,preto,54)
 ON CONFLICT(presentation_id,product_id,variant_id) DO NOTHING;
 IF (SELECT count(*) FROM public.commercial_presentation_components WHERE presentation_id=alf_cp)<>2
 OR (SELECT count(*) FROM public.commercial_presentation_components WHERE presentation_id=alf_cp AND product_id=alf_product AND variant_id IN(branco,preto) AND quantity=54)<>2 THEN
  RAISE EXCEPTION 'OPE 0117: composição de destino divergente';
 END IF;
 INSERT INTO public.economic_cost_configurations(id,block,product_id,variant_id,commercial_presentation_id,code,name,is_active,is_zero_confirmed,notes)
 VALUES(new_b2,'B2',alf_product,NULL,alf_cp,'B2-MATRIZ-V11-A02-108','B2 A02 — 6 rótulos por kit misto de 108',true,false,
 'Confirmação do proprietário 28/12/2026: 6 apresentações de 18. Reutiliza material/rótulo A02 base 9+9 por apresentação, com incidência de 6 por kit comercial. Sem H18 automática. Referência consultiva, não consumo real.')
 ON CONFLICT(id) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.economic_cost_configurations WHERE id=new_b2 AND block='B2' AND product_id=alf_product AND variant_id IS NULL AND commercial_presentation_id=alf_cp AND code='B2-MATRIZ-V11-A02-108' AND is_active AND NOT is_zero_confirmed) THEN
  RAISE EXCEPTION 'OPE 0117: configuração B2 divergente';
 END IF;
 INSERT INTO public.economic_cost_configuration_components(id,configuration_id,component_product_id,component_variant_id,quantity,incidence,subcategory,notes,sort_order)
 VALUES(label_id,new_b2,label_product,label_variant,6,'I-A','B2.ROTULO','6 x 1 rótulo A02; nenhuma bandeja H18 automática.',1)
 ON CONFLICT(id) DO NOTHING;
 IF (SELECT count(*) FROM public.economic_cost_configuration_components WHERE configuration_id=new_b2)<>1
 OR NOT EXISTS (SELECT 1 FROM public.economic_cost_configuration_components WHERE id=label_id AND configuration_id=new_b2 AND component_product_id=label_product AND component_variant_id=label_variant AND quantity=6 AND incidence='I-A' AND subcategory='B2.ROTULO')
 OR EXISTS(SELECT 1 FROM public.economic_cost_configurations WHERE commercial_presentation_id=gd_cp AND is_active)
 OR EXISTS(SELECT 1 FROM public.economic_cost_configurations WHERE commercial_presentation_id=alf_cp AND is_active AND id<>new_b2) THEN
  RAISE EXCEPTION 'OPE 0117: incidência B2/B3 duplicada ou indevida';
 END IF;
END $bundle$;
