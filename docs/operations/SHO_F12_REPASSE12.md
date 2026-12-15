# SHO-F12 • repasse parcial ao Especialista Integração Shopee 19

Base 664dc0e76ae86ca79b29d026f0e791ea2b6725d3, incluindo CRM #1669. Hub b7255de. Nenhuma operação produtiva. Referências recuperadas em 14/12/2026 incluem #1373, #1655, #1658, #1665, #1668, #1670, #1671 e oito checkpoints da #1037 até 7702210897. O estado produtivo aqui é o informado nesses registros.

## Mudança e limites

A rodada já reaproveita uma reconciliação por lease. No executor ship, a leitura imediatamente anterior ao preflight repetia a validação inicial sem espera intermediária. A primeira leitura validada alimenta o preflight. Permanecem as validações antes do claim e depois dele, com timeout condicionado ao saldo. Mantidos os limites 30/48 s, a prova fiscal e a exigência de dropoff simples. Retirada pelo comprador (261213QAXKVF5V) fica fora desse caminho.

O guard agora aguarda a última validação antes de registrar fetch_invoked. pre_transport_exception sinaliza recusa local, transport_exception ou response_read_exception exigem reconciliação, http_rejected/shopee_error indicam resposta negativa e api_acknowledged indica aceite. acknowledged_unconfirmed sinaliza aceite sem confirmação Core. O log indica a fronteira da chamada, sem provar entrega na rede. O banco continua distinguindo claimed, uncertain e succeeded. Falta persistir a etapa detalhada. Não liberar claims por log ou silêncio.

Em 502/503/504 da confirmação interna, com pelo menos 1500 ms restantes, o adaptador repete uma vez resolveEffect com os mesmos identificadores, hash e resultado, reservando 1 s do saldo para encerramento. O contrato resolve_shopee_d11_effect prende conta, lease, revisão, observação e tentativa. Só resolved/already_resolved com estado esperado confirma. A primeira tentativa ainda pode consumir 5 s. Persistindo falha, conservar bloqueio. Nenhuma repetição de claim, POST ou criação de documento. Preservado tratamento R1.13.2 de objeto existente e conflito.

## Evidência reproduzível

Windows, Node 26.14, em services/integration-hub, executar `node --test tests/*.test.mjs`. Resultado final 1259 casos, 1247 aprovados, zero falhas, 12 ignorados por exigirem bancos específicos e psql ausente (E2.3–7, C4, G3 e G654). Os dois novos testes falharam na primeira execução sem a implementação e passaram após a mudança. A primeira execução do comparativo exigiu restaurar supabase/functions/_shared na cópia base.

Para simular, usar SHO12_BENCH=1 com `node --test --test-name-pattern="synthetic D11 burst" tests/shopee-d11-ship-executor.test.mjs`. Copiar apenas esse teste para a base intacta e repetir. SHO_F12_BENCH12.txt contém 16 linhas base e 16 candidatas, com volume, contas, leituras effect.scope no executor, POSTs simulados, interrupções antes de claim, ms totais e p50/p95/p99 em ms. Pico inicial com metade dirigida à primeira conta, alternância pelo teste e interrupção a cada 50 entradas. Fila sintética esgotada em todos os casos, um POST por execução bem-sucedida. Identidades de pedido simuladas repetidas em fixtures isoladas. Sem prova de justiça do seletor real, unicidade entre jornadas ou vazão diária.

|Pedidos em quatro contas|Leituras antes|Depois|ms antes|ms depois|
|---:|---:|---:|---:|---:|
|100|400|300|281,14|54,50|
|400|1600|1200|157,25|50,93|
|1000|4000|3000|247,84|68,74|
|2000|8000|6000|406,31|138,46|

Ganho determinístico de 25% apenas nessas leituras. Tempos de uma execução por cenário, sujeitos a carga concorrente, aquecimento e transporte simulado. Custo unitário futuro = custo atribuível de Cloud Run, banco, rede, armazenamento e logs na janela dividido por jornadas únicas completas. Billing, CPU, chamadas reais por etapa, ciclos vazios, recuperação e throughput ponta a ponta pendentes.

