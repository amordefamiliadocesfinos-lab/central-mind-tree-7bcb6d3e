# OPE-CAN01 E05.1 — Referência de custo padrão B1 a partir de caixa lacrada (piloto Alfajor)

Data: 19/12/2026 · Ambiente: Lovable 1720a410-34cd-4410-995c-8c92c7edf16b · branch `main` · base `520249b0` · banco xkskyutmtlhivvpfxkjg (somente leitura nesta entrega).

## Regra do proprietário
1 caixa original Mosmann 8 kg = 880 biscoitos (conversão operacional PADRÃO) · 2 biscoitos por alfajor · 440 alfajores teóricos por caixa.

## O que foi feito
Reutilização do cadastro existente, sem nova apresentação, tabela, motor, preço ou migration:

| Papel | Identidade |
| --- | --- |
| Componente (biscoito) | `c4580ad6-e53a-4a36-9696-a65f2a95da00` |
| Variante em unidades usada no BOM (Tradicional, `un`) | `fa0814a0-9cd0-4d8a-b01d-2febdd1d7dcc` |
| Apresentação reutilizada (Caixa 8 kg ≈ 880 un) | `d9a8d55b-8891-46a3-914f-2a1f5ef1097f` |
| Variante caixa lacrada (`cx`) | `e25d7363-8c77-4cce-878d-af23fef3c333` |
| Apresentação da caixa lacrada (1 cx) | `3f42b83b-7c0f-402d-8e5c-736459e19636` |

Vínculo comprovado pelo cadastro: a variante lacrada declara `attributes.source_unit_variant_id = fa0814a0…` e `physical_form = sealed_supplier_box`, no mesmo produto. Nada é fixado em código; a regra lê esse vínculo.

Função pura `packConversionReference` (`src/lib/economic-engine/b1PackConversion.ts`), usada somente em `resolveB1Evidence`:
1. exige vínculo declarado, mesmo produto, variantes ativas, unidades distintas;
2. exige exatamente uma apresentação ativa da variante em unidades (fator > 1) e uma apresentação ativa de 1 caixa lacrada na mesma unidade de compra;
3. aplica o `acquisitionReference` rigoroso (recebido + faturado + data de corte) na identidade da caixa e divide pelo fator da apresentação.

Precedência no B1: aquisição faturada mais recente; em empate de data, a compra direta em unidades. Sem compra elegível, o fallback anterior (referência cadastral) é preservado. Sem vínculo comprovável, nada é inferido e a tela mostra "Conversão de caixa pendente".

## Resultado com os dados reais (leitura em 19/12/2026)
Branco e Meio Amargo: fonte PC-00074 (item `bec6d8e7…`, recebido, faturado em 19/12/2026 00:48 UTC), R$ 144,56 ÷ 880 = R$ 0,1642727272… por biscoito; 2 biscoitos = R$ 0,3285454545… por alfajor. Antes, a referência vinha da PC-00035 (30/10/2026, mesmo valor unitário).

## Limites e não-escopo
- Somente consultivo no B1 (tela de custos e margens e B1 do motor Shopee, que compartilham `resolveB1Evidence`). Não converte saldo de estoque, não registra consumo real, não altera PC-00074, variantes, apresentações ou histórico.
- `acquisitionReference` não foi alterado; B2/B3, preparação, cobertura de estoque e Financeiro seguem na regra rigorosa, sem conversão.
- 880 é aproximação padrão (`is_approximate`), não contagem física; perdas continuam em B1.5.
- A variante Chocolate tem cadastro equivalente e passaria pela mesma regra, mas o BOM do Alfajor usa apenas a Tradicional.
- Se a leitura do cadastro falhar, a tela calcula sem conversão (regra anterior), sem aviso específico.
- Verificado por testes puros e por execução da regra sobre os dados reais em leitura; a tela não foi aberta em navegador autenticado nesta entrega.

## Arquivos
- `src/lib/economic-engine/b1PackConversion.ts` (novo) e `b1PackConversion.test.ts` (novo)
- `src/lib/economic-engine/b1Evidence.ts`, `src/lib/economic-engine/b1.ts` (nota auditável)
- `src/hooks/useEconomicB1.ts`, `src/components/operations/ProductCostMarginIntelligenceDialog.tsx` (leitura do cadastro e indicação)
- `.github/workflows/ope-economic-reference.yml` (novo teste na rotina existente)
