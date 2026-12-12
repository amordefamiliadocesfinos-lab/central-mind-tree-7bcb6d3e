import { guardTreatableObjectionReply, suggestCrmReplyFromContext, normalizeReplyResponse, withOpenOccurrenceGuidance, guardPrematurePurchaseCommitment, qualifyCrmResaleConversation } from './aiReplySuggestion';
import type { CrmAiContext } from './aiContext';
import { isRecentIdenticalCrmOutbound } from './recentReplySimilarity';
import { summarizeCrmAssistantReply } from './assistantReplyProvenance';
import { recentCommercialReferences, currentCrmProposalRevision } from './recentCommercialReference';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`FRENTE 4.4 — Resposta sugerida: ${message}`);
}

function context(overrides: Partial<CrmAiContext> = {}, messages: any[] = []): CrmAiContext {
  return {
    generatedAt: new Date().toISOString(),
    contact: { id: 'c1', name: 'Amor', stage: 'negociacao', origin: 'whatsapp', optOut: false, temperature: 'quente' } as any,
    conversation: { id: 'conv1', state: 'em_atendimento', status: 'open', needsReply: true, returnAt: null, lastInboundAt: null, lastOutboundAt: null } as any,
    messages: messages as any,
    history: [], lastResult: null, lastResultAt: null, nextAction: null, tasks: [],
    purchases: { paidOrdersCount: 0, lifetimeValue: null, lastOrders: [] },
    tags: [], campaign: null,
    catalogs: { results: [], nextActions: [] },
    limits: { messages: 15, historyEvents: 8, tasks: 3, orders: 3 } as any,
    ...overrides,
  } as CrmAiContext;
}

const inbound = (content: string) => ({ id: 'm1', direction: 'inbound', content, createdAt: new Date().toISOString() });
const outbound = (content: string) => ({ id: 'm2', direction: 'outbound', content, createdAt: new Date().toISOString() });

