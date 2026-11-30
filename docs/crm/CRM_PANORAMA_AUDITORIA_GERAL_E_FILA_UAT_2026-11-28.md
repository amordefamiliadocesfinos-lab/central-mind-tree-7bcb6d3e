# CRM — Panorama de auditoria geral e fila de comprovação | 28/11/2026

**Projeto:** Painel Central — Amor de Família. **Natureza:** auditoria documental/técnica por diferença e cadastro de pendências de uso real. **Autoridade:** decisão do proprietário de 28/11/2026. **Estado:** mapa aberto; **não é novo escopo aprovado**, homologação, nem autorização de alteração de aplicação/produção.

## 1. Fontes, hierarquia e limite da auditoria

1. Processo Comercial Mestre CRM V1.0 e Bibliotecas Oficiais 01–08 (fontes operacionais recebidas no projeto); Documento 09.01 — Matriz Operacional Mestre V1.1 homologada, dicionários 09.02/09.03, transições 09.04 e prioridade 09.05, respeitando a vigência própria de cada fonte.
2. Raio-X CRM atual V1.0, fotografia de **15/10/2026** no SHA `7b2a7db0...`, inventário histórico **não** equivalente ao aplicativo atual nem a plano de evolução.
3. Mapa CRM–UX 02 `docs/crm/CRM_UX_02_MAPA_EXECUCAO_A31_B31A.md` (8/8 integrações, UAT pendente); Mapa CRM UX Real V1 `docs/crm/CRM_UX_REAL_V1_ESCOPO_CONGELADO_2026-11-27.md`, com fila CRM-UAT-01 a 06.
4. PRs GitHub integradas e seus contratos: #194 (Tarefa→Atendimento→Resultado), #195 (outbound CRM/WhatsApp), #197 (inteligência supervisionada), #253/#254 (pós-venda), #255/#265/#266 (campanhas), #282/#298 (CRM UX 02), #303–306 (Start), #316–320 (navegação/guardas), #323/#324 (legibilidade), #1176/#1218/#1221/#1224/#1229 (UX Real V1), entre outras.
5. Pareceres Work de 28/11/2026 e checkpoints na PR #1176, incluindo #7240478660 e #7240853486, **sem nova sessão autenticada funcional nesta auditoria**.

Esta auditoria compara **planos e provas documentais/código**. Não auditou todos os estados reais, permissões, webhooks, campanhas em produção, base Supabase, credenciais, contas Meta ou todo o tráfego. Não afirmar ausência de falhas, conformidade regulatória universal, ou cobertura de produção completa.

## 2. Visão comercial do CRM a preservar

**Processo soberano:** abordagem → qualificação → identificação da oportunidade → apresentação da solução → proposta/valores/condições → conversão (fechamento/objeções) → follow-up/recuperação → pós-venda/recompra/fidelização.

**Contrato operacional:** contexto/histórico → situação real → evidência → recurso adequado → Resultado → Próxima Ação → continuidade/retorno quando aplicável → destino. Não equiparar silêncio a desinteresse, comprovante a pagamento, pedido a entrega, ou entrega a satisfação. Etapa, Resultado, Próxima Ação, retorno e prioridade são dimensões diferentes. O operador confirma fatos; IA apenas propõe. Preservar opt-out, fonte de preço/estoque, writers oficiais e o Pedido canônico entre CRM e Operações.

## 3. Estado técnico comprovado — NÃO confundir com UAT

