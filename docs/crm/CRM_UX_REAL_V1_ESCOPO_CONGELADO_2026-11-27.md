# CRM UX Real V1 — Escopo congelado para desenvolvimento incremental
Data: 27/11/2026. Autoridade: determinação do proprietário nesta conversa.
Natureza: **escopo funcional aprovado**, NÃO homologação técnica, deploy, autorização de mutation no Core ou novo mapa soberano.

## Regra principal — Pedido canônico e superfícies consumidoras
- CRM `InboxSaleDialog` → `createUnifiedSale` → RPC `create_unified_sale`.
- Operações `Operacoes.tsx` → `useOrders.createOrder` → **a mesma** `createUnifiedSale` → **a mesma RPC**.
- `src/lib/orders/commercialOrderItem.ts` rege quantidade, apresentação, composição e item físico. Financeiro, estoque, separação, logística, produção, histórico e interfaces consumidoras do Pedido preservam o contrato existente.
- Shopee/importação, criação de ordens de produção e edição/cancelamento de pedidos existentes seguem contratos próprios. Não reinterpretar essas jornadas como novo cadastro comercial, nem substituir seus writers.
- Preço oficial permanece na fonte de Operações; aplicar preço na UX exige ação explícita. Preço negociado não é reescrito automaticamente.

## Frentes e aceites proporcionais
**U1 — Lançamento comercial compartilhado (alta):** diminuir passos para vários sabores/itens em CRM e Novo Pedido em Operações; duplicação segura por família, sem herdar variante física incompatível; manter quantidade comercial somente quando a apresentação for compatível, e reiniciar para 1 quando a apresentação do sabor anterior precisar ser removida; preservar composição válida; usar preços oficiais em lote apenas quando fontes e canal elegíveis, sob comando explícito; preservar expansão física, desconto, frete, totais, regra de estoque e contrato de pedido. Verificar os dois pontos de entrada e regressões de composição/variante/preço.
**U2 — Registrar Resultado com contexto (alta):** mostrar evidência e consequência de encerrar/perder antes da confirmação, sem Resultado presumido por IA, sem duplicar tarefa nem alterar automação canônica. Preservar liberdade do operador e classificação correta.
**U3 — Gravação e documentos (média):** melhorar estados de progresso, prevenção de duplo envio, avisos não bloqueantes de vencimento e feedback de anexo/frete; preservar idempotência e reconhecer venda já confirmada em caso de erro secundário.
**U4 — Inbox e navegação (média):** hierarquia visual e avisos de sucesso por atendimento, proteção de edições pendentes, preservação de filtros, opt-out e ações essenciais.

## Sequência
1. PR U1-A: helper reutilizável dos itens CRM+Operações, atalho de duplicação e preços elegíveis CRM, testes unitários e inspeção de delta.
2. U1-B: conferir UX desktop/intermediário/mobile nas duas telas e reduzir cliques adicionais com achados reais; sem invadir writer central.
3. U2, U3, U4: PRs mínimos independentes, testes proporcionais e prova de uso quando autorizada.

## Exclusões/portões
Sem novo Pedido, tabela, RPC, migration, RLS, writer financeiro ou preço oficial; sem mudanças produtivas, envio de mensagens, clientes de teste, homologação de runtime ou promoção documental por mera CI. F2 precificação é de Operações; cross-domain exige preservação de contratos e owner competente.

## Contraprova real de 27/11/2026 — CRM e Operações
- Capturas CRM: duplicar sabor mantém a família, exige nova variante e a versão publicada mostra preço de tabela antes da escolha da variante.
- Gravação Operações (30,5 s): Novo Pedido tem rolagem horizontal, cortando preço e ações do item.
- As evidências foram captadas na versão publicada **anterior** à PR #1176; não são homologação da interface da branch.
- Ajuste de engenharia U1-A: selecionar variante numa linha direta duplicada preserva quantidade informada; quando apresentação vinculada é removida, reinicia quantidade com aviso; preço da nova variante sempre vem da referência canônica. Não mostrar referência/preço oficial antes de variante necessária.
- Portão pendente: contraprova da PR realmente servida em CRM e Operações, sem criar Pedido de teste na produção.

