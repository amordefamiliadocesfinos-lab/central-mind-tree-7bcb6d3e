# FIN-RC01-D — consulta de escrow Shopee na tela do Financeiro

A conciliação econômica exibe um painel separado de escrow por pedido, consultado sob demanda. Ele não participa do cálculo da conciliação, do subtotal B5 ou do botão de registro. A ausência de dado não vira zero. Não grava recebível, repasse, caixa, movimento, liquidação ou histórico.

## Segurança e ativação

- Desligado por padrão no cliente (`VITE_SHOPEE_FINANCE_EVIDENCE_ENABLED`) e no servidor (`SHOPEE_FINANCE_EVIDENCE_ENABLED`). O Hub aceita somente a origem HTTPS configurada em `SHOPEE_FINANCE_EVIDENCE_ORIGIN` e o conjunto explicitamente admitido em `SHOPEE_FINANCE_EVIDENCE_ACCOUNTS`. Sem allowlist, nenhuma conta consulta a Shopee.
- A tela manda só o UUID do pedido e o JWT do usuário ao gateway oficial fixo. Nada de token em URL, redirecionamento ou credencial da Shopee no navegador. O Cloud Run continua privado, invocado pelo gateway com IAM. O Hub verifica o JWT encaminhado pelo gateway via RPC de papel canônico e exige Administrador; consulta pedido não excluído e conta ativa com o mesmo JWT e RLS, via chave **pública** `SHOPEE_FINANCE_SUPABASE_PUBLIC_KEY`. Não usa service role nessa leitura e não aceita loja, conta ou valor selecionado pelo cliente.
- Usa o vínculo OAuth Live lido pelo Core Bridge para aquela conta; cruza o identificador externo do cadastro quando preenchido e o shop da evidência. Token vencido, conta sem vínculo ou falha oficial deixam evidência indisponível. Não executa refresh. As chaves e a decifragem continuam no Hub com as rotinas existentes.
- O OpenAPI da PR adiciona apenas a consulta e seu preflight; não substitui as rotas existentes. Antes de publicar, comparar a configuração realmente ativa no gateway e aplicar somente o delta. Não alterar IAM nem tornar o Hub público. Ver [encaminhamento do JWT](https://docs.cloud.google.com/api-gateway/docs/oasv2-extensions).

## Contraprova antes de Live

Validar CI da revisão, e então homologar em ambiente autorizado com gateway apontado ao Hub privado, configuração de origem exata e uma única conta já validada. Verificar na tela autenticada, com Administrador e usuário negado: pedido Shopee visível, escrow segregado, pedido não visível/conta não admitida sem leitura Shopee, indisponibilidade sem impacto, consulta repetida e zero alterações em pedidos, recebíveis, movimentos e liquidação. Não habilitar cliente e servidor em Live até aprovação desta contraprova. Repasse bancário permanece fora: lote oficial, conta recebedora e crédito de identidade única; valor igual não prova conciliação.
