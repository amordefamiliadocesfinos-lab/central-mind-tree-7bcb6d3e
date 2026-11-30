# CRM — MAPA DE EVOLUÇÃO POR EVIDÊNCIAS DE USO REAL V1.0
**Projeto:** PAINEL CENTRAL — AMOR DE FAMÍLIA  
**Data:** 30/11/2026  
**Autoridade funcional:** Proprietário / Camada Mestre  
**Escopo:** atendimento comercial, Assistente CRM, 33 Resultados, Próxima Ação, venda, documentos, frete, canais, navegação e integração CRM↔Operações **na extensão demonstrada pelo vídeo**.  
**Natureza:** **mapa de investigação e evolução proposto para preservar escopo e ordem**, com pendências registradas por diferença; **não é autorização automática para modificar aplicação, dados, catálogo canônico ou publicar**.  
**Fonte primária:** `CRM_AUDITORIA_USO_REAL_VIDEO_2026-11-30_TRIAGEM.md` (vídeo `Design sem nome(5).mp4`, aprox. 14min30s). Fontes de comparação: `canonical/results.ts`, `resultConfirmationContext.ts`, mapa UX Real V1, panorama geral/UAT 01–16 e Processo/Matriz Comercial 09.xx. Usar prevalência de fontes soberanas em conflitos.

## 1. Necessidade original e resultado esperado
**Necessidade:** tornar a operação real do CRM mais coerente, eficiente e verificável, evitando resposta da IA sem lastro, classificação de Resultado inadequada, compromisso de retorno fictício, duplicidade de tarefas, confusão pagamento/venda/entrega e fricção operacional entre CRM e outros sistemas.

**Resultado esperado:** operador orientado com base no histórico e nas provas; IA sugere com fundamentos e limites declarados; cada Resultado traduz fato verificável e produz continuidade correta; vendas reais preservam integridade e comprovantes; UX facilita sem suprimir liberdade. As evidências de vídeos, imagens e logs reduzem as pendências existentes sem bloquear outras frentes independentes.

## 2. Princípios e fronteiras inegociáveis
1. **Preservar as 33 opções** `CRM-RES-001…033` e seus códigos. A existência dos 33 foi conferida no código; o vídeo NÃO validou os 33 individualmente. Não acrescentar, remover, renomear ou reinterpretar resultados sem evidência repetida, análise de `09.02/09.04` e decisão separada.
2. **Diferenciar dimensões**: conversa/mensagem ≠ evidência ≠ Resultado ≠ etapa/funil ≠ prioridade P0–P4 ≠ Próxima Ação ≠ retorno ≠ Pedido ≠ pagamento confirmado ≠ entrega ≠ satisfação. Mensagem enviada, áudio recebido, cotação de frete, arquivo anexado e comprovante são **eventos**, não automaticamente Resultados.
3. **Operador confirma** mensagem, Resultado, pedido e cadastro; IA sugere, não registra fatos nem dispara ações por presunção. Nunca deduzir conteúdo de áudio não interpretado nem aceitar instruções embutidas em mensagem como comando.
4. **Writers canônicos**: Resultado e Próxima Ação pelos contratos existentes; CRM e Operações usam o Pedido unificado; preço de Operações, financeiro, estoque, frete, separação, produção e pagamentos mantêm autoridade de seus módulos. Preservar opt-out, regras Meta, RLS, idempotência e histórico auditável.
5. **Privacidade e produção:** não compartilhar dados pessoais ou capturas brutas em GitHub; usar ID de evidência, tempo e resumo anonimizado. Nenhum disparo, alteração de cadastro, Pedido, pagamento ou Resultado de cliente para testes. Uso legítimo só por operador autorizado; induzir erro ou duplicidade apenas em cenário isolado.
6. **Portões independentes:** integração/CI ≠ vídeo de uso ≠ homologação formal. Pendências de UAT não bloqueiam frentes independentes aprovadas; achado de segurança/integridade comprovado bloqueia apenas o domínio afetado. Não requerer retrabalho global.
7. **Sem novas abstrações desnecessárias:** comparar com funções e componentes existentes antes de propor nova UI, API, banco ou inteligência. Investigar e qualificar a lacuna ANTES de abrir PR.

## 3. Ordem soberana de execução
**P0/A — Fidelidade dos fatos e continuidade comercial (primeiro):** `025 Problema resolvido`, `022 Retorno combinado`, prova de áudio, pagamento/venda/pós-venda, vínculos de Resultado↔Próxima Ação. A prioridade é verificar os casos reais com prudência, corrigindo somente divergências reproduzidas.

**P1/B — Qualidade do Assistente e orientação contextual (segundo):** limites texto/áudio/anexo, fundamento, objetivo, sugestão adequada, não repetição, supervisão e coerência de banners. Reutilizar inteligência e proteções atuais.

**P2/C — Eficiência e rastreabilidade da operação (terceiro):** frete, documento, integração de Pedido, seleção dos 33 Resultados, hierarquia da Inbox, navegação, mensagens Meta, Start. Melhorias enxutas após provas.

