# Revisão da autorização financeira G3

- [x] Confirmar identidade técnica do projeto, branch e commit base.
- [x] Localizar a proposta #1544 e comparar política instalada com código integrado.
- [x] Validar a migration integrada em ambiente temporário antes de aplicação oficial: cinco testes passaram.
- [x] Aplicar a política aprovada pelo mecanismo nativo, preservando dados e histórico: 0027 exata aplicada uma vez; 0028 verifica a aplicação.
- [x] Conferir integridade: hashes de lançamentos, movimentos, contas e 29 registros anteriores preservados.
- [x] Revisar Assistente IA do painel e agente externa com query_database (ambos solicitados pelo proprietário).
- [ ] Demonstrar autorização do proprietário: bloqueado porque a sessão disponibilizada para a validação não contém session_id; implementação interrompida após falha conforme regra permanente.
- [ ] Validar operação pelos dois agentes: bloqueado pela prova autenticada anterior e pela ausência de conexão query_database disponível nesta sessão.
- [ ] Ampliar política para demais usuários autorizados e agentes: pendente de nova autorização delimitada após a falha; a #1544 cobre somente o proprietário nos cartões.
- [x] Registrar evidências e limites em docs/architecture/FIN_G3_OWNER_NATIVE_VALIDATION_2026-12-05.md e preparar commit dos artefatos oficiais.