# CRM — Checkpoint de execução por diferença | Mapa A → B → C | 30/11/2026

**Origem:** ordem de executar a sequência do `CRM_MAPA_EVOLUCAO_USO_REAL_V1_0_2026-11-30.md`. **Natureza:** execução investigativa **somente leitura** na aplicação Lovable/Código e banco oficial, complementada pelo vídeo original já auditado. Não é homologação integral, nem execução de nova engenharia; o próprio mapa condiciona G2 a fato demonstrado e autorização específica. **Sem dado identificador de cliente neste documento.**

**Ambiente:** projeto Lovable `1720a410-34cd-4410-995c-8c92c7edf16b`, GitHub `amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e`, `main` e base PostgreSQL oficial por consultas estritamente `SELECT`. A revisão exibida pelo Lovable ao início da rodada era `c339f84ba34c3a7fbbaede387e0002eeddc67927`; não é prova de correspondência com o bundle público do navegador.

## A — Etapa prioritária, contraprova factual

### A1 — CRM-RES-025 (Problema resolvido)
- **Vídeo:** seleção manual ~07:00–07:06. **Banco:** histórico em 30/11/2026 15:24:22 UTC, `CRM-RES-025`, origem de escolha `manual`, sem Próxima Ação nova declarada no evento. A consulta à conta da conversa envolvida encontrou **47 mensagens em 14 dias, com 9 registros classificados áudio**, e **1 tarefa ativa atual**.
- **Código:** `canonical/results.ts` define 025 como problema que recebeu resolução suficiente; `transitions.ts` não obriga nova Próxima Ação. O `resultConfirmationContext.ts` fornece warning **genérico** para resultados que pedem contexto, não requer anexar prova ou identificar qual problema se resolveu.
- **Veredito:** **gravação confirmada; mérito factual NÃO COMPROVADO**. Sem transcrição dos áudios e leitura semântica íntegra, não declarar escolha errada nem corrigir retroativamente.
- **Proposta condicionada:** orientar o operador a confirmar a resolução concreta; distinguir `024 identificado` / `025 resolvido` / `027 neutro` / `028 negativo`; usar confirmação humana sem novo writer.

### A2 — CRM-RES-022 (Retorno combinado)
- **Vídeo:** seleção manual ~13:30–14:00. **Banco:** histórico 30/11/2026 15:31:21 UTC, `CRM-RES-022`, `CRM-PA-014` registrada, campos de data de Próxima Ação e retorno preenchidos, origem `manual`; **1 tarefa ativa atual** para o contato. Histórico de 14 dias da conversa: **49 mensagens, 9 registros áudio**.
- **Código:** UI exige data e informa que retorno precisa ter sido combinado; `transitions.ts` diferencia contexto de retorno concreto. **Data preenchida não valida concordância bilateral.**
- **Veredito:** **gravação e data confirmadas; compromisso externo NÃO COMPROVADO**. Há dependência de áudio/histórico. Sem evidência de duplicidade de Próxima Ação ativa no estado lido, mas uma consulta pontual não prova ausência histórica de duplicidade.
- **Proposta condicionada:** reforçar diferença `022` (acordo real), `013` (decisão adiada) e botão `Adiar` (controle interno), mantendo operadores com liberdade e sem forçar novo código.

### A3 — Venda/Pix A receber/Pedido e pós-venda
- **Vídeo:** total R$ 520,29 com frete R$ 58,29; mensagem “Venda fechada – pós-venda agendado”.
- **Banco:** um Pedido correspondente criado em 30/11/2026 15:22:02 UTC, canal `whatsapp`, `sale_origin=crm_inbox`, `total_value=520.29`, `shipping_amount=58.29`, método `pix`, `payment_status=pendente`, estado Pedido `pendente` e operacional `todo`; possui **8 linhas físicas de itens**, **1 registro em `order_documents`**, e data de entrega cadastrada.
- **Importante:** soma simples de `order_items.quantity × unit_price` não representa necessariamente o valor comercial por se tratar de expansão física/apresentações; conciliar pelo contrato do Pedido, jamais declarar discrepância com base nesse agregado bruto.
- **Veredito:** **venda, frete, itens, vínculo CRM e existência de documento confirmados no banco**; pagamento **não** confirmado. Post-sale agendado, arquivo fisicamente acessível, granularidade dos itens, separação e causalidade da entrega ainda requerem evidências específicas.
- **Risco de semântica a investigar:** mensagem “venda fechada” deve ser lida como fechamento comercial, não liquidação de Pix ou entrega realizada. Não afirmar cobrança/expedição errada sem prova.

### A4 — Resultado/Próxima Ação e fila
- **Banco:** nos dois casos prioritários existe **uma tarefa ativa atual por contato**; consultas de histórico registram codes, datas e seleção manual; sem evidência imediata de escrita cruzada.
- **Código:** `AttendanceActionBar.tsx` usa `contextKey` para limpar estado ao trocar contato e bloqueia duplo clique via `resultWriteInFlight`; `canonical/transitions.ts` e `operationalResponsibility.ts` separam responsabilidade/retorno. Banner de retorno automático existe na Inbox.
- **Veredito:** **proteções presentes no código e estado atual compatível com unicidade nos dois casos**; não equivalem a homologação de concorrência, preservação histórica, autoria ou todas as rotas.
- **Pendente:** correlacionar mensagem outbound, criação/substituição de tarefa, data e Resultado com trilha de eventos autorizada, sem alterar banco.

