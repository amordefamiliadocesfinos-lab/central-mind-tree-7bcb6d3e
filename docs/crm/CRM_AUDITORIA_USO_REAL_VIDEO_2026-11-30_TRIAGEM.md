# CRM — Auditoria de vídeo de uso real | triagem de 30/11/2026

**Fonte exclusiva de observação:** vídeo encaminhado pelo proprietário `Design sem nome(5).mp4`, duração aproximada **14min30s** (00:00–14:30), tela 1358×626, 30 fps. **Confronto técnico adicional:** `src/lib/crm/canonical/results.ts` e `src/lib/crm/resultConfirmationContext.ts` na `main` do GitHub. **Natureza:** inventário preliminar de evidência, riscos e melhorias; não há gravação no sistema produtivo pela auditoria e não há autorização de implementação automática.

**Privacidade:** não reproduzir nomes, telefone, endereços, CPF, documentos comerciais ou dados de contatos exibidos no vídeo; utilizar tempo, cena e tipo de atendimento. Não subir capturas de dados reais ao repositório.

**Limites de prova:** a auditoria visual identifica telas e interações, **não prova o conteúdo dos áudios de clientes** (clipes de 45s e 27s aparecem no CRM, entre outros) nem a persistência interna do banco, causa-raiz de qualquer retorno, rede Meta, ou que o vídeo percorra os 33 Resultados. Quando não há confirmação de fato, manter como investigação, não marcar bug.

## 1. Linha do tempo observada

| Tempo aproximado | Ação/evidência visível | Leitura prudente |
|---|---|---|
| 00:00–00:15 | Start da Inbox com análise de oito contatos, todos impedidos para abordagem paralela; abre Registrar venda no CRM | O bloqueio de abordagem não comprova falha; depende de elegibilidade do recorte |
| 00:15–00:45 | Formulário de venda, inclusão de itens/sabores e seleção de apresentação/variante | Teste real parcial da U1, sem medir todas as larguras |
| 00:45–02:50 | Consulta no WhatsApp Web, ferramenta externa de frete, opções de transportadoras e QR Pix | Trabalho multissistema; não inferir integração automática nem pagamento recebido |
| 03:00–04:55 | Formulário CRM: frete cobrado, status A receber, forma Pix, datas, documento PDF; subtotal R$ 462,00 + frete R$ 58,29 = R$ 520,29; botão entra em “Finalizando documentos e custos…” | U1/U3 exercitadas em fluxo real; verificar registro final de custos/documento por link canônico; não reproduzir documentos |
| 05:05 | Toast “Venda fechada - pós-venda agendado”, modal fechado, fila volta a ser apresentada | Confirma feedback do aplicativo, não confirma por si só pagamento/entrega, anexos e conciliação |
| 05:15–06:45 | Alterna atendimentos, orientação P0/P1, adiamento, consulta a recebimento por mensagem/áudio, reação e anexo | Fluxos reais variados; avalia preservação da tarefa e do contexto |
| 07:00–07:06 | Seleciona **025 — Problema resolvido** em pós-venda; aparece alerta pré-confirmação; registro confirmado e orientação subsequente mantém resposta pendente | Exige comprovar resolução real na conversa/áudios; a última resposta textual curta não confirma por si só |
| 07:15–07:30 | Duas mensagens outbound com texto aparentemente idêntico, registradas em horários diferentes; depois registra **003 — Sem resposta** | Risco de repetição sem advertência; não atribuir automaticamente envio duplicado ao software |
| 09:00–10:00 | Lista extensa de resultados; inclui **023 — Pedido recebido corretamente**, **025 — Problema resolvido**, **030 — Estoque suficiente**, **031 — Estoque baixo**, **032 — Reposição solicitada** | Presença dos códigos não valida adequação semântica a cada contato |
| 10:35–10:55 | Aciona Assistente; aparece sugestão textual na lateral e opção “Usar resposta”; proposta é colocada no compositor | Existe geração/aproveitamento humano; qualidade depende das evidências e do áudio |
| 11:00–11:30 | Mensagem do Assistente revisada e enviada; interface mostra “Envio confirmado — retorno automático programado” | Verificar retorno criado, data e unicidade com a tarefa existente |
| 13:30–14:00 | Em atendimento com texto visível semelhante a “vai me avisando então boas vendas”, seleciona **022 — Retorno combinado**, escolhe data e confirma | A frase visível isolada não demonstra compromisso bilateral com data; verificar contexto integral e origem da data |
| 14:00–14:30 | Retorna à fila e a outros atendimentos; estado de conversa/ação varia | Evidência de continuidade da navegação, não homologação de todo o CRM |

