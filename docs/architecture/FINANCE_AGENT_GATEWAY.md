# Gateway autenticado do agente financeiro

Implementação sobre a main que já contém 0027–0029. As migrations 0030 e 0031 foram registradas no ledger de produção pelo fluxo nativo Lovable Cloud; os smoke tests do endpoint retornaram 401 sem credencial e 200 com credencial, com os cinco campos de list_reference_data. O destino em `openapi-finance-agent.json` vem de `supabase/config.toml`: `xkskyutmtlhivvpfxkjg`. Confirme que esse projeto é o backend financeiro esperado antes de publicar; para outro destino, ajuste `servers[0].url`.

## Contrato

`POST /functions/v1/finance-agent-gateway`, JSON `{ "action": "...", "payload": {...}, "idempotency_key": "..." }`. Valores monetários são strings positivas com duas casas decimais, por exemplo `"528.88"`. IDs são UUIDs. Datas são `YYYY-MM-DD` válidas. Campos desconhecidos são rejeitados. Corpo máximo: 256 KiB.

| Ação | Payload | Resultado |
| --- | --- | --- |
| `list_reference_data` | `limit?`, `offset?` | Contas/cartões ativos com `owner_ready`, categorias ativas e obrigações abertas com pedido/parcela. A paginação aplica-se às obrigações. |
| `query_uncategorized` | `from_date?`, `to_date?`, `account_id?`, `limit?`, `offset?` | Lançamentos ativos sem categoria; período filtra `due_date`; inclui data importada quando houver. |
| `batch_update_categories` | `items: [{transaction_id, category_id, context?}]` | Valida todas as categorias e tipos antes de atualizar; uma transação para todo o lote. Máximo 300. |
| `create_transaction` | `account_id`, `category_id`, `type: pagar/receber`, `description`, `amount`, `due_date` | Cria uma obrigação não paga em conta ativa não cartão, sem movimento de caixa. |
| `link_card_obligation` | `account_id`, `file_name`, `file_digest`, `items: [{transaction_id, category_id, source_date, due_date, amount, description, external_id}]` | Prepara/aplica revisão G3 de vínculo; máximo 100. Retorna recibo G3, IDs, hashes, `new_count=0`, `affected_count`. |

Paginação padrão 100, máximo 500, ordenada por vencimento e ID. Avance `offset` até receber menos que `limit`; alterações concorrentes podem exigir reiniciar a consulta. Contas e categorias vêm completas. Obrigações referenciadas por pedido, como PC-00046, são identificadas por `internal_purchase_number`, `purchase_order_id` e `purchase_installment_number`; envie o `id` da obrigação exata como `transaction_id`.

`idempotency_key` é obrigatória para criação e vínculo e opcional para categorização. Sua unicidade abrange todas as ações do proprietário: a mesma chave com outra ação ou payload gera 409. Repetições válidas devolvem o recibo salvo com `replayed=true` sem nova mutação/auditoria. A capability é verificada antes inclusive de um replay. Não remova recibos se precisar preservar a proteção histórica.

Vínculo exige a evidência OFX real: nome, SHA-256 do arquivo e FITID em `external_id`. O servidor calcula os hashes canônicos. Não invente esses dados. A obrigação deve existir, estar ativa, não paga, sem conciliação ou movimentos, com valor e vencimento compatíveis; pedido e parcela permanecem os existentes. O caminho não cria pedido, não parcela, não muda vencimento e não baixa pagamentos. Categorização não altera fatos liquidados nem importações `extrato_cartao`, para preservar a revisão G3. Compras de cartão não usam a criação genérica.

## Autorização e transação

A Edge Function aceita Bearer ou `x-api-key`, nunca ambos. Valida a chave do ambiente com comparação dos digests SHA-256 sem saída antecipada por prefixo. A chave deve ter pelo menos 32 caracteres. Sem credencial válida: 401; sem configuração: 503.