- CRM–UX 02: mapa registra **8/8 integrações** A-01/A-02/B-01…B-06 concluídas em GitHub; **UAT da faixa superior, ficha da terceira coluna, edição, fotografia, opt-out, Próxima Ação e responsividade permanece explicitamente pendente**.
- Start C2: PRs #303/#304/#305/#306 integraram a análise consultiva de oportunidades, recomendação, atalhos e estabilidade/responsividade. Não constitui homologação visual universal nem de cobertura global.
- Navegação/guarda E: PRs #316–320 integraram entrada Inbox, consulta vs atender e proteção de contexto; o gate histórico **E-04 de navegação autenticada/responsividade** não tem aceite final comprovado nas fontes examinadas.
- Pós-venda/recompra: PRs #253/#254 e motor F3 implementaram consulta e proteção da abordagem; avaliação de ciclos reais, coerência da oportunidade e retorno do cliente segue para prova de uso.
- Campanhas/inteligência: PRs #255/#265/#266 implementaram segmentação/revalidação, proveniência e indicadores; fluxo real elegível, opt-out, falhas e resultados atribuídos exigem evidência própria, sem disparos de teste.
- CRM UX Real V1: cinco PRs #1176/#1218/#1221/#1224/#1229 integradas. Mapa atual já possui CRM-UAT-01…06, ainda sem baixa formal. A U4-B usa writer `saveContactProfile` e mostra Preenchidos/Ignorados/Pendentes; a extração atualmente é restrita a um conjunto delimitado de campos rotulados, não comprova toda a ambição ampla de documentos, preferências, observações, anexos e dados fiscais.
- Busca de PRs CRM abertas na data da auditoria não retornou **PR específica do CRM**; o resultado não demonstra inexistência de pendências nem representa varredura completa de issues/produção.

## 4. Fila consolidada de uso real e homologação

**CRM-UAT-01…06 permanecem canônicos no Mapa UX Real V1, sem duplicação:**
01 venda CRM/Operações; 02 Resultado; 03 gravação/documentos; 04 Inbox/filtros; 05 Assistente extrair→salvar→reabrir; 06 identificar revisão/bundle executável.

**Ampliação auditada da cobertura documental (pendências adicionais, não bugs presumidos):**

| ID | Domínio / mapa de origem | Verificação objetiva por uso real | Fonte de evidência e limite | Estado inicial |
|---|---|---|---|---|
| CRM-UAT-07 | CRM–UX 02 A-01/A-02/B-01…B-06 | Ficha integrada: leitura/edição por seção (simples, fiscal, endereço, financeiro), salvando/erro, uma seção por vez, foto, histórico, opt-out, Próxima Ação, conversa e proteção de troca de contato | Imagens/vídeos das seções e estados; gravação apenas em cadastro legítimo autorizado ou simulação isolada | PENDENTE — 8/8 engenharia integrada, UAT histórica |
| CRM-UAT-08 | CRM–UX C2 Start #303–306 | Recomendações verificáveis sem inventar oportunidade; estados insuficiente/bloqueado/erro; atalhos para pós-venda, recompra, campanhas; mobile e recarregar | Capturas do recorte, justificativa e navegação, sem enviar mensagem | PENDENTE — UAT |
| CRM-UAT-09 | Navegação E #316–320 | Barra global → Inbox, diferença consultar/atender, Gestão/Tarefas, back, pesquisa global, bloqueio de rascunho e troca em mobile/navegadores compatíveis | Vídeos antes/depois de navegar sem gravar fatos; E-04 histórico | PENDENTE — UAT |
| CRM-UAT-10 | Ciclo canônico F1/F2/F3/F4 e bibliotecas 01–08/09.xx | Tarefa→Atendimento→Resultado→Próxima Ação: prioridade P0–P4, obrigação vencida, follow-up 3/3, recebidos/saída, mídias Meta e continuidade sem Resultado presumido | Atendimentos reais com dados minimizados; cenários raros por testes controlados, sem forçar contato indevido | PENDENTE — abrangência operacional |
| CRM-UAT-11 | Pós-venda/recompra #253/#254, F3 | Sinais de compra/entrega reais, elegibilidade, opt-out, bloqueio de conversa pendente, retomada correta e histórico | Vídeos/prints do painel e de interação legítima; não contatar para testar | PENDENTE — UAT |
| CRM-UAT-12 | Campanhas e segmentação F5 #255/#265/#266 | Revalidação de público, opt-out, prévia/fila manual, estados, retornos, pedidos atribuídos e indicadores sem confundir indício com conversão | Casos reais autorizados com trilha, sem campanha de teste produtiva; erros simulados | PENDENTE — UAT |
| CRM-UAT-13 | Gestão / qualidade de cadastro (Raio-X histórico) | Kanban, listas/filtros, contatos duplicados, importação de leads, tags, histórico, pedidos e permissões diferentes | Revisão de telas e operações legítimas; mescla/importação somente com autorização e backup adequados | PENDENTE — cobertura de uso |
| CRM-UAT-14 | Interfaces e integrações multicanal | WhatsApp/Meta inbound e outbound, status, janela de 24h, reabertura e opt-out; preservar Resultado e obrigação oficial | Evidências reais por canal/conta e logs autorizados; não enviar mensagem de teste para cliente | PENDENTE — cobertura por canal |
| CRM-UAT-15 | Contrato CRM↔Operações | Registrar venda → Pedido canônico → vínculo de Separação/Operações e retorno de status, sem inventar aceite, pagamento, estoque ou entrega | Um ciclo legítimo de Pedido com IDs minimizados; conciliação de falhas somente controlada | PENDENTE — integração funcional |
| CRM-UAT-16 | Indicadores e visões gerenciais | Contagens de fila, Hoje, tarefas vencidas, pós-venda e campanha: fontes/denominadores corretos, indisponibilidade distinta de zero | Comparar amostras verificáveis e filtros, sem auditoria financeira fora do CRM | PENDENTE — consistência de leitura |