## 2. Resposta realmente vista do Assistente CRM

Em ~10:51 o painel mostra: **“Perfeito, Alexandre! Se notar qualquer avaria ou precisar de algum suporte com os produtos, só me avisar por aqui.”** [nome próprio omitido deste resumo por privacidade]. O operador acionou **Usar resposta**, revisou o texto no compositor e houve envio.

**Avaliação:** tom cordial, curto, não afirma preço ou pagamento, não executa ação sozinho. **Risco contextual:** “avaria” e “com os produtos” podem pressupor contexto de entrega/uso que a última mensagem textual “Ata, entendi” não comprova; os áudios prévios não foram semanticamente verificados nesta auditoria. **Melhoria:** apresentar ao lado da sugestão a evidência efetivamente lida, objetivo comercial (resolver dúvida, confirmar entrega, manter contato etc.) e aviso quando áudio/imagem relevante não puder ser interpretado. Prefira pergunta útil e única quando falta fato decisivo, sem interrogatório ou abordagem comercial indevida.

**Não confundir:** texto do Assistente (IA) ≠ banner determinístico de orientação P0/P1 ≠ sugestão de Resultado ≠ ação real do operador. A auditoria não encontrou prova de geração autônoma de venda, Resultado ou mensagem.

## 3. Lista de achados por diferença — triagem, NÃO bugs homologados