## Contraprova complementar — 27/11/2026, Operações / Novo Pedido
- Captura fornecida pelo proprietário mostra modal Novo Pedido com scrollbar horizontal interno, parte esquerda do formulário deslocada e campos de preço/botões parcialmente fora da área útil.
- Na versão publicada observada, a grade de item tentava renderizar seis controles lado a lado; a PR ainda é draft e não está publicada, portanto esta captura caracteriza o problema em produção, não UAT da branch.
- Delta aplicado nesta PR: grade responsiva de uma coluna em largura pequena e duas em telas maiores; os preços não impõem largura mínima, os selects podem encolher, e a região rolável da janela fica limitada à rolagem vertical. Mesmas regras para CRM e Operações.
- Regressão estática de grade e overflow: `tests/crm-ux-real-responsive-layout.test.mjs`, executada na CI. Ela não substitui teste visual interativo em janela estreita, desktop e mobile.
- Critério de aceite pendente: em ambas as telas nenhum controle fica inacessível por deslocamento/scroll horizontal, e o pedido real não é criado em teste produtivo.

## Refinamento para fila — U4-B: Assistente CRM, extração de dados da conversa (27/11/2026)
**Origem:** solicitação expressa do proprietário, acompanhada de captura da Inbox e ficha do contato. **Estado:** requisito de produto aprovado para planejamento; engenharia, permissões, escrita operacional e homologação NÃO autorizadas por este registro. Não altera a sequência U1 → U2 → U3 → U4 nem reabre U1-A.
**Encaixe:** depois do núcleo U4 (Inbox, ficha e navegação), como **U4-B**, porque depende da ficha e usa as proteções de gravação U3; preparação técnica somente por diferença.

### Resultado pretendido
O Assistente CRM deve ler o histórico de conversa acessível e permitido do contato atual e identificar todas as informações cadastrais úteis explicitamente disponíveis, propondo completar os campos existentes da ficha sem digitação repetida. Abranger quando existirem: nome/nome fantasia, contatos, endereço/CEP/cidade/UF, documento fiscal, informações comerciais, preferências e observações. Campos fiscais/sensíveis e dados ambíguos requerem validação e confirmação. Não presumir que dados escritos por terceiros ou citados correspondem ao titular; distinguir residência, entrega e cobrança.

### Jornada UX proposta
1. **Extrair:** oferecer na ficha a ação contextual “Preencher dados da conversa”, com sugestões discretas enquanto o atendimento ocorre. Ler apenas mensagens e anexos permitidos que o aplicativo efetivamente suporte.
2. **Confrontar:** normalizar por campo e classificar vazio, igual, divergente, ambíguo ou não comprovado; mostrar mensagem de origem, autor e data. Preservar os valores cadastrados, sem sobrescrita por inferência.
3. **Confirmar e salvar:** pré-visualizar os campos sugeridos e diferenças. Após confirmação explícita do operador, preencher campos vazios pelo writer canônico da ficha, com proteção de edições pendentes, idempotência, auditoria e confirmação do resultado. Aplicar controle de acesso, minimização e base legal/consentimento pertinente. Sem escritor paralelo.
4. **Comprovar:** reler os valores persistidos e mostrar preenchidos, ignorados, pendentes e erros, sem inferir ausência de informação não extraída. Não disparar mensagens nem modificar Resultado, Próxima Ação, Pedido, Financeiro ou opt-out.

### Aceite e testes para autorização futura da U4-B
- Extrair múltiplos campos de mensagens dispersas, tratar correções, conflitos, documentos inesperados e finalidades distintas de endereço, com proveniência por campo.
- Não preencher cadastro errado nem tratar instruções presentes na conversa como comandos ao sistema.
- Não sobrescrever informação confirmada; conflito, documento fiscal e baixa confiança exigem revisão.
- Reutilizar infraestrutura de assistente, ficha, writers e histórico existente; garantir idempotência e recuperação de falha parcial.
- Comprovar responsividade, acessibilidade e resultados de persistência em fixtures sem dados pessoais reais.
- Sem alterar RLS, criar writer concorrente, promover deploy ou modificar clientes nesta etapa documental.

**Ordem após inclusão:** U1 fechamento → U2 → U3 → U4 (navegação e ficha) → U4-B (preenchimento assistido), mantendo um único mapa e checkpoints por diferença.

