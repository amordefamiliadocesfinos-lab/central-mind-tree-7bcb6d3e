# Financeiro G3 — aplicação e limite da contraprova

## Escopo e identidade

- Projeto técnico conferido: 1720a410-34cd-4410-995c-8c92c7edf16b; branch main.
- Base local: 459111b882c800d6a543f379f915ac53e9385095, descendente do merge #1544 296c100ee18f8bacd5ebaabb2f3f3538309a8cc7. O commit base acrescenta somente uma linha nos tipos gerados.
- Histórico local contém merges do repositório canônico central-mind-tree-7bcb6d3e; o remote do sandbox é o espelho privado Lovable. Não foi feita consulta GitHub externa, fetch ou confirmação de sincronização remota.
- Banco oficial confirmado pela ferramenta de informações do projeto antes das consultas e da migration.
- O proprietário solicitou análise e operação tanto pelo Assistente IA do painel quanto por agente externa usando query_database.

## Achados

- A #1544 contém migration 0027 integrada, inicialmente ainda pendente no banco. Sua designação explícita cobre somente o proprietário confirmado, sem expiração recorrente para compras ordinárias de cartão e revisão explícita de vínculos/datas. Não concede autoridade a todos os usuários autenticados nem a agentes externos.
- #1418, #1419 e #1421 introduzem escritor de compras, vínculo com sessão válida e canal separado de solicitação/aprovação temporária. #1515 introduz revisão residual protegida. Esses merges e fontes estão disponíveis no histórico local.
- #1526, #1531, #1540 e #1541 não foram localizadas como PRs no histórico disponível; seu conteúdo e CI não foram confirmados externamente. Não se presume equivalência com outras propostas.
- Antes da aplicação, somente fin_e3_card_private existia entre os schemas financeiros privados. Não estavam instalados fin_e3_operations_private, suas autoridades temporárias, suas exigências de TOTP por operação, cut_state/cut_permits ou triggers GR01. Esses mecanismos existem como candidatos no código, mas não foram instalados por esta execução.
- As políticas existentes dos lançamentos, movimentos e contas não impunham autorização G3 para CRUD comum; não foram ampliadas nem removidas. Foram preservados os triggers financeiros existentes, incluindo proteção de compras e pagamentos cancelados e atualizações de saldos/baixas.
- O Assistente IA contém caminhos legados de criação, atualização, exclusão e baixa, além do coordenador e descoberta de especialistas; sua capacidade de execução não pode ser certificada pela mera descrição do chat. Não foi alterado ou publicado.
- Não há conexões disponíveis para este agente na listagem oficial desta sessão. A descoberta de MCPs por query_database não encontrou um app. Isso não prova ausência da conexão na sessão de uma agente externa do proprietário. Não foi criado endpoint SQL irrestrito, identidade substituta ou acesso anônimo.

## Validação descartável

Clone separado em /tmp, PostgreSQL local independente, dados somente fictícios. Passaram:

1. fin_e3_atomic_disposable.sql.
2. fin_e3_card_session_endpoint_disposable.sql.
3. fin_e3_card_authorization_channel_disposable.sql.
4. fin_op02_card_reviewed_residual_disposable.sql.
5. fin_g3_owner_policy_disposable.sql.

A prova G3 verifica designação exclusiva/idempotente, ausência de reativação após revogação, importação sem aprovação temporária, replay sem duplicação, revisão/vínculos/datas, recibo com autoridade, revogação e ausência de alteração de caixa.

## Aplicação oficial sem duplicar o SQL

A ferramenta nativa cria uma migration e aplica todas as pendentes em ordem. Foi fornecido à ferramenta somente um DO de contraprova, gerando 0028. A migration 0027 já integrada foi aplicada pelo migrador a partir do arquivo existente, sem transcrever seu SQL e sem uma segunda cópia de aplicação.

| Arquivo | Ledger | SHA-256 |
| --- | --- | --- |
| drizzle/migrations/0027_fin_g3_owner_policy.sql | 30 | 6e80f849d32d66a0f01d555792549f6e0bc369682da0104f2b67b22597694832 |
| drizzle/migrations/0028_fin_g3_apply_pending_0027_verified.sql | 31 | 8c00d24348f80008f2ddaedd4c886707fa494ba61c4af8fecaf05738ed59d691 |

O DO verificou dez corpos de funções por md5 extraído mecanicamente da 0027, o ledger exato, a designação ativa do proprietário e os hashes financeiros/históricos. A leitura posterior confirmou todos os dez corpos. A 0027 ficou byte-exata.

A wrapper pública de revisão é INVOKER; os escritores/status/preview previstos são DEFINER; helpers de autoridade/snapshot são INVOKER. Search path restrito preservado. Anon e service_role não receberam EXECUTE nas dez funções verificadas. Authenticated acessa somente os canais previstos. A ferramenta acrescentou seu grant gerenciado de execução na wrapper pública; esse grant foi observado, não foi emitido pelo SQL submetido nem alterado manualmente.

Constraint fin_g3_review_authority_kind validada. RLS e políticas existentes não foram desabilitadas. O esquema de histórico de revisões admite autoridade permanente do proprietário e preserva o caminho legado.

## Dados preservados

| Evidência | Antes e depois |
| --- | --- |
| Lançamentos | 1886; md5 9d4e78b2eef4e0318c09f80cdba2132f |
| Movimentos | 1707; md5 6a7d3f1fa9eb223e0edb7b2d845a3a9d |
| Contas completas, incluindo saldos | md5 6eba8e0391c9774d490c686e0b1f47d6 |
| 29 registros anteriores do ledger | md5 ad16fd16639d3955768e6dfbfc48f68c |

Única linha de autoridade adicionada: designação do proprietário explicitamente prevista na 0027. Nenhum lançamento, movimento, conta, saldo ou aprovação de operação foi criado/modificado. Tipos foram regenerados automaticamente pela ferramenta; config não mudou.

## Falha na sessão real — parada obrigatória

A sessão disponibilizada por lovable auth-session --self abriu /financeiro e foi validada pelo Auth como a identidade do proprietário. Contudo, consultas reais à RPC de status para os três cartões ativos retornaram owner_ready=false, ordinary_ready=false e ready=false, sem erro de transporte.

Diagnóstico somente leitura: o token disponibilizado para a contraprova possui role authenticated e subject do proprietário, mas **não contém session_id**. Há 14 sessões válidas registradas para o proprietário no banco. O helper session_admin exige associação da sessão assinada a uma dessas sessões; ausência da claim faz a elegibilidade retornar false. Não se inventou session_id nem se substituiu essa prova por um SELECT administrativo com identidade fabricada.

Conforme regra permanente de parar após falha de teste, não houve correção adicional da sessão, flexibilização de autenticação, novas migrations, publicação ou teste mutante em produção depois desse resultado.

**Caminho autenticado de escrita: NÃO VERIFICADO. Operação pelos dois agentes: NÃO VERIFICADA. Acesso amplo aos demais usuários: NÃO IMPLEMENTADO.**

Próxima etapa depende de autorização delimitada para tratar essa divergência de autenticação e de uma conexão verificável da agente externa. A instalação bem-sucedida da #1544 e os testes descartáveis não são prova de operação real pelo proprietário.