| ID | Prioridade | Momento | Achado / ação específica | Classe | Relacionamento |
|---|---|---|---|---|---|
| CRM-VID-01 | Alta | 07:00–07:06 | **025 Problema resolvido** após resposta curta: exigir checagem de resolução efetiva, inclusive áudios, antes de aceite. Uma frase como “entendi” não comprova resolução. | Risco de classificação; investigar | UAT-02/10 |
| CRM-VID-02 | Alta | 13:30–14:00 | **022 Retorno combinado** com data atribuída pelo operador; confrontar se houve acordo do cliente ou somente despedida/retorno informal. Alternativa para lembrete interno é **Adiar**, não fabricar combinado. | Risco de classificação; investigar | UAT-02/10 |
| CRM-VID-03 | Alta | 05:00–05:05 | “Venda fechada/pós-venda agendado” mesmo com pagamento “A receber” e Pix: conferir semântica de fechamento comercial ≠ pagamento confirmado ≠ entrega ≠ satisfação, bem como gatilho/data de pós-venda. | Contraprova de integridade | UAT-01/03/15 |
| CRM-VID-04 | Alta | 07:00; 10:45–11:00 | Mensagens de voz relevantes visíveis: determinar se a IA recebeu transcrição ou apenas placeholders e se a proposta/Resultado declara limites de evidência. Nunca afirmar conteúdo de áudio não analisado. | Cobertura multimodal, investigar | UAT-10/14 |
| CRM-VID-05 | Média | 10:51 | Assistente sugere resposta cordial, mas possivelmente genérica e prematura sobre “avaria”; apresentar fundamento/objetivo e não presumir entrega. | Melhoria de qualidade contextual | UAT-10 |
| CRM-VID-06 | Média | 07:15–07:30 | Duas abordagens outbound visualmente iguais em datas/horários distintos; distinguir reenvio intencional de duplicidade e avisar quando texto idêntico recente já constar no histórico. | Análise anti-repetição | UAT-10/14 |
| CRM-VID-07 | Média | 00:45–04:55 | Venda depende de WhatsApp externo, calculadora de frete e pagamento em guia separada; avaliar redução de alternância e vínculo de cotação, sem recriar ferramenta financeira/logística. | Atrito operacional | UAT-01/15 |
| CRM-VID-08 | Média | 04:30–05:05 | PDF incluído e interface “Finalizando documentos e custos”; confirmar no Pedido oficial tanto a persistência do documento quanto custo/logística, não só o toast. | Contraprova U3 | UAT-03/15 |
| CRM-VID-09 | Média | 07:00–09:30 | Dropdown de 33 códigos é longo e exige busca visual; melhorar pesquisa/atalhos contextuais e diferenciador “fato vs etapa vs ação”, mantendo todos os códigos disponíveis. | UX de seleção | UAT-02 |
| CRM-VID-10 | Média | 11:55–13:55 | Envio sinaliza retorno automático; depois operador seleciona 022. Confrontar data, writer único e se a nova decisão substitui ou preserva exatamente uma Próxima Ação oficial. | Integridade de continuidade | UAT-10 |
| CRM-VID-11 | Média | 07:26 | Após 003 Sem resposta, interface sugere “aguardar compromisso”; comparar com existência real da próxima ação. Evitar sugerir compromisso futuro inexistente. | Clareza de feedback; verificar | UAT-02/10 |
| CRM-VID-12 | Média | 05:15–14:00 | “Meta 24h encerrada” e “Abrir WhatsApp” são visíveis em múltiplos contatos; separar limites de envio pelo CRM e comunicação externa sem confundir janela de atendimento ou autorizar contato indevido. | Comunicação e canais | UAT-14 |
| CRM-VID-13 | Média | 00:00–14:30 | Fila exibe P0, P1, estado fechado, aguardando, pós-venda e ação atrasada; esclarecer visualmente prioridade, etapa, conversa e obrigação para evitar interpretar um selo como resolução do outro. | Hierarquia funcional | UAT-04/10 |
| CRM-VID-14 | Média | 05:05–06:45; 13:30 | Repetidas mudanças de contato e painéis Resultado/Ficha/Assistente; comprovar preservação do contexto e que resultado de um contato nunca seja aplicado ao seguinte. | Regressão por uso | UAT-04/07/09 |
| CRM-VID-15 | Baixa | ~00:00 | Start indica oito contatos impedidos no recorte; verificar se “Analisar mais” e justificativas de bloqueio estão claras, sem interpretar zero sugestão como defeito. | UX consultiva | UAT-08 |
| CRM-VID-16 | Média | 04:55–05:10 | A gravação real da venda comprova um fluxo feliz; falta conferência no Pedido de itens, apresentação, desconto, frete, anexo, vínculo, status e retorno. | UAT não encerrado | UAT-01/03/15 |
| CRM-VID-17 | Média | 09:00–10:00 | A lista contém categorias corretas, mas não oferece contexto visual suficiente para casos de **entrega não recebida, documento enviado, frete cotado e resposta social curta**; essas ocorrências podem ser eventos/tarefas, não novos Resultados. | Modelagem de processo — investigar | UAT-02/10 |
| CRM-VID-18 | Média | 10:50–11:20 | “Usar resposta” insere texto no compositor e envio ocorre separadamente; preservar essa supervisão e tornar claro o que foi sugerido, editado e efetivamente enviado. | Evidência positiva e melhoria de proveniência | UAT-10/14 |

## 4. Auditoria dos 33 Resultados — inventário canônico completo, NÃO 33 UATs

Fonte `src/lib/crm/canonical/results.ts` (referência interna Documento 09.04, seção 5; 09.02 semântica). **Todos os 33 códigos existem na fonte; não significa que os 33 foram exercitados no vídeo.**