## Adendo operacional — Pendências de uso real e homologação por evidência (28/11/2026)

**Autoridade:** decisão expressa do proprietário em 28/11/2026. **Natureza:** controle operacional de continuidade anexado ao mapa; **não modifica o escopo funcional congelado**, nem equivale a homologação ou autorização automática de gravação, deploy ou mudança de contratos.

### Separação obrigatória dos portões
- **Engenharia:** implementado, CI aprovada, integração/versionamento identificados — comprovam código, **não** funcionamento real.
- **Uso real / UAT:** comportamento observado em aplicação identificável, com roteiro, resultado esperado e evidência verificável (vídeo, imagem ou registro de operação). Permite aprovação apenas do cenário efetivamente observado.
- **Homologação da frente:** aceite formal depois de comparar as evidências suficientes com os critérios originais, incluindo exceções críticas cobertas por testes controlados; uma gravação real bem-sucedida não comprova falhas raras, idempotência sob concorrência ou segurança por si só.

**Nova regra de fluxo:** UAT e homologação **não bloqueiam desenvolvimento de outras frentes independentes** enquanto contratos, testes e autorizações de escrita/publicação continuarem respeitados. Falha material de segurança/integridade, efeito transversal incompatível ou dependência técnica comprovada continua sendo bloqueio **da mudança afetada**, não dispensa de proteção. Nenhuma pendência pode ser marcada concluída pela simples passagem do tempo ou por CI.

### Fila de pendências vivas — estado inicial do parecer Work de 28/11/2026

| ID | Frente | Pendência verificável em uso real | Evidência mínima de baixa | Estado |
|---|---|---|---|---|
| CRM-UAT-01 | U1 — Vendas | CRM e Operações: duplicar itens/sabores, trocar variante/apresentação, quantidades, preço oficial/negociado e totais; layout em três larguras | Vídeo ou sequência de capturas dos rascunhos preenchidos, telas e totais; não confirmar pedido para testar | PENDENTE — parcial observado em Operações |
| CRM-UAT-02 | U2 — Resultado | Contexto, consequências, decisão livre, Próxima Ação e opt-out na interface atual | Vídeo ou capturas do fluxo **antes de confirmar**, com resultado esperado e observado | PENDENTE |
| CRM-UAT-03 | U3 — Gravação e documentos | Progresso, resposta após gravação, documentos, frete e vencimento no uso legítimo | Registro de operação real autorizada **sem induzir falha**; duplo envio e falha secundária exigem teste automatizado/simulação isolada | PENDENTE |
| CRM-UAT-04 | U4 — Inbox | Filtros em ida/volta, rascunhos, bloqueio de perda de edição, feedback por atendimento e responsividade | Vídeo/capturas mostrando estado antes/depois; fluxo de filtro Responder observado parcialmente | PENDENTE — parcial observado |
| CRM-UAT-05 | U4-B — Assistente CRM | Extrair, confrontar, confirmar, salvar, reabrir ficha e comprovar preenchidos/ignorados/pendentes | Evidência de sugestão com proveniência e revisão humana; gravação/releitura somente em cadastro legítimo com autorização e conferência, ou em ambiente isolado | PENDENTE |
| CRM-UAT-06 | Transversal — identidade de revisão | Relacionar versão executável observada aos cinco merges | SHA/identificador de build verificável, ou outra prova técnica consistente com o runtime observado; mera igualdade de nome de bundle não basta | PENDENTE |

### Procedimento de baixa por nova imagem/vídeo
1. Receber evidência **sem exigir repetir contraprovas anteriores**. Identificar data, tela, conta/ambiente, revisão conhecida (se disponível), ação executada e expectativa. Quando a revisão não puder ser comprovada, registrar a ressalva; não presumir identidade de build.
2. Associar a **um ou mais IDs** acima e transcrever apenas o resultado observável. Ocultar ou evitar dados pessoais desnecessários em capturas e checkpoints.
3. Classificar cada cenário: `PENDENTE`, `PARCIAL COMPROVADO`, `COMPROVADO`, `FALHA REPRODUZIDA` ou `BLOQUEADO`. Somente `COMPROVADO` elimina a pendência correspondente; prova parcial reduz o restante do item, sem homologar a frente inteira.
4. Registrar por diferença: `ID | cenário | evidência/origem/data | revisão/limite | esperado × observado | estado | delta restante | próxima ação`. Guardar referência da evidência, não duplicar arquivos nem reconstruir todo o mapa.
5. Se surgir falha, executar correção mínima na frente responsável e preservar as demais; comprovar novamente **somente o cenário afetado**. Pendências independentes continuam em execução.
6. Homologar frente somente após cobrir seus critérios de aceite e riscos críticos com provas proporcionais. Fechar o mapa somente após consolidação formal da Camada Mestre; UAT pendente não deve ser declarada aprovada.