**Importante:** 07–16 são **portões de cobertura** do CRM mais amplo, não dez novas funcionalidades a desenvolver. Eles podem ser comprovados em um mesmo vídeo e classificados por cenários, sem exigir 16 rodadas independentes. O checklist de CRM-UAT-01…06 não deve ser reiniciado.

## 5. Lacunas de engenharia: não confundir constatação com hipótese

**Confirmado por código/escopo:** U4-B extrai somente os campos previstos no array do extrator; documento fiscal, UF, preferências/observações e anexos **não têm extração implementada naquele helper**. Isso é **cobertura parcial do requisito amplo**; definir autorização/viabilidade/necessidade antes de qualquer ampliação, sem abrir regex por hipótese.

**Necessita confronto com o código/uso atualizado, NÃO afirmar defeito:** U3 indicava no mapa feedback de anexos/frete/vencimentos, enquanto a PR #1221 explicitou progresso, duplo envio e falha secundária logística; recursos podem existir em componentes anteriores. Testar o comportamento antes de declarar desenvolvimento faltante. O mesmo vale para U4 feedback de sucesso por atendimento, responsividade e proteção de contextos.

**Provas insuficientes, NÃO bugs:** rastreabilidade do bundle público e testes de persistência em cenário com isolamento; permissões múltiplas, conectividade Meta/WhatsApp, automações condicionais e casos raros de campanhas.

**Fora do escopo automático:** novas tabelas/migrations, preço, fiscal, estoque, ingestão Shopee, writer paralelo, alteração do vocabulário de Resultados ou prioridade e disparos de mensagens.

## 6. Sequência de continuidade sem travar desenvolvimento

1. Registrar neste mapa cada vídeo/imagem recebido com ID(s), cenário, data, ambiente/revisão, esperado/observado, fonte e ressalva; só dar baixa em cenário plenamente comprovado. Dados pessoais devem ser minimizados.
2. Agrupar UAT em **cinco jornadas práticas** (Inbox/atendimento; venda/handoff; ficha/assistente; Start/pós-venda; campanha/gestão) para aproveitar evidências de um mesmo atendimento.
3. Usar testes automatizados/ambiente isolado exclusivamente para falhas induzidas, duplicidade, concorrência e outros cenários arriscados; **não** provocar incidentes produtivos.
4. Se vídeo demonstrar defeito, abrir correção mínima na frente responsável e retestar aquele cenário. Se demonstrar lacuna do requisito já aprovado, registrar como **engenharia pendente**, distinta de UAT.
5. Outras frentes **já autorizadas e independentes** continuam desenvolvendo com CI e contratos preservados; UAT não fica como bloqueio global. Fechamento da frente/mapa exige decisão formal da autoridade.

## 7. Resultado desta auditoria

O CRM possui infraestrutura funcional extensa integrada, com evolução histórica desde o inventário de 15/10. A maior dívida verificável no material revisado é **cobertura de homologação de uso real dispersa** entre mapas, PRs e checkpoints. Não há evidência para chamar todas as áreas de “sem desenvolvimento”, nem para declarar o CRM integralmente homologado. O inventário histórico não substitui uma vistoria ao vivo e os estados desta fila mudam somente com nova prova.

## 8. Triagem por vídeo de uso real — 30/11/2026

Recebido e examinado vídeo real `Design sem nome(5).mp4` (14min30s). Registro sem dados pessoais: [Auditoria do vídeo e dos 33 Resultados](./CRM_AUDITORIA_USO_REAL_VIDEO_2026-11-30_TRIAGEM.md).

