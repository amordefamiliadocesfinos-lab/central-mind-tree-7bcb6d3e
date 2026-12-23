# FIN-RC01-D — repasse oficial e identidade do crédito

**Continuidade:** #1829 / #1825. Ativação da consulta de escrow #1852 e #1868 não comprova liberação ou repasse.

## Três fatos distintos
1. Pedido e liberação de renda na plataforma/conta de pagamento, por loja e número da venda. A observação de escrow pode variar (ajustes/devoluções).
2. Transferência/saque: identificador oficial, data, destino, valor líquido, ajustes e composição de pedidos quando disponível. Não pressupor correspondência de um a um ou inferir a composição por valor.
3. Crédito comprovado no extrato da conta financeira de destino: identidade canônica da importação e movimento existente. Não postar outra entrada.

A [documentação Shopee §12](https://help.shopee.com.br/portal/4/article/77113) distingue bloqueio e liberação em conta de pagamento. O [extrato Maree](https://help.shopee.com.br/portal/4/article/174179-%5BMaree%5D-Como-posso-fazer-o-download-do-meu-extrato) pode documentar a transferência; seu esquema e a associação de pedidos precisam ser validados para a loja piloto. A documentação pública dos endpoints de lotes não ficou acessível nesta verificação; não inventar nomes, campos ou chamar endpoints Live não confirmados.

## Reaproveitamento do Financeiro
- Conservar `marketplace_settlements`, `marketplace_settlement_orders`, `financial_entries`, `financial_order_links` e `financial_movements`. Na leitura de 22/12 havia 3 repasses cadastrados e todos Mercado Livre; não havia repasse Shopee registrado. Não inferir inexistência de repasse externo.
- `MarketplaceSettlementDialog` e `ShopeeReceiptAssistDialog` são as telas existentes. O primeiro é consultivo. Reutilizar o fluxo de crédito já existente; sem nova tela/motor paralelo. Antes de gravar, provar o vínculo de lote, pedido, conta recebedora e movimento.
- A migration 0060 importa movimentos com `import_source=extrato_arquivo`, `imported_at`, hash SHA-256 canônico e índice único. O ID externo pode ser nulo. O candidato para repasse aceita o hash válido mesmo sem ID externo, exige entrada ativa de recebível (valor positivo isolado não distingue saída), rejeita duplicidade e deixa valores iguais em revisão ambígua. Não concede autorização de baixa, mesmo quando único na lista. A lista de candidatos não prova cobertura do extrato completo.
- Um repasse já liquidado da Priscila foi escolhido como amostra: composição oficial por pedidos, referência/data/valor da transferência ou saque, destino e crédito correspondente já importado. Pedir apenas o recorte dessa operação, sem credenciais ou extrato completo se desnecessário. Se a fonte não trouxer composição, manter vínculo pendente.

Nenhuma migração, nova tabela, endpoint Live, importação, escrita de repasse, liquidação, alteração de saldos ou operação bancária nesta mudança.

## Evidência operacional de 23/12/2026

O relatório oficial de renda da loja piloto mostrou 297 pedidos liberados e R$ 21.221,04 creditados na carteira no período 23/09–23/12. Um recorte completo de 11/12 no portal Meu Saldo mostrou duas entradas concluídas de renda por pedido (R$ 61,88 cada) e um único saque concluído de R$ 123,76. Na tela de detalhes há código oficial do saque, destino PagSeguro, data de criação 11/12, data de conclusão 12/12 e saldo após saque R$ 0,00. O OFX e o movimento já importado no Core confirmam um crédito Maree de R$ 123,76 com postagem em 11/12. As três datas devem permanecer distintas. Não se deve exigir que a data de postagem do banco seja igual à data de conclusão na plataforma.

O contrato de leitura agora reconhece esse padrão de carteira simples, sem inferir composição nos dias com saldo remanescente, ajustes, saques múltiplos ou evidência incompleta. Mesmo neste recorte o status é candidato para revisão de vínculo: a tela não expõe uma relação explícita de pedidos por código de saque. O código de saque não foi comprovado como equivalente ao FITID do banco. Ambos são identificadores de fontes distintas. Não incluir identificadores reais, dados bancários ou relatórios no Git; o teste reproduz apenas valores e datas com identificadores fictícios.

Na consulta do Core de 23/12, 14 pedidos do relatório tiveram identidade de pedido correspondente à loja piloto, sem recebíveis ativos diretamente vinculados naquele conjunto; a amostra de 11/12 é anterior à nova jornada. Preservar o corte histórico; não gerar recebíveis retroativos nem duplicar movimentos bancários. Para uso operacional, conectar o contrato normalizado à ingestão autorizada de relatório/carteira e às telas existentes, mantendo o fluxo consultivo até verificação de vínculo e autorização de escrita. O portal e os documentos fornecidos não comprovam o esquema de um endpoint Open Platform de saques.

## Consumo operacional
A tela existente Preparar repasse Shopee recebeu a seção Conferir saque oficial: importa localmente o XLSX de renda (apenas linhas Order), identifica vendedor e conta mascarada, consulta os pedidos da loja e movimentos existentes com identidade de importação. Código, criação e conclusão do saque são fornecidos a partir do detalhe oficial; o operador confirma a composição simples quando constatada no histórico da carteira. Sem essa confirmação, apenas candidatos independentes são exibidos. O recorte não substitui uma integração oficial de saques nem autoriza baixa. Nenhum endpoint novo, migração, escrita financeira ou alteração D11.