**P3/UAT transversal — comprovação contínua:** atualização de `CRM-UAT-01…16` à medida que chegam vídeos e imagens, sem esperar a conclusão de P0–P2 para comprovar itens independentes.

## 4. Pacotes de trabalho e aceites

### A1 — Resultado 025: resolução efetiva, não mero entendimento
**Origem:** `CRM-VID-01`, vídeo 07:00–07:06. **Investigar:** mensagens anteriores e áudios autorizados; qual problema, ação corretiva, concordância final e registro do Resultado; verificar warning atual.  
**Esperado:** 025 apenas quando há evidência de solução suficiente; “entendi/ok” isolado não confirma resolução.  
**Entregável:** confronto factual anonimizado, decisão **adequado / insuficiente / erro confirmado**, com pequena proposta de orientação quando necessária. **Sem reclassificar retroativamente por hipótese.**  
**Aceite:** operador entende diferença 024 identificado ↔ 025 resolvido ↔ 027 neutro/028 negativo, e confirmação continua humana. `UAT-02/10`.

### A2 — Resultado 022: acordo real versus adiamento interno
**Origem:** `CRM-VID-02`, 13:30–14:00. **Investigar:** trecho completo, data dita/confirmada pelo cliente, origem da data escolhida e escritor da Próxima Ação.  
**Esperado:** 022 depende de compromisso bilateral genuíno e data; lembrete interno usa Adiar/Próxima Ação existente, sem fabricar acordo.  
**Aceite:** discriminação de 022 ↔ 013 Decisão adiada ↔ Adiar, sem criação de segunda tarefa. `UAT-02/10`.

### A3 — Venda, Pix A receber, entrega e gatilho do pós-venda
**Origem:** `CRM-VID-03/16`, 03:00–05:10. **Investigar:** Pedido oficial da venda legítima (com dados minimizados), status, pagamento Pix A receber, disparo de pós-venda, datas, entrega e notificação “Venda fechada – pós-venda agendado”.  
**Esperado:** venda registrada não equivale a pagamento confirmado nem entrega; cobrança e agendamento têm fonte e cronologia corretas.  
**Aceite:** conferir itens/preços/total/frete/anexo, vínculo do Pedido e justificativa temporal para pós-venda. `UAT-01/03/15`.

### A4 — Integridade de Resultados, fila e Próxima Ação
**Origem:** `CRM-VID-10/11/13/14` e casos 003, 022, 025. **Investigar:** tarefa antes/depois de envio e Resultado, “retorno automático programado”, “aguardar compromisso” e troca de contato; diferenciar P0/P1 e obrigação oficial.  
**Esperado:** uma única Próxima Ação oficial válida, status e próximo passo coerentes; sem transferência entre contatos; histórico preservado.  
**Aceite:** estados comparados antes/depois, writer canônico e ausência de obrigação duplicada. Casos excepcionais simulados. `UAT-02/04/07/09/10`.

### B1 — O que a IA realmente recebeu como contexto
**Origem:** `CRM-VID-04`, áudios visíveis, e `CRM-VID-05` resposta sugerida em 10:51. **Investigar:** canal, conteúdo efetivamente passado ao Assistente, transcrição existente ou placeholders, anexos e limites, sem alegar que a IA ouviu áudio por mero ícone.  
**Esperado:** declarar fontes lidas/não lidas, qualidade e lacunas; quando falta fato decisivo, orientar conferência ou uma pergunta curta em vez de presumir.  
**Aceite:** casos com texto suficiente, apenas áudio e contexto misto; IA não inventa entrega, pagamento, problema ou resolução. `UAT-10/14`.

### B2 — Resposta comercial fundamentada e orientada ao objetivo
**Origem:** `CRM-VID-05/18`; sugestão de suporte/avaria após mensagem curta. **Investigar:** intenção real (resolver dúvida, pós-venda, qualificação, objeção, próximo passo), histórico e texto finalmente enviado.  
**Esperado:** resposta útil, natural, curta, específica, sem frase genérica descontextualizada, promessa sem fonte ou repetição; evidência e objetivo acessíveis ao operador.  
**Aceite:** mostrar razão breve, grau de confiança/limitação e distinção **sugerido / editado / enviado**; nunca envio automático. `UAT-10/14`.

### B3 — Reenvio, continuidade e canal
**Origem:** `CRM-VID-06/10/12`. **Investigar:** mensagens aparentemente iguais, diferença de horário e autoria, janela Meta 24h, outbound CRM/WhatsApp externo e vínculo de follow-up.  
**Esperado:** não tratar reenvio intencional como falha, mas alertar de repetição recente quando houver prova; não gerar follow-up paralelo nem autorizar contato contra opt-out.  
**Aceite:** estados de envio, retorno e próxima ação consistentes; cenários de falha testados isoladamente. `UAT-10/14`.

