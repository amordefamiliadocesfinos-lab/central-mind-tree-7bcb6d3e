# OPE-CAN01 E07-R1 — paridade e organização da precificação
Referência: mapa V1.3 da issue #1788. Base: Gestão de Custos V1, PR #1871.
**Escopo:** comparar os contratos e corrigir somente uma divergência comprovada
de apresentação. Não substituir o motor econômico, o cálculo manual ou os
contratos financeiros. Todas as entradas a seguir são exemplos descartáveis.

## Matriz de contratos e decisão
| Função | Financeiro > Valores (PricingManagerV2) | Gestão > Simulação (ShopeeEconomicMotor) | Decisão |
|---|---|---|---|
| Identidade | Nome livre, canal, loja e parâmetro manual; várias linhas de cenário. | Conta canônica, oferta, produto, variante, apresentação, vigência. | Distintos; não equiparar identidade. |
| Grão de entrada | Custo informado do pacote dividido por sua quantidade; preço e custos fixos por unidade simulada. | Q comercial × fator físico; custo direto por unidade física, B2 apresentação, B3/B4 pedido/volume/rota, B5 canal. | Alinhar unidades antes de qualquer comparação. |
| Encargos | Soma percentuais e valores fixos informados, sem faixas automáticas. | Regras versionadas, faixas TSI, comissão/serviços, retenções/benefícios, arredondamento por parcela. | Não traduzir automaticamente a tabela antiga em regra B5. |
| Margem e alvo | Contribuição estimada / preço bruto unitário. | Contribuição do cenário / repasse previsto; não corresponde à apuração estrutural B8/B9. | Rotular denominadores, preservar alvos e amostras históricas. |
| Simulações | Linhas salvas, duplicação, exportação CSV, histórico de parâmetros, +10/20/30%. | Previsão versionada, PMR, TCE-BE, faixas e snapshot econômico. | Manter ambas; não remover histórico, CSV ou cenários manuais. |
| Outros canais | Canais livres e custos manuais (inclusive venda direta); sem evidência de fato. | Adaptador de regras Shopee. | Venda direta/ML não herdam regras Shopee. B5 segue o Financeiro. |
| Realização | Não demonstra custo realizado nem recebimento. Zero manual é premissa. | Estimativa/cobertura B1–B9; realizado depende de fontes e conciliação. | Não promover resultado de nenhum simulador a realizado. |

PricingManager V1 permanece no código sem entrada ativa identificada em
Financeiro. Preservado até prova de ausência de consumidores e aceite de retirada.
A navegação V1 de Gestão fica intacta nesta entrega. Decisão de destino: análise
e simulação gerencial no mesmo espaço de gestão no gate Gestão V1.1; manter
atalhos e reutilizar a mesma UI/contrato, sem cópia ou migração de registros.

## Controles executáveis
1. **Paridade monetária alinhada:** venda R$100, dedução 10%, custo R$40,
   sem outro custo/benefício. Ambos chegam a R$90 líquidos e contribuição
   R$50. V2 = 50% sobre R$100; Shopee = 55,56% sobre R$90. Meta de 20%
   implica preço bruto de aproximadamente R$57,14 no manual, repasse
   necessário R$50 no Shopee (preço diferente). Igual valor não implica
   margem percentual ou alvo equivalente.
2. **Venda direta:** pacote 10, custo R$30, venda unitária R$10, custo fixo
   informado R$2, taxas 0. Custo unitário R$3, líquido R$8, margem 50%.
   Nenhuma taxa Shopee é importada.
3. **Múltiplas apresentações/encargos:** 2 × apresentação de 3 unidades
   físicas, TSI R$4 por comercial, RET-M R$5 uma vez. Com comissão 10% e
   ticket R$200, repasse R$167, custo físico R$60, contribuição R$107.
   TSI por faixa em R$79,99 e R$80 também comprova diferença estrutural.
4. **Kit misto:** 8 × (9 claras + 9 escuras) = 144 unidades físicas.
   Configuração B2 ausente permanece parcial/nula; preço manual não
   é prova de B2. Custo conhecido inexistente não gera margem Shopee.
5. **Apresentação percentual:** o adaptador retorna razões decimais;
   anteriormente a tela concatenava '%' sem multiplicar por 100.
   Reproduzido: 0,10 era exibido 0,1% em vez de 10%; 50/90 como 0,56%
   em vez de 55,56%; TCE-BE 0,18 como 0,18% em vez de 18%.
   Reuso de formatador de razão com formato percentual corrige os três
   pontos e mantém duas casas no V2. Rótulos de margem/alvo explicitados.
   Não alterar as razões armazenadas, valores, regras ou previsões.
   Cabeçalhos CSV preexistentes mantidos por compatibilidade.

Teste: `src/lib/economic-engine/pricingParity.test.ts`, incorporado ao
workflow OPE economic reference. A função manual foi extraída do hook sem
alterar aritmética, assinatura pública ou persistência; testes comparam a
implementação consumida pela tela com o adaptador existente, não uma cópia.

**Não equivalência comprovada.** Não retirar ferramentas; conservar o
simulador genérico e o Shopee. Não se pretende que um motor único imponha
a mesma base de margem a objetivos diferentes. Próxima frente técnica:
E06.7-R, testes de reenvio, múltiplos volumes e conciliação parcial,
preservando o piloto #1863 desligado. Auditoria real posterior.
