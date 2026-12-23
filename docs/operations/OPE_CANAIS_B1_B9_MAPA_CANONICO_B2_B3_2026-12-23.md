# OPE — Canais → Pedido → Motor Econômico B1–B9 | mapa canônico de implantação, 23/12/2026

**Autoridade:** proprietário | **issue:** #1788 | **Método:** GitHub First, reutilizar origem e evidências, sem Builder nem universos paralelos.

## 1. Evidências atuais, antes de qualquer mudança

- A **entrada canônica** já preserva conta, canal, ID do item/modelo externo, `mapping_id`, composição, multiplicador e quantidade. O writer Shopee suporta campo opcional `commercial_presentation_id`; o leitor Core consulta `commercial_presentations` para fatores físicos.
- No Core oficial, **59/59 linhas Shopee de pedidos novos de 21–23/12 não possuíam** `order_items.commercial_presentation_id`; as 59 preservam metadados Shopee em `order_items.notes`, incluindo mapping e multiplicador.
- Confronto documental de **23 mappings distintos** usados nessa janela: **22 possuem correspondência única exata** entre componentes físicos e apresentação comercial ativa; **1 não possui** (`Glucodry 4 kg`, mapping `a70406c7-2a6e-4505-989a-b1c77d75d688`). A correspondência foi aferida por produto, variante e fator de cada componente, nunca pelo nome nem peso total da composição. Nos 1.700 mappings Shopee existentes, 1.242 correspondem a apresentação única pela mesma fotografia exploratória; 458 não, sem duplicidades encontradas nessa comparação. Os valores são retrato de seleção, não autorização de migração.
- Fonte interna crítica: todas quatro contas Shopee estavam no modo `d11` na consulta. A função produtiva `shopee_engine_private.commit_shopee_d11_intake` **rejeita `commercial_presentation_id` não nulo** com `intake_presentation_requires_proof`. Portanto **não alterar o payload writer/D11** até homologar explicitamente o contrato de prova. PR #1898 encerrada sem merge por essa razão.
- ML: já existe seleção de apresentação física ativa no contrato de aprovação PDF `src/lib/orders/mercadoLivrePdfMapping.ts`, com vendedor e SKU; a continuidade no pedido deve permanecer vinculada ao mesmo ID. Venda direta/CRM: `src/lib/orders/commercialOrderItem.ts` preserva apresentação por linha/kit, quando selecionada.
- Material B2/B3: existem `commercial_presentations` (369 ativas), `economic_cost_configurations` e componentes (4 configurações B2 e 2 B3 ativas), e `order_preparation_observations` (5 registros consultados). A observação preserva revisão, identidade de material, volumes/tempo, **sem baixa automática**. A02 **apenas rótulo, sem bandeja H18 automática**.
- A matriz operacional V1.1 confirmou **33 grupos de apresentação**, com A05/T05/T10 deliberadamente pendentes; em G03/G04/G05/G08/G10 não foi declarada embalagem externa. G12 corrigido para **2 caixas 30×30×20**. Fita foi informada em metros, mas está cadastrada como rolo `un`; tinta preta de **até R$0,03** é referência monetária estimada da impressão, não litros consumidos.

## 2. Arquitetura sem segundo motor

```text
Canal / conta / item externo / modelo / SKU (verdade da origem)
  → mapping canônico existente: produto + variante + composição + multiplicador
  → commercial_presentations: identidade única por composição exata, ou PENDENTE
  → orders/order_items: identidade física imutável, histórico do canal preservado
  → Separação: prévia B1+B2 e B3 por pedido/volume (sem dupla contagem)
  → order_preparation_observations: consumo real editável por nova revisão
  → Motor Econômico canônico / snapshot / apurações B1 a B9
  → Financeiro / recebíveis / conciliações (responsabilidades preservadas)
```

**Regra de fronteira:** B1 não replica embalagem de produto fabricado já presente na receita; B2 por apresentação vendida `I-A`; B3 uma única vez por **pedido**, e componentes por volumes `I-V` quando comprovados. Agrupar pedidos mistos sem duplicar papel, tinta, caixa ou hora. O canal de venda não define automaticamente a modalidade física de entrega. Retirada física real pode remover a embalagem externa, e H18 pode ser opção explícita quando pedida.

**Não fazer:** novo catálogo de materiais, tabela de perfis paralela, novo motor/custeador, atualização de preço cadastral em massa, D11 writer com ID comercial sem contrato, interpretação de "retirada pelo comprador" como retirada física real, CPF/conta de outra loja, escrita retroativa ou estimativa como fato realizado.

## 3. Radar completo B1–B9 com escopo correto