async function run() {
  let lastPayload: any = null;
  const stub = (response: any) => async (payload: unknown) => { lastPayload = payload; return response; };

  // CRM11 R01 — ocorrência vigente e obrigação visíveis mesmo sem nova resposta.
  const open = context({
    lastResult: { code: 'CRM-RES-024', label: 'Problema identificado' } as any,
    operational: {
      contactId: 'c1', conversationId: 'conv1', lastResultCode: 'CRM-RES-024',
      obligation: { title: 'Tratar ocorrência', dueAt: null, source: 'official_task' },
    } as any,
  }, [inbound('Quantidade afetada informada'), outbound('Vou conferir o lote.')]);
  const noReply = await suggestCrmReplyFromContext(open, {
    decision: { shouldReply: false, reason: 'Sem nova mensagem' } as any,
    invoke: async () => { throw Error('não deve chamar IA sem resposta'); },
  });
  assert(noReply.reply === null && noReply.reason.includes('não comprova resolução')
    && noReply.reason.includes('Tratar ocorrência') && noReply.reason.includes('sem data registrada'),
    'R01: silêncio não encerra ocorrência e tarefa oficial sem data fica visível');
  const dated = { ...open, operational: { ...open.operational!, obligation: {
    title: 'Tratar ocorrência', dueAt: '2026-12-03T12:00:00Z', source: 'official_task' as const,
  } } };
  const baseSuggestion = normalizeReplyResponse({ suggested_reply: 'Vou conferir.', reason: 'Revisar' });
  const reviewed = withOpenOccurrenceGuidance(dated, baseSuggestion);
  assert(reviewed.reply === baseSuggestion.reply && reviewed.message === baseSuggestion.message
    && reviewed.reason.includes('03/12/2026') && reviewed.reason.includes('09:00'),
    'R01: prazo existente apresentado, sem alterar texto da resposta');
  const unknown = withOpenOccurrenceGuidance({ ...open, operational: undefined }, baseSuggestion);
  assert(unknown.reason.includes('não confirmada') && !unknown.reason.includes('Tratar ocorrência'),
    'R01: leitura indisponível não fabrica obrigação');
  const otherContact = withOpenOccurrenceGuidance({ ...open, operational: {
    ...open.operational!, contactId: 'outro',
  } }, baseSuggestion);
  assert(!otherContact.reason.includes('Tratar ocorrência'), 'R01: não expor obrigação de outro contato');
  const otherConversation = withOpenOccurrenceGuidance({ ...open, operational: {
    ...open.operational!, conversationId: 'outra',
  } }, baseSuggestion);
  assert(!otherConversation.reason.includes('Tratar ocorrência'), 'R01: não expor obrigação de outra conversa');
  const resolved = withOpenOccurrenceGuidance({ ...open, lastResult: { code: 'CRM-RES-025', label: 'Problema resolvido' } as any }, baseSuggestion);
  assert(resolved === baseSuggestion, 'R01: não reabrir ocorrência a partir de histórico antigo');
  const reference = withOpenOccurrenceGuidance({ ...open, operational: { ...open.operational!, obligation: {
    title: 'Acompanhar', dueAt: null, source: 'contact',
  } } }, baseSuggestion);
  assert(reference.reason.includes('não comprova tarefa oficial ativa'), 'R01: distinguir texto da ficha de tarefa oficial');
  const absent = withOpenOccurrenceGuidance({ ...open, operational: { ...open.operational!, obligation: null } }, baseSuggestion);
  assert(absent.reason.includes('Nenhuma obrigação retornada') && absent.reason.includes('não comprova tratamento concluído'),
    'R01: ausência de obrigação não é resolução');

  // R02: references preserve source, not automatic commitments or send decisions.
  const reference = (id: string, content: string, overrides = {}) => ({
    id, content, conversation_id: 'conv1', sender: 'agent', source: 'crm',
    message_type: 'text', delivery_status: 'sent', created_at: '2026-12-02T15:00:00Z', ...overrides,
  });
  const refs = [
    reference('1', 'A entrega será terça-feira.', { created_at: '2026-12-02T14:00:00Z' }),
    reference('2', '120 trufas por R$ 200.'),
    reference('3', 'Entrega sexta-feira?', { sender: 'customer' }),
    reference('4', 'Entrega amanhã.', { conversation_id: 'other' }),
    reference('5', 'Entrega hoje.', { delivery_status: 'failed' }),
    reference('6', 'Entrega hoje.', { sender: 'ai_suggestion' }),
    reference('7', 'Entrega hoje.', { message_type: 'audio' }),
  ];
  const references = recentCommercialReferences(refs, 'conv1', 'Posso mudar para quarta-feira?');
  assert(references.length === 2 && references.some(r => r.message.id === '1' && r.kinds.includes('data/prazo'))
    && references.some(r => r.message.id === '2' && r.kinds.includes('quantidade') && r.kinds.includes('valor/condição')),
    'R02: data, preço e quantidade com fonte original; excluir inbound, falhas, mídia, outra conversa e IA');
  assert(recentCommercialReferences(refs, 'conv1', '  ').length === 0
    && recentCommercialReferences(refs, null, 'Resposta').length === 0
    && recentCommercialReferences([], 'conv1', 'Resposta').length === 0,
    'R02: sem fonte/draft não fabricar compromisso');
  const revised = recentCommercialReferences([...refs, reference('8', 'A entrega mudou para sexta-feira.', { created_at: '2026-12-02T16:00:00Z' })], 'conv1', 'Confirmado');
  assert(revised.some(r => r.message.id === '8') && !revised.some(r => r.message.id === '1'),
    'R02: alteração legítima mais recente substitui referência anterior da categoria');
  assert(recentCommercialReferences([reference('9', 'Bom dia!')], 'conv1', 'Olá').length === 0,
    'R02: mensagem sem condição comercial não gera referência');

  // CRM B2 — transparência consultiva, sem mutação/ação.
  const objective = summarizeCrmAssistantReply(context({}, [inbound('Como faço para comprar?')]), { intent: 'answer' });
  assert(objective.objective.includes('Responder') && objective.basis.includes('1 mensagem')
    && objective.limitation === null, 'B2: texto normal deve explicar objetivo e fonte sem falso alerta.');
  const incomplete = summarizeCrmAssistantReply(context({}, [
    { ...inbound('[Áudio não transcrito: conteúdo falado indisponível.]'), contentAvailability: 'audio_untranscribed' },
  ]), { intent: 'clarify' });
  assert(incomplete.objective.includes('esclarecimento') && incomplete.limitation?.includes('áudio não transcrito'),
    'B2: áudio indisponível exige ressalva e preserva decisão humana.');
  const noMessages = summarizeCrmAssistantReply(context(), null);
  assert(noMessages.basis.includes('Sem mensagens recentes') && noMessages.limitation === null,
    'B2: sem janela de mensagens não inventar origem nem áudio.');

  // CRM B3 — alerta consultivo não interfere no envio ou no catálogo canônico.
  const now = new Date('2026-11-30T14:00:00Z');
  const recent = [{ sender: 'agent', message_type: 'text', content: 'Pode conferir o recebimento?', created_at: '2026-11-30T13:30:00Z' }];
  assert(isRecentIdenticalCrmOutbound('  PODE   CONFERIR O RECEBIMENTO? ', recent, now),
    'B3: conteúdo idêntico enviado recentemente deve gerar somente aviso.');
  assert(!isRecentIdenticalCrmOutbound('Pode conferir o recebimento?', [{ ...recent[0], sender: 'customer' }], now),
    'B3: fala do cliente jamais equivale a reenvio do operador.');
  assert(!isRecentIdenticalCrmOutbound('Pode conferir o recebimento?', [{ ...recent[0], created_at: '2026-11-28T12:00:00Z' }], now),
    'B3: mensagem fora das 24 horas não deve gerar alerta.');
  assert(!isRecentIdenticalCrmOutbound('Pode conferir o recebimento?', [{ ...recent[0], message_type: 'audio' }], now),
    'B3: o marcador de áudio não pode ser tratado como mensagem de texto duplicada.');
  assert(!isRecentIdenticalCrmOutbound('Bom dia', recent, now) && !isRecentIdenticalCrmOutbound('Pode conferir o pagamento?', recent, now),
    'B3: saudação curta e mensagem diferente não geram alerta.');

  // A. Cliente demonstra interesse → resposta coerente que avança a conversa.
  const a = await suggestCrmReplyFromContext(
    context({}, [inbound('Gostei! Como faço para comprar?')]),
    { result: { code: 'CRM-RES-002', label: 'Interesse demonstrado' }, invoke: stub({ suggested_reply: 'Que ótimo! Posso já reservar o seu pedido.', reason: 'Avançar', tone: 'consultivo' }) },
  );
  assert(a.reply && a.reply.length > 0, 'A: deve sugerir resposta com interesse demonstrado.');
  assert((lastPayload as any).mode === 'reply', 'A: deve usar o modo reply do crm-ai-assistant.');
  assert((lastPayload as any).context === undefined || (lastPayload as any).context.contact.id === 'c1', 'A: deve enviar o CrmAiContext.');

  // B. Cliente vai analisar → sem pressão indevida (respeita a IA e o contexto).
  const b = await suggestCrmReplyFromContext(
    context({}, [inbound('Vou analisar e te falo.')]),
    { result: { code: 'CRM-RES-008', label: 'Proposta em análise' }, invoke: stub({ suggested_reply: 'Claro, fico à disposição. Qualquer dúvida é só chamar.', reason: 'Sem pressão' }) },
  );
  assert(b.reply?.includes('disposição'), 'B: resposta deve ser sem pressão.');
  assert(lastPayload.result.code === 'CRM-RES-008', 'B: Resultado deve ir no payload.');

  // C. Pagamento confirmado → resposta coerente com próximo passo.
  const c = await suggestCrmReplyFromContext(
    context({}, [inbound('Fiz o pix agora')]),
    {
      result: { code: 'CRM-RES-020', label: 'Pagamento confirmado' },
      nextAction: { nextActionCode: null, nextActionLabel: null },
      invoke: stub({ suggested_reply: 'Pagamento confirmado! Já entrou na produção.', reason: 'Reconhecer e orientar' }),
    },
  );
  assert(c.reply && lastPayload.nextAction.code === null, 'C: ausência de próxima ação deve ser transmitida.');

  // D. Campanha respondida → contexto de campanha vai no payload.
  const d = await suggestCrmReplyFromContext(
    context({ campaign: { campaignId: 'x', campaignName: 'TESTE CAMPANHA 03', sentAt: '2026-08-30', responded: true } as any }, [inbound('Oi, vi sua mensagem da campanha')]),
    { invoke: stub({ suggested_reply: 'Oi! Que bom que viu nossa novidade.', reason: 'Campanha' }) },
  );
  assert(d.reply && lastPayload.context.campaign?.campaignName === 'TESTE CAMPANHA 03', 'D: contexto de campanha deve ser enviado.');

  // E. Aguardando cliente (último outbound) → pode retornar null.
  const e = await suggestCrmReplyFromContext(
    context({}, [outbound('Enviei os valores, qualquer coisa me chama.')]),
    { invoke: stub({ suggested_reply: null, reason: 'Aguardando retorno do cliente.' }) },
  );
  assert(e.reply === null, 'E: deve poder retornar null aguardando cliente.');

  // F. Opt-out sem inbound → null sem sequer chamar a IA.
  lastPayload = null;
  const f = await suggestCrmReplyFromContext(
    context({ contact: { id: 'c1', name: 'Amor', stage: 'perdido', optOut: true } as any }, [outbound('Tudo bem?')]),
    { invoke: stub({ suggested_reply: 'Aproveite nossa promoção!', reason: 'x' }) },
  );
  assert(f.reply === null && lastPayload === null, 'F: opt-out sem inbound deve bloquear localmente.');

  // F.1 A decisão canônica deve bloquear antes de qualquer FAQ ou gateway.
  lastPayload = null;
  const decisionBlocked = await suggestCrmReplyFromContext(
    context({}, [inbound('Pode me passar mais detalhes?')]),
    {
      decision: { shouldReply: false, reason: 'Atendimento encerrado.', decisionState: 'closed' } as any,
      invoke: stub({ suggested_reply: 'não pode ser chamado' }),
    },
  );
  assert(decisionBlocked.reply === null && lastPayload === null, 'F.1: shouldReply=false deve retornar null sem chamar reply.');

  // G. Opt-out + inbound recente → pode sugerir resposta.
  const g = await suggestCrmReplyFromContext(
    context({ contact: { id: 'c1', name: 'Amor', stage: 'perdido', optOut: true } as any }, [inbound('Preciso da segunda via da nota')]),
    { invoke: stub({ suggested_reply: 'Claro, já te envio a segunda via.', reason: 'Resposta ao inbound do cliente.' }) },
  );
  assert(g.reply?.includes('segunda via'), 'G: opt-out com inbound pode responder.');

  // H. Fato FAQ forte bypassa a IA: dez execuções devem permanecer idênticas.
  const faqItems = [
    { id: 'chocoim', question: 'Qual a validade do Chocoim?', answer: 'O Chocoim 34g tem validade de 60 dias, quando armazenado corretamente.', category: 'Validade', keywords: ['chocoim', 'validade', '34g'], platformId: null },
    { id: 'alfajor', question: 'Quantos alfajores vêm em cada bandeja?', answer: 'Cada bandeja de Alfajor 60g contém 18 unidades.', category: 'Produtos', keywords: ['alfajor', 'bandeja', 'quantidade', '18 unidades'], platformId: null },
    { id: 'retirada', question: 'Onde posso retirar meu pedido?', answer: 'Estr. Fernando Ferrari, 1300 - Vila Imperial\nParada 107 de Gravataí\nGravataí - RS\nCEP 94130-220', category: 'Retirada', keywords: ['endereço', 'retirada', 'fábrica', 'gravataí'], platformId: null },
    { id: 'dados-envio', question: 'Quais dados preciso mandar para envio?', answer: 'Precisamos dos dados para envio:\n\nNome completo:\nTelefone:\nE-mail:\nCPF:\nEndereço completo:\nCEP:\nComplemento (se houver):\nAlguma observação na sua entrega?', category: 'Entrega', keywords: ['dados para envio', 'envio', 'cpf', 'endereço'], platformId: null },
    { id: 'uber', question: 'Como funciona a entrega por Uber?', answer: 'Para entrega por Uber, o cliente pode solicitar o serviço para acompanhar a entrega.', category: 'Entrega', keywords: ['uber', 'motorista', 'entrega'], platformId: null },
    { id: 'frete', question: 'Como calculam o frete?', answer: 'Para calcular o frete, precisamos dos produtos, quantidades e CEP.', category: 'Entrega', keywords: ['frete', 'cep', 'quantidade'], platformId: null },
  ];
  const factualCases = [
    ['Qual a validade do Chocoim?', '60 dias'],
    ['Quantos alfajores vêm por bandeja?', '18 unidades'],
    ['Qual o endereço para retirada?', 'CEP 94130-220'],
    ['Qual a validade do Chocoim, quantos alfajores vêm por bandeja e qual o endereço para retirada?', 'Estr. Fernando Ferrari'],
  ] as const;
  for (const [question, expected] of factualCases) {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      let invoked = false;
      const factual = await suggestCrmReplyFromContext(context({}, [inbound(question)]), {
        knowledgeFetcher: async () => faqItems,
        invoke: async () => { invoked = true; return { suggested_reply: 'X dias' }; },
      });
      assert(factual.reply?.includes(expected), `H: ${question} deve manter ${expected} na execução ${attempt + 1}.`);
      assert(!invoked, `H: FAQ factual não deve chamar geração livre na execução ${attempt + 1}.`);
      assert(!/\b(?:X dias|Y unidades|\[endereço\])\b/i.test(factual.reply ?? ''), 'H: resposta factual não pode conter placeholder.');
    }
  }

  // I. Perguntas factuais consecutivas, sem outbound entre elas, formam um
  // único bloco pendente e devem retornar os três fatos solicitados.
  const pendingBlock = await suggestCrmReplyFromContext(context({}, [
    inbound('Qual a validade do Chocoim?'),
    inbound('Quantos alfajores vêm por bandeja?'),
    inbound('Qual o endereço para retirada?'),
  ]), { knowledgeFetcher: async () => faqItems, invoke: async () => ({ suggested_reply: 'não deve chamar' }) });
  assert(pendingBlock.reply?.includes('60 dias') && pendingBlock.reply?.includes('18 unidades') && pendingBlock.reply?.includes('Estr. Fernando Ferrari'), 'I: três perguntas consecutivas devem combinar os três fatos pendentes.');
  assert(!pendingBlock.reply?.includes('Precisamos dos dados para envio'), 'I: endereço para retirada não pode promover formulário de envio.');

  // J/K. Endereço e dados para envio são temas próximos, porém cada resposta
  // só aparece quando a pergunta correspondente foi feita explicitamente.
  const addressOnly = await suggestCrmReplyFromContext(context({}, [inbound('Qual endereço para retirada?')]), { knowledgeFetcher: async () => faqItems, invoke: async () => ({}) });
  assert(addressOnly.reply?.includes('Estr. Fernando Ferrari') && !addressOnly.reply?.includes('Precisamos dos dados para envio'), 'J: retirada deve retornar somente o endereço.');
  const shippingData = await suggestCrmReplyFromContext(context({}, [inbound('Quais dados preciso mandar para envio?')]), { knowledgeFetcher: async () => faqItems, invoke: async () => ({}) });
  assert(shippingData.reply?.includes('Precisamos dos dados para envio') && shippingData.reply?.includes('CPF:'), 'K: dados para envio deve retornar o formulário.');

  // L. Pergunta já coberta por outbound e problema encerrado não podem trazer
  // FAQ antiga de volta; uma nova pergunta explícita continua funcionando.
  const resolvedUber = await suggestCrmReplyFromContext(context({}, [
    inbound('Como funciona a entrega por Uber?'),
    outbound('Para entrega por Uber, o cliente pode solicitar o serviço para acompanhar a entrega.'),
    inbound('Resolvido, obrigada.'),
  ]), { knowledgeFetcher: async () => faqItems, invoke: async () => ({ suggested_reply: null }) });
  assert(resolvedUber.reply === null, 'L: problema de entrega resolvido não deve ressuscitar FAQ Uber.');
  const newQuestionOnly = await suggestCrmReplyFromContext(context({}, [
    inbound('Como funciona a entrega por Uber?'),
    outbound('Para entrega por Uber, o cliente pode solicitar o serviço para acompanhar a entrega.'),
    inbound('Como retiro?'),
  ]), { knowledgeFetcher: async () => faqItems, invoke: async () => ({}) });
  assert(newQuestionOnly.reply?.includes('Estr. Fernando Ferrari') && !newQuestionOnly.reply?.includes('Uber'), 'L: pergunta nova deve responder somente o fato atual.');
  const freight = await suggestCrmReplyFromContext(context({}, [inbound('Como calculam o frete?')]), { knowledgeFetcher: async () => faqItems, invoke: async () => ({}) });
  assert(freight.reply?.includes('produtos, quantidades e CEP'), 'L: frete deve retornar sua regra de cálculo.');
  const closedDecision = await suggestCrmReplyFromContext(context({}, [inbound('Como funciona a entrega por Uber?')]), {
    decision: { situation: 'resolvido', perceivedIntent: null, responsibility: 'customer', suggestedResult: { code: null, confidence: 1 }, nextAction: { code: null, source: 'none' }, shouldReply: false, ambiguity: 'none', riskFlags: ['no_immediate_action'], reason: 'Problema resolvido.', commercialIntent: 'unknown', decisionState: 'closed', paymentState: 'none' },
    knowledgeFetcher: async () => faqItems,
    invoke: async () => ({ suggested_reply: null }),
  });
  assert(closedDecision.reply === null, 'L: decisão encerrada não deve usar FAQ histórica.');

  // F5 — objeção tratável não pode ser encerrada passivamente pela IA.
  const objectionDecision = {
    situation: 'em_atendimento',
    perceivedIntent: 'Objeção identificada',
    responsibility: 'operator',
    suggestedResult: { code: 'CRM-RES-010', confidence: 0.9 },
    nextAction: { code: 'CRM-PA-009', source: 'canonical' },
    shouldReply: true,
    ambiguity: 'none',
    riskFlags: [],
    reason: 'Há uma barreira comercial a tratar.',
    commercialIntent: 'objection',
    decisionState: 'action_required',
    paymentState: 'none',
  } as any;
  const passive = guardTreatableObjectionReply(
    normalizeReplyResponse({ suggested_reply: 'Tudo bem. Ficamos no aguardo do seu retorno quando tiver novidades.', reason: 'Aguardar', tone: 'cordial' }),
    objectionDecision,
  );
  assert(passive.reply === null, 'F5: objeção tratável não deve sugerir encerramento passivo.');

  const active = guardTreatableObjectionReply(
    normalizeReplyResponse({ suggested_reply: 'Qual seria um valor mais viável para você agora?', reason: 'Explorar alternativa', tone: 'consultivo' }),
    objectionDecision,
  );
  assert(active.reply?.includes('valor mais viável'), 'F5: pergunta ativa e legítima deve permanecer disponível.');

  lastPayload = null;
  await suggestCrmReplyFromContext(
    context({}, [inbound('O pedido inicial ficou grande demais para mim.')]),
    {
      result: { code: 'CRM-RES-010', label: 'Objeção identificada' },
      nextAction: { nextActionCode: 'CRM-PA-009', nextActionLabel: 'Tratar objeção' },
      decision: objectionDecision,
      invoke: stub({ suggested_reply: 'Qual valor seria viável para você agora?', reason: 'Tratar objeção', tone: 'consultivo' }),
    },
  );
  assert(Array.isArray(lastPayload.communicationProfile.approvedExamples) && lastPayload.communicationProfile.approvedExamples.length >= 3,
    'F5: exemplos supervisionados devem chegar ao modelo como perfil de comunicação, não como fato canônico.');


  // CRM19: explicit objections use a consultative alternative rather than
  // converting the word "valor" into a new official-price query.
  let objectionQuoteCalls=0;
  let objectionModelCalls=0;
  const objectionOptions={
    decision:objectionDecision,
    priceLookup:async()=>{objectionQuoteCalls++;return null;},
    knowledgeFetcher:async()=>[],
    invoke:async()=>{objectionModelCalls++;return {suggested_reply:'Vou conferir.'};},
  };
  for(const statement of ['Muito caro','Não consegui juntar o valor inteiro.','Não consigo investir esse valor agora.']){
    const alternative=await suggestCrmReplyFromContext(context({},[inbound(statement)]),objectionOptions);
    assert(alternative.reply?.includes('valor mais viável')&&alternative.reply.includes('pedido inicial menor')&&alternative.reason.includes('faixas oficiais'),'objeção explícita recebe alternativa sem promessa: '+statement);
  }
  const budget=await suggestCrmReplyFromContext(context({},[inbound('Só posso investir R$ 100,00')]),objectionOptions);
  assert(budget.reply?.includes('investimento que você informou')&&!budget.reply.includes('?')&&budget.reason.includes('sem perguntar novamente'),'limite informado não é perguntado de novo');
  const terms=await suggestCrmReplyFromContext(context({},[inbound('Não consigo pagar à vista')]),objectionOptions);
  assert(terms.reply?.includes('conferir quais condições')&&!terms.reply.includes('sem juros'),'alternativa de pagamento depende de conferência');
  assert(objectionQuoteCalls===0&&objectionModelCalls===0,'objeção simples não recalcula nem chama geração livre');
  const mixedObjection=await suggestCrmReplyFromContext(context({},[inbound('Muito caro'),inbound('Qual o frete?')]),objectionOptions);
  assert(mixedObjection.reply===null&&mixedObjection.reason.includes('Frete'),'pergunta combinada preserva rota oficial');
  const refusedObjection=await suggestCrmReplyFromContext(context({},[inbound('Muito caro')]),{...objectionOptions,decision:{...objectionDecision,shouldReply:false}});
  assert(refusedObjection.reply===null,'decisão de não responder prevalece');
  const deferredObjection=await suggestCrmReplyFromContext(context({},[inbound('Muito caro. Vou pensar.')]),{...objectionOptions,decision:{...objectionDecision,commercialIntent:'deferred_decision'}});
  assert(!deferredObjection.reply?.includes('pedido inicial menor'),'decisão adiada não recebe alternativa automática');
  const supplierObjection=await suggestCrmReplyFromContext(context({contact:{...context().contact,relationshipType:'fornecedor'} as any},[inbound('Muito caro')]),objectionOptions);
  assert(!supplierObjection.reply?.includes('pedido inicial menor'),'fornecedor não recebe estratégia de venda indevida');
  const closedObjection=await suggestCrmReplyFromContext(context({},[inbound('Muito caro'),outbound('Já respondi.'),inbound('Obrigado')]),objectionOptions);
  assert(!closedObjection.reply?.includes('pedido inicial menor'),'não reativar objeção já respondida');
  const normalQuestion=await suggestCrmReplyFromContext(context({},[inbound('Qual o valor de 100 trufas 30g?')]),objectionOptions);
  assert(normalQuestion.reply===null&&Number(objectionQuoteCalls)===1,'pergunta de preço ainda consulta fonte oficial');
  // F5 — uso real 09/10: estoque atual sem fonte viva não vira sabor inventado.
  let stockCalled = false;
  const currentStock = await suggestCrmReplyFromContext(context({}, [
    inbound('Quais vc tem em estoque hoje?'),
    inbound('Sss'),
  ]), {
    availabilityLookup: async () => null,
    invoke: async () => { stockCalled = true; return { suggested_reply: 'Temos tradicional e morango hoje.' }; },
  });
  assert(currentStock.reply === null && !stockCalled,
    'F5: pergunta sobre estoque atual no bloco inbound não deve gerar resposta livre.');

  // F5 — cliente informou CPF/CEP/endereço/contato: não repetir formulário.
  const deliveryInfo = context({}, [inbound(
    'Preciso de mais alfajor. Nome completo: Cliente Exemplo\nTelefone: 51900000000\nE-mail: exemplo@exemplo.com\nCPF: 00000000000\nEndereço completo: Rua Exemplo 10\nCEP: 90000000',
  )]);
  const duplicateForm = await suggestCrmReplyFromContext(deliveryInfo, {
    invoke: async () => ({ suggested_reply: 'Precisamos dos dados para envio:\nNome completo:\nTelefone:\nE-mail:\nCPF:\nEndereço completo:\nCEP:' }),
  });
  assert(duplicateForm.reply === null && duplicateForm.reason.includes('já forneceu'),
    'F5: formulário completo redundante deve ser descartado.');

  const legitimateFollowup = await suggestCrmReplyFromContext(deliveryInfo, {
    invoke: async () => ({ suggested_reply: 'Recebi os dados e as quantidades. Vou conferir os detalhes do pedido.' }),
  });
  assert(legitimateFollowup.reply?.includes('Recebi os dados'),
    'F5: mensagem útil que reconhece dados fornecidos deve continuar permitida.');


  // CRM19: a recognizable shipping form requests only the remaining fields.
  const blankShippingForm = 'Precisamos dos dados para envio:\nNome completo:\nTelefone:\nE-mail:\nCPF:\nEndereço completo:\nCEP:\nComplemento (se houver):\nAlguma observação na sua entrega?';
  const formOptions = { knowledgeFetcher:async()=>[], invoke:async()=>({suggested_reply:blankShippingForm}) };
  const partial = await suggestCrmReplyFromContext(context({}, [
    inbound('Nome completo: Cliente Sintético'), inbound('CEP: 90000-000'),
  ]), formOptions);
  assert(partial.reply?.includes('faltam:') && partial.reply.includes('Telefone:') && partial.reply.includes('CPF:')
    && !partial.reply.includes('Nome completo:') && !partial.reply.includes('CEP:')
    && !partial.reply.includes('90000-000') && !partial.reply.includes('Cliente Sintético'),
    'formulário parcial: pedir campos restantes sem copiar dados pessoais');
  const emptyFields = await suggestCrmReplyFromContext(context({}, [inbound('Nome completo:\nTelefone:\nCEP:')]),formOptions);
  assert(emptyFields.reply===blankShippingForm,'rótulos vazios não são dados recebidos');
  const oldShipping = await suggestCrmReplyFromContext(context({}, [
    inbound('Nome completo: Cliente Sintético\nCEP: 90000-000'), outbound('Dados anteriores conferidos.'), inbound('Preciso dos dados para outro envio'),
  ]),formOptions);
  assert(oldShipping.reply===blankShippingForm,'não transportar endereço de uma solicitação anterior por inferência');
  const partialInvalid = await suggestCrmReplyFromContext(context({}, [
    inbound('CEP: 123\nE-mail: não sei\nNome completo: Cliente Sintético'),
  ]),formOptions);
  assert(partialInvalid.reply?.includes('CEP:') && partialInvalid.reply.includes('E-mail:') && !partialInvalid.reply.includes('Nome completo:'),
    'campos incompletos permanecem solicitados');
  // Uso real: escolha curta "Pix" após pergunta de pagamento só usa FAQ oficial.
  let gatewayCalled = false;
  const pixContext = context({}, [
    outbound('QUAL FORMA DE PAGAMENTO?'),
    inbound('Pix'),
  ]);
  const pixOfficial = await suggestCrmReplyFromContext(pixContext, {
    knowledgeFetcher: async () => [{
      id: 'pix', question: 'Qual é o PIX?', answer: 'PIX celular: 51981204596\nAmor de Família Doces Finos e Artesanais\nBanco Nubank',
      category: 'Pagamento', keywords: ['pix', 'chave'], platformId: null,
    }],
    invoke: async () => { gatewayCalled = true; return { suggested_reply: 'Chave CNPJ 00.000.000/0001-00' }; },
  });
  assert(pixOfficial.reply?.includes('51981204596') && !gatewayCalled,
    'PIX contextual precisa usar chave da FAQ, sem chamada ao modelo.');
  const pixMissing = await suggestCrmReplyFromContext(pixContext, {
    knowledgeFetcher: async () => [],
    invoke: async () => { gatewayCalled = true; return { suggested_reply: 'Chave CNPJ 00.000.000/0001-00' }; },
  });
  assert(pixMissing.reply === null && !gatewayCalled,
    'sem chave oficial o sistema deve bloquear, sem fabricar CNPJ.');
  const pixWrong = await suggestCrmReplyFromContext(context({}, [inbound('Pode me ajudar?')]), {
    invoke: async () => ({ suggested_reply: 'Use a chave CNPJ 00.000.000/0001-00.' }),
  });
  assert(pixWrong.reply === null,
    'chave Pix fictícia deve ser bloqueada mesmo fora do fluxo curto.');
  const pixUnrelated = await suggestCrmReplyFromContext(context({}, [inbound('Pix')]), {
    invoke: async () => ({ suggested_reply: 'Pode me explicar melhor sua dúvida?' }),
  });
  assert(pixUnrelated.reply?.includes('explicar'),
    'Pix isolado sem pergunta de pagamento não deve acionar chave antiga.');

  // C2: forma natural deve acessar apenas a FAQ oficial, nunca o gateway.
  const naturalPix = [
    'Me manda a chave Pix pfv',
    'Qual é o Pix?',
    'Pode passar os dados do Pix?',
    'Qual a chave para pagar via Pix?',
  ];
  for (const phrase of naturalPix) {
    gatewayCalled = false;
    const reply = await suggestCrmReplyFromContext(context({}, [inbound(phrase)]), {
      knowledgeFetcher: async () => [{
        id: 'official-pix', question: 'Qual é o PIX?',
        answer: 'PIX celular: 51981204596\nAmor de Família Doces Finos e Artesanais\nBanco Nubank',
        category: 'Pagamento', keywords: ['pix'], platformId: null,
      }],
      invoke: async () => { gatewayCalled = true; return { suggested_reply: 'Chave inventada' }; },
    });
    assert(reply.reply?.includes('51981204596') && !gatewayCalled,
      'C2: chave pedida em linguagem natural vem apenas da fonte oficial: ' + phrase);
    const noSource = await suggestCrmReplyFromContext(context({}, [inbound(phrase)]), {
      knowledgeFetcher: async () => [],
      invoke: async () => { gatewayCalled = true; return { suggested_reply: 'Chave inventada' }; },
    });
    assert(noSource.reply === null && !gatewayCalled,
      'C2: fonte ausente bloqueia a resposta: ' + phrase);
  }
  const ambiguousPix = await suggestCrmReplyFromContext(context({}, [inbound('Me manda a chave Pix')]), {
    knowledgeFetcher: async () => [
      { id: 'a', question: 'Qual é o PIX?', answer: 'Pix celular: 51981204596', category: 'Pagamento', keywords: [], platformId: null },
      { id: 'b', question: 'Qual é o PIX?', answer: 'Pix celular: 51999999999', category: 'Pagamento', keywords: [], platformId: null },
    ],
    invoke: async () => { throw Error('Modelo nunca deve ser acionado para credencial'); },
  });
  assert(ambiguousPix.reply === null, 'C2: chaves conflitantes não são selecionadas');
  const fakeBank = await suggestCrmReplyFromContext(context({}, [inbound('Oi')]), {
    invoke: async () => ({ suggested_reply: 'Pode transferir para a chave Pix 51988887777 agora.' }),
  });
  assert(fakeBank.reply === null, 'C2: número bancário gerado sem fonte não deve ser exibido');
  const paidNotice = await suggestCrmReplyFromContext(context({}, [inbound('Já fiz o pix, segue comprovante')]), {
    invoke: async () => ({ suggested_reply: 'Recebi sua mensagem e vou conferir o pagamento.' }),
  });
  assert(paidNotice.reply?.includes('conferir'), 'C2: comprovante não se confunde com solicitação de chave');
  

  // RR02 — intenção atual de reposição não equivale a reserva/pedido/cobrança.
  const repurchaseOptions = { result: { code: 'CRM-RES-032', label: 'Reposição solicitada' } };
  const purchaseDraft = (text: string) => guardPrematurePurchaseCommitment(normalizeReplyResponse({ suggested_reply: text }), repurchaseOptions);
  for (const phrase of [
    'Vou preparar seu pedido e te enviar o link de pagamento.',
    'Vou montar o pedido e depois conferir o valor e a disponibilidade.',
    'Seu pedido já está confirmado.',
    'Te envio o link de pagamento.',
    'Pagamento confirmado!',
    'Temos em estoque.',
    'Assim que confirmar a disponibilidade e o total, te envio o link https://example.invalid/pagamento.',
  ]) {
    assert(purchaseDraft(phrase).reply === null && purchaseDraft(phrase).message === null
      && purchaseDraft(phrase).reason.includes('sem comprovação'), 'RR02: compromisso prematuro: ' + phrase);
  }
  const safe = 'Vou conferir a disponibilidade dos 70 alfajores, o total e a condição de crédito antes de confirmar o pedido.';
  assert(purchaseDraft(safe).reply === safe, 'RR02: preservar quantidade e condição já informadas, com conferência antes de confirmar');
  const conditional = 'Assim que confirmar a disponibilidade e o valor total, vou preparar seu pedido.';
  assert(purchaseDraft(conditional).reply === conditional, 'RR02: condição explícita anterior à preparação não antecipa compromisso');
  assert(guardPrematurePurchaseCommitment(normalizeReplyResponse({ suggested_reply: 'Vou enviar o catálogo.' }), repurchaseOptions).reply === 'Vou enviar o catálogo.', 'RR02: não confundir catálogo com cobrança');
  assert(guardPrematurePurchaseCommitment(normalizeReplyResponse({ suggested_reply: 'Vou verificar o pagamento.' }), repurchaseOptions).reply === 'Vou verificar o pagamento.', 'RR02: conferência é legítima');
  const repurchaseContext = context({ purchases: { paidOrdersCount: 3, lifetimeValue: 1200, lastOrders: [{ id:'old-order', orderNumber:'1', status:'confirmed', paymentStatus:'paid', totalValue:200, orderDate:'2026-10-01' }] } }, [inbound('Quero repor 70 alfajores no crédito')]);
  const premature = await suggestCrmReplyFromContext(repurchaseContext, { ...repurchaseOptions,
    knowledgeFetcher: async () => [],
    invoke: async () => ({ suggested_reply: 'Vou preparar o pedido e enviar o link de pagamento.' }),
  });
  assert(premature.reply === null && premature.reason.includes('preserve o que o cliente já informou'), 'RR02: pedidos históricos e crédito escolhido não confirmam compra atual');
  const verifiedConditional = await suggestCrmReplyFromContext(repurchaseContext, { ...repurchaseOptions,
    knowledgeFetcher: async () => [],
    invoke: async () => ({ suggested_reply: safe }),
  });
  assert(verifiedConditional.reply === safe, 'RR02: texto de conferência aprovado sem segunda chamada ou invenção');
  const absentRR02 = normalizeReplyResponse({ suggested_reply: null, reason: 'Sem resposta necessária.' });
  assert(guardPrematurePurchaseCommitment(absentRR02, repurchaseOptions) === absentRR02, 'RR02: não inventar resposta ausente');

  // R05 / CRM18: a rota viva substitui a lista estática de sabores.
  const stockAndFlavors = context({}, [inbound('Quais sabores de trufa vocês têm?'), inbound('Tem pronta entrega?')]);
  const stockOptions = {
    availabilityLookup: async (question:string) => /sabores/i.test(question) ? {reply:'Brigadeiro e Beijinho são variantes cadastradas. Preciso conferir a disponibilidade.',reason:'Cadastro ativo, não estoque.'} : null,
    knowledgeFetcher: async () => { throw Error('R05 não consultar FAQ estática'); },
    invoke: async () => { throw Error('R05 não gerar estoque'); },
  };
  const catalogOnly = await suggestCrmReplyFromContext(stockAndFlavors, stockOptions);
  assert(catalogOnly.reply?.includes('Brigadeiro') && catalogOnly.reply.includes('Preciso conferir'), 'R05 catálogo vivo sem afirmar estoque');
  assert((await suggestCrmReplyFromContext(stockAndFlavors, {...stockOptions, availabilityLookup:async()=>null})).reply===null,'R05 fonte ausente');
  assert((await suggestCrmReplyFromContext(stockAndFlavors, {...stockOptions, availabilityLookup:async()=>({reply:null,reason:'identidade ambígua'})})).reply===null,'R05 fonte ambígua');
  assert((await suggestCrmReplyFromContext(context({},[inbound('Quais sabores de trufa e preço? Tem pronta entrega?')]),stockOptions)).reply===null,'R05 não omitir outra necessidade dinâmica');
  assert((await suggestCrmReplyFromContext(stockAndFlavors,{...stockOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any})).reply===null,'R05 decisão operacional preservada');
  assert((await suggestCrmReplyFromContext(context({},[inbound('Quais sabores de trufa?'),outbound('Catálogo enviado.'),inbound('Tem pronta entrega?')]),stockOptions)).reply===null,'R05 não recuperar pergunta já respondida');
  assert((await suggestCrmReplyFromContext(stockAndFlavors,{...stockOptions,availabilityLookup:async()=>{throw Error('fonte indisponível')}})).reply===null,'R05 falha da fonte mantém abstenção');

  // CRM19 — the current request may refer to a prior purchase, not a new sale.
  // Reuse already-loaded references locally; preserve the draft and decisions.
  const oldCommercialAt = new Date(Date.now() - 86400000).toISOString();
  const continuityContext = context({
    continuity: [
      { conversationId: 'conv1', direction: 'outbound', content: '120 trufas por R$ 200.', createdAt: oldCommercialAt },
      { conversationId: 'verified-other-thread', direction: 'inbound', content: '120 unidades', createdAt: oldCommercialAt },
    ],
    purchases: { paidOrdersCount: 1, lifetimeValue: 200, lastOrders: [
      { id:'historic-order', orderNumber:'PED-EXEMPLO', status:'confirmed', paymentStatus:'paid', totalValue:200, orderDate:'2026-12-01' },
    ] },
  }, [inbound('Quero repetir o pedido')]);
  const continuationDraft = 'Vou conferir os detalhes antes de confirmar.';
  const continuationOptions = {
    knowledgeFetcher: async () => [],
    invoke: async () => ({ suggested_reply: continuationDraft, reason:'Conferir solicitação' }),
  };
  const continued = await suggestCrmReplyFromContext(continuityContext, continuationOptions);
  assert(continued.reply === continuationDraft && continued.message === continuationDraft
    && continued.reason.includes('Continuidade comercial') && continued.reason.includes('PED-EXEMPLO')
    && continued.reason.includes('120 trufas por R$ 200') && continued.reason.includes('sem vínculo presumido')
    && !continued.reply.includes('PED-EXEMPLO'),
    'retomar pedido: recuperar referências verificadas para operador, não reaplicar preço nem enviar ao cliente');
  const resendContext = { ...continuityContext, messages: [inbound('Sobre os alfajores, consegue mandar de novo os de chocolate?')] };
  const resent = await suggestCrmReplyFromContext(resendContext, continuationOptions);
  assert(resent.reason.includes('reposição ou correção') && resent.reply === continuationDraft,
    'reenvio ambíguo não significa recompra automática');
  const absentContinuation = await suggestCrmReplyFromContext(context({}, [inbound('Quero repetir o pedido')]), continuationOptions);
  assert(absentContinuation.reason.includes('Nenhum número de pedido recente') && absentContinuation.reason.includes('Nenhuma referência comercial relevante')
    && absentContinuation.reply === continuationDraft, 'referência ausente não cria pedido ou condição anterior');
  const unrelated = await suggestCrmReplyFromContext({ ...continuityContext, messages: [
    inbound('Quero repetir o pedido'), outbound('Já conferi.'), inbound('Bom dia!'),
  ] }, continuationOptions);
  assert(!unrelated.reason.includes('Continuidade comercial'), 'referência anterior respondida não reaparece em cumprimento novo');
  const supply = await suggestCrmReplyFromContext({ ...continuityContext, contact: { ...continuityContext.contact, relationshipType:'fornecedor' } }, continuationOptions);
  assert(!supply.reason.includes('Continuidade comercial'), 'não presumir venda em contexto desconhecido de fornecedor');
  const noContinuationReply = await suggestCrmReplyFromContext(continuityContext, {
    ...continuationOptions, decision: { shouldReply:false, reason:'Sem nova ação' } as any,
    invoke: async()=>{ throw Error('decisão operacional preservada'); },
  });
  assert(noContinuationReply.reply===null && !noContinuationReply.reason.includes('Continuidade comercial'), 'não reabrir decisão de não responder');


  // CRM19: qualify only the missing information, not a fixed questionnaire.
  const qualified=(...texts:string[])=>qualifyCrmResaleConversation(context({},texts.map(inbound)));
  assert(qualified('Revenda')?.reply?.includes('pretende investir'),'explicit resale answer asks current budget');
  assert(qualified('Quero começar a revender')?.reason.includes('Momento da atividade informado'),'explicit start is not inferred from purchase history');
  assert(qualified('Quero voltar a vender aos poucos')?.reason.includes('Momento da atividade informado'),'explicit restart recognized');
  const hasBudget=qualified('Revenda','Posso investir R$ 150,00');
  assert(hasBudget?.reply?.includes('Quais produtos')&&hasBudget.reason.includes('Orçamento informado'),'budget already provided moves to preferences');
  const hasPreferences=qualified('Revenda','Prefiro trufas 30g e alfajor 60g','Posso investir R$ 150,00');
  assert(hasPreferences?.reply?.includes('começando a revender')&&hasPreferences.reason.includes('Preferências informadas'),'reuse explicit preferences from current conversation');
  const experienced=qualified('Revenda','Já vendo trufas 30g','Posso investir R$ 150,00');
  assert(experienced?.reply?.includes('Onde você pretende revender')&&experienced.reason.includes('Momento da atividade informado'),'existing activity with product already supplied is not asked again');
  const complete=qualified('Quero começar a revender','Posso investir R$ 150,00','Prefiro trufas 30g','Pretendo vender no trabalho');
  assert(complete?.reply?.includes('conferir as apresentações e os valores vigentes')&&!complete.reply.includes('?'),'all qualification information recognized without further question');
  assert(qualified('Posso investir R$ 150,00')===null,'budget does not imply resale');
  assert(qualified('Revenda','É para consumo próprio')===null,'new purpose supersedes resale');
  assert(qualified('Revenda','Posso investir R$ 150,00','É para consumo próprio','Revenda')?.reply?.includes('pretende investir'),'prior budget not carried across correction');
  assert(qualified('Revenda','Posso investir R$ 0,00')?.reply?.includes('pretende investir')===undefined,'zero budget is not treated as usable qualification answer');
  const historic=qualifyCrmResaleConversation(context({continuity:[{conversationId:'verified-other-thread',direction:'inbound',content:'Posso investir R$ 500,00',createdAt:oldCommercialAt}]},[inbound('Revenda')]));
  assert(historic?.reply?.includes('orçamento que você tem disponível para este pedido')&&historic.reason.includes('histórico verificado')&&!historic.reason.includes('Orçamento informado'),'historical budget is a reference, not a current limit');
  assert(qualifyCrmResaleConversation(context({contact:{...context().contact,relationshipType:'fornecedor'}},[inbound('Revenda')]))===null,'supplier excluded');
  assert(qualifyCrmResaleConversation(context({contact:{...context().contact,optOut:true}},[inbound('Revenda')]))===null,'opt-out excluded from qualification');
  assert(qualifyCrmResaleConversation(context({},[{...inbound('Revenda'),contentAvailability:'audio_untranscribed'}]))===null,'untranscribed audio is not a statement');
  const qualificationOptions={knowledgeFetcher:async()=>[],invoke:async()=>({suggested_reply:'Vou conferir.',reason:'Conferir'})};
  const qualification=await suggestCrmReplyFromContext(context({},[inbound('Revenda'),outbound('Quanto pretende investir?'),inbound('Posso investir R$ 150,00')]),qualificationOptions);
  assert(qualification.reply?.includes('Quais produtos'),'qualify in real reply route after operator question');
  const factual=await suggestCrmReplyFromContext(context({},[inbound('Revenda'),inbound('Qual o frete?')]),qualificationOptions);
  assert(factual.reply===null&&factual.reason.includes('Frete'),'mixed factual requests preserve source routes');
  const noQualification=await suggestCrmReplyFromContext(context({},[inbound('Revenda')]),{...qualificationOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any});
  assert(noQualification.reply===null,'canonical decision not overridden');
  const deferredQualification=await suggestCrmReplyFromContext(context({},[inbound('Revenda')]),{...qualificationOptions,decision:{...objectionDecision,commercialIntent:'deferred_decision'}});
  assert(deferredQualification.reply==='Vou conferir.','deferred decision not replaced with qualification');

  // CRM19: explicit revision of the previous proposal preserves negotiated facts.
  const previousQuote='Proposta: 50 trufas 30g e 1 bandeja de alfajor 60g. Total R$ 100,00.';
  const revisionContext=(request:string)=>context({},[outbound(previousQuote),inbound(request)]);
  for(const request of ['Pode mudar para 60 trufas 30g?','E se forem 60 trufas 30g, quanto fica?','Pode acrescentar 1 bandeja de alfajor 60g?','Pode retirar 1 bandeja de alfajor 60g da proposta?']){
    const ref=currentCrmProposalRevision(revisionContext(request).messages);
    assert(ref?.kind==='composition'&&ref.previous===previousQuote&&ref.requested===request,'explicit requested alteration retains original proposal');
  }
  assert(currentCrmProposalRevision(revisionContext('Mantém o mesmo valor?').messages)?.kind==='retain_value','explicit value continuity');
  assert(currentCrmProposalRevision(context({},[outbound('Pedido confirmado. '+previousQuote),inbound('Pode mudar para 60 trufas 30g?')]).messages)===null,'confirmed order is not a proposal revision');
  assert(currentCrmProposalRevision(context({},[outbound('Temos trufas 30g a R$ 1,30.'),inbound('Pode mudar para 60 trufas 30g?')]).messages)===null,'price mention without proposal reference not reused');
  assert(currentCrmProposalRevision(context({},[outbound(previousQuote),inbound('Obrigado'),outbound('Bom dia!'),inbound('Pode mudar para 60 trufas 30g?')]).messages)===null,'do not resurrect a nonadjacent quote');
  assert(currentCrmProposalRevision(context({},[{...outbound(previousQuote),createdAt:new Date(Date.now()-31*86400000).toISOString()},inbound('Pode mudar para 60 trufas 30g?')]).messages)===null,'old proposal outside current window');
  assert(currentCrmProposalRevision(revisionContext('Pode retirar 1 bandeja de alfajor 60g?').messages)===null,'pickup ambiguity is not a removal');
  assert(currentCrmProposalRevision(revisionContext('Pode mudar para 60 trufas 30g e qual o frete?').messages)===null,'mixed factual request not captured');
  assert(currentCrmProposalRevision(context({},[outbound(previousQuote),{...inbound('Pode mudar para 60 trufas 30g?'),contentAvailability:'audio_untranscribed'}]).messages)===null,'untranscribed audio excluded');
  let revisionPriceCalls=0,revisionModelCalls=0;
  const revisionOptions={knowledgeFetcher:async()=>[],priceLookup:async()=>{revisionPriceCalls++;return 'Tabela';},invoke:async()=>{revisionModelCalls++;return {suggested_reply:'Vou conferir.',reason:'Conferir'};}};
  const revisionDraft=await suggestCrmReplyFromContext(revisionContext('E se forem 60 trufas 30g, quanto fica?'),revisionOptions);
  assert(revisionDraft.reply?.includes('alteração na proposta')&&revisionDraft.reason.includes(previousQuote)&&revisionDraft.reason.includes('Preserve os demais itens')&&!revisionDraft.reply.includes('R
  const empty = normalizeReplyResponse({ suggested_reply: '   ', reason: '' });
  assert(empty.reply === null, 'H/I: resposta vazia vira null; nada é enviado automaticamente.');
}

run().then(() => console.log('aiReplySuggestion.test: OK'));
)&&revisionPriceCalls===0&&revisionModelCalls===0,'preserve original terms, no automatic quote or commitment');
  const retainDraft=await suggestCrmReplyFromContext(revisionContext('Mantém o mesmo valor?'),revisionOptions);
  assert(retainDraft.reply?.includes('conferir se conseguimos manter')&&retainDraft.reason.includes(previousQuote),'maintain value request is not automatic approval');
  const revisionFreight=await suggestCrmReplyFromContext(revisionContext('Pode mudar para 60 trufas 30g e qual o frete?'),revisionOptions);
  assert(revisionFreight.reply===null&&!revisionFreight.reason.includes('Revisão de proposta'),'freight remains on its source route');
  const noRevision=await suggestCrmReplyFromContext(revisionContext('Pode mudar para 60 trufas 30g?'),{...revisionOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any});
  assert(noRevision.reply===null&&!noRevision.reason.includes('Revisão de proposta'),'canonical no reply remains sovereign');
  const supplierRevision=await suggestCrmReplyFromContext(context({contact:{...context().contact,relationshipType:'fornecedor'}},revisionContext('Pode mudar para 60 trufas 30g?').messages),revisionOptions);
  assert(!supplierRevision.reason.includes('Revisão de proposta'),'supplier context not treated as customer sale');

  // CRM19: explicit decision on proposal is neither sale nor payment proof.
  const acceptedDraft=await suggestCrmReplyFromContext(revisionContext('Pode fechar o pedido'),revisionOptions);
  assert(acceptedDraft.reply?.includes('conferir a composição')&&acceptedDraft.reason.includes('Registrar venda na Inbox')&&acceptedDraft.reason.includes('não pedido ou pagamento confirmado'),'accepted proposal points to existing operator-confirmed sale flow');
  const counterDraft=await suggestCrmReplyFromContext(revisionContext('Consegue fazer por R$ 90,00?'),revisionOptions);
  assert(counterDraft.reply?.includes('verificar se conseguimos')&&counterDraft.reason.includes('sem aprovar desconto')&&counterDraft.reason.includes(previousQuote),'counteroffer preserves the original and requires review');
  for(const request of ['Vou analisar a proposta','Vou pensar melhor']){
    const draft=await suggestCrmReplyFromContext(revisionContext(request),revisionOptions);
    assert(draft.reply?.includes('Quando decidir')&&draft.reason.includes('sem retorno agendado'),'review and postponement respect customer timing');
  }
  const differentResult=await suggestCrmReplyFromContext(revisionContext('Pode fechar'),{...revisionOptions,result:{code:'CRM-RES-021',label:'Pedido confirmado'},decision:{...objectionDecision,commercialIntent:'unknown',decisionState:'handoff'}});
  assert(!differentResult.reason.includes('Decisão explícita sobre a proposta anterior'),'do not replace existing canonical handoff');
  const noClosing=await suggestCrmReplyFromContext(revisionContext('Pode fechar'),{...revisionOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any});
  assert(noClosing.reply===null,'no reply remains sovereign');
  assert(revisionPriceCalls===0,'closing decision does not trigger automatic repricing');
  // M. Normalização nunca envia mensagem nem inventa texto.
  const empty = normalizeReplyResponse({ suggested_reply: '   ', reason: '' });
  assert(empty.reply === null, 'H/I: resposta vazia vira null; nada é enviado automaticamente.');
}

run().then(() => console.log('aiReplySuggestion.test: OK'));