## B — Qualidade do Assistente (investigação iniciada após A)

### B1 — Limites reais do áudio
- **Código lido:** `src/lib/crm/aiContext.ts` carrega mensagens `content, sender, direction, created_at, message_type`, mas repassa à IA **somente `content`** em `CrmAiMessage` sem indicador de tipo e sem processamento/transcrição de áudio nesse helper. Janela limitada a **15 mensagens**, ou **8** quando há memória válida; não confundir janela com histórico completo.
- **Banco, amostra de 30/11/2026 13h–17h UTC:** **13 mensagens `message_type=audio` com conteúdo de comprimento fixo 14 caracteres**, contra 130 mensagens textuais. Isso é consistente com placeholder e **não comprova transcrição dos áudios disponível para o contexto do Assistente**. Não copiar o conteúdo dos áudios.
- **Veredito técnico:** **limitação concreta da construção do contexto do Assistente**, sujeita a confirmar se algum outro serviço de memória/transcrição inclui a informação de forma indireta. Não afirmar que IA ouviu áudio sem prova.
- **Candidato a correção P1:** incluir indicação explícita `áudio não transcrito` e proveniência; impedir inferências de problema/resolução, entrega e compromisso que dependam do conteúdo ausente. Transcrição automática é **frente separada**, dependente de política, autorização, custo e segurança.

### B2 — Resposta contextual e supervisão
- **Vídeo:** Assistente sugeriu resposta cordial sobre suporte/avaria, o operador usou e enviou. **Sem prova de erro de conteúdo**, pois os áudios anteriores não foram validados.
- **Veredito:** supervisão humana observada; **melhoria candidata** para explicar fonte, objetivo da mensagem e desconhecimentos antes de inserir no compositor. Preservar `Usar resposta → editar → enviar`, sem envio autônomo.

### B3 — Repetição, retorno e canal
- **Vídeo:** mensagens visivelmente semelhantes em momentos diferentes, banner de retorno programado e limite Meta 24h.
- **Veredito:** **suspeita não comprovada de repetição indevida**; verificar autoria, datas, canal/echo e tarefa oficial antes de propor trava. Jamais bloquear reenvio legítimo automaticamente.

## C — Eficiência e rastreabilidade (triagem de escopo, sem código)

- **C1 — Frete/PDF/Pedido:** comprovados Pedido e vínculo de documento no banco; falta validar acesso ao arquivo, conciliação de frete/custo e redução de alternâncias sem duplicar writer de frete/financeiro.
- **C2 — Escolha dos 33:** catálogo canônico e UI com atalhos contextuais existentes; investigar busca/agrupamento de interface mantendo todos os 33 e nenhum resultado automático. Nenhum 34º autorizado.
- **C3 — Inbox/Start:** estados e retornos observados no vídeo; provas parciais, não aceite de todas as larguras/filtros/guardas.
- **C4 — Meta/WhatsApp:** limite de 24h e link externo visíveis; verificar consistência entre envio oficial, eco e opt-out em casos legítimos, sem disparos artificiais.

## Status e decisões
| Bloco | Resultado técnico desta rodada | Estado |
|---|---|---|
| A1 | Resultado 025 registrado; prova de resolução indisponível | AGUARDANDO EVIDÊNCIA |
| A2 | Resultado 022/data/tarefa registrados; acordo não demonstrado | AGUARDANDO EVIDÊNCIA |
| A3 | Pedido real, Pix pendente, frete, itens e documento localizados | PARCIALMENTE COMPROVADO |
| A4 | Unicidade atual para os dois contatos e guardas de UI presentes | PARCIALMENTE COMPROVADO |
| B1 | Limitação de contexto com áudios demonstrada no helper; proveniência ainda a conferir | LACUNA TÉCNICA CANDIDATA |
| B2 | Sugestão/manualidade observadas; adequação contextual não comprovada | MELHORIA CANDIDATA |
| B3 | Potencial repetição/outbound sem diagnóstico definitivo | AGUARDANDO EVIDÊNCIA |
| C1 | Persistência básica de Pedido/documento comprovada | PARCIAL |
| C2 | Catálogo 33/33 íntegro; UX de localização ainda investigativa | MELHORIA CANDIDATA |
| C3 | Navegação/Start parcial pelo vídeo | AGUARDANDO UAT |
| C4 | Fluxo Meta/WhatsApp parcial pelo vídeo | AGUARDANDO UAT |

**Regra operacional:** não há fato suficiente para modificar o Resultado de clientes, adicionar código 034, alterar writer do Pedido, montar transcrição de áudio em produção, alterar Meta, publicar ou fazer merge. Próximo passo com maior valor: **conferência semântica autorizada dos áudios e contexto de A1/A2**, sem inferir conteúdo, seguida de proposta mínima para B1 com testes e decisão da Camada Mestre. Continuar demais frentes independentes normalmente.

**Relação com filas existentes:** `CRM-VID-01…18` continuam íntegros no mapa de evolução; `CRM-UAT-01…16` seguem abertos na extensão não comprovada. Não dar baixa global com base nestes SELECTs; evidências parciais podem ser anexadas aos itens específicos.