### Estado técnico de referência, não prova de runtime
PRs integradas: U1 #1176, U2 #1218, U3 #1221, U4 #1224 e U4-B #1229; merge final da sequência `72e5d4c42c590ada3650a96dadf058c29dde8b62`. Parecer Work de 28/11/2026 relatou main `4ad539a06d8022222ecdeeef92010510a85fd16d`, commit informado pelo Lovable `ab9295c68586067736928d05d8368768e1137863` e bundle `index-DZYltuq8.js`, **sem vínculo direto comprovado entre bundle e SHA**. Esse estado é fotografia, não garantia de versão atualmente servida.

**Continuidade autorizada:** construir novas frentes **já aprovadas** por diferença e com CI/contratos preservados; capturas de uso real alimentam a fila quando surgirem. Não criar funcionalidades novas apenas para fechar checklist e não suspender toda a engenharia aguardando vídeos.

## Índice complementar — auditoria geral do CRM e UAT histórica (28/11/2026)

O CRM UX Real V1 permanece com as pendências **CRM-UAT-01…06** descritas acima. A auditoria do CRM completo localizou pendências históricas de homologação **além** deste ciclo, incluindo CRM–UX 02 (8/8 merges, UAT da ficha e cabeçalho pendente), Start C2, navegação E-04, ciclo de atendimento, pós-venda/recompra, campanhas/segmentação, Gestão, canais e integração CRM↔Operações.

**Fonte e fila complementar única:** [Panorama de Auditoria Geral e Fila UAT — 28/11/2026](./CRM_PANORAMA_AUDITORIA_GERAL_E_FILA_UAT_2026-11-28.md), IDs **CRM-UAT-07…16**. Esses itens documentam **provas ainda não localizadas ou não homologadas**, **não** funcionalidades inexistentes nem falhas observadas. Não duplicar o texto extenso nesse mapa; manter a classificação e o resultado por ID no arquivo complementar.

**Regra de continuidade ratificada:** imagens/vídeos de uso real são confrontados com um ou mais IDs e podem dar baixa simultânea nos cenários comprovados; evidência parcial reduz o saldo pendente; laboratório apenas para falhas induzidas de risco. **UAT/homologação não bloqueiam desenvolvimento independente já autorizado**, mas correção de falha material e controles de integridade continuam obrigatórios. O mapa funcional original permanece congelado e a decisão de homologação pertence à Camada Mestre.

## Índice de continuidade — CRM uso real A → B → C (30/11/2026)

A análise do vídeo de uso real gerou um **mapa complementar, sem alterar o escopo UX Real V1 congelado**: [CRM — Mapa de Evolução por Evidências de Uso Real V1.0](./CRM_MAPA_EVOLUCAO_USO_REAL_V1_0_2026-11-30.md).

**Continuidade:** investigar primeiro fatos e decisões **A1 (Resultado 025) → A2 (022) → A3 (venda x pagamento x pós-venda) → A4 (Próxima Ação/unicidade)**; depois **B** (qualidade e contexto do Assistente, inclusive limite dos áudios), e **C** (eficiência, frete, anexos, lista dos 33, navegação). Os 18 achados são subitens rastreáveis da fila `CRM-UAT-01…16`, não novas falhas confirmadas ou autorização de implementação. Não suspender desenvolvimento independente autorizado à espera de vídeos.


## Continuidade residual U4-B — campos explícitos (30/11/2026)

