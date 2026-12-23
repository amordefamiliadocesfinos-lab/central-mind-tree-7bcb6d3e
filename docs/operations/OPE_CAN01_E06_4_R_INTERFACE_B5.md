# OPE-CAN01 E06.4-R — interface consultiva B5
Mapa V1.3 #1788; Financeiro #1829 e mapa mestre #1825. A análise em
23/12/2026 encontrou #1852 (contrato escrow) e #1868 (consulta independente)
integradas. A PR financeira #1870 permanece aberta, atualizada no mesmo dia,
com os arquivos `shopee-financial-evidence-bridge.mjs`, teste e documentação
de identidade de repasse/crédito. Não realizar a tarefa do especialista
Financeiro nesta entrega.

## Responsabilidades e reuso
- Financeiro mantém regras de identidade, tarifas, evidência do canal, lote,
  payout, recebível e conciliação. O escrow observado não comprova o repasse
  ou o crédito; tampouco autoriza usar bruto menos escrow como tarifa B5.
- Operações já consulta `useOrderChannelEvidence` no B5 da Separação,
  compartilhado com o leitor usado pela reconciliação. A consulta existente
  distingue bruto/dedução/líquido do settlement, relatório ML, base divergente
  e subtotal documental. A ausência permanece pendente.
- Falta concreta: o administrador precisa trocar o contexto para a Gestão/
  Motor Shopee, selecionar novamente conta e pedido, mesmo estando no
  detalhe B5 do próprio pedido. Reutilizar **o mesmo**
  `ShopeeEscrowEvidencePanel` no contexto existente em Separação >
  Consultar B2/B3 > B5, sem novo seletor para esse caso. Somente quando
  a leitura canônica identificar o mesmo pedido Shopee e a mesma conta
  comercial da tela. O componente e a rota financeira já existentes
  mantêm feature flag, autorização, conta ativa/escopo, consulta manual,
  timeout e proteção contra escrita. Não há consulta de escrow em lote
  nem chamada automática ao abrir o pedido.
- Gestão de Custos > Simulação mantém sua entrada atual (consulta por conta
  e pedido), com o mesmo componente. B5 documental/custos do pedido e
  escrow exibido permanecem separados; não somar, persistir ou reconciliar
  um pelo outro. O operador de rotina não recebe nova ação.
- ML mantém seus relatórios documentais e estimativas parciais próprias;
  direta/WhatsApp não herdam taxas Shopee; outros canais ficam a apurar por
  fontes próprias. Não inventar zero, tarifa, repasse, ou custo do canal.

## Contraprovas
`orderChannelPreview.test.ts`: identidade da consulta, conta/pedido
divergentes, leitura ausente e controles fora da Shopee, ausência de tarifa.
`order-channel-preview.test.mjs`: uso da mesma UI, acesso administrativo
já existente, subtotal B5 independente e sem chamadas automáticas/escritores.
`shopeeEscrowFlow.test.ts` existente: rota Finance reutilizada em laboratório,
repetição sem alterar recebível/settlement/caixa; usuário não administrador,
pedido invisível e conta inativa não alcançam provedor; falta de evidência
não equivale a zero. O workflow OPE inclui as três provas.

Sem alterar Hub, rotas, flags, tabelas, usuários/permissões, pedidos, estoque,
saldo, lançamentos, regras de preço, #1870, D11 ou piloto #1863.
Nenhuma consulta Shopee nova em produção executada nesta implementação.
Prova real de liberação/payout/identidade de crédito permanece de
responsabilidade do Financeiro; Operações apenas consome quando comprovada.
Próximo gate: refinamento da Gestão V1.1 por finalidade de simulação,
precificação e cobertura, preservando o mapa e as auditorias reais posteriores.
