# OPE-CAN01 — E02 | Confronto 21 históricos × 17 atuais, passagem qualificada à E03
**Data de corte:** 19/12/2026. **Fontes:** comentário oficial #1788/7787585605 (16/12), #1788/7847338359 (18/12), `OPE_CAN01_E05_E02_REAUDITORIA_2026-12-19.md`, `OPE_CAN01_E02_CLASSIFICACAO_FONTES_V2_2026-12-19.md`, consultas SELECT ao Core oficial em 19/12. **Sem escrita de dados.**

## 1. Reconciliação por grupo de identidades, fonte e critério

| Grupo de casos | Diagnóstico 16/12 | Recorte 19/12 | Justificativa verificável |
|---|---:|---:|---|
| Biscoitos avulsos Tradicional e Chocolate | 2 diferenças | 2 diferenças | PC-00035/29 ainda usam apresentação com fator ~880 un por caixa declaradamente aproximado; permanece pendência de contagem física para referência avulsa. |
| Chocolate Base Branco/Meio Amargo; Ivoti; Caixa papelão 24x16x8; Porto Gel 1kg; Glucose 25kg; Leite condensado Italac; Mistura Italac | 8 diferenças | 8 diferenças | Identidades e unidades presentes; novas compras PC-00075 para chocolates alteraram referência temporal, mas não eliminaram divergências. |
| Pó para sorvete Du Porto — Morango, Maracujá, Coco, Limão | 4 diferenças | 4 diferenças | Diferenças atuais superiores à tolerância exploratória de R$0,0001 por g. |
| Pó para sorvete Du Porto — Café | 1 diferença | 0 acima da tolerância | PC-00059: cadastrado R$0,017020/g; compra R$0,016992/g; diferença R$0,000028/g **excluída pelo limite atual**. Continua diferença real pequena. |
| Embalagem para trufa Açai/Limão | 2 arredondamentos | 0 acima da tolerância | PC-00069: R$0,077805 vs R$0,077810/un; diferença R$0,000005/un em ambas; não são duas correções comprovadas. |
| Folha de ofício A4 | 1 diferença mínima | 0 acima da tolerância | PC-00046: R$0,060000 vs R$0,059980/un; diferença R$0,000020/un. |
| Caixa papelão 25x25x16 | 1 divergência documental | 0 elegível | PC-00002 (e PC-00001) seguem `status=recebido` mas `billing_status=pending`, sem `billed_at`; NÃO podem ser promovidos a aquisição recebida **e faturada**. Cadastro R$2,62 vs R$2,50/un continua referência discrepante sem aquisição elegível. |
| Doce de leite Áurea 9,8kg | 0 neste grupo histórico | 1 diferença atual | PC-00072 passou a recibo confirmado e faturamento comprovado; 15 baldes × 9.800g, entrada 147.000g. Cadastro R$0,0084693878/g vs R$0,0083571429/g. |
| Caixas lacradas biscoito, Tradicional/Chocolate | 2 custos ausentes | 2 custos ausentes | Identidades **cx** persistem; fontes históricas PC-00060/68, compra atual PC-00074 R$144,56/cx e R$164,71/cx. Sem conversão automática para un. |

**Equação de reconciliação:** 21 históricos − 2 arredondamentos embalagem − 1 diferença A4 abaixo de tolerância − 1 café abaixo de tolerância − 1 caixa sem faturamento + 1 Áurea com compra elegível = **17 atuais**.

**Importante:** a equação é reconciliação dos *grupos e identidades documentados* e dos critérios, não um comparativo de dois snapshots linha a linha com IDs históricos brutos preservados. Não afirmar que seis fatos históricos foram fisicamente corrigidos ou que a auditoria completa dos preços esteja fechada. A mudança de tolerância seleciona uma amostra; não modifica cadastro ou valor econômico.

## 2. Fontes e confiabilidade

- Biscoito avulso: PC-00029/35 `presentation_snapshot.is_approximate=true` (~880 un/caixa). A referência em un existe no banco, mas **não é custo realizado demonstrado**. Caixa lacrada PC-00074 tem unidade `cx` e demanda contagem ao abrir.
- PC-00072: `purchase_receipts.status=confirmed`, 15 baldes, `inventory_movements.reference_type=purchase_receipt` movimento de entrada 147.000g; saldo de 19.600g para 166.600g. Observação legada "saldo físico não inicializado" não prevalece sobre o fato novo.
- Chocolate PC-00065 → PC-00075: referências alteradas **por compra posterior**, evidenciando que custo cadastral pode representar valor histórico e não erro de cadastro.
- PC-00002: recebimento sem faturamento, portanto não elegível no contrato `acquisitionReference`.
- Fonte inexistente, unidade física divergente ou empate em mesmo instante com custos diferentes devem resultar em referência **ausente/conflitante**, nunca zero ou média inventada.

## 3. E02 — estado executivo

**Confronto de cobertura 21 ↔ 17 encerrado em nível de grupo, causa de inclusão e evidência.** Permanecem investigações pontuais de motivos comerciais de vários preços e prova física de quantidade avulsa por caixa; estas não impedem E03 porque o resolvedor canônico lida com elegibilidade e ausência. Nenhum preço cadastral deve ser substituído por compra mais recente sem decisão própria de gestão.

## 4. Handoff para E03 sem retrabalho

Antes de desenvolver, verificar o patrimônio **já integrado**:

- E03.1: PR #1789, merge `f5f05c15f8639c18812e28db0fef236ebbf199f5`, B2/B3 já referenciam `acquisitionReference` em `src/hooks/useEconomicB2B3.ts`; comparação por produto, variante, unidade, `billed_at`, `recebido + invoiced`.
- E03.2: PR #1790, merge `10da943e6ace598c60f83342b04ff49686120967`, diálogo de custos `ProductCostMarginIntelligenceDialog.tsx` já reutiliza `acquisitionReference` e conserva fonte.
- E04.1 compartilhamento produto/editor, E04.3 estoque, E05 B1 e evidência industrial já usam caminhos canônicos, conforme histórico #1788.
- **Não implementar novamente E03.1 ou E03.2.** Próximo recorte E03 apenas identifica consumidores residuais com política concorrente e comprova seus efeitos. Se a cobertura já for integral, registrar E03 sem novo código.
- Atenção de qualidade de fonte: `acquisitionReference` verifica estado, unidade, data, número positivo e conflito de mesmo instante, **mas não consome `presentation_snapshot.is_approximate` nem verifica recibo por linha** no helper atual. Isso pode tornar elegível um preço por un derivado de conversão marcada aproximada. A eventual correção deve ser estudada no contrato e em todos os consumidores, sem retirar a possibilidade de exibir estimativa explicitamente rotulada. Não alterar a função sem teste de impacto no B1–B9 e Financeiro.
- Critério de E03: uma identidade/unidade/data → uma política consultiva de aquisição; referências de reposição/estimativas/cadastro rotuladas separadamente, sem quebrar histórico, sem alterar SQL ou inventário e sem reatribuir custo efetivo de lote.

**Próximo checkpoint técnico:** inventário de consumidores de referência de preço, prova de regressão sobre caixa aproximada e compra sem faturamento, relatório do que efetivamente ainda usa decisão concorrente; só então intervenção mínima, se necessária. E05 conserva homologação de fato flexível real pendente; a Central Gerencial continua diferida.
