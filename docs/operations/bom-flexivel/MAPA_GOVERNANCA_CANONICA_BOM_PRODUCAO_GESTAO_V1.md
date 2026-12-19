# OPE-CAN — Governança da BOM, gestão e consumo real | Mapa de convergência V1.0

**Origem:** revisão operacional do proprietário, 19/12/2026. **Vínculo:** issue #1788, PR #1847 já integrada. **Estado:** arquitetura e backlog; este registro não altera dados, regras produtivas nem produção.

## Princípio de soberania por domínio

Não existe uma única tela soberana de tudo. Há **uma única identidade física e trilha de origem por informação**, com autoridades diferentes, sem motores concorrentes:

1. **Produtos/BOM padrão — autoridade cadastral:** `products`, `product_variants`, `product_components`. O gestor define a composição de referência de cada produto/variante. Editar padrão é distinto de registrar exceção; alterações futuras não reescrevem fatos históricos.
2. **Produção Real — autoridade factual:** `production_facts` e `production_fact_consumptions`. No modo normal, a BOM vigente preenche automaticamente. Na exceção, a fábrica/gestor registra os insumos e quantidades reais (adicionar, remover, trocar, combinar); isso é snapshot daquela produção, **não edição automática da BOM**.
3. **Estoque — autoridade do saldo/movimento físico:** `inventory` e `inventory_movements`; recebe os fatos e consumos com identidade/variante, sem fabricar saldo e sem duplicar baixa. Pendências de consumo são explícitas.
4. **Aquisição e custo — autoridade econômica por evidência:** compras recebidas/faturadas e conversões canônicas alimentam referências; custo realizado de lote não deve ser afirmado sem lastro. Financeiro/Motor Econômico consultam fatos e fontes sem escrever nova BOM.
5. **Planejamento/MRP, simulações, gráficos, comercial — derivados:** fazem cenários e projeções identificados como tais; não substituem padrão, fato, saldo ou origem econômica.

## Levantamento de superfícies existentes (verificado no código e em telas)

| Superfície | Código observado | Natureza e ajuste necessário |
|---|---|---|
| Produto → Editar → BOM | `src/components/BOMEditor.tsx`, `src/hooks/useBOM.ts` | Edita `product_components`, padrão por variante. Manter soberania cadastral e oferecer acesso gerencial claro. |
| Operações → Produção → Produzir → Conferir | `src/components/operations/ProductionFactMobile.tsx`, `ProductionFlexibleMaterials.tsx`, RPC `register_production_fact_flexible` | Lança fato real e consome estoque. Manter como interface operacional; não usar para administrar receita ou simular sem registrar. |
| Operações → Produção Real | `ProductionRealHistory.tsx`, `correct_production_fact`, `reverse_production_fact` | Histórico factual com correção/reversão; não substituir por editor BOM. Correções de composição de fatos já registrados requerem fluxo próprio auditável, não atualização direta do snapshot. |
| Produtos → Custos e margens | `ProductCostMarginIntelligenceDialog.tsx` | Consulta BOM e fontes de compra; distinguem-se estimativa de compra e custo realizado. |
| Simulador de recheio Alfajor | `AlfajorFlexibleSupplyPreview.tsx`, `flexibleSupply.ts` | Somente consulta; alternativas Ivoti/Áurea e produto Alfajor estão fixos no componente. Reutilizar seletor/identidades canônicas; simulador não é motor de fabricação nem verdade autônoma. |
| Grupos de materiais | `SupplyGroupsManager.tsx`, `BomGroupSelector.tsx` | Cadastro de alternativas para **sugestão ou referência**, não limite de um fato real excepcional nem equivalência automática entre linhas distintas. |
| MRP e fechamento | `ProductionPlanningView.tsx`, `ProductionClosingTab.tsx` | Consumidores derivados; auditar vínculos com fatos e estoque, sem duplicar decisões de consumo. |

## Evidências e alertas da homologação visual