PostgreSQL 16 local descartável exclusivo em 127.0.0.1 porta 55582, usuário postgres, pg 8.23.1 disponível em NODE_PATH. Executar `node tests/sho12-pg.cjs` em cluster novo e descartar o cluster após uso. Cria banco e roles de fixture. 16 concorrentes, uma lease por geração, 15 busy iniciais, lease antiga recusada, uma tentativa documental e confirmação repetida já resolvida. SQL de inventário validado após corrigir ID ausente na fixture. Cenário análogo ao PDF de Priscila com metadados sintéticos, sem baixar bytes. Cobertura das primitivas históricas, não da cadeia completa U03/0067. Servidor encerrado.

## Inventário e recuperação supervisionada

Executar sql/SHO_F12_INVENTARIO_12.sql e sql/SHO_F12_CONTRAPROVA_READONLY.sql sob autoridade de leitura. Comparar com 24 pendentes e 78 bloqueados às 11h26 BRT. Preservar conta, pedido, pacote, revisão, tentativa e hash. Revalidar estado oficial e Core imediatamente antes de qualquer intervenção futura. Inventário local não autoriza escrita.

* 62 worker_lost_requires_review. A 0065 coloca candidato de worker expirado em quarentena. Verificar lease, pedido canônico, efeito, documento e estado externo. Sem prova suficiente, manter revisão. Para ativo sem efeito, falta procedimento transacional de retomada com fencing.
* 8 cycle_intake_blocked. Conferir conta/item/modelo e composição exata, histórico e multiplicadores. A suíte cobre PS1, modelos reutilizados, T30/T40 e composições canônicas. Falta comparar o cadastro integral das quatro contas. Não inferir por SKU.
* 6 d11_effect_requires_review. Reconciliar pacotes na Shopee antes de qualquer decisão, inclusive os quatro 409. Enviado ou organizado dispensa novo envio. Para PDF existente, verificar objeto privado, bytes, SHA-256, pacote e documento único. Em 261212PK7HQ4XN conferir também a conclusão da fila. Duplicidade ou divergência exige revisão. Sem sobrescrita.
* 2 deleted_order_reconciliation. Preservar exclusão. Cancelados e finalizados seguem tratamento terminal oficial. Histórico incompleto fica separado dos ativos. Não há UPDATE de desbloqueio nesta entrega.

## Implantação futura e continuidade

Rotas consultadas em generalKnowledge.ts e operationalCommands.ts, NUC-KDG e NUC-EF. Revalidar no Núcleo antes de executar. Sem nova migration, Edge v112 preservada. Conferir ledger 0067 id 70, timestamp 1797029241498, SHA-256 e7c526bdf06c670f14e3e7a377ce3cca1fe48aa5cb1b852e2ec1838e538d2278 e função 9a66332ff11c75713991a6cc97371c5f9f15f0e6739caf38d7589cef1b72f66b. Verificar ACL somente service_role entre os papéis da API.

Após revisão, CI e autorização, construir do SHA aprovado pela raiz com services/integration-hub/infra/gcp/cloudbuild.yaml e _IMAGE imutável. Registrar digest novo. Publicar por digest sem tráfego em painel-central-integration-hub, southamerica-east1, integration-hub. Comparar especificação, saúde, Core e recusa anônima 403. Sob supervisão, promover gradualmente e repetir inventário, comparar erros, claims e latências. Em divergência ou duplicidade suspender promoção e restaurar tráfego e tag para integration-hub-r1133-ea461de9a9bb, sha256:d9685c2235a27dc93c30505dcacab765fd22e7403161cf688727a3e030ccf6bd. Preservar tentativas e reconciliar em curso.

Próxima ação de engenharia é provar classificação durável e recuperação sob U03 em PostgreSQL completo. Permanecem pendentes lotes adaptativos 3+3, prioridade por prazo, justiça sob demanda real, quotas, isolamento e paralelismo. Uma lease seleciona um candidato e o recibo vincula um efeito. Aumentar contador não resolve essas dependências. Manter Live Shadow sem escritor, deduplicação e Scheduler de descoberta. Antes de mudar dispatch, comprovar perda, omissão e reordenação de eventos, quotas e habilitações Push. Sem adoção de Cloud Tasks ou Pub/Sub. Sem homologação produtiva.
