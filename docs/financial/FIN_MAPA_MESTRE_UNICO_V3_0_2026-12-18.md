# FIN — MAPA MESTRE ÚNICO V3.0 | 18/12/2026

**Autoridade:** Proprietário — Painel Central / Amor de Família. **Responsável único:** Especialista Financeiro. **Finalidade:** continuidade consolidada de planejamento, desenvolvimento, execução, conciliação e auditoria financeira. **Origem da transferência:** [issue FIN-OP #1825](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1825). **Estado:** documento operacional de continuidade; não substitui a aprovação e o registro autenticado AC-01/AC-02 no Núcleo, nem homologa operações pendentes.

## 1. Fontes e hierarquia preservadas

1. [MAPA MESTRE FINANCEIRO E FISCAL V2.1 CONGELADO](../architecture/MAPA_MESTRE_FINANCEIRO_FISCAL_V2_1_CONGELADO_2026-11-27.txt): **fonte normativa de escopo**. Preservar F1–F6, Fiscal com fronteira própria e E1–E6/72 etapas; este registro não revoga, reclassifica nem reinicia o mapa congelado.
2. [FIN-OP #1825](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1825) e [MP-F01 #1803](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1803): **inventário de transferência e evidências de execução**; FIN-01–06, MP-F01/02/03.5/05 continuam com seus códigos e histórico.
3. Mapas [FIN-UX09](FIN_UX09_FECHAMENTO_MAPA_OPERACIONAL_2026-12-15.md), [FIN-UX12](FIN_UX12_FECHAMENTO_MAPA_ANALISES_2026-12-15.md), [FIN-UX13](FIN_UX13_MAPA_MINIMO_CENTRAL_FINANCEIRA_MULTICONTEXTOS.md), FIN-UX14 e FIN-UX14.1–14.4: **patrimônio aprovado por recorte**, não criar mapa concorrente. PRs [#1821](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1821) integrada e [#1822](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1822) aberta na revisão deste documento.
4. [OPE-CAN01 #1788](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1788) e [aceite de fronteira FIN-OP #7820991252](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1820#issuecomment-7820991252): delimitação de Operações, Motor Econômico e Financeiro.

**Regra de prevalência:** contrato financeiro existente e mapa V2.1 congelado > mapa operacional por frente > checkpoints com data e evidência. Uma fotografia histórica nunca substitui leitura corrente do Core. Nenhuma marcação de CI/merge presume publicação, homologação visual, conciliação ou saldo bancário atual.

## 2. Missão única e separação de responsabilidades

**Financeiro**: contas, saldos registrados, obrigações, importação e conciliação de extratos, cartões, salários financeiros, revisão histórica, recebíveis, liquidações e estornos monetários; integração de marketplaces por loja/pedido/operação, bruto, tarifas/comissões, subsídios, frete financeiro, líquido, previsão, crédito, auditoria e fornecimento de evidência ao Motor Econômico B4/B5/B6. Fiscal permanece sob fonte/autoridade competente, conforme V2.1.

**Operações**: OPE-ML01 homologação física PDF/impressão/scanner/separação/estoque/expedição; OPE-ML02 Jornada SKU/mappings; OPE-ML03 identidade do pedido na transição PDF→Hub, reentrada e efeitos operacionais; OPE-ML04 destinatários/CRM com sua autoridade. OPE-CAN01 é dono dos fatos operacionais e do resolvedor de custos canônicos; Financeiro fornece fatos monetários auditáveis sem duplicar B4/B5/B6.

**Contratos:** obrigação ≠ movimento ≠ recibo ≠ saldo observado; nominal ≠ bruto ≠ líquido ≠ caixa; vencimento ≠ competência ≠ movimento; transferência entre contas não cria receita; pedido/etiqueta/PDF não prova repasse; quitação histórica não produz movimento. Respeitar autenticação, contexto/RLS, idempotência e evidências originais. Não reconstruir motor, tabelas ou fontes de verdade paralelas. GitHub First, MET1 para migrations, Lovable Cloud oficial (projeto 1720a410-34cd-4410-995c-8c92c7edf16b; backend xkskyutmtlhivvpfxkjg), sem Builder.

## 3. Inventário unificado e correspondência ao V2.1

| Frente original (preservada) | Vinculação sem duplicação | Estado comprovado / pendência |
| --- | --- | --- |
| **FIN-01 — Contas bancárias** | F1/F3; E1.6, E3.5–6, E4.4, FIN-UX14 | Organização já realizada; checkpoint **17/12: nove contas, R$ 7.561,27**, soma registrada histórica, **não saldo atual conferido**. Revalidar por conta, datas, observações e diferenças antes de afirmar posição. |
| **FIN-02 — Extratos/conciliação** | F1/F3; E3.5–6 | Parcial. Completar períodos faltantes e classificar identidade por conta, instituição, extrato, FITID/operação e evidência; verificar repetidos, conciliar lançamentos e diferenças sem reimportar. Preservar histórico e recibos. |
| **FIN-03 — Obrigações históricas** | E1.4–6, E3.2, E3.9 | Parcial. Preservar quitações de compras e de recebíveis por trilhas homologadas; saldo pago por histórico não significa novo dinheiro. Verificar exceções e registros restantes, sem recriar operações concluídas. |
| **FIN-04 — Cartões** | F1/F3; E3.7, FIN-UX14.1 | PR **#1798 integrada**; aceite visual ainda pendente e diferenças históricas de **R$ 0,02 por cartão** não ajustadas. Auditar antes de lançar correção. |
| **FIN-05 — Salários** | E3.3, E1.6, E3.15; interface Produção | Fechamento 01–15/12 **concluído na rotina**: 140 fontes, uma apuração, 29 vínculos, 24 antecipações R$ 1.274,68 e **cinco obrigações restantes R$ 3.797,57**; PR #1784 e migration 0092 homologadas. **Pagamento das cinco obrigações não confirmado** no repasse. Não refazer apuração nem criar cinco obrigações manualmente. |
| **FIN-06 — Auditoria consolidada** | E1.6/E1.9/E1.10; F3/F4 | Pendente: reconciliação de pagar/receber, movimentos, contas/saldos, cartões, salários, duplicidades, fontes e integridade; materializar contraprovas por recorte. |
| **MP-F01 — Mercado Livre** | E3.1/E3.9/E3.12, E4.8, E5.5–6 | **Frente ativa prioritária.** Cinco lojas Adão ML-001, Viviane ML-002, Priscila ML-003, Neto ML-004, Rafaela ML-005. PR #1805, migration 0099 e 12 regularizações históricas **R$ 853,33**, sem novos movimentos, preservadas. Não executar lote novamente. |
| **MP-F01.6.1** | MP-F01 / FIN-06 | Diagnóstico concluído; fotografia **41 recebíveis R$ 1.050,52**, 36 genéricos R$ 963,92 (31 principais R$ 610,12 + cinco exceções R$ 353,80) e cinco com loja R$ 86,60; **reconsultar** antes de escrever, valores nominais. |
| **MP-F01.6.2** | MP-F01 / FIN-02 | Em andamento: 31 registros confirmados por consulta; cruzamento_marketplace_candidatos.csv e ZIP EXTRATOS_GERAIS_ORGANIZADOS_AUDITADOS.zip como insumos a reabrir e validar. Apenas correspondências únicas por evidência; isolar ambiguidades. PED-00213/216/217/218 e PDFs 68/70/71/72 não tiveram conteúdo comprovado; PED-00549/619 concorrem pela mesma venda Neto 2000020066076748. Não duplicar. |
| **MP-F01.6.3** | MP-F01 / E3.9 | Cinco exceções **PED-00226/00357/00364/00367/00468**, devoluções/estornos e créditos efetivos; 0099 não se aplica automaticamente. Anotações existentes não constituem baixa. |
| **MP-F01.6.4** | MP-F01 / E5.5–6 | Reconstruir bruto/tarifas/subsídios/frete/líquido/liberação por loja, anúncio, operação e vigência; evidência para B4/B5/B6 sem segunda apropriação. |
| **MP-F01.6.5** | MP-F01 / FIN-02 | Seis operações já creditadas **R$ 48,67**: 189836767988 (12,31), 192507592044 (7,16), 189357787028 (8,86), 189567899310 (11,19), 188934145697 (5,25), 190012523788 (3,90). **Não importar novamente**; conferir vínculo, sobretudo duas últimas com mesma venda candidata. |
| **MP-F01.6.6** | MP-F01 / FIN-06 | Auditoria final ML; separar identidade, previsão, baixa histórica, crédito efetivo, saldo restante e exceções ainda abertas. |
| **MP-F02 — Shopee** | E3.10–12, F2/F3/F5 | Pendente: vincular pedidos/recebíveis por loja, bruto/deduções/tarifas/frete/líquido/repasse, previsão versus crédito, conciliar extratos e idempotência; **reutilizar D11/Hub e contratos atuais**, sem interferir na captura/expedição de Operações/Integração. |
| **MP-F03.5 — PDF ML financeiro** | MP-F01 / E3.1/E3.12 | PED-00655 Neto **R$ 19,99 provisório**; obter venda externa real, valores líquido/bruto, liberação, crédito e vínculo financeiro. Impressão física e PDF operacional são OPE-ML01 e não pertencem ao Financeiro. |
| **MP-F05 — Automação financeira marketplaces** | F2/F3/F6; E3.12 | **Futura**: reutilizar Hub para idempotência de recebível, captura de valores financeiros efetivos, conciliação automatizada e exceções; somente após provas operacionais de MP-F01/02, sem criar novo pedido. |
| **FIN-MC E01 / contextos pessoais-familiares** | F1/F3; FIN-UX13 | Trilha existente; não duplicar Financeiro empresarial nem violar RLS. Pessoal Deividi: abertura e 104 fatos anteriormente registrados; **18 créditos salariais candidatos de R$ 195** do OFX permanecem pendentes de confirmação/importação (não importar durante UX), conferir identidade/conta e recibos. Rafaela: importação histórica parcial. Visão familiar somente compartilhamentos autorizados. Saldos/contagens são checkpoints, não consulta corrente. |
| **FIN-UX — padronização multicontexto** | E2.1/E2.7/E2.11, FIN-UX05.3/09/12/13/14 | PR #1821 merged; PR **#1822 aberta**, CI da última consulta: FIN-MC E01 Candidate e Financeiro E1 validation success; **não equivale a merge nem publicação**. Concluir integração após contraprova, UAT visual e paridade proporcional das ferramentas pessoais, sem ativar escritores empresariais em contexto pessoal. |
| **Demais E1–E6/F1–F6 e Fiscal** | V2.1 congelado | Permanecem como backlog canônico original, com estados próprios. Não encerrar por ausência no repasse FIN-OP nem renumerar as 72 etapas. E1.1 PC-00054, FIN-F11, FISC-FIN-01 e custo/precisão seguem sob evidência atualizada; não inferir conclusão. |

## 4. Deduplicação e regra de execução

- **FIN-01 + FIN-02 + FIN-06**: uma única trilha de saldos e conciliação; conta cadastrada, saldo registrado, observação de banco, extrato e reconciliação permanecem fatos distintos.
- **FIN-03 + MP-F01.5**: reutilizar obrigações e mecanismo privado 0099 para histórico elegível; não criar segunda tabela de regularização. Preservar R$ 853,33 já homologados, sem novo caixa.
- **FIN-05 + Produção**: Produção calcula fontes/apuração; Financeiro garante obrigações, antecipações, pagamento e auditoria. Não executar fechamento duplicado.
- **MP-F01/02 + FIN-06 + E3/E5**: um resolvedor de evidência financeira por operação/loja, com consumo pelos relatórios e B4/B5/B6; nenhuma reclassificação por PDF ou SKU isolado.
- **FIN-UX + FIN-MC + Financeiro empresarial**: componentes visuais reutilizados; dados e writers autorizados por contexto. FIN-UX14 empresarial não implica automaticamente permissão nas pessoas/família.
- **MP-F03.5 versus OPE-ML01–04**: somente preço/recebível/liberação/financeiro no Financeiro; PDF físico, SKU, pedido e destinatários em Operações/CRM.
- Registros de origem **não são apagados**. Este arquivo é o **índice único do especialista**, que aponta para o mapa V2.1, issues, PRs e checkpoints; nenhum plano técnico concorrente.

## 5. Prioridade, dependências e fila única

| Ordem lógica | Execução / portão | Dependência e conclusão verificável |
| --- | --- | --- |
| **P0 — Continuidade financeira segura** | Atualizar fotografia do Core/CI; conferir saldos por conta, diferenças, 18 créditos pessoais, cinco obrigações salariais e pagamentos; preservar registros. | Leitura autenticada e evidência; não presumir saldo atual, pagamento ou conciliação. Não bloquear o desenvolvimento UX apenas por evidência histórica não disponível. |
| **P1 — MP-F01.6.2–6** | Retomar os 31 candidatos ML, resolver provas fortes, conciliar seis créditos já existentes e classificar cinco exceções; atualizar 41/36/5 antes de ação. | CSVs/ZIP/documentos originais e origem da venda + conta + operação. Ambiguidade isolada. Nenhum replay dos 12 históricos já quitados. |
| **P1 paralela — FIN-UX/FIN-MC** | Encerrar tecnicamente PR #1822 após validação, sincronização e UAT, continuar somente diferenças efetivas de UX, permitir operação pessoal segura. | CI/merge/deploy/UAT separados; não importar automaticamente os 18 salários. |
| **P2 — FIN-01/02/03/04/05 e FIN-06 incremental** | Concluir períodos bancários e cartões, verificar diferenças R$ 0,02, pagamentos e vínculos históricos; auditoria por conta/recorte. | E1/E3 sem duplicidade; conferir evidência e reconciliar tudo que for elegível. Auditoria contínua ao lado de MP-F01. |
| **P2 — MP-F02 Shopee** | Recebíveis e repasses por quatro lojas, valores reais e extratos, reusar motor existente. | Contrato D11/Hub e status reais; validar que registros financeiros não reproduzem pedidos/recebíveis. |
| **P3 — MP-F03.5** | Valor provisório PED-00655, liberação e vínculo. | Prova de venda e crédito; não depende de homologação física completa OPE-ML01. |
| **P4 — MP-F05 + E4–E6** | Automação idempotente Hub, relatórios, alertas, estratégia, custos/resultado e projeção. | Recebíveis/canais reconciliados e premissas homologadas; não projetar como fato recebido. |

**Checkpoint único ativo em 18/12/2026:** MP-F01.6.2 (31 candidatos históricos ML) com FIN-UX PR #1822 paralela; primeira providência de leitura é atualizar o Core e os arquivos de evidência antes de qualquer gravação. Salários/contas/cartões exigem verificações pontuais, sem reabrir fechamentos já homologados.

## 6. Portões de continuidade

1. Consultar a origem exata antes de alterar dados; ausência de prova implica **pendente**, jamais zero ou pago.
2. Código → CI → merge → sincronização Lovable → deploy → homologação de uso real são estados **separados**.
3. Alteração de schema exige migração versionada, MET1 e ledger/contraprova; nenhum Builder.
4. Não fazer inserções comerciais, baixas, ajustes bancários ou pagamentos a partir deste registro.
5. Preservar histórico, chaves, hashes e reprocessamento idempotente; seguir o checkpoint existente e limitar o próximo delta.

**Aceite da transferência:** registrar no [#1825](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1825) e apontar este único índice. A transferência extingue o **planejamento financeiro paralelo**, não as pendências nem a divisão com OPE.