- Tela do operador **já mostra** a composição excepcional no último passo. Confirmados em imagem: ingredientes BOM e quantidades predefinidas para 30 Alfajores brancos (chocolate 600, biscoito 60, recheio 660, BOPP 20,7), remover, acrescentar, retornar ao padrão. **Nenhuma produção foi confirmada nesse teste.**
- A lista do seletor excepcional mistura ingredientes, embalagens, apresentações comerciais e materiais de limpeza (água sanitária, desinfetante). **Prioridade de usabilidade e segurança:** busca e filtro por *insumos físicos de fabricação* / unidade / variante, distinguindo categorias; permitir opção de exibir catálogo completo deliberadamente apenas ao gestor, sem inventar equivalência ou bloquear adições legítimas.
- UI de consumo está num painel estreito com rolagem dupla e campo quantidade **sem unidade explícita junto ao valor**. Aprimorar leitura/edição, subtotal por material, total para a fabricação e status de preço/estoque; não misturar custo estimado com realizado.
- Tela de produção real revela itens pendentes e entrada de estoque acabada: acompanhar regularização sem reescrever o fato. A vista de custos avisa pendências; não apresentar margem definitiva onde não há base comprovada.
- Simulador possui 22 g de Ivoti embutidos como premissa consultiva; confrontar com `product_components` por variante antes de usá-la como valor padrão exibido. Evitar fórmula independente/duplicação.

## Jornada gerencial desejada

**Operações → Gestão da Produção e Composições**, sem necessidade de entrar no fluxo de lançamento do operador:

1. Consultar produto + variante e a **BOM padrão atual** (fonte `product_components`). Editar a BOM padrão quando o gestor decide mudar o padrão permanente, preservando histórico/proveniência.
2. Montar **cenário eventual** com o mesmo componente reutilizável de insumos/variantes/quantidades do operador, sem produzir, sem alterar BOM, sem baixar estoque. **Somente prévia** até haver vínculo expresso com uma produção real.
3. Abrir fato já registrado, consultar o **consumo aplicado/pendente**, custos identificados ou ausentes e eventuais divergências. Correção de fato exige extensão auditável apropriada, jamais UPDATE direto de consumo ou geração duplicada.
4. Caso o gestor precise **registrar uma produção real**, usar o mesmo serviço canônico do operador, com revisão explícita de que haverá entrada/baixa; não criar segundo RPC ou uma simulação que grave produção silenciosamente.
5. Permitir salvar uma **proposta de composição** separada da BOM e do fato, somente se surgir necessidade operacional comprovada; nenhum novo cadastro obrigatório ou barreira para produzir.

## Plano executivo sem dispersão

- **G1 — Navegação e leitura canônica:** ponto gerencial de consulta (BOM atual, exceção prévia, histórico real e pendências), reaproveitando `BOMEditor` e `ProductionFlexibleMaterials` após separar modo preview/editor/eventual. Não inventar segunda BOM.
- **G2 — Refinamento do seletor da fábrica:** busca, categorias, unidade por insumo, deduplicação/combinação e redimensionamento quando quantidade do produto muda; manter liberdade para insumos ocasionais; preservar distinção de famílias *Recheio Artesanal* e *Recheio Doce Essência*.
- **G3 — Simuladores e custos:** substituir pressupostos rígidos por leitura de BOM por variante e consulta de identidade física; custos de compras e realizados claramente diferenciados; não alterar Motor Econômico sem especialista responsável.
- **G4 — Correção auditável do realizado:** mapear RPCs existentes de correção/reversão e pendências, definir ajuste de componentes já registrados com transação de compensação e histórico, sem duplicidade de movimentações.
- **G5 — Homologação ponta a ponta:** operador e gestor conferem mesma BOM, prévia eventual, fato real, estoque, custos e projeções; cenário padrão, mistura, marca distinta, inclusão ocasional, remoção e quantidade zero; sem produção fictícia no banco oficial.

**Limites:** não modificar estoque nem pedidos na fase de levantamento. Financeiro continua autoridade sobre contabilização/recebíveis; Operações governa produto/BOM/fato/estoque e suas interfaces de gestão. O gestor exerce soberania administrativa sobre padrões e correções; o fato físico histórico nunca é apagado silenciosamente.
