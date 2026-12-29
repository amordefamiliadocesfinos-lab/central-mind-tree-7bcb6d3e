-- E08-R7: padrões físicos confirmados em 29/12/2026, exclusivamente estimativa gerencial B4.
-- Reutiliza dimensões de materiais e variantes já cadastradas. Baldes originais
-- ficam sem cubagem até o cadastro informar dimensões; não cria caixa ou consumo B3.
-- Sem escrita de pedidos, estoque, despesas ou custos realizados.
INSERT INTO public.economic_rule_versions(id,engine_key,engine_version,rule_key,rule_version,marketplace,effective_from,status,parameters,source_summary)
SELECT 'bdd7a500-2760-4f62-917f-a59d7f85f712','ope-dispatch-packaging-reference','1.0','physical-patterns','v1-20261229','all','2026-12-01','active',
 $rules${
  "rules": [
    {
      "parts": [
        {
          "productId": "c70dd4b4-bc59-4d88-81ef-1a8c47315560",
          "variantIds": [
            "1a3d59a6-4712-4afd-811a-5a72aad76fa9",
            "f6588f52-6e28-4ce9-b492-a95c847d5c0c"
          ],
          "unit": "g",
          "quantity": 400
        }
      ],
      "packageProfileCode": "B3-MATRIZ-V11-G11"
    },
    {
      "parts": [
        {
          "productId": "c70dd4b4-bc59-4d88-81ef-1a8c47315560",
          "variantIds": [
            "1a3d59a6-4712-4afd-811a-5a72aad76fa9",
            "f6588f52-6e28-4ce9-b492-a95c847d5c0c"
          ],
          "unit": "g",
          "quantity": 1000
        }
      ],
      "packageProfileCode": "B3-MATRIZ-V11-G11"
    },
    {
      "parts": [
        {
          "productId": "c177f332-a1c7-4276-9cef-7b81af920174",
          "variantIds": [
            null
          ],
          "unit": "g",
          "quantity": 1000
        }
      ],
      "packageProfileCode": "B3-MATRIZ-V11-G11"
    },
    {
      "parts": [
        {
          "productId": "78fd74e2-1dc8-4c10-94a3-e661de6f8ba8",
          "variantIds": [
            null
          ],
          "unit": "g",
          "quantity": 3000
        }
      ],
      "packages": [
        {
          "productId": "fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86",
          "variantId": "e30eb4a6-6a1e-4e09-8930-c075b45c80a6",
          "quantity": 1
        }
      ]
    },
    {
      "parts": [
        {
          "productId": "62cf9f63-be04-4261-ad11-569028dd1125",
          "variantIds": [
            "d89e1dba-ca80-4136-b9f3-225fb80b6dfb",
            "e4d756c8-f324-4ac0-b9ff-6adae24f5310"
          ],
          "unit": "un",
          "quantity": 8
        },
        {
          "productId": "e090a32c-a214-40aa-a409-e57c8ea9273c",
          "variantIds": [
            null
          ],
          "unit": "un",
          "quantity": 1
        }
      ],
      "packageProfileCode": "B3-MATRIZ-V11-A02"
    },
    {
      "parts": [
        {
          "productId": "4cf3d108-455e-4369-9175-c4539d513e55",
          "variantIds": [
            "a76edf1d-be1f-4ae5-96a5-38523512b7db"
          ],
          "unit": "un",
          "quantity": 4
        }
      ],
      "packages": [
        {
          "productId": "fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86",
          "variantId": "e30eb4a6-6a1e-4e09-8930-c075b45c80a6",
          "quantity": 1
        }
      ]
    },
    {
      "parts": [
        {
          "productId": "6e757550-a9b6-4644-8164-8c802760e373",
          "variantIds": [
            "5d4602ba-0db4-4095-8866-6e702fa192c5"
          ],
          "unit": "un",
          "quantity": 1
        }
      ],
      "packages": [
        {
          "productId": "6e757550-a9b6-4644-8164-8c802760e373",
          "variantId": "5d4602ba-0db4-4095-8866-6e702fa192c5",
          "quantity": 1
        }
      ]
    },
    {
      "parts": [
        {
          "productId": "6e757550-a9b6-4644-8164-8c802760e373",
          "variantIds": [
            "9173505d-7720-40b6-8040-84d68a3c2334"
          ],
          "unit": "un",
          "quantity": 1
        }
      ],
      "packages": [
        {
          "productId": "6e757550-a9b6-4644-8164-8c802760e373",
          "variantId": "9173505d-7720-40b6-8040-84d68a3c2334",
          "quantity": 1
        }
      ]
    }
  ]
}$rules$::jsonb,
 'Confirmação do proprietário 29/12: Chocolate Base 400g/1kg e Amendoim 1kg = padrão Glucodry; Maltodextrina 3kg = 3 sacos de 1kg e caixa 25x25x16; coração + 8 Alfajores = padrão 18; 4 ovos 120g = caixa 25x25x16; Porto Gel 3kg/10kg = balde original etiquetado. Estimativa B4, não observação de embalagem, material B3 ou baixa.'
WHERE NOT EXISTS(SELECT 1 FROM public.economic_rule_versions WHERE engine_key='ope-dispatch-packaging-reference' AND rule_key='physical-patterns');
