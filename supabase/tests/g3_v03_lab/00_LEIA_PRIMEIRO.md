# Financeiro G3 V0.3 — integração candidata de laboratório
**04/12/2026 | NÃO APLICAR EM PRODUÇÃO | NÃO MERGEAR COMO ESTÁ**

O pacote contém um experimento de integração, não uma migration produtiva nem uma entrega homologada. Foi escrito a partir do V0.2 fornecido, da PR #1531 e da leitura de `drizzle/migrations/0016_fin_op02_card_reviewed_residual.sql`, `StatementImporter.tsx`, `cardStatementReview.ts` e das fixtures/workflow D1 em `main`. Nenhum Git push, merge, deploy ou alteração no banco foi realizado.

## Arquivos
- `01_modelo_lab.sql`: extensão de `app_admin_capabilities`, decisão, escopo e vínculo, inclusive registro de revogação.
- `02_fluxo_lab.sql`: concessão independente, preview da solicitação, revogação, predicado com locks, status, importação ordinária e proposta residual.
- `03_preparador_lab.py`: gera `03_generated_prepare.sql` a partir da função original de 0016, em checkout local. Não altera o original. Cria uma cópia privada com a validação da proposta exata e da decisão independente. Encerra se as âncoras do código fonte mudarem. O SQL gerado deve ser inspecionado antes do teste.
- `04_endpoints_lab.sql`: decisão da revisão, preview e aplicação, endpoints experimentais com ACL restrita. Envolve os escritores existentes, mantendo suas verificações; revoga acesso aos endpoints V1 somente na transação descartável para que o teste não passe pelo caminho anterior. Não altera o produto real.
- `05_test_integrado.sql`: fixture transacional de ponta a ponta em PostgreSQL, inclui a 0016 e a integração candidata, com ROLLBACK. As identidades são sintéticas do ambiente de CI; não representam autenticação real Supabase.
- `06_G3LabControls.tsx`: componente experimental de concessão, revogação e proposta/aprovação residual. Trabalha uma linha de revisão por vez na interface.
- `07_patch_importer_lab.py`: gera um diff do importador contra as âncoras de `main` lidas nesta investigação, ou aplica o diff no checkout local com `--write`. Não envia código ao GitHub. A revisão não deve ser aplicada a uma branch de produção.

## Contrato de integração

`writer_status`: `g3_lab_writer_status` devolve contrato `fin-e3-card-v2-lab`, `account_id`, `ordinary_ready`, `residual_ready`, `authority_ready`; flags informativas, autorização revalidada no servidor. `g3_lab_import` chama o escritor `import_purchases` 0016 sem retirar seu gate. `g3_lab_propose_review` guarda a proposta sem lançar despesas. `g3_lab_review_approve` confere identidade distinta, capacidade explícita, concessão vigente, snapshot e confirmação, e chama uma cópia privada do `prepare_reviewed_residual` com a validação do corpo 0016. `g3_lab_apply` confere autorização/sessão e pedido original, então chama `apply_reviewed_residual`. Não há operação de pagamentos ou transferências.

Foi necessário criar uma tabela privada de propostas pendentes **no laboratório**: `reviewed_residuals` foi desenhada para registros já aprovados. Não reutilizar essa tabela para propostas pendentes sem revisar todas as funções consumidoras. Manter a validade de uma hora do V0.2 foi uma decisão conservadora para compatibilidade com 0012/0016, não uma decisão definitiva sobre a futura política. Não existe promoção automática de autorizações antigas.

### Jornada prevista (somente laboratório)
1. No setup de teste a fixture provisiona uma capacidade sintética `finance_g3_authorize` para uma identidade diferente da do operador. Em produção, o provisionamento inicial exigirá mecanismo administrativo oficial e verificação da identidade — não está implementado. Nenhum papel legado ganha automaticamente essa capacidade.
2. O operador autenticado seleciona o cartão e usa Solicitar escopo G3, que reaproveita `fin_e3_request_card_authorization_v1`. Obtém o código do pedido. O pedido não concede acesso.
3. A autoridade autenticada abre o importador em sua própria sessão, seleciona o mesmo cartão, informa o código e confere a solicitação. Escolhe `ordinary`, `reviewed` ou os dois, informa motivo e confirma. O protótipo registra concedente e escopo; o servidor rejeita identidade igual à do solicitante. Não há login como postgres na operação normal candidata.
4. O operador atualiza o status e importa novas compras selecionadas. Para pendência, seleciona a linha OFX, categoria, vencimento e ação new/link/date; quando aplicável informa o ID exato da obrigação de teste. A proposta retorna código e snapshot. Não grava uma despesa nessa etapa.
5. A autoridade carrega o mesmo OFX, informa o código, confere a proposta/candidatos e confirma. A UI calcula SHA-256 e confere as linhas; a RPC revalida a decisão e snapshot. A aprovação isolada não efetiva lançamento.
6. O operador informa o código da revisão, confere e usa a confirmação já existente em `StatementImporter.tsx`. O escritor residual revalida o snapshot e aplica atomicamente. Repetição via RPC devolve o recibo, sem duplicidade.
7. A autoridade original pode revogar a concessão pelo código; escritas futuras falham. Uma solicitação feita pelo próprio proprietário não pode ser aprovada por ele mesmo nesse experimento: seria necessária uma concessão legítima anterior ou uma segunda autoridade explicitamente designada. Essa decisão de produto permanece aberta. Nenhum agente recebe direitos novos automaticamente.

## Como rodar a suíte SQL — ambiente descartável
Usar checkout local revisado do repositório, com PostgreSQL de laboratório e roles do workflow existente. Nunca a URL ou credencial de produção. O caminho esperado do pacote é `supabase/tests/g3_v03_lab/`. Executar no Bash/WSL ou CI, a partir da raiz do checkout. A variável `PACOTE` aponta para a pasta extraída (ajuste apenas esse caminho).

