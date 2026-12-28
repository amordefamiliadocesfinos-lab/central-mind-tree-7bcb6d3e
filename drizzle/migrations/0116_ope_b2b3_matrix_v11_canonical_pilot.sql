-- OPE B2/B3 V1.1 | piloto de composições comerciais já confirmadas pelo proprietário.
-- Sem schema, motor, permissionamento ou movimentação de estoque novos.
-- Autoridade: commercial_presentations + economic_cost_configurations(+components).
-- A02: somente 1 rótulo, SEM BANDEJA H-18 automática. H18 legada permanece como escolha opcional.
-- G11: B2 fica pendente por inexistência de rótulo inequívoco para Glucodry.
-- B3 é PARCIAL: fita 1,5m/rolo não convertida; tinta preta até R$0,03/impressão
-- é estimativa monetária e não litros. NÃO registrar esses dois como consumo físico.
-- Pendente de homologação real; não inserir observações de produção/preparação.

DO $preflight$
DECLARE
 n_a01 integer; n_a02 integer; n_t02 integer; n_g11 integer;
BEGIN
 SELECT count(*) FILTER(WHERE product_id='62cf9f63-be04-4261-ad11-569028dd1125'::uuid AND conversion_factor=6),
 count(*) FILTER(WHERE product_id='62cf9f63-be04-4261-ad11-569028dd1125'::uuid AND conversion_factor=18),
 count(*) FILTER(WHERE product_id='183c7829-8537-439c-9a90-1a762766c089'::uuid AND conversion_factor=30),
 count(*) FILTER(WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866'::uuid AND conversion_factor=1000)
 INTO n_a01,n_a02,n_t02,n_g11
 FROM public.commercial_presentations WHERE is_active=true;
 IF (n_a01,n_a02,n_t02,n_g11) IS DISTINCT FROM (3,4,7,1)
 THEN RAISE EXCEPTION 'OPE B2/B3 piloto: apresentações mudaram: %,%,%,%',n_a01,n_a02,n_t02,n_g11; END IF;

 IF EXISTS (
  SELECT 1 FROM (
   VALUES
   ('0e1e0847-27c0-44b7-be72-1b4e031306bf'::uuid,'267a1567-491a-444e-a8bb-1cd9b7463544'::uuid),
   ('0e1e0847-27c0-44b7-be72-1b4e031306bf'::uuid,'0f2449ba-e1ef-4ff7-887e-89a67e8796b9'::uuid),
   ('fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86'::uuid,'d3d9291b-e408-4c80-bc04-05d4284cac8d'::uuid),
   ('e1c58323-86d6-48d9-9753-0059fc72cf68'::uuid,NULL::uuid),
   ('27ae69d8-cd9c-423c-99ee-369053994c80'::uuid,NULL::uuid),
   ('ab3fdf40-0c9f-4ce0-8d1b-822950ed2e37'::uuid,'28afaa49-6d4d-4daa-8b84-347e03adf829'::uuid)
  ) req(product_id,variant_id)
  LEFT JOIN public.products p ON p.id=req.product_id AND p.is_active=true AND p.deleted_at IS NULL
  LEFT JOIN public.product_variants v ON v.id=req.variant_id AND v.product_id=p.id AND v.is_active=true
  WHERE p.id IS NULL OR (req.variant_id IS NOT NULL AND v.id IS NULL)
   OR (req.variant_id IS NULL AND p.variation_mode IS DISTINCT FROM 'sem_variacao')
   OR coalesce(v.unit,p.unit) IS DISTINCT FROM 'un'
 ) THEN RAISE EXCEPTION 'OPE B2/B3 piloto: componente/variante/unidade física não corresponde ao catálogo'; END IF;
END $preflight$;

--> statement-breakpoint
WITH profile AS (
 SELECT cp.*,CASE
 WHEN cp.product_id='62cf9f63-be04-4261-ad11-569028dd1125'::uuid AND cp.conversion_factor=6 THEN 'A01'
 WHEN cp.product_id='62cf9f63-be04-4261-ad11-569028dd1125'::uuid AND cp.conversion_factor=18 THEN 'A02'
 WHEN cp.product_id='183c7829-8537-439c-9a90-1a762766c089'::uuid AND cp.conversion_factor=30 THEN 'T02'
 WHEN cp.product_id='92088a70-8cc0-40ef-a39d-564603df6866'::uuid AND cp.conversion_factor=1000 THEN 'G11'
 ELSE NULL END AS family
 FROM public.commercial_presentations cp WHERE cp.is_active=true
), combinations AS (
 SELECT p.id,p.product_id,p.variant_id,p.name AS presentation_name,p.family,c.block
 FROM profile p CROSS JOIN (VALUES ('B2'),('B3')) AS c(block)
 WHERE p.family IS NOT NULL AND (p.family <> 'G11' OR c.block='B3')
)
INSERT INTO public.economic_cost_configurations (
 block,product_id,variant_id,commercial_presentation_id,code,name,is_active,is_zero_confirmed,notes
)
SELECT q.block,q.product_id,q.variant_id,q.id,
 q.block||'-MATRIZ-V11-'||q.family,
 q.block||' padrão confirmado '||q.family||' — '||q.presentation_name,
 true,false,
 CASE WHEN q.block='B2' THEN
 'Matriz V1.1: 1 rótulo por apresentação. A02 não inclui bandeja H18; H18 opcional por decisão do cliente/operador.'
 ELSE
 '[B3-PARCIAL] Envio por transportadora/Shopee/ML: componentes físicos informados (caixas/papel/cartela/PP) por UMA oferta. Falta precificar fita frágil 1,5 m e tinta preta de até R$0,03/impressão (estimativa, não litros). Não aplicar em retirada na fábrica. Múltiplas ofertas precisam conferência do operador.'
 END
FROM combinations q
WHERE NOT EXISTS (
 SELECT 1 FROM public.economic_cost_configurations c
 WHERE c.commercial_presentation_id=q.id
 AND c.block=q.block AND c.code=q.block||'-MATRIZ-V11-'||q.family
);

--> statement-breakpoint
WITH components(family,block,component_product_id,component_variant_id,qty,incidence,subcategory,sort_order) AS (
 VALUES
 ('A01','B2','0e1e0847-27c0-44b7-be72-1b4e031306bf'::uuid,'267a1567-491a-444e-a8bb-1cd9b7463544'::uuid,1::numeric,'I-A','B2.ROTULO',1),
 ('A02','B2','0e1e0847-27c0-44b7-be72-1b4e031306bf'::uuid,'267a1567-491a-444e-a8bb-1cd9b7463544'::uuid,1::numeric,'I-A','B2.ROTULO',1),
 ('T02','B2','0e1e0847-27c0-44b7-be72-1b4e031306bf'::uuid,'0f2449ba-e1ef-4ff7-887e-89a67e8796b9'::uuid,1::numeric,'I-A','B2.ROTULO',1),
 ('A01','B3','fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86'::uuid,'d3d9291b-e408-4c80-bc04-05d4284cac8d'::uuid,1::numeric,'I-P','B3.CAIXA',1),
 ('A01','B3','e1c58323-86d6-48d9-9753-0059fc72cf68'::uuid,NULL::uuid,2::numeric,'I-P','B3.PAPEL_A4',2),
 ('A02','B3','fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86'::uuid,'d3d9291b-e408-4c80-bc04-05d4284cac8d'::uuid,1::numeric,'I-P','B3.CAIXA',1),
 ('A02','B3','e1c58323-86d6-48d9-9753-0059fc72cf68'::uuid,NULL::uuid,2::numeric,'I-P','B3.PAPEL_A4',2),
 ('T02','B3','fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86'::uuid,'d3d9291b-e408-4c80-bc04-05d4284cac8d'::uuid,2::numeric,'I-P','B3.CAIXA',1),
 ('T02','B3','27ae69d8-cd9c-423c-99ee-369053994c80'::uuid,NULL::uuid,1::numeric,'I-P','B3.CARTELA_30',2),
 ('T02','B3','e1c58323-86d6-48d9-9753-0059fc72cf68'::uuid,NULL::uuid,2::numeric,'I-P','B3.PAPEL_A4',3),
 ('G11','B3','fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86'::uuid,'d3d9291b-e408-4c80-bc04-05d4284cac8d'::uuid,1::numeric,'I-P','B3.CAIXA',1),
 ('G11','B3','ab3fdf40-0c9f-4ce0-8d1b-822950ed2e37'::uuid,'28afaa49-6d4d-4daa-8b84-347e03adf829'::uuid,2::numeric,'I-P','B3.SACO_PP',2),
 ('G11','B3','e1c58323-86d6-48d9-9753-0059fc72cf68'::uuid,NULL::uuid,2::numeric,'I-P','B3.PAPEL_A4',3)
), profile AS (
 SELECT cp.id,CASE
 WHEN cp.product_id='62cf9f63-be04-4261-ad11-569028dd1125'::uuid AND cp.conversion_factor=6 THEN 'A01'
 WHEN cp.product_id='62cf9f63-be04-4261-ad11-569028dd1125'::uuid AND cp.conversion_factor=18 THEN 'A02'
 WHEN cp.product_id='183c7829-8537-439c-9a90-1a762766c089'::uuid AND cp.conversion_factor=30 THEN 'T02'
 WHEN cp.product_id='92088a70-8cc0-40ef-a39d-564603df6866'::uuid AND cp.conversion_factor=1000 THEN 'G11'
 ELSE NULL END AS family
 FROM public.commercial_presentations cp WHERE cp.is_active=true
)
INSERT INTO public.economic_cost_configuration_components (
 configuration_id,component_product_id,component_variant_id,quantity,incidence,subcategory,notes,sort_order
)
SELECT cfg.id,x.component_product_id,x.component_variant_id,x.qty,x.incidence,x.subcategory,
 'Fonte: confirmação V1.1 do proprietário. Não constitui observação de consumo do pedido.',x.sort_order
FROM profile p JOIN components x ON x.family=p.family
JOIN public.economic_cost_configurations cfg ON cfg.commercial_presentation_id=p.id
 AND cfg.block=x.block AND cfg.code=x.block||'-MATRIZ-V11-'||p.family
WHERE NOT EXISTS (
 SELECT 1 FROM public.economic_cost_configuration_components cc
 WHERE cc.configuration_id=cfg.id AND cc.component_product_id=x.component_product_id
 AND cc.component_variant_id IS NOT DISTINCT FROM x.component_variant_id
 AND cc.incidence=x.incidence AND cc.subcategory=x.subcategory
);

--> statement-breakpoint
DO $verify$
DECLARE actual_configs integer; actual_lines integer;
BEGIN
 SELECT count(*) INTO actual_configs
 FROM public.economic_cost_configurations WHERE is_active=true AND code LIKE 'B_-MATRIZ-V11-%';
 SELECT count(*) INTO actual_lines
 FROM public.economic_cost_configuration_components c
 JOIN public.economic_cost_configurations cfg ON cfg.id=c.configuration_id
 WHERE cfg.code LIKE 'B_-MATRIZ-V11-%';
 IF actual_configs <> 29 OR actual_lines <> 15*0+ (3*3)+(4*3)+(7*4)+(1*3)
 THEN RAISE EXCEPTION 'OPE B2/B3: configuração/linhas divergentes: % configs, % linhas',actual_configs,actual_lines;
 END IF;
END $verify$;
