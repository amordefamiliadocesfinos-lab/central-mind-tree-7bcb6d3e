# OPE-CAN01 E06.7-R — jornada econômica do pedido
Mapa V1.3 (#1788). A correção de apresentação da E07-R1 (#1872) precede esta
entrega. Prova exclusivamente em memória/ambiente descartável. O piloto de
gravação #1863 continua desativado e não integrado. Mantidos os gates reais.

## Contraprova técnica e lacunas
| Cenário | Evidência executada | Limite |
|---|---|---|
| Pedido com dois volumes | Mesmo pedido e materiais B1, B3 = duas caixas a R$3 + preparação R$2 uma vez = R$8, contra R$5 com um volume. Volume desconhecido permanece pendente. | Exemplos fictícios; não medem caixa, fita ou mão de obra reais. |
| Revisão/repetição | Mudança de revisão gera outra identidade; repetir a mesma revisão preserva chave. Observação corrigida usa a última revisão uma vez, sem somar a anterior ou duplicar amostra. | Gravação idempotente/concorrência já coberta por #1862; não ligar SQL candidato. |
| Reenvio | B7.3 no contrato existente; ocorrência sem atribuição não é custo. Exemplo vinculado ao mesmo pedido R$12, recuperação independente R$5, líquido R$7. Recusa ocorrência alheia e fonte já apropriada no B4. | Não existe prova de reenvio real oficial nesta entrega. Não criar reenvio nem novo pedido, baixar estoque, gerar receita ou executar fluxo Shopee; evento elegível fica para homologação. |
| Cancelamento | Cobertura comercial existente exclui cancelado; teste anterior #1862 já recusa gravação após cancelamento. | Não cancelar/reabrir pedido real, não reprocessar história. |
| Conciliação parcial | Subtotal físico observado não produz delta integral; caixa parcial R$40 não equivale a líquido R$90. Só a atribuição e movimentos distintos comprovados permitem conciliar; movimento repetido não fecha. | Financeiro continua dono da evidência monetária e payout. Este teste não prova crédito real. |

## Defeito demonstrado e ajuste
A reconciliação geral pressupõe um agregado observado por bloco. A construção
anterior com `Map` selecionava a última observação silenciosamente. No teste,
duas observações B3 (R$6 parcial da primeira expedição e R$8 de uma nova
expedição) permitiam delta integral R$0 simplesmente pela posição no array.
Não é prova de que esse caso tenha ocorrido em produção; é falha reproduzida
no contrato, relevante antes de extender consumo a múltiplos eventos.

Agora, se o leitor fornecer mais de uma observação do mesmo bloco sem
consolidá-las, o bloco fica inconclusivo, sem valor ou delta escolhido. Não
somamos nem elegemos a mais recente sem saber se os fatos se sobrepõem.
O contrato de um único agregado permanece idêntico; nenhum escritor ou
lançamento novo. Explicitamos a cobertura integral nos testes G8 antes
obsoletos e os reconectamos ao workflow OPE, junto dos testes de ciclo.

**Provas:** `orderLifecycle.test.ts`, `g8.test.ts` e `reconciliation.test.ts`,
workflow OPE economic reference. Preservar #1861/#1862 e demais regressões.
Não confundir cenário previsto, quantidade observada, custo referencial,
custo de lote, obrigação ou caixa conciliado.

Próxima frente: E06.4-R, conferir interface B5 com o especialista Financeiro
(#1829). Não instituir segundo motor financeiro. E06.7-R não encerra
homologação real nem autoriza ativar o piloto de previsão por pedido.