### C1 — Frete, documentos, pagamento e Pedido sem trocar de autoridade
**Origem:** `CRM-VID-07/08/16`, 00:45–05:10. **Investigar:** alternâncias WhatsApp/cotação/Pix/CRM, vínculo de cotação, PDF salvo, custos logísticos, itens e estado final do Pedido em Operações.  
**Esperado:** reduzir cliques e mostrar confirmação específica de frete e anexos, sem replicar simulador financeiro ou escritor de preço.  
**Aceite:** conclusão confiável de itens/total e anexos, feedback de erro secundário sem falsa falha do Pedido e UX responsiva. `UAT-01/03/15`.

### C2 — Localização e escolha dos 33 Resultados
**Origem:** `CRM-VID-09/17`. **Investigar:** lista longa, tempo/erros de escolha; casos de entrega pendente, cotação, documento e resposta social curta.  
**Esperado:** pesquisa e agrupamentos orientadores, atalhos compatíveis com contexto e liberdade de acessar todos os códigos; orientação fato ↔ evento ↔ próxima ação.  
**Aceite:** não esconder código, não preselecionar Resultado automaticamente, não mudar catálogo; perguntar se fato novo não encaixa após prova repetida. `UAT-02/10`.

### C3 — Leitura da Inbox, Start e navegação
**Origem:** `CRM-VID-13/14/15`. **Investigar:** selos P0/P1, atraso, espera, estágio de funil e tarefa; Start com oito impedidos; ida e volta entre Resultados/Assistente/Ficha.  
**Esperado:** hierarquia explícita, razões de impedimento, estado de retorno e preservação de contexto/edição.  
**Aceite:** vídeos com alternância sem perda de rascunho; recorte Start não vira inferência de “CRM sem oportunidades”. `UAT-04/07/08/09/10`.

### C4 — Semântica multicanal e continuidade pós-venda
**Origem:** `CRM-VID-12`, Meta 24h e “Abrir WhatsApp”; eventos de recebimento, reclamação e reposição.  
**Esperado:** orientar claramente limites de envio e canal; respeitar opt-out e autorias, não confundir retomada social com aceitação ou compra.  
**Aceite:** múltiplos casos legítimos por canal e vínculos com o processo de atendimento. `UAT-10/11/14`.

## 5. Inventário preservado dos 33 Resultados
**Fonte oficial:** `src/lib/crm/canonical/results.ts` referenciada por Documentos 09.02/09.04; verificar cada significado no contrato original antes de qualquer proposta.

- **Interesse 001–004:** Interesse demonstrado; Sem interesse; Sem resposta; Nova necessidade identificada.
- **Solução/proposta 005–009:** Solução aprovada; Solução não adequada; Proposta aceita; Proposta em análise; Alteração comercial solicitada.
- **Objeção/decisão 010–016:** Objeção identificada; Objeção resolvida; Objeção não resolvida; Decisão adiada; Decisão depende de terceiro; Desistência informada; Sem solução compatível.
- **Fechamento/pagamento 017–021:** Aguardando dados do cliente; Aguardando pagamento; Pagamento informado; Pagamento confirmado; Pedido confirmado.
- **Continuidade temporal 022:** Retorno combinado.
- **Pós-venda 023–029:** Pedido recebido corretamente; Problema identificado; Problema resolvido; Experiência positiva; Experiência neutra; Experiência negativa; Aceitação positiva na revenda.
- **Estoque/reposição 030–032:** Estoque suficiente; Estoque baixo; Reposição solicitada.
- **Restrição 033:** Não deseja contato.

**Cobertura observada no vídeo:** seleção direta de 003, 022 e 025; outras opções aparecem durante a navegação. **Nenhuma conclusão de teste completo dos 33.** Para avaliar suficiência: registrar fato real, opções candidatas, justificativa, consequência, se houve conflito com resultado existente e se faltou contexto/submotivo; necessidade de código novo somente após evidência estável e aprovação.

## 6. Matriz íntegra dos 18 achados, sem perda
| ID original | Frente principal | Prioridade de tratamento | Natureza atual |
|---|---|---|---|
| CRM-VID-01 | A1 | P0 | Risco de Resultado 025 sem prova |
| CRM-VID-02 | A2 | P0 | Risco de Resultado 022 sem acordo |
| CRM-VID-03 | A3 | P0 | Venda x pagamento x pós-venda |
| CRM-VID-04 | B1 (pré-requisito de A1/A2) | P0 para verificar evidência; P1 para UX | Áudio/limites de contexto |
| CRM-VID-05 | B2 | P1 | Resposta contextual |
| CRM-VID-06 | B3 | P1 | Possível repetição de abordagem |
| CRM-VID-07 | C1 | P2 | Atrito multissistema/frete |
| CRM-VID-08 | C1 | P2 | Documento/custo pós-gravação |
| CRM-VID-09 | C2 | P2 | Navegação do seletor de 33 |
| CRM-VID-10 | A4/B3 | P0 para integridade; P1 para UX | Próxima Ação/unicidade |
| CRM-VID-11 | A4 | P0 | Instrução de retorno sem fato |
| CRM-VID-12 | B3/C4 | P1/P2 | Meta 24h/WhatsApp externo |
| CRM-VID-13 | A4/C3 | P0 para semântica; P2 para visual | Prioridade x etapa x tarefa |
| CRM-VID-14 | A4/C3 | P0 para integridade; P2 para UX | Troca de contato/contexto |
| CRM-VID-15 | C3 | P2 | Start sem elegibilidade |
| CRM-VID-16 | A3/C1 | P0 para reconciliação; P2 para UX | Pedido canônico/fluxo feliz |
| CRM-VID-17 | C2/C4 | P2 | Evento x desfecho |
| CRM-VID-18 | B2 | P1 | Rastreabilidade do enviado |

