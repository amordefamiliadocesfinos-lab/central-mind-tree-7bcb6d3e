# FIN-RC01-D — leitura operacional da carteira Shopee

Continuidade de #1829 / #1825 e #1870. A primeira consulta autenticada de 23/12 confirmou dois pedidos históricos de R$ 61,88 e o crédito Maree de R$ 123,76 no banco. Nenhum lançamento novo. O pedido histórico não foi recriado.

## Contrato oficial recuperado em 23/12/2026
- [v2.payment.get_wallet_transaction_list](https://open.shopee.com/documents/v2/v2.payment.get_wallet_transaction_list?module=97&type=1) é o GET documentado para lojas locais. A referência indica hosts oficiais global e Brasil e tipos de aplicativo ERP, sistema do vendedor, contabilidade/financeiro e PSP. A permissão efetiva do aplicativo/loja piloto ainda depende da primeira resposta Live.
- Parâmetros documentados incluem page_no (início 0), page_size (máximo 100), create_time_from/to (até 15 dias), filtros de tipo e fluxo. O leitor solicita todos os eventos da janela, com limite conservador de páginas; resposta incompleta é indisponível, não zero.
- Eventos documentados: 101/102 renda/débito do pedido, 201 criação do saque (dedução de saldo), 202 conclusão, 203 cancelamento. Campos incluem create_time, amount, current_balance, order_sn, withdrawal_id, root_withdrawal_id, status, transaction_id e money_flow. Não somar criação e conclusão. IDs numéricos longos são preservados em texto sem perda de precisão.
- [v2.payment.get_payout_detail](https://open.shopee.com/documents/v2/v2.payment.get_payout_detail?module=97&type=1) é exclusivo de vendedores cross-border; não usar para nossa loja local.
- O contrato wallet não documenta destino bancário nem relação explícita de pedidos por código de saque. Não considerar esse vínculo comprovado por data/valor, inclusive quando o saldo após saque é zero. Saques divididos, cancelados ou com eventos ausentes continuam para revisão.

## Integração
A rota GET /finance/shopee/wallet reutiliza a validação de origem, JWT Administrador, visibilidade de conta RLS, allowlist Live e credenciais server-side do leitor escrow. Habilitação independente SHOPEE_FINANCE_WALLET_ENABLED=true, além do gate financeiro existente. Não atualizar tokens nem credenciais, não escrever dados, não criar jobs, não alterar D11/OAuth. Nenhum nome de comprador, segredo ou payload bruto é retornado.

A seção existente Preparar repasse → Conferir saque oficial oferece consulta de carteira por até 15 dias e preenche código, datas e valor observados para saque com criação e conclusão, sem lançamento. A tela anterior e a importação de renda permanecem disponíveis, inclusive para comprovar destino e composição. Créditos vinculados a outra loja não entram na seleção de candidatos; créditos não atribuídos continuam sujeitos à revisão.

## Implantação
Reutilizar a revisão Finance tagueada do serviço integration-hub com zero tráfego padrão e preservar revisão D11 a 100%. Criar somente um novo config do Gateway incorporando o caminho wallet ao config ativo, preservando as cinco rotas OAuth e a rota escrow. Novo tag para a revisão Finance e apontar exclusivamente o novo caminho wallet para essa revisão; deixar o caminho escrow e os backends anteriores inalterados. Manter a mesma conta de serviço, permissões e Origin. Não adicionar Gateway ou serviço. Depois de confirmar 401 sem bearer e 204 preflight, fazer uma única consulta autenticada da Priscila de 11 a 12/12. Se API indisponível, verificar permissão e causa sem mostrar credenciais. Nenhuma captura agendada ou conciliação automática pertence a esta etapa.