Foram classificados **18 achados em triagem** `CRM-VID-01…18`, associados por diferença aos IDs `CRM-UAT-01…16`. **Não** são 18 falhas confirmadas nem novos Resultados. Alertas centrais: prova material para `025 Problema resolvido` e `022 Retorno combinado`, distinção entre venda/Pix a receber e pagamento/entrega, qualidade/contexto de resposta do Assistente, presença de áudio não validado, unicidade do retorno pós-envio e conciliação de anexos/frete. A presença de todos os 33 Resultados no catálogo canônico foi conferida no código; o vídeo não exercita os 33 individualmente.

**Estado:** pendências UAT anteriores preservadas; nenhuma baixa automática; nenhuma correção de aplicação autorizada pela triagem. Produção não foi modificada.

## 9. Mapa de evolução orientado pelo vídeo — 30/11/2026

**Mapa de execução/triagem:** [CRM — Mapa de Evolução por Evidências de Uso Real V1.0](./CRM_MAPA_EVOLUCAO_USO_REAL_V1_0_2026-11-30.md). Documento vinculado à [Auditoria detalhada do vídeo](./CRM_AUDITORIA_USO_REAL_VIDEO_2026-11-30_TRIAGEM.md). Mantém íntegros os 18 IDs `CRM-VID-01…18` e sua associação aos `CRM-UAT-01…16`.

**Prioridade obrigatória de investigação:** **A (fidelidade dos fatos: Resultado 025, Resultado 022, venda/Pix A receber/pós-venda e unicidade da Próxima Ação) → B (Assistente: áudio/contexto, resposta fundamentada, repetição) → C (frete, documentos, seletor de 33, Inbox/Start/navegação)**. Comprovação UAT pode prosseguir em paralelo para frentes independentes.

**Estado:** mapa de evolução documentado, **não** autorização geral de execução de código, nem homologação. Não criar código `CRM-RES-034`, writers paralelos ou novos sistemas sem decisão específica. A próxima execução deve iniciar em **A1 → A2 → A3 → A4**, confirmando os fatos e evitando escritas de teste em produção.

## 10. Diretriz atual: UAT de uso real diferida e engenharia liberada

Decisão expressa do proprietário em 30/11/2026: **adiar as contraprovas de uso real, sem bloquear a continuidade do desenvolvimento por isso**. A fila `CRM-UAT-01…16` não foi eliminada nem considerada aprovada; permanece aberta como **UAT DIFERIDA** na extensão não comprovada. Não gerar novos testes ou bloquear merges independentes apenas pela ausência de vídeo, sessão autenticada ou prova de áudio. Preservar CI, segurança, escritores, RLS, opt-out e integridade.

**Lote técnico integrado à main após CI:** PRs CRM **[#1310](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1310) B1**, **[#1312](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1312) B2**, **[#1313](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1313) B3**, **[#1315](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1315) C1** e **[#1314](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1314) C2**. Escopo e commits em [Mapa A→B→C, seção 17](./CRM_MAPA_EVOLUCAO_USO_REAL_V1_0_2026-11-30.md). Estado **INTEGRADO SEM UAT**, e não homologado/publicado. C3/C4: proteções existentes conferidas em código; melhorias adicionais somente por delta real, sem reimplantação por hipótese.

## 11. Fechamento técnico C3/C4 — UAT diferida

**Continuidade autorizada, sem reconstrução:** [PR #1317 — C3](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1317) e [PR #1318 — C4](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1318) integradas à `main` com CI `SUCCESS`. C3 explica motivos **agregados** dos impedimentos da Start sem expor contatos; C4 deixa expresso que WhatsApp externo não contorna opt-out, janela Meta ou registro de envio. Consultar commits, testes, limites de sincronização e rastreabilidade no [Mapa CRM, seção 19](./CRM_MAPA_EVOLUCAO_USO_REAL_V1_0_2026-11-30.md).

**A fila CRM-UAT-01…16 segue DIFERIDA**, não eliminada nem homologada; nenhum vídeo/uso de cliente foi tomado como aceite. Os 18 achados `CRM-VID-01…18` permanecem preservados. Um merge e estado `is_published=true` do Lovable, isoladamente, não confirmam build efetivamente servido.