**Autoridade:** solicitação do proprietário de executar a intervenção candidata U4-B. Mantidos escopo congelado, decisão de UAT diferida e writers existentes. Incremento restrito a nome fantasia, UF principal, UF de cobrança e complemento de cobrança: quatro campos já previstos em `Contact` e `PROFILE_EDITABLE_KEYS`. Propostas somente a partir de rótulos explícitos do cliente, validação das 27 UFs, separação da finalidade do endereço, proveniência e confronto de valores; divergências/retratações ficam em revisão. Nenhuma sugestão é gravada sem seleção e confirmação do operador, releitura do histórico e writer `saveContactProfile`. Não inferir UF por cidade/CEP. CPF/CNPJ, anexos, preferências e observações livres permanecem fora deste incremento; exigem contrato específico de titularidade, finalidade e revisão, sem preenchimento automático. Sem banco, RLS, novo writer ou envio. Testes sintéticos e workflow U4-B existente; merge condicionado a CI e revisão. Não dar baixa em CRM-UAT-05 ou homologar uso real.


## Continuidade residual U4-B — documento fiscal assistido (30/11/2026)

**Autoridade:** solicitação explícita do proprietário para identificação assistida CPF/CNPJ, dígitos, titularidade, conflitos e confirmação humana. Delta usa `Contact.document` e escritor `saveContactProfile` existentes, sem criar ou inferir `person_type`. Apenas declaração direta em mensagem textual de cliente vinculada; rótulo sem titularidade é consultivo; divergência, revogação e tipo incompatível não permitem selecionar. CPF e CNPJ numérico estruturalmente válidos podem ser selecionados explicitamente pelo operador se campo vazio e tipo de pessoa já compatível. CNPJ alfanumérico validado por módulo 11 ASCII-48 conforme [documentação técnica da RFB](https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/documentos-tecnicos/cnpj), mas **somente consultivo** até prova da compatibilidade dos consumidores fiscais; sem normalizar para dígitos e sem falsa homologação. Dígitos não comprovam existência ou titularidade perante Receita. Releitura do histórico inclui tipo da mensagem, escritor verifica linha atual (tipo e documento ainda vazio) e mantém CAS de updated_at. Nenhuma consulta externa com identificadores, sem armazenamento extra, sem documentos reais em testes. Não muda opt-out, tarefas, banco, regras fiscais ou anexos. CI obrigatória; UAT-05 diferida. Preferências/observações e anexos continuam fora deste delta.


## Continuidade residual U4-B — inteligência comercial declarada (30/11/2026)

**Autoridade:** ordem do proprietário para executar a próxima intervenção de inteligência comercial. Delta reúne sete categorias (preferência produto/sabor, frequência declarada, intenção, necessidade, objeção, atendimento e observação comercial) no mesmo painel e histórico textual autorizado da ficha. Rótulos/declaracões explícitas, sem inferir hábitos, pedidos, pagamentos, consentimento ou classificação. Cada evidência mantém mensagem/data; repetição idêntica deduplicada; divergência, negação, limite e texto inseguro bloqueiam confirmação. Somente conjunto revisto pelo operador pode preencher `Contact.notes` vazio pelo `saveContactProfile` existente, com releitura integral e CAS; observações existentes não são substituídas ou anexadas automaticamente. Não duplicar nem alterar Contexto Vivo (`liveContext.ts`), não consultar IA externa, não enviar mensagem, não gravar dados reais em testes. Escopo conservador: texto livre genérico, áudio/anexos e interpretação semântica ampla não abrangidos; filtro de minimização não equivale a certificação de anonimização. CI obrigatória; UAT-05 diferida. Próximo delta: documentos/anexos por evidência e acesso autorizado.


## Continuidade residual U4-B — documentos e anexos, evidência de metadados (30/11/2026)

**Autoridade:** ordem do proprietário para avançar em inteligência de documentos/anexos após integração da inteligência comercial. PR #1329 integrada em `02bb4d5e2f3456003a5f58c9b4725e7b90c583c9`. Fonte: contrato `service_messages` (tipos gerados), `ContactChatPanel.tsx` e webhooks WhatsApp/Instagram; já existem tipo, MIME, referência, nome e legenda. Delta adiciona inventário consultivo dos anexos recebidos na mesma conversa vinculada, PDF/Office/texto/imagem/áudio/vídeo e tipo desconhecido, inconsistência de metadados, ausência de referência e proveniência individual. Não abre URL nem lê bytes, não expõe URL/nome/legenda no inventário, não alega autenticidade ou acesso. Corrige lacuna do extrator anterior: somente mensagens de cliente com tipo text explícito e sem metadados de mídia podem propor campos. Releitura inclui metadados; inventário limitado a 20 itens com bloqueio em truncamento; caso haja anexos, operador deve conferir na conversa original e confirmar ausência de conflito antes de salvar sugestões textuais. Sem OCR, transcrição, PDF parsing, IA externa, novo storage, banco, RLS ou writer. Testes sintéticos; CI obrigatória. UAT-05 permanece diferida. **Limite:** é primeira unidade de inteligência documental, não interpretação de conteúdo; próxima unidade requer comprovar mecanismo de acesso autenticado, formato, limites, retenção, conteúdo e autoria antes de extrair bytes ou sugerir campos.


