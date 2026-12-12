# SHO-F12 — entrega consolidada R1.13.2

Destinatário: Especialista Integração Shopee 19. Backend: `xkskyutmtlhivvpfxkjg`.
Escopo: desenvolvimento e testes; implantação e homologação produtiva ainda pendentes.

## Diagnóstico e causas

Checkpoint recuperado: [Issue 1037, comentário 7657030460](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7657030460).
O checkpoint documenta início da revalidação com observação de 30,245509s e retorno 409 aos 31,367509s, com 9,986s de orçamento restante. A recuperação R1.13.1 não chegou a ser exercitada nessa tentativa. A evidência de PDF privado de 116.584 bytes sem `order_documents` vem do incidente informado pelo proprietário; não foi consultada novamente em produção nesta missão.

1. Causa real documentada: janela de leitura de 30s incompatível com rodada de 48s. A migration 0066 e seus testes aprovados foram preservados integralmente: leitura `label` até 48s; `intake`, `ship` e admissão de novas observações continuam em 30s.
2. Incompatibilidade comprovada no código: recuperação anterior comparava o objeto antigo com SHA-256/tamanho de um novo download. PDFs semanticamente equivalentes podem ter bytes diferentes; a consequência foi reproduzida nos testes. Não há evidência de que essa diferença binária tenha ocorrido no piloto real.
3. Incompatibilidade comprovada no código: o executor podia consumir todo o prazo e deixar a confirmação da fila sem reserva. Revalidações de escopo também usavam 5s fixos mesmo quando restavam menos de 5s.
4. Incompatibilidade comprovada no código: perda da resposta do commit de documento era classificada como incerteza comercial e podia levar a fila a `blocked`, apesar de a anexação ser idempotente. Não foi comprovado que o piloto esteja hoje nesse estado.
5. Concorrência: conflito no índice único era devolvido como falha sem reconhecer um registro concorrente válido. Agora o Core relê o mesmo locator antes de reconhecer sucesso.

## Fluxo e orçamento

A jornada ocorre em rodadas sucessivas do motor existente, não em uma transação única de 48s:

| Etapa | Contrato preservado/corrigido |
|---|---|
| Recepção e descoberta | Scheduler existente seleciona conta/candidato; cursores e fila existentes |
| Importação | Observação oficial, mappings e composição; commit e próxima rodada separados |
| Organização | Claim e resultado comercial existentes; não repetir envio concluído |
| Criação da etiqueta | Uma tentativa protegida; `PROCESSING` aguarda próxima rodada |
| Download | Confere pedido/pacote, estado `PROCESSED`, logística e PDF limitado a 4 MiB |
| Prepare privado | Core deriva caminho de conta/loja/pedido/pacote; se objeto existe, calcula SHA-256/tamanho dos bytes armazenados; se ausente (404), emite upload sem sobrescrita |
| Commit | Nova leitura privada e comparação exata do SHA-256/tamanho preparado; insere um documento; conflito único exige releitura da identidade |
| Confirmação da fila | Executor de etiqueta recebe até 43s da rodada de 48s; 5s reservados à confirmação; chamadas de escopo limitadas ao restante |
| Separação | Hook existente lê `order_documents`, recebe realtime e abre URL privada de 5 minutos; nenhuma conclusão física automática |

Permanece uma revalidação antes de cada escrita/upload. Não foram adicionadas revalidações a cada leitura Shopee. Lease, revisão, observação, supersessão, identidade e ACL permanecem verificadas. A reserva temporal controla o cliente e os timeouts; não transforma falha de rede/servidor em garantia de sucesso.

## Correções e arquivos