Somente o servidor conhece `SUPABASE_SERVICE_ROLE_KEY`. Ele chama `public.finance_agent_dispatch_v1` com o proprietário fixo `701c0612-a2da-4a8e-b9f1-4322d801ca8c`. O RPC concede EXECUTE somente a `service_role` e exige o papel SQL efetivo de entrada `service_role`; nem proprietário autenticado no navegador recebe esse RPC. Também verifica Auth não anônimo, vínculo administrativo ativo/legacy e capability `finance_g3_owner` ativa e não revogada, bloqueada com `FOR SHARE` até o commit.

As funções internas `agent_prepare_owner_residual` e `agent_apply_reviewed_residual` preservam os algoritmos da 0027 e recebem actor explícito. Não fabricam JWT, sessão Auth ou `auth.uid()`. `session_admin`, os RPCs de navegador e seus grants permanecem iguais. Revisões do servidor usam `session_id=NULL`, exigindo capability de proprietário; as funções de navegador exigem correspondência da sessão e não podem aplicar essas revisões.

Cada RPC é uma transação PostgreSQL. A validação, mutação, auditoria e recibo são atômicos. Locks de tabela seguem o padrão G3 `NOWAIT` e incluem categorias, impedindo desativação concorrente durante a validação. Uma revogação concorrente da capability espera a transação autorizada atual; operações seguintes falham. Chaves iguais usam advisory lock transacional antes da consulta ao recibo. Locks ocupados/deadlocks/serialização devolvem 409; retente com a mesma chave e conteúdo. Falhas não deixam mutação ou auditoria parcial.

`finance_agent_private.actions` tem RLS, sem grants para anon/authenticated/service_role; acesso é somente pelo código definer. Grava horário, actor, ação, hash da solicitação, resumo mínimo (contagem/conta), quantidade afetada e recibo. `context` não é persistido como texto livre. SQL arbitrário, DELETE e DDL não fazem parte das ações. O erro HTTP não contém SQL, chave ou payload interno.

## Testes

Requer Deno 2.9.6 ou compatível. Dependências têm versão fixa e lockfile. Na raiz do repositório:

```powershell
deno task --config supabase/functions/finance-agent-gateway/deno.json test
deno task --config supabase/functions/finance-agent-gateway/deno.json check
```

São 11 testes: oito de handler, um cenário de integração SQL com várias contraprovas e dois de contrato (OpenAPI 3.1 e journal/snapshot Drizzle). PGlite executa SQL real das migrations 0011, 0012, 0016, 0027, 0029 e 0030 sobre fixture sintética e instala o guard de compras observado no teste Core existente: 401, dono incorreto, capability revogada, atomicidade de categorias, criação/duplicidade, vínculo G3 incompatível e válido, replay, ACL e auditoria. Verifica ainda que sessão/JWT de navegador não foram criados e que pedido/parcela/vencimento/caixa não mudam. Não é clone completo dos triggers de produção nem validação de concorrência entre processos ou do endpoint publicado; execute smoke tests em staging antes da ativação. Mudanças futuras nos algoritmos G3 devem atualizar também suas variantes internas de servidor e os testes.

## Deploy

No Lovable Cloud gerenciado, utilize a esteira nativa de migrations e deploy seletivo, com o secret configurado na interface privada. A rota CLI abaixo é alternativa somente quando houver acesso administrativo direto ao mesmo backend; não crie outro projeto ou ledger. A migration 0031 verifica os objetos da 0030 e a preservação da 0029. Não reaplique migrations já registradas.

Use a cópia que inclui todos os arquivos deste pacote. Requer Deno, Node/npm para executar o CLI, credencial de administração do Supabase e URL administrativa **do mesmo banco** para a migration. O código usa o ledger Drizzle, não o ledger de `supabase/migrations`. O snapshot vazio segue o padrão existente até 0029 (`drizzle/schema.ts` deliberadamente vazio); não rode `drizzle push` para esta alteração.

Os comandos e flags abaixo foram conferidos com `supabase 3.5.0 --help`, `functions deploy --help` e `secrets set --help`.

```powershell
$env:DO_NOT_TRACK = '1'
$financeProjectRef = 'xkskyutmtlhivvpfxkjg'
npx --yes supabase@3.5.0 login
```