| Grupo | Códigos e conceitos | Parecer em relação ao vídeo |
|---|---|---|
| Interesse | 001 Interesse demonstrado, 002 Sem interesse, 003 Sem resposta, 004 Nova necessidade | Cobertura essencial; 003 observado em uso, conferir tentativas e intervalos. “Entendi/ok” sem contexto não demonstra 001 ou 002. |
| Solução/proposta | 005 Solução aprovada, 006 Solução não adequada, 007 Proposta aceita, 008 Proposta em análise, 009 Alteração solicitada | Cobertura adequada em princípio; cotação de frete e envio de PDF são **eventos/documentos**, não necessariamente proposta aceita. |
| Objeção/decisão | 010 Objeção identificada, 011 resolvida, 012 não resolvida, 013 Decisão adiada, 014 depende de terceiro, 015 Desistência, 016 Sem solução compatível | Cobre objeção/decisão; não equiparar atraso logístico a decisão comercial adiada. |
| Fechamento/pagamento | 017 Aguardando dados, 018 Aguardando pagamento, 019 Pagamento informado, 020 Pagamento confirmado, 021 Pedido confirmado | Distinção crucial no fluxo PIX/A receber; registro da venda por writer canônico não é o mesmo fato que pagamento recebido ou entrega. |
| Temporal | 022 Retorno combinado | Insuficiência provável de UX de evidência: requer acordo real com cliente e data. Observação de 13:30–14:00 é a principal contraprova. |
| Pós-venda | 023 Pedido recebido corretamente, 024 Problema identificado, 025 Problema resolvido, 026 Experiência positiva, 027 neutra, 028 negativa, 029 Aceitação positiva na revenda | Cobre pós-venda geral. **024** representa reclamação de entrega; **025** exige resolução efetiva, não apenas reconhecimento da explicação. |
| Estoque/reposição | 030 Estoque suficiente, 031 baixo, 032 Reposição solicitada | Existem; não equiparar “como estão as vendas” a confirmação de estoque/recompra. |
| Restrição | 033 Não deseja contato | Essencial, deve preservar opt-out e ausência de envio posterior; não exercitado no vídeo. |

**Parecer quanto à suficiência:** os 33 cobrem as famílias centrais de desfecho e **não há evidência para acrescentar automaticamente um 34º**. A maior lacuna observável é classificar com fidelidade o fato e vincular corretamente **Resultado → tarefa/retorno/etapa**, e distinguir os eventos de processo (mensagem enviada, áudio recebido, cotação, comprovante, entrega pendente) de desfechos comerciais. Se uso real repetido demonstrar desfecho estável não representável, primeiro propor submotivo/campo de contexto ou evolução formal dos Documentos 09.02/09.04 — sem alterar códigos em produção nesta auditoria.

## 5. Prioridades para próxima etapa

**Prioridade A — sem mudança de código por hipótese:** revisar prova dos fatos para 025 e 022 nos casos reais, conferir áudio/WhatsApp e linha histórica do Resultado, e conciliar venda A receber com Pedido/post-sale. Registrar apenas divergências efetivamente reproduzidas.

**Prioridade B — testes e UX do Assistente:** qualificar contexto disponível (texto/áudio/anexo), exibir fundamento e intenção da resposta, apontar informação incompleta, reforçar validação humana; evitar repetição de abordagem.

**Prioridade C — atritos operacionais e evidência:** reduzir trocas entre frete, documentação e pedido, expor status final de documento/custo no Pedido e melhorar busca dos 33 Resultados mantendo seu catálogo canônico.

**Controle de continuidade:** associar os achados `CRM-VID-01…18` como **subitens em triagem** aos IDs `CRM-UAT` indicados, sem baixar UAT automaticamente e sem adicionar 18 bugs ao roadmap. Somente após evidência conclusiva e autorização específica transformar em tarefa de engenharia.

**Portões preservados:** desenvolvimento de frentes independentes autorizadas não bloqueado pela UAT; não enviar mensagem, registrar Resultado, alterar Pedido, cliente, banco, arquitetura, RLS ou matriz canônica por causa deste parecer.