**Relação com UAT:** manter `CRM-UAT-01…16` no panorama mestre; `CRM-VID` são subitens de evidência, não duplicar entradas, nem dar baixa sem critério. O vídeo pode dar comprovação parcial para U1/U3/Inbox/Assistente, mas sem afirmar anexos persistidos, versão de build ou efeito no banco apenas por tela.

## 7. Critérios de avanço e portões
- **G0 — Assunção:** confirmar revisão de código e fontes; não refazer investigação histórica.
- **G1 — Contraprova factual P0:** revisar 025, 022, áudio/WhatsApp e Pedido real por leitura autenticada permitida, sem gravações; emitir parecer fato comprovado / não comprovado / não acessível.
- **G2 — Decisão de engenharia:** somente após falha demonstrada, propor correção mínima por frente e submeter à autorização; CI/testes unitários específicos.
- **G3 — Qualidade P1:** validar Assistente em casos reais anonimizados e fixtures com/sem áudio; preservar supervisão.
- **G4 — UX P2:** navegar fluxos reais, comparar tempo/esforço, reusar componentes e writers atuais; correção por diferença se aprovada.
- **G5 — Homologação por evidência:** vídeo/imagem + instante + cenário + revisão se disponível + esperado/observado + ID CRM-VID e CRM-UAT + estado + saldo. Evidência parcial não fecha frente; testes isolados para falha, concorrência, duplo envio.
- **G6 — Fechamento:** cada achado terá desfecho `COMPROVADO SEM DEFEITO`, `CORRIGIDO + COMPROVADO`, `MELHORIA APROVADA E ENTREGUE`, `NÃO CONFIRMADO` ou `ADIADO POR DECISÃO`. Encerrar mapa apenas por parecer da Camada Mestre, não por merge.

## 8. Backlog operacional — como registrar a baixa
Para cada item: `ID | fonte (vídeo+mm:ss/PR/doc) | contexto seguro | esperado | observado | impacto | certeza | classe (bug/melhoria/UAT) | prioridade | owner | ação mínima | teste | versão | resultado | estado | vínculo UAT`.

**Estados autorizados:** `EM TRIAGEM`, `AGUARDANDO EVIDÊNCIA`, `FALHA COMPROVADA`, `MELHORIA CANDIDATA`, `DESENVOLVIMENTO AUTORIZADO`, `IMPLEMENTADO SEM UAT`, `COMPROVADO`, `ADIADO`. Não chamar todo item `PENDENTE DE DESENVOLVIMENTO`.

**Regra de segurança especial:** `025`, `022`, `020`, `021`, `033` e ações de Pedido/Próxima Ação/opt-out não recebem escrita automática por dedução; a existência do warning é prova de UI, não do fato.

**Ordem aprovada para investigação:** **A → B → C**, com P0 factual primeiro; prioridade da próxima execução `A1 → A2 → A3 → A4` (B1 fornece evidência multimodal quando necessário), depois `B1 → B2 → B3`, por fim `C1 → C2 → C3 → C4`.

## 9. Resultado esperado do mapa
Manter intactos o processo comercial e a arquitetura já implementados; transformar o vídeo de uso real em evidências verificáveis, correções mínimas justificadas e aprendizagem durável. Não excluir nenhum dos 18 achados, não criar 18 bugs nem 34º Resultado por precaução. A cada nova gravação, revisar apenas o delta e atualizar a trilha de decisão sem bloquear desenvolvimento independente.

## 10. Checkpoint de execução factual A → B → C — 30/11/2026

**Execução investigativa somente leitura registrada:** [Checkpoint A-B-C com contraprovas na base oficial](./CRM_CHECKPOINT_EXECUCAO_MAPA_A_B_C_2026-11-30.md). A1/A2: gravados resultados 025/022, mas conteúdo de áudio e acordo/resolução permanecem sem prova semântica; A3: Pedido de R$ 520,29 com R$ 58,29 de frete, Pix pendente, oito linhas físicas e um documento vinculados; A4: uma tarefa atualmente ativa por contato em ambos os casos. B1: análise do helper mostra que conteúdo dos áudios não é transcrito nesse caminho, e amostra de 13 mensagens do tipo áudio contém conteúdo de 14 caracteres; não presumir interpretação. B2/B3/C1–C4: situações classificadas e vinculadas, sem confundir UAT parcial com conclusão.

**Próxima prioridade:** concluir evidência semântica de A1/A2 (áudios/histórico autorizado), e preparar decisão restrita B1 para tornar os limites do Assistente explícitos. Não executar gravação em produção como teste nem modificar catálogo de Resultados por hipótese.

