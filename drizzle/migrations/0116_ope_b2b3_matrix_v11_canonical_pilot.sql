-- OPE B2/B3 V1.1 | piloto de composições comerciais já confirmadas pelo proprietário.
-- Sem schema, motor, permissionamento ou movimentação de estoque novos.
-- Autoridade: B2 por apresentação; B3 por pedido (sem FK de apresentação, conforme trigger canônico).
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
WITH presentation AS (
 SELECT cp.*, CASE
  WHEN cp.product_id='62cf9f63-be04-4261-ad11-569028dd1125'::uuid AND cp.conversion_factor=6 THEN 'A01'
  WHEN cp.product_id='62cf9f63-be04-4261-ad11-569028dd1125'::uuid AND cp.conversion_factor=18 THEN 'A02'
  WHEN cp.product_id='183c7829-8537-439c-9a90-1a762766c089'::uuid AND cp.conversion_factor=30 THEN 'T02'
  WHEN cp.product_id='92088a70-8cc0-40ef-a39d-564603df6866'::uuid AND cp.conversion_factor=1000 THEN 'G11'
  ELSE NULL END family
 FROM public.commercial_presentations cp WHERE cp.is_active
),
profiles AS (
 -- B2 is a child of the exact commercial presentation, preserving each variant.
 SELECT 'B2'::text block,p.product_id,p.variant_id,p.id presentation_id,p.family,
        p.name presentation_name
 FROM presentation p WHERE p.family IS NOT NULL AND p.family <> 'G11'
 UNION ALL
 -- B3 is ONE order-level fulfillment profile per family/size, shared by
 -- variants and compositions. No presentation or variant FK in B3.
 SELECT 'B3'::text block,p.product_id,NULL::uuid variant_id,NULL::uuid presentation_id,
        p.family,'Padrão de expedição '||p.family presentation_name
 FROM (SELECT DISTINCT product_id,family FROM presentation WHERE family IS NOT NULL) p
)
INSERT INTO public.economic_cost_configurations (
 block,product_id,variant_id,commercial_presentation_id,code,name,is_active,is_zero_confirmed,notes
)
SELECT q.block,q.product_id,q.variant_id,q.presentation_id,
 q.block||'-MATRIZ-V11-'||q.family,
 q.block||' padrão confirmado '||q.family||' — '||q.presentation_name,
 true,false,
 CASE WHEN q.block='B2' THEN
 'Matriz V1.1: 1 rótulo por apresentação. A02 não inclui bandeja H18; H18 opcional por decisão do cliente/operador.'
 ELSE
 '[B3-PARCIAL] Perfil de fulfillment do pedido para UMA oferta, sugerido somente após apresentação comercial verificada e modo de expedição aplicável. Materiais físicos: caixas/papel/cartela/PP. Fita frágil em metros sem conversão para rolo; tinta preta até R$0,03/impressão é estimativa, não litros. Retirada, múltiplas ofertas e alterações reais dependem do operador.'
 END
FROM profiles q
WHERE NOT EXISTS (
 SELECT 1 FROM public.economic_cost_configurations c
 WHERE c.block=q.block AND c.product_id=q.product_id AND c.code=q.block||'-MATRIZ-V11-'||q.family
 AND c.variant_id IS NOT DISTINCT FROM q.variant_id
 AND c.commercial_presentation_id IS NOT DISTINCT FROM q.presentation_id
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
SELECT DISTINCT cfg.id,x.component_product_id,x.component_variant_id,x.qty,x.incidence,x.subcategory,
 'Fonte: confirmação V1.1 do proprietário. Não constitui observação de consumo do pedido.',x.sort_order
FROM (
 -- Exactly one B2 per commercial presentation; one B3 per product + family.
 SELECT cp.id presentation_id,cp.product_id,cp.variant_id,
        CASE
        WHEN cp.product_id='62cf9f63-be04-4261-ad11-569028dd1125'::uuid AND cp.conversion_factor=6 THEN 'A01'
        WHEN cp.product_id='62cf9f63-be04-4261-ad11-569028dd1125'::uuid AND cp.conversion_factor=18 THEN 'A02'
        WHEN cp.product_id='183c7829-8537-439c-9a90-1a762766c089'::uuid AND cp.conversion_factor=30 THEN 'T02'
        WHEN cp.product_id='92088a70-8cc0-40ef-a39d-564603df6866'::uuid AND cp.conversion_factor=1000 THEN 'G11'
        ELSE NULL END family
 FROM public.commercial_presentations cp WHERE cp.is_active
) p
JOIN components x ON x.family=p.family
JOIN public.economic_cost_configurations cfg ON cfg.product_id=p.product_id
 AND cfg.block=x.block AND cfg.code=x.block||'-MATRIZ-V11-'||p.family
 AND (
   (x.block='B2' AND cfg.commercial_presentation_id=p.presentation_id
        AND cfg.variant_id IS NOT DISTINCT FROM p.variant_id)
   OR
   (x.block='B3' AND cfg.commercial_presentation_id IS NULL AND cfg.variant_id IS NULL)
 )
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
 IF actual_configs <> 18 OR actual_lines <> 24
 THEN RAISE EXCEPTION 'OPE B2/B3: configuração/linhas divergentes: % configs, % linhas',actual_configs,actual_lines;
 END IF;
IF EXISTS (SELECT 1 FROM public.economic_cost_configurations WHERE code LIKE 'B3-MATRIZ-V11-%'
 AND (commercial_presentation_id IS NOT NULL OR variant_id IS NOT NULL)) THEN
 RAISE EXCEPTION 'OPE B3: configuração por pedido não pode pertencer à apresentação/variante';
 END IF;
END $verify$;
