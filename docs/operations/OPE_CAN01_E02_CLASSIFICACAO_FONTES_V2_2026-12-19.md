# OPE-CAN01 — E02 | Classificação de fontes de custos e aquisições V2

**Data:** 19/12/2026. **Origem:** #1788. **Método:** consultas `SELECT` ao banco oficial, sobre preço cadastral, compra, apresentação, recebimento e movimento. **Sem alterar preços, pedidos, estoque, BOM, Financeiro ou qualquer dado.**

## Premissa

Diferença entre custo cadastrado e última compra elegível **não é erro financeiro automaticamente**: preço histórico, custo de planejamento, preço de aquisição em data distinta, caixa com conversão estimada ou ausência de atualização são conceitos distintos. O preço da compra é uma referência para data/identidade/unidade, não valuation automático do estoque ou custo efetivo de lote. E03 reutilizará o resolvedor existente `acquisitionReference` com regras explícitas.

## Reclassificação da triagem E02 — 44 identidades

Triagem atual identificou 27 compatíveis (tolerância exploratória R$ 0,0001/un), 15 diferentes e 2 referências cadastrais ausentes. Os 15 casos diferentes foram classificados por **tipo comprovado de evidência**, não por culpa ou motivo comercial presumido:

| Caso | Produto e variante | Cadastro → referência de compra / unidade | Fonte | Classe E02 e ação adequada |
|---|---|---|---|---|
| 01 | Biscoito Alfajor — Chocolate avulso | R$ 0,210000 → 0,187170/un | PC-00029 | **Conversão aproximada**: caixa 8 kg ≈ 880 un. Não atribuir custo avulso como comprovado sem contagem real. |
| 02 | Biscoito Alfajor — Tradicional avulso | R$ 0,170000 → 0,164273/un | PC-00035 | **Conversão aproximada**: caixa 8 kg ≈ 880 un. Não reajustar custo físico com divisor presumido. |
| 03 | Caixa papelão 24×16×8 | R$ 1,020000 → 0,890000/un | PC-00046 | **Diferença histórica de referência** com unidade compatível. Motivo do preço ainda não documentado; manter referências distintas. |
| 04 | Chocolate Base — Branco | R$ 0,016500 → 0,017495/g | PC-00075 | **Preço de compra posterior**: PC-00065 registrava ~0,016495/g, próximo ao cadastrado; PC-00075 registra preço maior. Consulta de aquisição deve respeitar data, não substituir custo registrado em massa. |
| 05 | Chocolate Base — Meio Amargo | R$ 0,017500 → 0,018695/g | PC-00075 | **Preço de compra posterior**: PC-00065 registrava ~0,017495/g, próximo ao cadastrado; PC-00075 registra preço maior. |
| 06 | Doce cremoso Ivoti 9,8 kg | R$ 0,007643 → 0,008663/g | PC-00065 | **Referência cadastral e última compra diferentes**; balde 9.800 g explicitamente cadastrado, recebimento confirmado. Não inferir motivo sem fonte. |
| 07 | Doce de leite Áurea 9,8 kg | R$ 0,008469 → 0,008357/g | PC-00072 | **Compra confirmada posterior e observação cadastral desatualizada**. Ver prova específica abaixo; manter preços por data. |
| 08 | Emulsificante Porto Gel — 1 kg lacrado | R$ 15,360000 → 15,540000/un | PC-00059 | **Diferença entre referência cadastral e compra recebida**. Variante lacrada em un preservada. Motivo não comprovado. |
| 09 | Glucose de milho — 25 kg lacrado | R$ 140,000000 → 140,500000/un | PC-00014 | **Diferença entre referência cadastral e compra recebida**. Não confundir embalagem un com peso g. |
| 10 | Leite condensado Italac litro | R$ 0,011439 → 0,012752/g | PC-00024 | **Diferença de preço com conversão física declarada**: caixa 10 kg (podendo conter 4×2,5 kg ou 2×5 kg). Não deduzir composição da embalagem sem prova física. |
| 11 | Mistura láctea Italac 395 g | R$ 0,008481 → 0,010734/g | PC-00024 | **Diferença de preço com conversão física declarada**: 27 unidades de 395 g = 10.665 g; verificar lastro do volume antes de atribuir custo realizado. |
| 12 | Pó Du Porto — Morango | R$ 0,015350 → 0,015725/g | PC-00059 | **Referência cadastral diferente de compra posterior** com unidade g compatível; razão não documentada. |
| 13 | Pó Du Porto — Maracujá | R$ 0,013133 → 0,013334/g | PC-00059 | **Referência cadastral diferente de compra posterior**, sem motivo comprovado. |
| 14 | Pó Du Porto — Coco | R$ 0,013075 → 0,013421/g | PC-00059 | **Referência cadastral diferente de compra posterior**, sem motivo comprovado. |
| 15 | Pó Du Porto — Limão | R$ 0,013460 → 0,014256/g | PC-00059 | **Referência cadastral diferente de compra posterior**, sem motivo comprovado. |

**Ausências cadastrais, separadas das divergências:** Biscoito Alfajor Tradicional **cx** R$ 144,56/cx e Chocolate **cx** R$ 164,71/cx, PC-00074; registro de compra e recebimento confirmado, sem custo cadastral da variante. **Não considerar zero e não converter automaticamente caixas em unidades avulsas**; snapshot exige contagem ao abrir.

### Contraprova específica — PC-00072 (Áurea)

- `purchase_orders`: PC-00072 `status=recebido`, `billing_status=invoiced`, `billed_at=2026-12-18 23:11:54+00`.
- `purchase_receipts` / `purchase_receipt_items`: recebimento **confirmed**, 15 baldes × 9.800 g, ID `6e30ee88-a51e-4c81-926f-181f4169c2f2`.
- `inventory_movements`: movimento `in`, `reference_type=purchase_receipt`, mesmo receipt ID, **147.000 g**; saldo anterior **19.600 g** e posterior **166.600 g**.
- `presentation_snapshot.notes` ainda registra "Saldo físico não inicializado". Este texto reflete o momento de cadastro e está **desatualizado frente à movimentação efetiva**. Não é motivo para invalidar a compra confirmada ou criar segundo recebimento. Não editar o snapshot histórico automaticamente.

### Limites de conclusão E02

- A triagem atual **não reconcilia automaticamente** o diagnóstico anterior de 21 casos (19 diferenças + 2 ausências); preservar fotografia histórica, cotejar identidades/linhas anteriores e mudanças de fontes.
- As referências validadas correspondem a **identidade física, unidade e data**; não comprovam custo de lote industrial consumido nem rateio de frete.
- Não há motivo comprovado para atualizar em massa 15 custos de cadastro, nem preencher automaticamente dois custos ausentes.
- E02 pode prosseguir para a **matriz de origem/destino e política de referência** com as classes acima; E03 deve remover a regra concorrente de busca por última compra nos B2/B3 **sem editar banco ou mover a autoridade do Financeiro**.
- E05 continua aguardando homologação de um fato flexível real; não interromper E02 para produzir evento artificial.

**Estado:** classificação documental parcial concluída para 17 ocorrências do recorte atual; etiologia dos preços não comprovada para vários casos e confronto linha a linha com as 21 ocorrências históricas ainda aberto. Não marcar E02 integralmente finalizada.