## 11. Gate B1 — revisão e prévia (30/11/2026)

**PR #1310 Draft** (`fix/crm-b1-audio-context-provenance-20261130`; head `de61cb7cb8b97fb39c7dc2d91a531f44c7776753`). CI GitHub Actions `#46460140153` **SUCCESS** em TypeScript, build e regressões (incluindo `aiContext.test: OK`). A revisão do diff confirmou escopo mínimo: `aiContext.ts`, `aiContext.test.ts` e checkpoint; preserva conteúdo original e declara áudio não transcrito nos modos IA reply/result.

**Portão funcional permanece pendente:** a URL de preview atual do Lovable aponta para commit base `cb67f5a969bbb030b207085ed182326e117740a5`, **diferente** do head da PR. Não havia draft isolado listado no projeto durante esta verificação; por isso não foi possível realizar uma contraprova autenticada da versão alterada. Não confundir aprovação da CI e revisão com UAT aprovada.

**Decisão:** manter PR aberta e sem merge/deploy. Próxima execução: materializar uma prévia identificável pelo head (ou mecanismo equivalente de branch isolada sem efeitos produtivos), testar áudio não transcrito/texto/áudio com transcrição sem enviar mensagem, registrar evidências e submeter integração à Camada Mestre. Checkpoint formal: [PR #1310](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1310#issuecomment-7284563670). Frentes independentes podem prosseguir.

## 12. Tentativa de prévia isolada B1 — rastreabilidade de versão (30/11/2026)

**Solicitação da Camada Mestre:** executar contraprova de preview da PR #1310. **Inspeção técnica:** PR `#1310`, head `de61cb7cb8b97fb39c7dc2d91a531f44c7776753`, segue aberta/Draft. GitHub Actions `CRM Technical Validation` `#46460140153` concluído `SUCCESS`, incluindo TypeScript, build, CRM regressions e `aiContext.test: OK` com fixtures áudio/texto/transporte.

**Bloqueio verificável de preview:** Lovable reporta `latest_commit_sha=0bc454c4dd5a1698f3aa57591cd4d51f1e094342` para a prévia principal, **não** o SHA da PR; a listagem de drafts retornou zero. O conector de Lovable disponibiliza criação de draft, mas não uma operação que importe diretamente branch/commit da PR como código desse draft. Um draft novo apenas da base não comprovava o artefato correto e poderia compartilhar backend produtivo; portanto, **não foi criado um draft vazio nem se inventou homologação**.

**Matriz de evidência B1:** `áudio marcador`, `texto puro`, `áudio com texto semântico`, `conversa mista`, `request result` e `request reply` foram cobertos por regressão automática e CI aprovou. **Observação visual no aplicativo em execução, proveniência build↔head, comportamento real do modelo e segurança de backend isolado NÃO COMPROVADOS.** A aprovação da compilação não fecha UAT.

**Decisão G4/G5:** manter PR #1310 Draft e sem merge/deploy. Próxima ação é disponibilizar ambiente que materialize exatamente o SHA `de61cb7...` com backend descartável/seguro e executar teste autenticado/isolado do Assistente sem envio de mensagens. Se necessário, utilizar modo Work/navegador controlável para avaliar a interface, mas somente após comprovar a versão alvo. A1/A2 e CRM-UAT seguem pendentes na extensão não comprovada. Nenhuma mudança na base, mensagens, catálogo 33 ou aplicações foi realizada nesta tentativa.

## 13. Contraprova isolada de lógica B1 — sem homologação de runtime (30/11/2026)

**Execução adicional por diferença:** preparado demonstrador HTML **local, estático e sem backend**, que reproduz a função `normalizeCrmAiMessageContent` da PR #1310 com três casos de entrada selecionáveis: (1) mensagem `audio` com marcador `Áudio recebido`, (2) mensagem `text` com o mesmo texto literal, (3) mensagem `audio` com texto semântico efetivamente presente. Teste Node.js da regra isolada retornou **4/4 OK** (inclui `ptt` vazio). Pacote `CRM_B1_CONTRAPROVA_ISOLADA_PR1310.zip` gerado na conversa para inspeção local; **não** é versão da aplicação, não usa IA de rede e não acessa clientes.

**Separação rigorosa de portões:** a CI oficial da PR head `de61cb7...` permanece `SUCCESS` (TypeScript, build, regressões, incluindo teste de contexto). O demonstrador local valida comportamento da função em fixture, **não** prova que a prévia Lovable está executando o head, que a IA interpretou corretamente a mensagem nem que o operador vê aviso na UI. Lovable permanece sem draft importado com o SHA da PR. **G5/UAT permanece pendente, PR Draft sem merge/deploy.**

**Próxima etapa obrigatória para fechar B1:** vincular preview seguro ao commit exato da PR e conferir na aplicação em execução que o contexto chega aos modos Resposta/Resultado e que o operador é orientado a verificar áudio, sem gravação ou disparo real. Não baixar A1/A2 ou CRM-UAT por teste sintético.

## 14. Artefato executável exato da PR #1310 — contraprova isolada

**Executado em 30/11/2026.** Criado workflow na branch da PR para produzir pacote `dist` diretamente no **head da PR**, sem deploy de produção, banco ou disparos. Primeira tentativa falhou por runner de teste `tsx` incompatível com `import.meta.env`; corrigido para `vite-node@3.2.4`, igual ao padrão da validação CRM. Uma execução intermediária usou o merge SHA sintético do evento `pull_request`; após revisão, o checkout foi travado para `github.event.pull_request.head.sha` e o carimbo passou a ler `git rev-parse HEAD`. Não confundir estes testes intermediários com o artefato final.

**Prova do artefato final:** PR #1310 head `3bee8b9cfe2a2a47a7d607dfeebc097ad75afc1f`. GitHub Actions `CRM B1 Isolated Preview Artifact` [run #46462970907](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/actions/runs/46462970907) `SUCCESS`; artefato `15399622702`, arquivo entregue na conversa `CRM_B1_PR1310_BUILD_EXATO_3bee8b9c.zip`. O `CRM_B1_BUILD_COMMIT.txt` interno registra exatamente `3bee8b9cfe2a2a47a7d607dfeebc097ad75afc1f`. O bundle cliente compilado contém `audio_untranscribed`. Regressão `aiContext.test.ts` e build passaram no mesmo workflow.

**Execução local isolada:** extraído e servido em `127.0.0.1`, com chamadas `fetch` externas bloqueadas no wrapper de teste. `GET /contatos/inbox` retornou HTTP **200** (HTML SSR da aplicação) e a requisição de asset JavaScript retornou HTTP **200**; nenhum dado de cliente, pedido, mensagem ou banco foi acessado por esta rotina. A interface SSR inicial mostrou apenas estado de carregamento. Tentativas de navegação visual em Chromium/Playwright foram bloqueadas pela política do ambiente com `ERR_BLOCKED_BY_ADMINISTRATOR`, inclusive `localhost` e `file://`; portanto **não houve homologação visual/autenticada nem demonstração de que o operador viu o alerta**.

**Parecer:** `BUILD EXATO + CI + SSR/ASSETS OK; UAT FUNCIONAL AUTENTICADA PENDENTE`. Não alegar homologação de uso real, nem alterar A1/A2, os 33 Resultados, ou fechar `CRM-UAT`. A PR continua Draft, sem merge/publicação. Próximo passo do mapa: abrir a PR em ambiente com navegador controlável e backend isolado verificado, conferir contexto de Resposta e Resultado e preservação do consentimento humano, sem envio para cliente real.

## 15. Decisão do proprietário — UAT diferida sem bloqueio de engenharia

**Autoridade:** proprietário / Camada Mestre, decisão expressa de 30/11/2026: **"As contraprovas de uso real deixe para depois, continue sem bloquear ou travar por isso."**

**Efeito operacional (prevalece sobre referências anteriores a gate impeditivo de UAT):**
- **ADIA** os testes de uso real autenticado/vídeo/interface, incluindo o último gate B1 de áudio, as evidências semânticas A1/A2 e os `CRM-UAT-01…16` na extensão ainda não provada.
- **NÃO** declara esses testes aprovados, executados ou dispensados permanentemente. Permanecem rastreados e agrupados em **FILA UAT DIFERIDA**, sem data inventada e sem bloqueio transversal de desenvolvimento.
- **LIBERA a continuidade técnica por diferença:** primeiro finalizar B1 por engenharia (revisão, resolução de conflitos, CI e integração se tecnicamente segura e autorizada), depois **B2 → B3 → C1 → C2 → C3 → C4**. Entregas podem ter **IMPLEMENTADO SEM UAT**; jamais rotular como homologado.
- **Portões técnicos seguem obrigatórios:** revisão do diff, TypeScript/build/testes, proteção de dados, opt-out, Meta, writers canônicos, Pedido oficial, 33 Resultados, idempotência e isolamento de testes que possam gerar efeitos. Falha técnica real pode bloquear apenas a integração afetada; não outra frente independente.
- Não realizar envio WhatsApp/Meta de teste a clientes, escrita em Pedido/Contato/Resultado, reclassificação retroativa ou alteração de RLS por essa decisão.
- Não reconstruir mapa nem duplicar os 18 achados. Ao retomarmos UAT, executar somente o saldo diferencial com referência ao SHA entregue.

**Saldo do início desta decisão:** B1 PR #1310 teve CI e build exato aprovados em `3bee8b9...`, mas está Draft e sua `mergeable=false` precisa de diagnóstico de conflito/atualização com `main`. Não chamar de integrada até confirmação GitHub. Próxima intervenção sequencial técnica é **B2** (fundamento/objetivo/limites da resposta), mantendo B3 e C após ela.

## 16. Continuidade técnica após decisão de UAT diferida — frentes B/C

**Decisão soberana reafirmada:** provas reais/autenticadas A1/A2/B1 e `CRM-UAT-01…16` ficam na **fila diferida**, sem bloquear outras entregas técnicas. Não estão homologadas. O estado técnico abaixo foi levantado por leitura do código e PRs, não por operação real de cliente.

| Frente | Entrega por diferença | Evidência técnica | Limites |
|---|---|---|---|
| **B1** | Proteger IA de áudio sem transcrição em `aiContext` | PR [#1310](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1310); branch reconciliada com main; CI técnica requerida para integração | Sem transcrever; UAT diferida |
| **B2** | Mostrar objetivo, motivo e base consultada na resposta sugerida | PR [#1312](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1312), CI técnica passou; mantém envio manual | Alerta de áudio só quando sinal B1 presente; UAT diferida |
| **B3** | Alertar mensagem outbound idêntica recente sem proibir reenvio | PR [#1313](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1313), CI técnica passou | Não prova duplicidade; não modifica Meta, reenvio ou tarefas; UAT diferida |
| **C1** | Tornar feedback de Pedido/Pix/documentos fiel ao estado registrado | PR [#1315](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1315). U3 testou estrutura legada e exigiu preservar a chamada `toast.success(result.already_registered...)`; corrigido na branch, revalidar CI | Não confundir Pedido com pagamento liquidado; sem novo writer ou simulador |
| **C2** | Buscar nos 33 Resultados por código e texto com filtro apenas visual | PR [#1314](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1314), CI CRM e U2 passaram | Catálogo 33/33 intacto, confirmação humana preservada; UAT diferida |
| **C3** | Avaliar clareza Inbox/Start/navegação | `StartOpportunityPanel.tsx` já mostra impedidos, consultas incompletas e `Analisar mais 8`; navegação possui guardas existentes | **Não duplicar implementação por hipótese**. Sem deltas técnicos novos demonstrados nesta rodada; UX real diferida |
| **C4** | Avaliar Meta 24h, WhatsApp externo e opt-out | `whatsappOperational.ts` separa verificação UX do servidor autoritativo; `ContactChatPanel.tsx` já bloqueia envio impedido e esclarece link externo | **Não alterar regra Meta/opt-out sem defeito técnico comprovado**. UAT real diferida |

**Sequência:** integrar somente PRs com CI aprovada, revisão segura e branch integrável; executar outras frentes em paralelo sem aguardarem UAT. A ausência de vídeo não autoriza omitir regressão, revisar escopo nem escrever em clientes. Após merge, registrar SHA; se o Lovable publicar automaticamente, conferir publicação à parte e não afirmar deploy apenas por GitHub.

**Critério de fechamento técnico:** `IMPLEMENTADO + CI` e, quando realmente mergeado, `INTEGRADO SEM UAT`. **Critério de fechamento funcional:** ficará reservado à fila UAT diferida, sem data presumida.

## 17. Integração técnica do lote B1/B2/B3/C1/C2 — UAT diferida

**Autoridade:** proprietário decidiu adiar as contraprovas de uso real e liberar a engenharia sem aguardar homologação de interface. **Resultado técnico comprovado:** cinco PRs foram de fato **MERGED** na `main` em 30/11/2026, após validação específica dos deltas:

| Frente | PR | Commit de integração | Evidência de engenharia | Estado funcional |
|---|---|---|---|---|
| B1 — Áudio sem transcrição identificado no contexto do Assistente | [#1310](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1310) | `af479713807f9dd934b29aa213036c496bb537af` | TypeScript, build e CRM regressions `SUCCESS`; workflow temporário de preview removido após prova de artefato | **INTEGRADO SEM UAT** |
| B2 — Objetivo/motivo/base de resposta sugerida | [#1312](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1312) | `2a1d61fbc68b9e6ba2798c4c756e35b515637cca` | CRM Technical Validation `SUCCESS`; envio manual preservado | **INTEGRADO SEM UAT** |
| B3 — Aviso consultivo de texto idêntico recente, sem bloqueio de envio | [#1313](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1313) | `09a8b31347f66949a24534bb125a5b593cdb3c7c` | CI CRM `SUCCESS` após atualização controlada da branch e testes de autoria/tempo/tipo | **INTEGRADO SEM UAT** |
| C1 — Confirmação de Pedido com status de pagamento e quantidade de documentos anexados | [#1315](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1315) | `ea297575ee2e50f12d57b2c9ba9a36207079f8d1` | CI CRM, teste legado U3 e contrato Operações `SUCCESS` após preservar a estrutura de toast e mover testes para suíte de registro | **INTEGRADO SEM UAT** |
| C2 — Busca por código, rótulo e descrição nos **33** Resultados | [#1314](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1314) | `2dd95c56f87eaccf8241d23c519624c23f3c3aa7` | CI CRM e CRM U2 `SUCCESS`; catálogo preservado | **INTEGRADO SEM UAT** |

**Ordem lógica preservada:** fidelidade/contraprova A investigada, B1/B2/B3 entregues; C1/C2 entregues. **C3/C4:** revisão do código atual identificou proteções já existentes (Start informa impedimentos e `Analisar mais 8`; Meta diferencia janela de 24h, link externo e opt-out). Sem falha técnica concreta comprovada, não inventar correção nem repetir implementações; **continuar por diferença** quando houver lacuna observável, com UAT real diferida.

**Pendências não eliminadas:** A1 e A2 carecem dos áudios semanticamente comprovados; outros achados do vídeo `CRM-VID-01…18` e portões `CRM-UAT-01…16` continuam rastreados. Não afirmar resolução de cliente, fechamento de 33 cenários, publicação Lovable ou homologação produtiva por causa de merge no GitHub.

**Regra de continuidade:** futuras melhorias técnicas independentes podem prosseguir com revisão, CI e controle de regressão. Quando o proprietário retomar as contraprovas de uso real, testar somente os saldos funcionais do mapa no aplicativo publicado identificado por versão; preservar fila UAT sem bloquear novas entregas.

## 18. Retomada C3/C4 — delta técnico após lote B1–C2

**Autoridade:** ordem de continuar conforme o mapa; UAT de uso real permanece **DIFERIDA**, sem bloqueio à engenharia. Confirmado neste checkpoint que o Lovable informa `latest_commit_sha=30e388324334723ad05acc4ea85f7ad2d7b508c2`, igual ao commit `main` consultado, e `is_published=true`. Isso **não** comprova qual bundle está efetivamente servido nem equivale a homologação autenticada.

**C3 — PR [#1317](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1317):** a Start já contava contatos bloqueados, mas não expunha seus motivos agregados. Refino puramente consultivo: operador pode expandir contagens por motivo já calculado em `StartOpportunityCandidate.reason`, **sem nomes/IDs**, sem rodar consulta adicional, abrir atendimento, alterar elegibilidade ou gerar campanha. Regressões no `startOpportunityPresentation.test.ts` para agrupamento, `blocked` e separação de `no_signal`.

**C4 — PR [#1318](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1318):** a UI já bloqueia mensagem livre com janela Meta encerrada e trata opt-out; o link de WhatsApp externo não deve parecer um contorno dessas restrições. Texto informativo contextual esclarece que a navegação externa **não registra envio no CRM nem dispensa consentimento/opt-out/regras do canal**. Sem mudar server writer, Meta, permissão, link ou comportamento de envio. Testes no `whatsappOperational.test.ts`, incluindo timestamp futuro.

**Regra de aceite:** CI TypeScript, build, regressões e diff seguro antes de merge; verificar estado da PR para confirmar integração. **Não dar baixa em UAT, A1/A2 ou qualquer um dos 18 achados só porque C3/C4 tiveram engenharia concluída.**

## 19. Fechamento de engenharia C3/C4 — contraprovas funcionais diferidas

**Execução autorizada:** continuar por diferença, sem bloquear engenharia em razão de UAT. **C3 e C4 foram integradas à `main` após sucesso de TypeScript, build e regressões CRM**. Sem alterações de banco, RLS, writers, regras Meta, opt-out ou envio real.

| Frente | PR | Merge SHA | Delta e evidência | Estado |
|---|---|---|---|---|
| **C3** — motivos dos impedimentos na Start | [#1317](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1317) | `6b96c7421addb264b14b669c09d7c3fe4770b1fc` | Expandir motivos **agregados** dos contatos bloqueados, reaproveitando `candidate.reason` sem expor ID/nome; testes no `startOpportunityPresentation.test.ts`; [CRM CI #46476165612](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/actions/runs/46476165612) `SUCCESS` | **INTEGRADO SEM UAT** |
| **C4** — WhatsApp externo e restrições | [#1318](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/pull/1318) | `e84cfeb6890ea77196db3d4b99d118c2a5e7e03e` | Orientação informativa quando opt-out ativo ou janela Meta encerrada: abrir WhatsApp externo não registra mensagem no CRM nem autoriza contornar restrições; testes no `whatsappOperational.test.ts`; [CRM CI #46476176664](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/actions/runs/46476176664) `SUCCESS` | **INTEGRADO SEM UAT** |

**Sincronização Lovable na consulta logo após o merge:** GitHub `main` = `6b96c7421addb264b14b669c09d7c3fe4770b1fc`; Lovable `latest_commit_sha=e84cfeb6890ea77196db3d4b99d118c2a5e7e03e`, `is_published=true`. O Lovable ainda não refletia o **último merge C3** nessa consulta. **Não afirmar que o código de C3 está publicado**, nem que o estado `is_published=true` homologa o atendimento real.

**Resultado do mapa:** engenharia B1/B2/B3/C1/C2/C3/C4 avançou por delta. Os `CRM-VID-01…18`, `CRM-UAT-01…16`, mérito semântico dos Resultados A1/A2 e comprovação visual/uso real seguem na **fila UAT DIFERIDA**, sem bloquear engenharia e sem falsa baixa. Próxima atividade não é reconstruir ou criar novas implementações por hipótese; monitorar sincronização do último commit e continuar qualquer pendência técnica **com evidência concreta**, preservando os mapas soberanos e contratos oficiais.
