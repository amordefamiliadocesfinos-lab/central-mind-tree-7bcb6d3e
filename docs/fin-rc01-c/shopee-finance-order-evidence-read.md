# FIN-RC01-D — leitura de evidência Shopee no Financeiro

O leitor de servidor combina o resultado existente do Financeiro com o escrow observado em campo separado. O adaptador oficial reutilizado executa apenas GET; o leitor não altera recebível, liquidação, B5, caixa, D11 ou OAuth. O SHOP ID da evidência precisa coincidir com o vínculo canônico da conta ativa, e a credencial Live precisa pertencer à mesma conta e loja.

## Próximo gate de integração (não exposto por este incremento)

O consumidor existente é `readOrderChannelEvidence` em `src/hooks/useOrderChannelEvidence.ts`, que hoje lê o Core pelo cliente Supabase. Não importar o adaptador servidor nesse hook e não expor uma rota interna do Hub diretamente ao navegador. Antes de ligar a tela, usar um ponto autenticado de leitura que preserve as permissões do pedido e do Financeiro. O ponto deve fornecer ao leitor três dependências: leitura financeira autorizada para o pedido, resolução canônica conta/loja Live e credencial Live restrita à mesma conta/loja, com credenciais somente no servidor e sem refresh automático pela tela. Não confiar em loja, permissões, totais ou evidência declarados pelo navegador. Quando a evidência estiver indisponível, manter o resultado financeiro já calculado e registrar apenas um motivo genérico.

Verificar a integração pela consulta real do Financeiro após conectar o adaptador: acesso negado, pedido de outro canal, loja divergente, indisponibilidade, preservação de liquidação preexistente e leitura repetida sem efeito financeiro. Nenhuma nova rota, configuração, migração ou publicação é incluída aqui.

A fase bancária continua separada: repasse oficial por lote, pertencimento do pedido, conta recebedora e identidade bancária única. Escrow não é repasse nem crédito. Não usar igualdade de valor como prova e não reprocessar histórico.