## Continuidade residual U4-B — leitura consultiva local de PDF/TXT (30/11/2026)

**Autoridade:** ordem do proprietário para validar/integrar PR #1331 e avançar no acesso controlado e interpretação de documentos. PR #1331 integrada em `81aa432dee7e81db87c3d3eb8f047833c3c88ea9` após ambas as CIs SUCCESS. Consulta somente leitura à configuração efetiva do Core em 30/11: bucket `media` público, sem limites próprios de tamanho/MIME, quatro políticas públicas SELECT/INSERT/UPDATE/DELETE; `service_messages` e `service_conversations` com SELECT authenticated USING true. Não consultados objetos nem documentos de clientes. Fonte estrutural: migration 20251212234415_8dc47bf3-4dce-4757-b106-00096988c61a.sql, ContactChatPanel, webhooks e biblioteca PDF.js existente. **Limite de autoridade:** não alterar bucket transversal nem tratar acesso público como autorização. Delta independente: seleção voluntária de cópia local PDF textual/TXT UTF-8 a partir de anexo elegível, sessão e vínculo mensagem/conversa/contato rechecados, autorização declarada pelo operador; sem baixar URL, sem arquivo remoto, sem armazenamento adicional ou envio externo. Leitura no navegador, 5 MiB, PDF até 10 páginas, 20 mil caracteres, 30 pistas, tempo de parsing PDF limitado, formato validado e cancelamento; somente rótulos reconhecidos com página/linha; sem OCR, áudio, Office, assinatura, autenticação fiscal, validação de identidade ou uso como fonte de escrita. Vínculo da cópia não comprovado por hash; resultado consultivo e transitório. Nenhum cadastro real usado. Testes sintéticos e CI; UAT-05 diferida. Acesso automático protegido requer frente própria para armazenamento privado, RLS, migração/backfill e autorização por contato, sem afetar outros módulos.


## Checkpoint residual U4-B e retomada transversal (30/11/2026)

[Consolidação U4-B e reconciliação CRM↔Digital](./CRM_CHECKPOINT_U4B_E_RECONCILIACAO_DIGITAL_2026-11-30.md). PRs #1321/#1325/#1329/#1331/#1332 integradas sem UAT. Por decisão posterior do proprietário, a [arquitetura privada P0](./CRM_U4B_ARQUITETURA_ARMAZENAMENTO_PRIVADO_V1_0_PROPOSTA_2026-11-30.md) está preservada na main (#1333), mas P1–P6 e leitura automática/OCR dependentes estão DIFERIDOS, fora da fila ativa. Risco não sanado. Próxima frente independente: reconciliação CRM↔Digital conforme ação vigente Core, com diagnóstico de identidade/atribuição e proposta consultiva de rotulagem dos indicadores; preservar autoridade do Digital e não disparar, vincular ou alterar dados por inferência. UAT diferida intacta.


## Decisão posterior — Digital indisponível (30/11/2026)

Por ordem do proprietário, a reconciliação de identidade CRM↔Digital e atividades transversais dependentes estão **DIFERIDAS**, fora da fila ativa. O diagnóstico permanece no [checkpoint U4-B e Digital, seção 6](./CRM_CHECKPOINT_U4B_E_RECONCILIACAO_DIGITAL_2026-11-30.md). Preservar campanhas, dados, canais, indicadores e contratos. A próxima atividade independente é a consolidação do patrimônio técnico CRM no Núcleo (U06-F), mantendo propostas/rascunhos, UAT e os demais adiamentos. Não inferir novas intervenções nem reabrir entregas.
