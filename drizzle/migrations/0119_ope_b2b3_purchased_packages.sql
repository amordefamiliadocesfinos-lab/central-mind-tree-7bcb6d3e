-- OPE-CAN01: materiais comprados da matriz V1.1, expedição por pedido.
-- 13 perfis B3 / 21 componentes; B2 pendente por ausência de identidade de rótulo.
-- Glucodry 25 kg: corrige a referência comercial não utilizada (g) com evidência
-- de quatro mapeamentos Shopee de 25000 g; sem alterar fatos ou estoque.
DO $matrix$
DECLARE
 cp_specs jsonb := $cp$[
 {
  "family": "G07",
  "cp_id": "908ee0d8-c603-4e71-afb2-133994e89e7a",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "product_unit": "g",
  "variation_mode": "variacoes_fisicas",
  "variant_id": null,
  "variant_unit": null,
  "cp_name": "Porto Gel — Composição 2kg (2×1kg)",
  "commercial_unit_label": "kit",
  "mode": "composite",
  "factor": 2,
  "components": [
   {
    "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
    "quantity": 2,
    "variant_id": "ae7c8013-de6c-4806-9450-abcab2202aa9",
    "unit": "un"
   }
  ]
 },
 {
  "family": "G09",
  "cp_id": "7fe94e4f-a5f3-45b0-837f-b103b724ed5e",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "product_unit": "g",
  "variation_mode": "variacoes_fisicas",
  "variant_id": null,
  "variant_unit": null,
  "cp_name": "Porto Gel — Composição 4kg (3kg+1kg)",
  "commercial_unit_label": "kit",
  "mode": "composite",
  "factor": 2,
  "components": [
   {
    "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
    "quantity": 1,
    "variant_id": "ae7c8013-de6c-4806-9450-abcab2202aa9",
    "unit": "un"
   },
   {
    "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
    "quantity": 1,
    "variant_id": "5d4602ba-0db4-4095-8866-6e702fa192c5",
    "unit": "un"
   }
  ]
 },
 {
  "family": "G06",
  "cp_id": "c53b2af6-a106-4e71-8b2e-d51810b50ac8",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "product_unit": "g",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "ae7c8013-de6c-4806-9450-abcab2202aa9",
  "variant_unit": "un",
  "cp_name": "Porto Gel — Embalagem 1 kg",
  "commercial_unit_label": "embalagem",
  "mode": "single",
  "factor": 1,
  "components": []
 },
 {
  "family": "G10",
  "cp_id": "835c11b2-71e2-4f93-ab9a-d434dedf48a6",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "product_unit": "g",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "9173505d-7720-40b6-8040-84d68a3c2334",
  "variant_unit": "un",
  "cp_name": "Porto Gel — Embalagem 10 kg",
  "commercial_unit_label": "embalagem",
  "mode": "single",
  "factor": 1,
  "components": []
 },
 {
  "family": "G08",
  "cp_id": "cd0d4412-77ee-4629-b803-60f3b9df8aab",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "product_unit": "g",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "5d4602ba-0db4-4095-8866-6e702fa192c5",
  "variant_unit": "un",
  "cp_name": "Porto Gel — Embalagem 3 kg",
  "commercial_unit_label": "embalagem",
  "mode": "single",
  "factor": 1,
  "components": []
 },
 {
  "family": "G04",
  "cp_id": "d095c86c-a1b8-4675-ab1a-f8189e01d567",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "product_unit": "un",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "beb66a4e-ce39-4c8b-b85c-22308f8dc6d2",
  "variant_unit": "un",
  "cp_name": "Glucose de Milho — 10kg",
  "commercial_unit_label": "embalagem",
  "mode": "single",
  "factor": 1,
  "components": []
 },
 {
  "family": "G02",
  "cp_id": "8d3b07cf-21bf-4718-9193-9c12755495d6",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "product_unit": "un",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "ded86020-55b5-4899-a263-1d0dea6b9c88",
  "variant_unit": "un",
  "cp_name": "Glucose de Milho — 1kg",
  "commercial_unit_label": "embalagem",
  "mode": "single",
  "factor": 1,
  "components": []
 },
 {
  "family": "G05",
  "cp_id": "92b78b4a-0fad-4fbf-bae1-7bce6fd236c8",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "product_unit": "un",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "21c194d0-b9af-4d70-b1a0-0d101a4aafbc",
  "variant_unit": "un",
  "cp_name": "Glucose de Milho — 25kg",
  "commercial_unit_label": "embalagem",
  "mode": "single",
  "factor": 1,
  "components": []
 },
 {
  "family": "G01",
  "cp_id": "c8c13269-ef16-4e46-ae94-5bb7dfad0fe7",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "product_unit": "un",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "13ec7121-e3dd-4c4a-84e6-a186d9236647",
  "variant_unit": "un",
  "cp_name": "Glucose de Milho — 500g",
  "commercial_unit_label": "embalagem",
  "mode": "single",
  "factor": 1,
  "components": []
 },
 {
  "family": "G03",
  "cp_id": "436f829d-d7a2-4c9f-96b9-cef094acc754",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "product_unit": "un",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "f6783627-bfb6-438e-8663-b37f20697697",
  "variant_unit": "un",
  "cp_name": "Glucose de Milho — 5kg",
  "commercial_unit_label": "embalagem",
  "mode": "single",
  "factor": 1,
  "components": []
 },
 {
  "family": "G12",
  "cp_id": "8dd3b126-36bd-4bb2-a695-bdbfefdc8507",
  "product_id": "92088a70-8cc0-40ef-a39d-564603df6866",
  "product_unit": "g",
  "variation_mode": "sem_variacao",
  "variant_id": null,
  "variant_unit": null,
  "cp_name": "Saco fechado original 25 kg",
  "commercial_unit_label": "saco",
  "mode": "single",
  "factor": 25000,
  "components": []
 },
 {
  "family": "B02",
  "cp_id": "99b06603-c353-4ac6-91ae-ec8a94c65600",
  "product_id": "c4580ad6-e53a-4a36-9696-a65f2a95da00",
  "product_unit": "un",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "a36f690f-39db-4ecd-a8f7-1cc27a266a44",
  "variant_unit": "cx",
  "cp_name": "Caixa fechada 8 kg",
  "commercial_unit_label": "caixa",
  "mode": "single",
  "factor": 1,
  "components": []
 },
 {
  "family": "B02",
  "cp_id": "fe7a5361-d53e-44ba-a340-1ba3079a3b5b",
  "product_id": "c4580ad6-e53a-4a36-9696-a65f2a95da00",
  "product_unit": "un",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "e25d7363-8c77-4cce-878d-af23fef3c333",
  "variant_unit": "cx",
  "cp_name": "Caixa fechada 8 kg",
  "commercial_unit_label": "caixa",
  "mode": "single",
  "factor": 1,
  "components": []
 },
 {
  "family": "B01",
  "cp_id": "df51e803-6c4f-4937-ab89-d539e656673f",
  "product_id": "c4580ad6-e53a-4a36-9696-a65f2a95da00",
  "product_unit": "un",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "34188174-5906-4f92-a16d-4e5207f37dd5",
  "variant_unit": "un",
  "cp_name": "Pacote 22 un",
  "commercial_unit_label": "pacote",
  "mode": "single",
  "factor": 22,
  "components": []
 },
 {
  "family": "B01",
  "cp_id": "7d58e96e-9ba6-462d-a27a-625d0f4de9bf",
  "product_id": "c4580ad6-e53a-4a36-9696-a65f2a95da00",
  "product_unit": "un",
  "variation_mode": "variacoes_fisicas",
  "variant_id": "fa0814a0-9cd0-4d8a-b01d-2febdd1d7dcc",
  "variant_unit": "un",
  "cp_name": "Pacote 22 un",
  "commercial_unit_label": "pacote",
  "mode": "single",
  "factor": 22,
  "components": []
 }
]$cp$::jsonb;
 profiles jsonb := $profiles$[
 {
  "family": "B01",
  "product_id": "c4580ad6-e53a-4a36-9696-a65f2a95da00",
  "materials": [
   {
    "product_id": "fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86",
    "variant_id": "d3d9291b-e408-4c80-bc04-05d4284cac8d",
    "quantity": 1,
    "subcategory": "B3.CAIXA",
    "incidence": "I-P"
   },
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] Matriz V1.1 B01 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita frágil 1.5 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "B02",
  "product_id": "c4580ad6-e53a-4a36-9696-a65f2a95da00",
  "materials": [
   {
    "product_id": "fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86",
    "variant_id": "53fea998-5787-416a-b606-b4a7e60b404e",
    "quantity": 2,
    "subcategory": "B3.CAIXA",
    "incidence": "I-P"
   },
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] Matriz V1.1 B02 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita frágil 2 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "G01",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "materials": [
   {
    "product_id": "b865c95d-9a36-4580-bbb4-2e483019acc8",
    "variant_id": null,
    "quantity": 1,
    "subcategory": "B3.ENVELOPE",
    "incidence": "I-P"
   },
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G01 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "G02",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "materials": [
   {
    "product_id": "b865c95d-9a36-4580-bbb4-2e483019acc8",
    "variant_id": null,
    "quantity": 1,
    "subcategory": "B3.ENVELOPE",
    "incidence": "I-P"
   },
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G02 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "G03",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "materials": [
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G03 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "G04",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "materials": [
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G04 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "G05",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "materials": [
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G05 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "G06",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "materials": [
   {
    "product_id": "b865c95d-9a36-4580-bbb4-2e483019acc8",
    "variant_id": null,
    "quantity": 1,
    "subcategory": "B3.ENVELOPE",
    "incidence": "I-P"
   },
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G06 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "G07",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "materials": [
   {
    "product_id": "b865c95d-9a36-4580-bbb4-2e483019acc8",
    "variant_id": null,
    "quantity": 1,
    "subcategory": "B3.ENVELOPE",
    "incidence": "I-P"
   },
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G07 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "G08",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "materials": [
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G08 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "G09",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "materials": [
   {
    "product_id": "fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86",
    "variant_id": "e30eb4a6-6a1e-4e09-8930-c075b45c80a6",
    "quantity": 2,
    "subcategory": "B3.CAIXA",
    "incidence": "I-P"
   },
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] Matriz V1.1 G09 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita frágil 2 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "G10",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "materials": [
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G10 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 },
 {
  "family": "G12",
  "product_id": "92088a70-8cc0-40ef-a39d-564603df6866",
  "materials": [
   {
    "product_id": "fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86",
    "variant_id": "53fea998-5787-416a-b606-b4a7e60b404e",
    "quantity": 2,
    "subcategory": "B3.CAIXA",
    "incidence": "I-P"
   },
   {
    "product_id": "e1c58323-86d6-48d9-9753-0059fc72cf68",
    "variant_id": null,
    "quantity": 2,
    "subcategory": "B3.PAPEL_A4",
    "incidence": "I-P"
   }
  ],
  "notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G12 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada."
 }
]$profiles$::jsonb;
 target record; material record; cfg_id uuid; cfg_code text; old_factor numeric;
 expected_count integer; actual_count integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1798473600000 AND hash='ba945fcae2d16c1de539dc1e3e448e78bfdc0291014e9eef2aa400d0fe8eca1a') THEN
  RAISE EXCEPTION 'OPE 0119: predecessor 0118 não confirmado';
 END IF;
 IF jsonb_array_length(cp_specs)<>15 OR jsonb_array_length(profiles)<>13 THEN RAISE EXCEPTION 'OPE 0119: matriz incompleta'; END IF;
 -- Fator anterior 1 não representa 25 kg no produto mestre em gramas.
 SELECT conversion_factor INTO old_factor FROM public.commercial_presentations WHERE id='8dd3b126-36bd-4bb2-a695-bdbfefdc8507' AND product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND variant_id IS NULL AND is_active AND composition_mode='single' AND name='Saco fechado original 25 kg' AND commercial_unit_label='saco' FOR UPDATE;
 IF old_factor IS NULL OR old_factor NOT IN (1,25000) THEN RAISE EXCEPTION 'OPE 0119: referência saco original divergente'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.products WHERE id='92088a70-8cc0-40ef-a39d-564603df6866' AND unit='g' AND variation_mode='sem_variacao' AND is_active AND deleted_at IS NULL) OR
 (SELECT count(*) FROM public.marketplace_product_mappings WHERE id IN ('155b62a9-6cb3-4181-9566-f4f42e13d14b','0faf5893-09aa-45bc-a9db-dc581790eb70','05c51244-757e-429f-a652-9e88d8377c53','f95f0648-87d6-49b1-88db-28cdef6781f5') AND product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND variant_id IS NULL AND marketplace='shopee' AND physical_multiplier=25000)<>4 OR
 EXISTS(SELECT 1 FROM public.commercial_presentations WHERE product_id='92088a70-8cc0-40ef-a39d-564603df6866' AND is_active AND conversion_factor=25000 AND id<>'8dd3b126-36bd-4bb2-a695-bdbfefdc8507') THEN RAISE EXCEPTION 'OPE 0119: evidência de 25kg alterada'; END IF;
 IF old_factor=1 THEN
  IF EXISTS(SELECT 1 FROM public.order_items WHERE commercial_presentation_id='8dd3b126-36bd-4bb2-a695-bdbfefdc8507') OR EXISTS(SELECT 1 FROM public.economic_prediction_snapshots WHERE commercial_presentation_id='8dd3b126-36bd-4bb2-a695-bdbfefdc8507') OR EXISTS(SELECT 1 FROM public.economic_cost_configurations WHERE commercial_presentation_id='8dd3b126-36bd-4bb2-a695-bdbfefdc8507') THEN
   RAISE EXCEPTION 'OPE 0119: referência histórica existente; preservar e revisar';
  END IF;
  UPDATE public.commercial_presentations SET conversion_factor=25000 WHERE id='8dd3b126-36bd-4bb2-a695-bdbfefdc8507' AND conversion_factor=1;
 END IF;
 -- Comprovação por CP exata, unidade física e componentes, não só produto/fator.
 FOR target IN SELECT * FROM jsonb_to_recordset(cp_specs) AS x(family text,cp_id uuid,product_id uuid,product_unit text,variation_mode text,variant_id uuid,variant_unit text,cp_name text,commercial_unit_label text,mode text,factor numeric,components jsonb) LOOP
  IF NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=target.product_id AND p.unit=target.product_unit AND p.variation_mode=target.variation_mode AND p.is_active AND p.deleted_at IS NULL)
   OR NOT EXISTS(SELECT 1 FROM public.commercial_presentations c WHERE c.id=target.cp_id AND c.product_id=target.product_id AND c.variant_id IS NOT DISTINCT FROM target.variant_id AND c.name=target.cp_name AND c.composition_mode=target.mode AND c.conversion_factor=target.factor AND c.commercial_unit_label=target.commercial_unit_label AND c.is_active)
   OR (target.variant_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.product_variants v WHERE v.id=target.variant_id AND v.product_id=target.product_id AND v.is_active AND v.unit=target.variant_unit)) THEN
   RAISE EXCEPTION 'OPE 0119: identidade da apresentação alterada %',target.cp_id;
  END IF;
  expected_count:=jsonb_array_length(target.components);
  SELECT count(*) INTO actual_count FROM public.commercial_presentation_components WHERE presentation_id=target.cp_id;
  IF actual_count<>expected_count OR EXISTS(SELECT 1 FROM jsonb_to_recordset(target.components) e(product_id uuid,variant_id uuid,quantity numeric,unit text) WHERE NOT EXISTS(
    SELECT 1 FROM public.commercial_presentation_components c JOIN public.product_variants v ON v.id=c.variant_id AND v.product_id=c.product_id WHERE c.presentation_id=target.cp_id AND c.product_id=e.product_id AND c.variant_id=e.variant_id AND c.quantity=e.quantity AND v.unit=e.unit AND v.is_active AND c.product_id=target.product_id
  )) THEN RAISE EXCEPTION 'OPE 0119: composição alterada %',target.cp_id; END IF;
 END LOOP;
 FOR target IN SELECT * FROM jsonb_to_recordset(profiles) AS x(family text,product_id uuid,materials jsonb,notes text) LOOP
  IF NOT EXISTS(SELECT 1 FROM jsonb_to_recordset(cp_specs) e(family text,product_id uuid) WHERE e.family=target.family AND e.product_id=target.product_id) THEN RAISE EXCEPTION 'OPE 0119: perfil sem CP comprovada'; END IF;
  FOR material IN SELECT * FROM jsonb_to_recordset(target.materials) e(product_id uuid,variant_id uuid,quantity numeric,incidence text,subcategory text) LOOP
   IF material.quantity<=0 OR material.incidence<>'I-P'
    OR NOT EXISTS(SELECT 1 FROM public.products p LEFT JOIN public.product_variants v ON v.id=material.variant_id AND v.product_id=p.id
       WHERE p.id=material.product_id AND p.is_active AND p.deleted_at IS NULL AND COALESCE(v.unit,p.unit)='un'
       AND ((material.variant_id IS NULL AND p.variation_mode='sem_variacao') OR (material.variant_id IS NOT NULL AND p.variation_mode='variacoes_fisicas' AND v.is_active))
       AND p.category IN ('Embalagens','Insumos'))
    OR EXISTS(SELECT 1 FROM public.product_components c WHERE c.product_id=target.product_id AND c.component_id=material.product_id AND (c.variant_id IS NULL OR c.variant_id IS NOT DISTINCT FROM material.variant_id)) THEN
    RAISE EXCEPTION 'OPE 0119: material incompatível ou já no B1 (%/%)',target.family,material.product_id;
   END IF;
  END LOOP;
  cfg_code:='B3-MATRIZ-V11-'||target.family;
  IF EXISTS(SELECT 1 FROM public.economic_cost_configurations c WHERE c.code=cfg_code AND c.is_active AND (c.block<>'B3' OR c.product_id<>target.product_id OR c.variant_id IS NOT NULL OR c.commercial_presentation_id IS NOT NULL)) THEN RAISE EXCEPTION 'OPE 0119: código concorrente %',cfg_code; END IF;
  SELECT id INTO cfg_id FROM public.economic_cost_configurations c WHERE c.block='B3' AND c.product_id=target.product_id AND c.variant_id IS NULL AND c.commercial_presentation_id IS NULL AND c.code=cfg_code;
  IF cfg_id IS NULL THEN
   INSERT INTO public.economic_cost_configurations(block,product_id,variant_id,commercial_presentation_id,code,name,is_active,is_zero_confirmed,notes)
   VALUES('B3',target.product_id,NULL,NULL,cfg_code,'B3 padrão confirmado '||target.family||' — Padrão de expedição '||target.family,true,false,target.notes) RETURNING id INTO cfg_id;
   INSERT INTO public.economic_cost_configuration_components(configuration_id,component_product_id,component_variant_id,quantity,incidence,subcategory,notes,sort_order)
   SELECT cfg_id,(e.value->>'product_id')::uuid,(e.value->>'variant_id')::uuid,(e.value->>'quantity')::numeric,e.value->>'incidence',e.value->>'subcategory','Matriz V1.1 confirmada; previsão editável, não consumo real.',e.ordinality::integer
   FROM jsonb_array_elements(target.materials) WITH ORDINALITY e(value,ordinality);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.economic_cost_configurations WHERE id=cfg_id AND is_active AND NOT is_zero_confirmed AND notes=target.notes)
   OR (SELECT count(*) FROM public.economic_cost_configuration_components WHERE configuration_id=cfg_id)<>jsonb_array_length(target.materials)
   OR EXISTS(SELECT 1 FROM jsonb_to_recordset(target.materials) e(product_id uuid,variant_id uuid,quantity numeric,incidence text,subcategory text) WHERE NOT EXISTS(
      SELECT 1 FROM public.economic_cost_configuration_components c WHERE c.configuration_id=cfg_id AND c.component_product_id=e.product_id AND c.component_variant_id IS NOT DISTINCT FROM e.variant_id AND c.quantity=e.quantity AND c.incidence=e.incidence AND c.subcategory=e.subcategory)) THEN
   RAISE EXCEPTION 'OPE 0119: configuração divergente; preservar %',cfg_code;
  END IF;
 END LOOP;
END $matrix$;