PR de continuidade: [#1668](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1668). O head original `deee2fd553fbe8a881a628c172c13a8a8ee03aea` foi integrado à main `2b3dfc68`, sem retirar o trabalho aprovado.

- `drizzle/migrations/0066_sho_f12_r1132_label_observation_window.sql`, journal e prova SQL: herdados integralmente do PR aprovado.
- `services/integration-hub/src/shopee-d11-bridge-adapter.mjs`: timeout de escopo limitado ao restante.
- `services/integration-hub/src/shopee-d11-label-executor.mjs`: fingerprint devolvido pelo Core, upload vedado na recuperação, nova tentativa de anexo idempotente sem quarentena comercial.
- `services/integration-hub/src/shopee-d11-recurring-round.mjs`: reserva da confirmação e seleção de efeito limitada ao tempo disponível.
- `services/integration-hub/src/shopee-live-label.mjs`: recuperação do objeto existente sem substituição por novo PDF.
- `supabase/functions/integration-core-bridge/index.ts` e `label-storage.mjs`: mesma ação protegida, lógica extraída e exercitada diretamente; recuperação e concorrência.
- Testes `shopee-d11-label-executor`, `shopee-d11-recurring-round`, `shof12-label-storage`, `shof12-scope-timeout`: regressões, prazos e integração.
- Este relatório e `SHO_F12_CONTRAPROVA_READONLY.sql`: entrega e verificação operacional.

## Testes e limites da prova

Resultado local final: 1.254 testes, 1.242 aprovados, zero falhas e 12 ignorados por dependência de ambiente de banco. Log integral preservado na entrega local.

Casos executados: PDF novo; órfão com download binariamente diferente; SHA/tamanho alterados entre prepare e commit; storage indisponível; PDF inválido; conta/loja erradas; pedido ambíguo; registro concorrente; persistência falha; pausa; expiração; latência modelada cruzando 30s; prazo do executor encerrado aos 43s; confirmação de 4,5s dentro de 48s; resposta perdida depois da persistência e rodada seguinte completando a fila sem novo upload/claim.

O teste integrado executa motor, executor, sincronizador e módulo real do Core. Transportes/DB são controlados; o relógio de latência é modelado. A prova SQL 0066 usa PostgreSQL descartável no CI, com 35s permitido somente para label, 49s recusado, lease estranho recusado, admissão antiga recusada e ACL preservada. O checker U03 confirmou paridade exata das 16 seções SQL. O runtime local é Node 26; o CI oficial valida Node 22 e contêiner. Os testes de banco dependentes de ambiente ausente localmente são explicitamente ignorados, não contabilizados como aprovados.

Não há homologação produtiva, download real repetido comparado nem validação visual da Separação nesta missão.

## Implantação consolidada

1. Usar o commit final do PR 1668 com os checks finais aprovados; não implantar apenas a migration isoladamente como solução completa.
2. Conferir no backend oficial o ledger existente: 0065 já aplicada, predecessor relatado id 68, SHA-256 `ae95e6e333e5ef0095e7173013421bcc290fc9d4c4f18cac2ef8fe9cd491a277`. Não reaplicar nem fabricar outro ledger.
3. Aplicar 0066 pelo método administrativo oficial já usado no projeto, com journal `when=1797029241497`. SHA-256 canônico dos 3.231 bytes LF: `2adb49e43f65da9af76810e59de78f949dade941c429430da33adf4716f92f91`. Conferir definição instalada e ACL; preservar as demais janelas de 30s.
4. Publicar o Hub desse mesmo commit, preservando configuração, quatro contas, scheduler de um minuto, secrets e flags atuais. Hub novo aceita respostas antigas do Core, inclusive fallback 503 da R1.13.1.
5. Publicar a Edge `integration-core-bridge` com `label-storage.mjs` do mesmo commit, no backend oficial. Hub antigo não entende `stored_object`; por isso a ordem Hub → Edge evita depender desse contrato durante a transição. É uma entrega única, com componentes em sequência, sem novos motores.
6. Verificar revisão/imagem e implantação Edge correspondentes ao commit; executar a contraprova abaixo. Manter a revisão produtiva anterior identificada para rollback. Se reverter o Hub, reverter primeiro a Edge para o contrato anterior. A janela SQL de label pode permanecer até decisão de rollback coordenado.

## Pendências reais e contraprova

Ainda necessários: merge, aplicação oficial da migration, publicação Hub/Edge e acesso operacional ao pedido. Esta sessão não dispõe de conexão produtiva Core/Cloud Run; nenhuma dessas ações foi declarada executada.

1. Executar o SQL somente leitura anexado, antes e depois. Identificar a conta real do pedido `261212PK7HQ4XN`, quantidade de pedidos/documentos e estado da fila. Não limpar `blocked` automaticamente: se já bloqueado, reconciliar o motivo comercial e usar o procedimento oficial de retomada.
2. Registrar previamente caminho, tamanho (esperado pelo incidente: 116.584 bytes), SHA-256 dos bytes privados e data do objeto. Não exibir PDF/URLs assinadas em logs públicos.
3. Aguardar a seleção natural do scheduler. Com tarefa Shopee já pronta, não reenviar organização nem criação de documento. Verificar prepare reconhecendo objeto existente, commit e um único `order_documents`, com mesmo caminho e tamanho armazenado.
4. Confirmar que o SHA-256 do objeto permaneceu igual antes/depois, sem sobrescrita, e que não houve novo claim/efeito comercial. Se o novo download tiver hash diferente, registrar ambos de forma privada como evidência; o hash canônico continua sendo o objeto armazenado.
5. Confirmar fila de integração `complete`, lease encerrado e PDF disponível/abrindo na Separação com usuário operacional. A separação física deve permanecer no estado anterior.
6. Repetir com um pedido novo elegível: recepção, importação, organização, tarefa, READY, download, upload privado, documento, fila e abertura na Separação. Não forçar repetição de efeitos já concluídos.
7. Só declarar homologação após os dois casos reais. Falha de infraestrutura permanece pendente para nova rodada; incerteza na criação comercial continua exigindo reconciliação.