Disponibilize `LOVABLE_DB_MIGRATION_URL` no ambiente por seu gerenciador de segredos. Não cole a URL em chat ou a versione. Confira o histórico do banco e aplique somente as migrations pendentes 0030–0031:

```powershell
deno run --config supabase/functions/finance-agent-gateway/deno.json --frozen --allow-env --allow-net --allow-read scripts/deploy-finance-agent-migration.ts
```

O runner exige a cadeia exata de hash/timestamp da 0029 até a última entrada registrada (0029, 0030 ou 0031). Aplica somente as migrations pendentes e confere o ledger após o migrator; com ambas registradas, é no-op. Divergência interrompe antes de mudar schema. Se a plataforma usa outro schema/tabela para seu ledger, adapte a consulta ao ledger real após verificá-lo; não crie uma segunda história nem aplique SQL manualmente para contornar essa checagem. O runner usa o migrator Drizzle para registrar SQL e histórico na mesma transação. Outros deployments devem respeitar a janela de migration e o mesmo lock de implantação.

Gere a chave no ambiente do operador e envie via arquivo temporário:

```powershell
$financeApiKey = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
$financeSecretFile = [IO.Path]::GetTempFileName()
try {
  [IO.File]::WriteAllText($financeSecretFile, "CHATGPT_FINANCE_API_KEY=$financeApiKey`n")
  npx --yes supabase@3.5.0 secrets set --remote=$financeProjectRef --env-file $financeSecretFile --yes
  if ($LASTEXITCODE -ne 0) { throw 'Falha ao configurar o segredo' }
} finally {
  Remove-Item -LiteralPath $financeSecretFile -Force
}
npx --yes supabase@3.5.0 functions deploy finance-agent-gateway --remote=$financeProjectRef --no-verify-jwt --use-api --yes
if ($LASTEXITCODE -ne 0) { throw 'Falha ao publicar a função' }
```

`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` são fornecidas no ambiente hospedado das Edge Functions. `verify_jwt=false` é necessário para aceitar o Bearer próprio: a autorização fica integralmente no handler. A rota REST chamada pelo servidor continua exigindo o service-role válido. Referência oficial: [autenticação de Edge Functions](https://supabase.com/docs/guides/functions/auth).

Em staging, confirme a rejeição 401 e faça a leitura autenticada (não muda dados):

```powershell
$financeUrl = "https://$financeProjectRef.supabase.co/functions/v1/finance-agent-gateway"
$financeBody = @{ action='list_reference_data'; payload=@{limit=10;offset=0} } | ConvertTo-Json
$financeRejected = $false
try { Invoke-RestMethod -Uri $financeUrl -Method Post -ContentType application/json -Body $financeBody } catch {
  if ([int]$_.Exception.Response.StatusCode -ne 401) { throw }
  $financeRejected = $true
}
if (-not $financeRejected) { throw 'Gateway aceitou chamada sem chave' }
Invoke-RestMethod -Uri $financeUrl -Method Post -ContentType application/json -Headers @{Authorization="Bearer $financeApiKey"} -Body $financeBody
```

Importe `openapi-finance-agent.json` nas Actions. Selecione autenticação **API Key → Bearer** e transfira `$financeApiKey` pelo fluxo privado de configuração de credenciais. Nunca use `SUPABASE_SERVICE_ROLE_KEY` nas Actions. O schema já usa o endpoint configurado neste repositório; ajustar `servers` é necessário somente se o destino mudar. A operação mista está marcada `x-openai-isConsequential=true` porque contém escritas. A importação real na interface das Actions não foi executada nesta entrega.

Após salvar a chave no gerenciador de segredos e nas Actions, remova a variável da sessão (`Remove-Variable financeApiKey`). Para desativar imediatamente a API, remova/rotacione `CHATGPT_FINANCE_API_KEY` ou revogue a capability pelo fluxo administrativo existente. Preserve a tabela de auditoria. A publicação e a leitura autenticada em produção foram comprovadas pelos smoke tests do proprietário. A aprovação da revisão final e o merge devem ser registrados no PR #1547; a configuração da Action permanece uma etapa separada.
