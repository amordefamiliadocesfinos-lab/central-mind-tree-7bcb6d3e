# Implantação PR #1547 (finance-agent-gateway): diagnóstico de ferramentas

## Constatações (somente leitura, 05/12/2026)
- HEAD local do projeto: 5fbd1a02. O commit 12f43a06 não existe no repositório local: a branch codex/finance-agent-gateway ainda não chegou aqui.
- drizzle/migrations termina em 0029. Não há 0030 nem supabase/functions/finance-agent-gateway no código deste projeto.
- O secret CHATGPT_FINANCE_API_KEY NÃO está configurado. Há 42 secrets, e nenhum tem esse nome.
- O sandbox tem psql com variáveis PG* do papel de execução restrito. Ele não é um runner administrativo de migrations e não deve ser usado para DDL.

## 1. Aplicar 0030 byte-exata sem gerar 0031
- Ferramenta nativa: lov_database--migration. Ela sempre cria uma migration nova e, antes dela, aplica todas as pendentes do journal. Não há modo apply-pending puro, CLI de migrator nem URL administrativa disponível.
- Para não haver 0031, não existe caminho nativo. O mínimo possível é o padrão já usado com 0024 e 0027: 0030 pendente aplicada a partir do arquivo exato, mais uma migration de contraprova (SELECT 1 ou DO de verificação), que seria a 0031.
- lov_database--migration_history, operações inspect e reconcile: registra no ledger entradas cujos objetos já existem, sem executar SQL. Não serve para aplicar.
- Pré-requisito: 0030, journal e snapshot no main deste projeto, o que exige merge ou sincronização do commit.
- Operação humana mínima, se 0031 for proibida: o proprietário aceita a contraprova como 0031, ou um administrador com acesso ao banco executa drizzle migrate fora do Lovable.

## 2. Publicar só finance-agent-gateway (verify_jwt=false)
- Ferramenta nativa: supabase--deploy_edge_functions(function_names=["finance-agent-gateway"]). Ela publica só essa função, sem frontend.
- Ela publica o código presente no sandbox, não um commit remoto. Sem merge ou sincronização prévia de 12f43a06, a pasta da função não existe aqui.
- verify_jwt=false depende do bloco [functions.finance-agent-gateway] em supabase/config.toml, que precisa vir no commit.

## 3. Smoke test list_reference_data
- Ferramenta nativa: supabase--curl_edge_functions(path="/finance-agent-gateway", method POST). O valor da chave nunca aparece.
- Bloqueio: CHATGPT_FINANCE_API_KEY não existe. O proprietário precisa adicioná-la em Configurações do projeto → Secrets. Depois, o teste precisa que o cabeçalho seja lido pela função ou injetado sem expor o valor, o que deve ser confirmado no código do PR.

## Sequência proposta (após aprovação, em modo build)
1. Proprietário: fazer o merge do PR #1547 no main canônico, ou autorizar a sincronização, e adicionar o secret CHATGPT_FINANCE_API_KEY.
2. Conferir o HEAD contendo 12f43a06, o SHA-256 da 0030, o ledger em 32 e o hash da 0029 (9695e0b6…, when 1796475194428).
3. Decidir: aceitar a contraprova 0031 pelo migrador nativo, ou aplicar externamente.
4. Publicar só finance-agent-gateway e fazer o smoke test HTTP 200.
