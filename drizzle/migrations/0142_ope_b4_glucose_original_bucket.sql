-- OPE-CAN01 V1.6: confirmação do proprietário em 31/12/2026.
-- Glucose de milho líquida 10 kg é enviada no balde original. Cubagem
-- gerencial B4 apenas (analogia já adotada para Porto Gel 10 kg).
-- Nenhuma dimensão física do catálogo, componente B3, fato, estoque ou
-- lançamento financeiro é criado ou modificado. Medição futura tem prioridade.
DO $b4$
DECLARE
  current_rule public.economic_rule_versions%ROWTYPE;
  new_pattern jsonb := $pattern${
  "parts": [
    {
      "productId": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
      "variantIds": [
        "beb66a4e-ce39-4c8b-b85c-22308f8dc6d2"
      ],
      "unit": "un",
      "quantity": 1
    }
  ],
  "packages": [
    {
      "productId": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
      "variantId": "beb66a4e-ce39-4c8b-b85c-22308f8dc6d2",
      "quantity": 1
    }
  ],
  "estimatedDimensions": {
    "widthCm": 25.85,
    "lengthCm": 25.85,
    "heightCm": 25.15,
    "sourceUrl": "https://pcembalagensindustriais.com.br/balde-plastico-10-litros/"
  }
}$pattern$::jsonb;
  matches integer;
BEGIN
  SELECT * INTO STRICT current_rule
  FROM public.economic_rule_versions
  WHERE id = 'bdd7a500-2760-4f62-917f-a59d7f85f712'
    AND engine_key = 'ope-dispatch-packaging-reference'
    AND rule_key = 'physical-patterns'
    AND marketplace = 'all'
    AND effective_from = '2026-12-01'
    AND effective_to IS NULL
    AND status = 'active'
  FOR UPDATE;

  IF jsonb_typeof(current_rule.parameters->'rules') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Referência B4 inválida; preservar configuração atual';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.product_variants
    WHERE id = 'beb66a4e-ce39-4c8b-b85c-22308f8dc6d2'
      AND product_id = '788f7d5a-276c-49c8-8171-cccf7621e2fe'
      AND variant_name = '10 kg' AND unit = 'un' AND is_active
  ) THEN
    RAISE EXCEPTION 'Identidade física Glucose 10 kg mudou; revisar antes de aplicar';
  END IF;

  SELECT count(*) INTO matches
  FROM jsonb_array_elements(current_rule.parameters->'rules') AS r(pattern)
  WHERE EXISTS (
    SELECT 1 FROM jsonb_array_elements(r.pattern->'parts') AS p(part)
    WHERE p.part->>'productId' = '788f7d5a-276c-49c8-8171-cccf7621e2fe'
      AND p.part->'variantIds' @> '["beb66a4e-ce39-4c8b-b85c-22308f8dc6d2"]'::jsonb
  );

  IF matches = 1 AND (current_rule.parameters->'rules') @> jsonb_build_array(new_pattern) THEN
    RETURN;
  ELSIF matches <> 0 THEN
    RAISE EXCEPTION 'Já existe padrão de Glucose 10 kg diferente; preservar referência e revisar';
  END IF;

  UPDATE public.economic_rule_versions
  SET parameters = jsonb_set(parameters, '{rules}', (parameters->'rules') || jsonb_build_array(new_pattern)),
      rule_version = 'v1.1-20261231',
      source_summary = concat_ws(' ', source_summary, 'Confirmação proprietário 31/12/2026: Glucose de milho líquida 10 kg em balde original; estimativa B4 25,85 × 25,85 × 25,15 cm (16,805796 L) por analogia com referência de balde plástico 10 L já adotada, não dimensão verificada do fabricante. Nenhum consumo B3 ou baixa.'),
      updated_at = now()
  WHERE id = current_rule.id;
END $b4$;
