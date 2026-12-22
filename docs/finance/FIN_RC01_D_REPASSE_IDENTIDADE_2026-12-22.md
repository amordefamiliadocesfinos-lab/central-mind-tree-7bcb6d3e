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
- Um repasse já liquidado da Priscila é a amostra seguinte: composição oficial por pedidos, referência/data/valor da transferência ou saque, destino e crédito correspondente já importado. Pedir apenas o recorte dessa operação, sem credenciais ou extrato completo se desnecessário. Se a fonte não trouxer composição, manter vínculo pendente.

Nenhuma migração, nova tabela, endpoint Live, importação, escrita de repasse, liquidação, alteração de saldos ou operação bancária nesta mudança.