| Bloco | Fonte canônica e granularidade | Estado e lacuna concreta | Próxima ação mínima |
|---|---|---|---|
| **B1** Produção/aquisição | Produto/variante física; BOM, fatos de produção e Compras | Referências e cálculo já existem; conversões aproximadas de biscoitos e consumo real flexível ainda exigem prova por lote. | Reusar a resolução atual; não inserir custo fictício no pedido. |
| **B2** Apresentação comercial | `commercial_presentations` + `economic_cost_configurations` por apresentação `I-A` | Muitas apresentações no catálogo, poucas configurações; identidade do canal chega sem snapshot no D11. A02 H18 antiga conflita com padrão confirmado só de rótulo. | Vincular fonte via leitura exata consultiva, corrigir configurações do piloto sem reescrever histórico. |
| **B3** Preparação/expedição | Pedido, material, tempo e volume; `order_preparation_observations` | Templates de matriz V1.1 não foram aplicados. Fita m↔un e tinta R$ estimado↔l não têm conversão provada. Editor real existe, mas seu RPC exige papel Administrador. | Padrão editável consultivo, preço por unidade comprovada, piloto real e posterior ajuste de acesso por papel sem abrir privilégios gerais. |
| **B4** Logística/deslocamento | Destino operacional, fatos de remessa, entregas e atribuições de despesa | Diferenciar frete, viagem para transportadora e retirada física. Shopee recente pode ter `logistics_mode`/destino nulo. | Usar origem logística real e atribuição financeira já prevista; não inventar deslocamento por canal. |
| **B5** Canal/marketplace | Conta e modelo/anúncio, regras Shopee versionadas, repasses; estimativa ML separada | Shopee tem simulação versionada, mas ajustes e recebíveis dependem de evidência; ML pode estar apenas em simulação parcial. | Priorizar prova de taxas e repasse por documento, sob Financeiro; nunca misturar simulação com realizado. |
| **B6** Fiscal/financeiro | Fatos de impostos, taxas financeiras e atribuição por pedido | Contratos de atribuição existem; cobertura depende de documentos reais, não da origem B2/B3. | Reusar `economic_financial_attributions`, integrar comprovantes sem criar tarifação concorrente. |
| **B7** Perdas/ocorrências | Devoluções, avarias, estornos, incidentes individualizados | Eventos sem valor atribuído devem continuar pendentes. | Prova por incidente e vínculo inequívoco ao lançamento e pedido. |
| **B8** Estrutura | Pool mensal/centro custo e driver homologado | Mão de obra B3 não pode ser contabilizada novamente como estrutura B8. | Conciliar salário/tempo antes de ratear; não impor custo fixo por pedido. |
| **B9** Capital | Caixa/estoque/recebíveis e taxa/prazo homologados | Não atribuir custo de capital sem base e método. | Referenciar a posição financeira oficial e regra gerencial explícita. |

**Estados:** presença de componentes/código não é homologação end-to-end. Custo desconhecido permanece `null`, não zero.

## 4. Execução cirúrgica e gates

1. **Sem risco ao D11:** utilizar resolução **read-only** no fluxo existente de Separação, por `mapping_id` e escopo da conta; validar todas linhas/quantidades contra mapping e uma apresentação ativa única. Somente uma oferta completa por vez é elegível ao escopo econômico atual; vários grupos não se tornam falsamente um kit. PR #1900 é a proposta de implementação. Nunca escrever IDs retroativos.
2. **Pilotar a matriz B2/B3:** A01/A02, T02, G11, P01/P02 após confirmação dos rótulos por identidade e de quantidades/unidades. **Não aplicar H18 na A02**; B3 sugerido por modalidade e editável; 2 folhas A4 por pedido conforme padrão do usuário, e fita/tinta permanecem em ressalvas econômicas até conversão/custo válido. Não cadastrar o mesmo recurso em B1/B2/B3.
3. **Tratamento D11 futuro, se ainda necessário:** alteração formal e isolada do contrato de `commit_shopee_d11_intake` para aceitar prova da apresentação *single*, sem bloquear intake de outros modelos. Exigir teste descartável de integração, concorrência, idempotência, reservas, composição e contraprova com pedido natural. Deixar composto fora até que exista snapshot comercial de grupo comprovado.
4. **Múltiplas ofertas:** o escopo `separationEconomicScope` atual dá pendente a pedidos com mais de um grupo. Estender agregação somente quando regra de B3 por pedido (sem repetição) e B2 por grupo passar testes e houver caso natural. Não usar uma configuração para a soma de kg.
5. **B4–B9:** trilha de lacunas acima; nenhuma nova frente altera o responsável financeiro nem bloqueia B2/B3.

## 5. Aceitação operacional

- 1 pedido com um kit simples/composição reconhecidos: apresentação correta em leitura, cenário B2/B3 consultivo; sem criar ordem, saldo, custos lançados ou documento.
- Pedido com múltiplas ofertas: B2 por grupo somente após agregador comprovado; B3 por pedido, sem contar uma caixa por linha física.
- Retirada física: padrão ajustável sem materiais externos automáticos; não usar "retirada pelo comprador" como proxy.
- Pedido com fator/composição divergente, mapping de outra conta, ou CP ausente/duplicado: **pendente, não zero, sem impacto no D11**.
- Comparação previsto versus fato real, com histórico por revisão e sem apropriação da tinta/fita antes da evidência.
- Só declarar B2/B3 *homologados* após produção/publicação verificadas e contraprova de operação natural.

**Estado:** mapa técnico concluído. O vínculo de origem na leitura tem proposta de código #1900. A escrita da matriz e a adaptação do D11 continuam bloqueadas por evidências contratuais explícitas, sem mudança silenciosa de banco.
