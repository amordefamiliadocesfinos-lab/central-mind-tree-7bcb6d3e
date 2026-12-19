# OPE-CAN01 — E05 checkpoint e E02 reauditoria de aquisições V1 | 19/12/2026

**Origem canônica:** issue #1788. **Modo:** consultas SELECT no banco oficial + leitura de código em `main`. **Não é autorização para modificar custos, inventário, BOM, produção ou Financeiro.**

## 1. E05 — checkpoint de consistência do existente

Consultas de leitura em `production_facts`, `production_fact_consumptions` e `inventory_movements` revelaram, no instante da auditoria:

| Medida | Contagem |
|---|---:|
| Fatos `confirmed` | 181 |
| Linhas de consumo ligadas a fatos `confirmed` | 602 |
| Linhas de consumo `pending` | 145 |
| Linhas em que aplicado é maior que consumido | 0 |
| Linhas com `quantity_consumed <> qty_per_unit_snapshot * fact.quantity` | 0 |
| Movimentos com `reference_type=production_fact` | 643 |

**Alcance:** prova estrutural retrospectiva, não prova positiva da nova função `register_production_fact_flexible` 0107. O proprietário demonstrou a UI de composição excepcional (sem registrar fabricação); PR #1849 (busca, unidade e reset na mudança de quantidade) está integrada com CI verde. O aceite do evento flexível real continua pendente até ocorrer fabricação legítima; **não criar evento fictício**. As 145 linhas pendentes são fatos a regularizar pelo fluxo existente, não valores a zerar.

## 2. E02 — revisão do universo de diferenças

**Consulta de cobertura:** linhas de compra `purchase_order_items` das identidades ativas e adquiridas, com pedido `status='recebido'`, `billing_status='invoiced'`, `billed_at` não nulo, `unit_price>0`, `conversion_factor>0`, comparação de unidade física contra `COALESCE(product_variants.unit, products.unit)`, seleção da linha mais recente por `billed_at` e ID. Comparado custo cadastral `COALESCE(product_variants.cost_override,products.cost)` com `unit_price/conversion_factor`, tolerância exploratória R$ 0,0001/un. **Esta é triagem, não uma recomputação definitiva do resolvedor de aquisição**: o resolvedor também verifica conflitos de timestamp, corte temporal e qualidade de identidade; o relatório não supõe que toda fonte recebida esteja fisicamente homologada.

Resultado pontual: **44 identidades compatíveis com compras**; **15 diferenças de preço**, **2 custos cadastrais ausentes** (caixas fechadas), **27 compatibilidades dentro da tolerância**.

### 2.1 Diferenças que exigem classificação, não sobrescrita

| Produto/variante | Unidade | Referência no cadastro | Compra mais recente selecionada | Fonte |
|---|---|---:|---:|---|
| Biscoito Alfajor Tradicional | un | 0,170000 | 0,164273 | PC-00035 |
| Biscoito Alfajor Chocolate | un | 0,210000 | 0,187170 | PC-00029 |
| Caixa papelão 24x16x8 | un | 1,020000 | 0,890000 | PC-00046 |
| Chocolate Base Meio Amargo | g | 0,017500 | 0,018695 | PC-00075 |
| Chocolate Base Branco | g | 0,016500 | 0,017495 | PC-00075 |
| Doce cremoso Ivoti | g | 0,007643 | 0,008663 | PC-00065 |
| Doce de leite Áurea | g | 0,008469 | 0,008357 | PC-00072 |
| Emulsificante Porto Gel 1 kg embalagem fechada | un | 15,360000 | 15,540000 | PC-00059 |
| Glucose de milho 25 kg | un | 140,000000 | 140,500000 | PC-00014 |
| Leite condensado Italac litro | g | 0,011439 | 0,012752 | PC-00024 |
| Mistura láctea Italac 395 g | g | 0,008481 | 0,010734 | PC-00024 |
| Pó para sorvete Du Porto Morango | g | 0,015350 | 0,015725 | PC-00059 |
| Pó para sorvete Du Porto Maracujá | g | 0,013133 | 0,013334 | PC-00059 |
| Pó para sorvete Du Porto Coco | g | 0,013075 | 0,013421 | PC-00059 |
| Pó para sorvete Du Porto Limão | g | 0,013460 | 0,014256 | PC-00059 |

### 2.2 Ausência de custo cadastral

- `BISCOITO PARA ALFAJOR — Tradicional (caixa lacrada)`, unidade **cx**: PC-00074, R$ 144,56/cx; custo da variante ausente.
- `BISCOITO PARA ALFAJOR — Chocolate (caixa lacrada)`, unidade **cx**: PC-00074, R$ 164,71/cx; custo da variante ausente.

Não converter `cx` em `un` por fator presumido; apresentação da PC-00074 explicita abertura com contagem física. Ausência no cadastro não significa custo zero.

### 2.3 Duas ressalvas críticas de fonte

1. **PC-00029/35 — caixa ≈ 880 unidades:** `presentation_snapshot.is_approximate=true` e nota explícita para contar fisicamente. Uma referência calculada com divisor 880 é apenas estimativa enquanto não se comprovar conversão/contagem efetiva. Portanto, as duas diferenças em biscoitos avulsos **não autorizam ajuste de preço nem custo realizado**.
2. **PC-00072 Áurea:** mapa de 16/12 classificava reposição, não aquisição efetiva. Consulta atual mostra `status='recebido'`, `billing_status='invoiced'`, `billed_at=2026-12-18 23:11:54+00` e preço R$ 81,90/9.800 g. A apresentação ainda contém observação `Saldo físico não inicializado`. Exige reconciliação documental e recebimento físico antes de promover esta mudança de estado como evidência definitivamente aceita. **Não reverter nem alterar automaticamente o pedido.**

### 2.4 Confronto com o diagnóstico anterior

O mapa E01/E02 de 16/12 registrava **21 pendências (19 divergências e 2 ausências)** sobre 44 identidades. A triagem atual retorna **17 (15 divergências e 2 ausências)**. A diferença de quatro ocorrências **não significa quatro problemas solucionados**: compras e datas/valores mudaram, variantes e critérios de seleção precisam ser confrontados antes de fechar individualmente os itens. Preserve os dois marcos com data; não reescrever o diagnóstico antigo.

## 3. Decisão e dependências

- **E05:** manter homologação prática da fabricação excepcional vinculada a uma operação real, sem interromper E02 por falta de teste artificial. Rastrear pendências de materiais pelo fluxo de ajustes existente.
- **E02:** etapa em andamento. Classificar cada divergência por categoria (data/valor do custo cadastral, conversão estimada vs comprovada, unidade, compra substituta, conflito de fonte ou evidência ausente), confirmar especialmente PC-00072 e caixas. **Sem atualizações de custo em massa.**
- **E03:** somente depois da reconciliação de regras e evidências da E02, reutilizar `acquisitionReference` (em `src/lib/financial/industrialEvidence.ts`) nos consumidores que ainda escolhem referência concorrente B2/B3. Não introduzir outro resolvedor e não reescrever contratos Financeiros.
- **E04/E06/E07/E08:** manter dependências originais da issue #1788; melhoria gerencial G1–G5 permanece deferida até caso de uso impeditivo comprovado.

**Evidência da consulta:** dados observados diretamente no banco oficial em 19/12/2026; comparações arredondadas para 6 casas. Reporte read-only, sem publicação de nova UI, DDL, movimentações ou alterações de valores.