```bash
PACOTE=/caminho/G3_V03_CANDIDATA
mkdir -p supabase/tests/g3_v03_lab
cp "$PACOTE"/*.sql "$PACOTE"/*.py "$PACOTE"/*.tsx "$PACOTE"/*.md supabase/tests/g3_v03_lab/
python3 supabase/tests/g3_v03_lab/03_preparador_lab.py . supabase/tests/g3_v03_lab/03_generated_prepare.sql
# Inspecionar o SQL gerado antes de prosseguir.
# Host e senha DEVEM ser os da instância local descartável; exemplo da CI D1.
export PGHOST=localhost PGUSER=postgres PGPASSWORD=localtest
createdb fin_e3_disposable
psql -X -d fin_e3_disposable -v ON_ERROR_STOP=1 -f supabase/tests/fin_e3_atomic_disposable.sql
PGDATABASE=fin_e3_disposable bash supabase/tests/fin_e3_legacy_coexistence_disposable.sh
psql -X -d fin_e3_disposable -v ON_ERROR_STOP=1 -f supabase/tests/fin_e3_card_session_endpoint_disposable.sql
psql -X -d fin_e3_disposable -v ON_ERROR_STOP=1 -f supabase/tests/fin_e3_card_authorization_channel_disposable.sql
psql -X -d fin_e3_disposable -v ON_ERROR_STOP=1 -f supabase/tests/fin_op02_card_reviewed_residual_disposable.sql
psql -X -d fin_e3_disposable -v ON_ERROR_STOP=1 -f supabase/tests/g3_v03_lab/05_test_integrado.sql
```

Se estiver utilizando a CI `financial-d1-schema-disposable.yml`, não recriar o banco: inserir um passo local de teste após `Reviewed card residuals and existing purchase link (rollback fixture)` usando os comandos de geração e último psql, aproveitando o banco descartável criado pelo workflow. O banco precisa estar recém-preparado; não reutilizar uma instância com fixtures residuais fora de rollback. O teste esperado, se passar: `PASS G3 V03 LAB: independent decisions, scoped writes, link, replay, revocation, zero cash`, seguido de `ROLLBACK`. Se aparecer `FAIL ...`, SQLSTATE ou erro de função/coluna inexistente, registrar o erro e não considerar a integração aprovada. `G3_LAB_ONLY` indica banco incorreto. Não desativar o guard.

## Como verificar o patch da interface
No mesmo checkout local, apenas depois de revisar o SQL:

```bash
python3 supabase/tests/g3_v03_lab/07_patch_importer_lab.py . > /tmp/g3-v03-importer.diff
# ler o diff e o componente 06; se aprovado para laboratório:
python3 supabase/tests/g3_v03_lab/07_patch_importer_lab.py . --write
git diff -- src/components/financial/StatementImporter.tsx
git status --short
npm ci
npm run build
```

Se o repositório mudou, `G3_SOURCE_CHANGED` sinaliza divergência de âncoras; reconciliar o código atual. Não aplicar à força. A compilação não prova a autorização. Para testar UI real, será preciso um ambiente Supabase/Lovable isolado com Auth e esquema de teste equivalentes; a fixture SQL acima tem Auth sintética e termina em rollback, não serve como backend de navegador. Não executar o patch apontando para o app ou projeto de produção.

## Critérios de revisão antes de qualquer merge
- Executar SQL integrado, regressões antigas E1/D1, concorrência de revogação/expiração/alterações de snapshot, ACLs de todos os endpoints e Auth real. O pacote não executou esses testes neste ambiente; PostgreSQL/psql e checkout completo não estavam disponíveis.
- Revisar fronteira de autorização com privilégios reais e RLS de contas, lançamentos, movimentos e usuários (políticas atuais amplas). O experimento preserva o contrato G3 e usa funções privadas delimitadas para as tabelas protegidas; não prova isolamento transversal, nem que outros canais de escrita estejam adequados.
- Definir mecanismo oficial de provisionamento inicial e revogação da capacidade financeira e tratamento de reativação/remoção da capacidade. O laboratório não cria RPC de autoatribuição. A autoridade inicial vem da fixture, não de login comum.
- Validar os nomes e a identidade do concedente/operador na interface real; melhorar seleção visual dos candidatos, revisão em lote, mensagens e estado após troca de arquivo. O protótipo usa UUID da obrigação e um item por proposta; não é UX homologada.
- A conferência de arquivo/digest e linhas no frontend não é validação independente do OFX bruto no servidor. Definir como o aprovador recebe e verifica o arquivo autêntico; testar a vinculação ao conteúdo exato, repetição concorrente e alterações entre preview/aprovação/aplicação. Não presumir que um hash informado pelo cliente é prova suficiente.
- Avaliar prazo da concessão (1h preservada), jornada do proprietário quando ele próprio opera, necessidade de conta delegada e identidade de agente suportada. O laboratório só aceita sessões individuais `Administrador` legacy existentes, não demonstra um agente IA com identidade delegada real. Não usar sessão de terceiro ou token de serviço como substituto.
- A migration de produção deve ser criada no ledger nativo do projeto após revisão; nomes `_lab` e guards devem permanecer neste experimento. Não mesclar esse pacote diretamente.

## Evidência de verificação local desta entrega
Python: os dois scripts compilaram (py_compile). TypeScript: transpileModule com JSX ReactJSX retornou zero diagnósticos sintáticos no componente isolado. Não houve typecheck do checkout, teste SQL executado, Auth real, teste de tela ou publicação. Não confundir verificações sintáticas com homologação.
