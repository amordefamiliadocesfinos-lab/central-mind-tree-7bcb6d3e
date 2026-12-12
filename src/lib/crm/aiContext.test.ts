import { executeCrmContextualConfirmation, CRM_PERSISTENT_CONFIRMATION_ENABLED, classifyCrmConfirmationContext, classifyCrmQueueConfirmation, isCrmSimpleConfirmationCandidate } from './consultativeTriage';
import { buildCrmAiContext, buildCrmAiRequestContext, deriveLastCanonicalResult, resolveCrmLinkedOrderReference, isClosedCrmTaskStatus, isSemanticallyRelevantCrmAiMessage, normalizeCrmAiMessageContent, CRM_AI_CONTEXT_LIMITS, CRM_AI_LIVE_MEMORY_LIMITS, type CrmAiContextSources } from './aiContext';
import type { CrmContactLiveContext } from './liveContext';
import { summarizeCrmAssistantReply } from './assistantReplyProvenance';
import { isVerifiedCrmContinuityConversation, selectCrmContinuityMessages, describeCrmWaitingReferences } from './contextContinuity';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`FRENTE 4.1 — contexto de IA do CRM: ${message}`);
}

const baseContact = {
  id: 'c1', name: 'Amor', funnel_status: 'negociacao', origem_lead: 'whatsapp',
  temperatura_lead: 'quente', commercial_opt_out: false, paid_orders_count: 2,
  lifetime_value: 300, next_action_text: 'Conferir pagamento', next_action_date: '2026-09-01T12:00:00.000Z',
};

function sources(overrides: Partial<CrmAiContextSources> = {}): CrmAiContextSources {
  return {
    loadContact: async () => baseContact,
    loadConversation: async () => ({ id: 'conv1', attendance_state: 'aguardando_cliente', status: 'open', needs_reply: true, return_at: null, last_inbound_at: '2026-08-30T10:00:00.000Z', last_outbound_at: '2026-08-30T11:00:00.000Z' }),
    loadMessages: async () => [{ content: 'oi', sender: 'contact', direction: 'inbound', created_at: '2026-08-30T10:00:00.000Z' }],
    loadHistory: async () => [{ event_type: 'contact', event_code: 'CRM-EVT', description: 'Resultado: Pagamento informado', interaction_date: '2026-08-30T10:05:00.000Z', event_metadata: { result_code: 'CRM-RES-019', next_action_code: 'CRM-PA-013' } }],
    loadTasks: async () => [{ id: 't1', title: 'Conferir pagamento', due_date: '2026-09-01T12:00:00.000Z', source: 'crm_next_action', status: 'pendente' }],
    loadOrders: async () => [{ id: 'o1', order_number: '100', status: 'concluido', payment_status: 'pago', total_value: 150, order_date: '2026-08-01', operational_status: 'preparing', delivery_date: '2026-12-07', logistics_mode: null }],
    loadTags: async () => [{ tag: { name: 'VIP' } }],
    loadCampaign: async () => null,
    ...overrides,
  };
}

async function run() {
  let writes=0;
  const executionInput={enabled:true,admin:true,current:()=>true,classification:'confirmation_review' as const,conversationId:'conversation',messageId:'message',write:async(c:string,m:string)=>{assert(c==='conversation'&&m==='message','S4.3 RPC exact identity');writes++;return 'recorded'}};
  assert(CRM_PERSISTENT_CONFIRMATION_ENABLED,'S4.3 activation candidate exposes session opt-in');
  assert(await executeCrmContextualConfirmation({...executionInput,enabled:false})==='disabled','S4.3 disabled');
  assert(await executeCrmContextualConfirmation({...executionInput,admin:false})==='disabled','S4.3 operator restriction');
  assert(await executeCrmContextualConfirmation({...executionInput,current:()=>false})==='not_eligible','S4.3 stale scope');
  assert(await executeCrmContextualConfirmation({...executionInput,classification:'keep_attention'})==='not_eligible','S4.3 preserve attention');
  assert(await executeCrmContextualConfirmation({...executionInput,messageId:null})==='not_eligible','S4.3 no message identity');
  assert(writes===0,'S4.3 no writes on exclusion');
  assert(await executeCrmContextualConfirmation(executionInput)==='recorded','S4.3 delegates eligible context');
  assert(Number(writes)===1,'S4.3 exactly one invocation');
  assert(await executeCrmContextualConfirmation({...executionInput,write:async()=>{throw Error('transport')}})==='unavailable','S4.3 transport uncertainty');
  assert(await executeCrmContextualConfirmation({...executionInput,write:async()=>null})==='unavailable','S4.3 unexpected response');
  assert(await executeCrmContextualConfirmation({...executionInput,write:async()=>'already_recorded'})==='already_recorded','S4.3 idempotent response');

  const inboundAt='2026-12-02T19:00:00Z', outboundAt='2026-12-02T18:00:00Z';
  const last={direction:'inbound',message_type:'text',content:'👍',created_at:inboundAt};
  const prior={direction:'outbound',message_type:'text',content:'Obrigado, até logo!',created_at:outboundAt};
  const contextInput={latestFirst:[last,prior],lastInboundAt:inboundAt,lastOutboundAt:outboundAt,hasVisibleCommitment:false};
  assert(classifyCrmConfirmationContext(contextInput)==='confirmation_review','S4.3 despedida literal após leitura contextual');
  assert(classifyCrmConfirmationContext({...contextInput,latestFirst:[last,{...prior,content:'Obrigado, vou enviar o pedido amanhã'}]})==='keep_attention','S4.3 compromisso no texto');
  assert(classifyCrmConfirmationContext({...contextInput,latestFirst:[last,{...prior,content:'Obrigado?'}]})==='keep_attention','S4.3 pergunta anterior');
  assert(classifyCrmConfirmationContext({...contextInput,latestFirst:[last,{...last,content:'Quero comprar'},prior]})==='keep_attention','S4.3 outra inbound pendente');
  assert(classifyCrmConfirmationContext({...contextInput,hasVisibleCommitment:true})==='keep_attention','S4.3 obrigação visível');
  assert(classifyCrmConfirmationContext({...contextInput,latestFirst:[last]})==='keep_attention','S4.3 contexto incompleto');
  assert(classifyCrmConfirmationContext({...contextInput,lastInboundAt:'2026-12-02T20:00:00Z'})==='keep_attention','S4.3 projeção desatualizada');
  assert(classifyCrmConfirmationContext({...contextInput,latestFirst:[{...last,message_type:'reaction'},prior]})==='keep_attention','S4.3 reação não interpretada como texto');
  assert(classifyCrmConfirmationContext({...contextInput,latestFirst:[{...last,content:'👍 quero comprar'},prior]})==='keep_attention','S4.3 texto comercial não é confirmação');

  const queuePreview={preview:'👍',needsReply:true,lastInboundAt:'2026-12-02T19:00:00Z',lastOutboundAt:'2026-12-02T18:00:00Z',lastMessageAt:'2026-12-02T19:00:00Z',commercialEligible:true,hasVisibleCommitment:false};
  assert(classifyCrmQueueConfirmation(queuePreview)==='review_candidate','S4.2 pré-classificação antes de abrir atendimento');
  assert(classifyCrmQueueConfirmation({...queuePreview,hasVisibleCommitment:true})==='keep_commitment','S4.2 obrigação permanece explícita');
  assert(classifyCrmQueueConfirmation({...queuePreview,commercialEligible:false})===null,'S4.2 fora do escopo comercial');
  assert(classifyCrmQueueConfirmation({...queuePreview,needsReply:false})===null,'S4.2 não cria demanda');
  assert(classifyCrmQueueConfirmation({...queuePreview,lastOutboundAt:queuePreview.lastInboundAt})===null,'S4.2 empate temporal não confirma direção');
  assert(classifyCrmQueueConfirmation({...queuePreview,lastOutboundAt:null})===null,'S4.2 sem mensagem anterior não presume confirmação');
  assert(classifyCrmQueueConfirmation({...queuePreview,lastMessageAt:null})===null,'S4.2 prévia sem timestamp verificável');
  assert(classifyCrmQueueConfirmation({...queuePreview,preview:'👍 quero comprar'})===null,'S4.2 texto comercial não é confirmação isolada');

  const confirmation={inbound:'👍',previousOutbound:'Obrigado, combinado!',noReplySuggested:true,hasOpenCommitment:false,hasNewResult:false};
  assert(isCrmSimpleConfirmationCandidate(confirmation),'S4.1 confirmação simples consultiva');
  assert(!isCrmSimpleConfirmationCandidate({...confirmation,previousOutbound:'Combinado, vou enviar amanhã'}),'S4.1 compromisso não é encerramento');
  assert(!isCrmSimpleConfirmationCandidate({...confirmation,previousOutbound:'Combinado?'}),'S4.1 pergunta exige revisão');
  assert(!isCrmSimpleConfirmationCandidate({...confirmation,hasOpenCommitment:true}),'S4.1 preserva obrigações');
  assert(!isCrmSimpleConfirmationCandidate({...confirmation,hasNewResult:true}),'S4.1 preserva novo Resultado');
  assert(!isCrmSimpleConfirmationCandidate({...confirmation,noReplySuggested:false}),'S4.1 não substitui decisão de resposta');
  assert(!isCrmSimpleConfirmationCandidate({...confirmation,inbound:'👍 quanto custa?'}),'S4.1 mensagem mista não é confirmação simples');

  // A. contato com conversa e histórico completo
  const full = await buildCrmAiContext('c1', 'conv1', sources());
  assert(full.contact.name === 'Amor' && full.conversation?.id === 'conv1', 'contato e conversa devem ser incluídos.');
  assert(full.lastResult?.code === 'CRM-RES-019', 'último Resultado canônico deve ser derivado do contact_history.');
  assert(full.nextAction?.code === 'CRM-PA-013' && full.nextAction.dueAt === '2026-09-01T12:00:00.000Z', 'Próxima Ação oficial deve vir da fonte canônica com prazo da tarefa oficial.');
  assert(full.catalogs.results.length === 33 && full.catalogs.nextActions.length === 19, 'catálogos canônicos devem ser serializados sem duplicação.');
  assert(full.tags.join() === 'VIP', 'tags devem ser incluídas.');
  for(const mode of ['result','next_action','reply'] as const){
    const order=buildCrmAiRequestContext(full,mode).purchases.lastOrders[0];
    assert(order.operationalStatus==='preparing' && order.paymentStatus==='pago' && order.deliveryDate==='2026-12-07' && order.logisticsMode===null,'L02: fatos operacionais separados e disponíveis sem inferir entrega');
  }

  // L01.1: classificação oficial viaja nos três modos sem inferir intenção.
  const supplier = await buildCrmAiContext('c1', 'conv1', sources({
    loadContact: async () => ({ ...baseContact, type: 'fornecedor', contact_type: null }),
    loadTags: async () => [{ tag: { name: 'Fornecedor' } }],
  }));
  for (const mode of ['result', 'next_action', 'reply'] as const) {
    const compiled = buildCrmAiRequestContext(supplier, mode);
    assert(compiled.contact.relationshipType === 'fornecedor' && compiled.contact.contactType === null, 'L01.1: natureza oficial em todos os modos');
    assert(compiled.tags.includes('Fornecedor'), 'L01.1: etiqueta permanece disponível');
  }
  assert(full.contact.relationshipType === null, 'L01.1: cadastro sem tipo não vira cliente por inferência');
  const reseller = await buildCrmAiContext('c1', 'conv1', sources({loadContact: async () => ({ ...baseContact, type: 'cliente', contact_type: 'revendedor' })}));
  assert(buildCrmAiRequestContext(reseller, 'reply').contact.contactType === 'revendedor', 'L01.1: subtipo oficial preservado');

  // L01.2: continuidade separada e identidade confirmada, inclusive legado sem plataforma.
  const active = {id:'v1',contact_id:'c1',channel:'whatsapp',platform_id:'p1',contact_handle:'47 99999-1234'};
  const legacy = {...active,id:'v2',platform_id:null,contact_handle:'47999991234'};
  assert(isVerifiedCrmContinuityConversation(active,legacy),'mesmo cadastro/canal/telefone no legado');
  assert(!isVerifiedCrmContinuityConversation(active,{...legacy,contact_id:'c2'}),'contato distinto excluído');
  assert(!isVerifiedCrmContinuityConversation(active,{...legacy,platform_id:'p2'}),'plataforma distinta excluída');
  assert(!isVerifiedCrmContinuityConversation(active,{...legacy,contact_handle:'47999991235'}),'telefone distinto excluído');
  const current = [{direction:'inbound' as const,content:'200 unidades',sender:null,createdAt:'2026-12-08T17:07:04Z'}];
  const rows = [
    {conversationId:'v2',direction:'inbound' as const,content:'12345-678',createdAt:'2026-12-08T15:42:21Z'},
    {conversationId:'v1',direction:'inbound' as const,content:'200 unidades',createdAt:current[0].createdAt},
    {conversationId:'v2',direction:'inbound' as const,content:'futuro',createdAt:'2026-12-09T17:07:04Z'},
  ];
  const evidence = selectCrmContinuityMessages(rows,'v1',current,current[0].createdAt);
  assert(evidence.length===1 && evidence[0].conversationId==='v2','não duplicar turno atual nem antecipar fatos futuros');
  const recovered = await buildCrmAiContext('c1','v1',sources({
    loadConversation: async()=>active,
    loadMessages: async()=>[{...current[0],created_at:current[0].createdAt}],
    loadContinuity: async()=>evidence,
  }));
  assert(recovered.messages.length===1 && recovered.messages[0].content==='200 unidades','conversa ativa preservada');
  for(const mode of ['result','reply','next_action'] as const) assert(buildCrmAiRequestContext(recovered,mode).continuity?.[0].conversationId==='v2','referência separada em todos modos');
  const emptyRead={status:'ok' as const,candidates:1,verified:1,textsRead:0,eligible:0,failedReads:0};
  const emptyContext=await buildCrmAiContext('c1','v1',sources({loadConversation:async()=>active,loadContinuity:async()=>({references:[],read:emptyRead})}));
  assert(summarizeCrmAssistantReply(emptyContext,null).continuitySummary?.includes('Referências selecionadas: 0'),'zero precisa aparecer mesmo sem resposta');
  const failedContext=await buildCrmAiContext('c1','v1',sources({loadConversation:async()=>active,loadContinuity:async()=>{throw new Error('simulação');}}));
  assert(failedContext.messages.length===1 && failedContext.continuityRead?.status==='failed','falha complementar não impede contexto atual');
  assert(summarizeCrmAssistantReply(failedContext,null).continuitySummary?.includes('Falha na recuperação'),'erro distinto de zero');
  const partialContext=await buildCrmAiContext('c1','v1',sources({loadConversation:async()=>active,loadContinuity:async()=>({references:evidence,read:{...emptyRead,status:'partial',failedReads:1,failureStage:'messages'}})}));
  assert(partialContext.continuity?.length===1 && summarizeCrmAssistantReply(partialContext,null).continuitySummary?.includes('Parcial'),'referências sobreviventes preservadas');
  assert(!('continuityRead' in buildCrmAiRequestContext(partialContext,'reply')),'diagnóstico local não é enviado ao modelo');
  assert(summarizeCrmAssistantReply(full,null).continuitySummary?.includes('Não aferida'),'fonte sem recuperação não simula sucesso');
  const olderReceipt={conversationId:'v1',direction:'inbound' as const,content:'olha acabou de chegar',createdAt:'2026-12-07T12:00:00Z'};
  const noise=Array.from({length:20},(_,i)=>({conversationId:'v1',direction:'outbound' as const,content:'mensagem '+i,createdAt:new Date(Date.UTC(2026,11,8,10,i)).toISOString()}));
  const ranked=selectCrmContinuityMessages([olderReceipt,...noise],'v1',[],current[0].createdAt);
  assert(ranked.length===12 && ranked.some(m=>m.content===olderReceipt.content),'Lote A: relato de chegada não deve perder espaço somente por recência');
  const waitingGuidance = describeCrmWaitingReferences('v1', current, [
    olderReceipt,
    {conversationId:'v2',direction:'outbound',content:'200 trufas de 40 g a R$ 1,50 cada',createdAt:'2026-12-07T13:00:00Z'},
    {conversationId:'v2',direction:'inbound',content:'CEP 12345-678',createdAt:'2026-12-07T14:00:00Z'},
    {conversationId:'v1',direction:'inbound',content:'recebi FUTURO',createdAt:'2026-12-09T12:00:00Z'},
  ]);
  assert(waitingGuidance.includes('olha acabou de chegar') && waitingGuidance.includes('R$ 1,50') && waitingGuidance.includes('200 unidades') && waitingGuidance.includes('12345-678'),'Lote A residual: orientação interna preserva referências relevantes');
  assert(waitingGuidance.includes('outra conversa verificada') && waitingGuidance.includes('não confirmação atual') && !waitingGuidance.includes('FUTURO'),'Lote A residual: preservar origem, ressalva e corte temporal');
  assert(describeCrmWaitingReferences('v1',current,[]).includes('200 unidades'),'referência atual também disponível sem memória viva');
  assert(describeCrmWaitingReferences(null,current,[olderReceipt])==='','sem conversa ativa não expor referência');
  // B. contato sem compras
  const noPurchase = await buildCrmAiContext('c1', null, sources({
    loadContact: async () => ({ ...baseContact, paid_orders_count: 0, lifetime_value: null }),
    loadOrders: async () => [],
  }));
  assert(noPurchase.purchases.paidOrdersCount === 0 && noPurchase.purchases.lastOrders.length === 0, 'contato sem compras deve retornar zero pedidos.');

  // C. contato sem tarefa
  const noTask = await buildCrmAiContext('c1', null, sources({ loadTasks: async () => [] }));
  assert(noTask.tasks.length === 0 && noTask.nextAction?.dueAt === '2026-09-01T12:00:00.000Z', 'sem tarefa, o prazo oficial vem do contato.');

  // D. contato com campanha
  const campaign = { campaignId: 'k1', campaignName: 'Teste', recipientId: 'r1', sentAt: '2026-08-29T10:00:00.000Z', responded: true };
  const withCampaign = await buildCrmAiContext('c1', 'conv1', sources({ loadCampaign: async () => campaign }));
  assert(withCampaign.campaign?.campaignName === 'Teste', 'contexto de campanha deve ser incluído quando existir.');

  // E. contato com opt-out
  const optOut = await buildCrmAiContext('c1', null, sources({ loadContact: async () => ({ ...baseContact, commercial_opt_out: true }) }));
  assert(optOut.contact.optOut === true, 'opt-out deve ser refletido no contexto.');

  // F. conversa muito longa → somente últimas 15 mensagens
  const many = Array.from({ length: 400 }, (_, i) => ({ content: `m${i}`, sender: 'contact', direction: 'inbound', created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() })).reverse();
  const long = await buildCrmAiContext('c1', 'conv1', sources({ loadMessages: async () => many }));
  assert(long.messages.length === CRM_AI_CONTEXT_LIMITS.messages, 'somente as últimas 15 mensagens devem ser mantidas.');
  assert(long.messages[0].content === 'm385' && long.messages[14].content === 'm399', 'as mensagens devem ficar em ordem cronológica.');

  // IA-07.3: memória válida reduz somente a janela histórica enviada; fatos
  // atuais (incluindo tarefa e opt-out) continuam vindos de fontes canônicas.
  const liveContext: CrmContactLiveContext = {
    contactId: 'c1', summary: 'Cliente recorrente; prefere chocolate branco.',
    memory: { preferences: ['chocolate branco'] }, sourceEventAt: '2026-08-30T10:00:00.000Z',
    updatedAt: '2026-08-30T10:00:00.000Z', version: 1,
  };
  const withLiveMemory = await buildCrmAiContext('c1', 'conv1', sources({
    loadLiveContext: async () => liveContext,
    loadMessages: async (_conversationId, limit) => many.slice(0, limit),
    loadHistory: async (_contactId, limit) => Array.from({ length: limit }, (_, index) => ({
      event_type: 'contact', event_code: 'CRM-EVT', description: `evento ${index}`,
      interaction_date: `2026-08-30T10:0${index}:00.000Z`, event_metadata: index === 0 ? { result_code: 'CRM-RES-019', next_action_code: 'CRM-PA-013' } : {},
    })),
    loadOrders: async (_contactId, limit) => Array.from({ length: limit }, (_, index) => ({
      id: `o${index}`, order_number: String(index), status: 'concluido', payment_status: 'pago', total_value: 10, order_date: '2026-08-01',
    })),
  }));
  assert(withLiveMemory.limits === CRM_AI_LIVE_MEMORY_LIMITS, 'memória válida deve usar janela histórica reduzida.');
  assert(withLiveMemory.messages.length === CRM_AI_LIVE_MEMORY_LIMITS.messages, 'janela recente deve ser reduzida com memória válida.');
  assert(withLiveMemory.history.length === CRM_AI_LIVE_MEMORY_LIMITS.historyEvents, 'eventos antigos devem ceder espaço à memória viva.');
  assert(withLiveMemory.tasks[0]?.source === 'crm_next_action' && withLiveMemory.contact.optOut === false, 'fatos canônicos atuais devem permanecer diretos.');

  // IA-REV-02: o compilador de transporte mantém fatos/tarefa oficiais e
  // limita memória viva exagerada antes de chegar ao modelo.
  const largeLive = {
    ...liveContext,
    summary: 'x'.repeat(5000),
    memory: { preferences: Array.from({ length: 30 }, (_, i) => `preferência ${i} ${'x'.repeat(300)}`) },
  } as CrmContactLiveContext;
  const compiled = buildCrmAiRequestContext({ ...withLiveMemory, liveContext: largeLive }, 'reply');
  assert(compiled.liveContext?.summary?.length === 900, 'compilador deve limitar o resumo da memória viva.');
  assert(compiled.liveContext?.memory.preferences?.length === 6, 'compilador deve limitar listas da memória viva.');
  assert(compiled.tasks[0]?.source === 'crm_next_action' && compiled.nextAction?.code === 'CRM-PA-013', 'tarefa e Próxima Ação oficiais devem seguir explícitas no contexto.');

  // F4 — integridade semântica: tarefa encerrada e evento técnico nunca
  // podem parecer obrigação/fala ativa para o Assistente.
  assert(isClosedCrmTaskStatus('concluído'), 'status canônico concluído deve ser reconhecido como encerrado.');
  assert(isClosedCrmTaskStatus('concluida') && isClosedCrmTaskStatus('concluido'), 'grafias legadas encerradas também devem ser reconhecidas.');
  assert(!isClosedCrmTaskStatus('pendente'), 'tarefa pendente deve permanecer ativa.');
  assert(!isSemanticallyRelevantCrmAiMessage({ message_type: 'reaction', content: 'Reação recebida' }), 'reação não deve virar fala comercial.');
  assert(!isSemanticallyRelevantCrmAiMessage({ message_type: 'edit', content: 'Mensagem não suportada' }), 'edição técnica não deve virar fala comercial.');
  assert(isSemanticallyRelevantCrmAiMessage({ message_type: 'text', content: 'Consigo sim' }), 'mensagem textual real deve permanecer no contexto.');

  const sanitized = await buildCrmAiContext('c1', 'conv1', sources({
    loadMessages: async () => [
      { content: 'Consigo sim', sender: 'contact', direction: 'inbound', message_type: 'text', created_at: '2026-10-09T17:42:13.000Z' },
      { content: 'Reação recebida', sender: 'contact', direction: 'inbound', message_type: 'reaction', created_at: '2026-10-09T17:42:47.000Z' },
      { content: 'Mensagem não suportada', sender: 'contact', direction: 'inbound', message_type: 'edit', created_at: '2026-10-09T17:42:43.000Z' },
    ],
    loadTasks: async () => [
      { id: 'done', title: 'Verificar resposta no WhatsApp', due_date: '2026-10-11', source: 'crm_next_action', status: 'concluído' },
      { id: 'open', title: 'Tratar objeção', due_date: null, source: 'crm_next_action', status: 'pendente' },
    ],
  }));
  assert(sanitized.messages.length === 1 && sanitized.messages[0].content === 'Consigo sim', 'janela semântica deve remover reação/edição técnica.');
  assert(sanitized.tasks.length === 1 && sanitized.tasks[0].id === 'open', 'tarefa concluída não pode contaminar o contexto da IA.');

  // B1 — áudio sem transcrição não pode aparecer à IA como fala conhecida.
  const audioPlaceholder = normalizeCrmAiMessageContent({ message_type: 'audio', content: 'Áudio recebido' });
  assert(audioPlaceholder.contentAvailability === 'audio_untranscribed'
    && audioPlaceholder.content.includes('Não inferir fala'),
    'áudio sem transcrição deve declarar indisponibilidade sem inventar fala.');
  assert(normalizeCrmAiMessageContent({ message_type: 'text', content: 'Áudio recebido' }).content === 'Áudio recebido',
    'texto literal não deve ser confundido com mídia.');
  const realTranscript = normalizeCrmAiMessageContent({ message_type: 'audio', content: 'A mercadoria chegou, tudo certo.' });
  assert(realTranscript.content === 'A mercadoria chegou, tudo certo.' && !realTranscript.contentAvailability,
    'conteúdo semântico fornecido não pode ser descartado.');
  const mixedMedia = await buildCrmAiContext('c1', 'conv1', sources({
    loadMessages: async () => [
      { content: 'Áudio recebido', message_type: 'audio', sender: 'contact', direction: 'inbound', created_at: '2026-11-30T14:30:00.000Z' },
      { content: 'Pode conferir a entrega?', message_type: 'text', sender: 'contact', direction: 'inbound', created_at: '2026-11-30T14:29:00.000Z' },
    ],
  }));
  assert(mixedMedia.messages.length === 2
    && mixedMedia.messages[1].contentAvailability === 'audio_untranscribed'
    && mixedMedia.messages[0].content === 'Pode conferir a entrega?',
    'contexto misto deve preservar texto e sinalizar áudio desconhecido.');
  const transported = buildCrmAiRequestContext(mixedMedia, 'reply');
  assert(transported.messages[1].contentAvailability === 'audio_untranscribed'
    && transported.messages[1].content.includes('não transcrito'),
    'alerta sobre áudio deve persistir até o payload do modelo.');
  assert(buildCrmAiRequestContext(mixedMedia, 'result').messages[1].contentAvailability === 'audio_untranscribed',
    'alerta também deve alcançar sugestão de Resultado.');

  // F1-A: fonte de leitura específica não pode ser substituída pela janela curta da IA.
  const withOfficialSignals = await buildCrmAiContext('c1', 'conv1', sources({
    loadContact: async () => ({ ...baseContact, funnel_status: 'fechado', next_action_date: null }),
    loadOperationalSignals: async () => ({
      lastResultEvent: {
        event_code: 'contact_attempted',
        interaction_date: '2026-10-09T17:21:32Z',
        event_metadata: { result_code: 'CRM-RES-021', handoff_required: true },
      },
      lastReviewedAt: null,
      officialTasks: [],
    }),
    loadTasks: async () => [],
  }));
  assert(withOfficialSignals.operational?.lastResultCode === 'CRM-RES-021',
    'último Resultado oficial deve prevalecer sobre histórico resumido antigo.');
  assert(withOfficialSignals.operational?.handoffRequired === true
    && withOfficialSignals.operational.handoffVerified === false,
    'pedido confirmado declara handoff, sem inventar prova de Operações.');
  assert(withOfficialSignals.operational?.contactId === 'c1'
    && withOfficialSignals.operational.conversationId === 'conv1',
    'a projeção transporta somente identidade do contato e conversa consultados.');
  assert(buildCrmAiRequestContext(withOfficialSignals, 'reply').operational?.lastResultCode === 'CRM-RES-021',
    'transporte para o modelo preserva a projeção operacional.');

  const undatedAction = await buildCrmAiContext('c1', 'conv1', sources({
    loadContact: async () => ({
      ...baseContact, next_action_text: 'Elaborar/atualizar proposta', next_action_date: null,
    }),
    loadHistory: async () => [{
      interaction_date: '2026-10-09T17:00:00Z',
      event_code: 'contact_attempted',
      event_metadata: { result_code: 'CRM-RES-005', next_action_code: 'CRM-PA-006' },
    }],
    loadTasks: async () => [],
  }));
  assert(undatedAction.operational?.obligation?.title === 'Elaborar/atualizar proposta'
    && undatedAction.operational.obligation.dueAt === null,
    'Próxima Ação comercial sem data precisa aparecer sem fabricar vencimento.');

  // Regressão de leitura compartilhada: tarefa oficial sem data, sem texto legado.
  const officialUndated = await buildCrmAiContext('c1', 'conv1', sources({
    loadContact: async () => ({ ...baseContact, next_action_text: null, next_action_date: null }),
    loadOperationalSignals: async () => ({
      lastResultEvent: null,
      lastReviewedAt: null,
      officialTasks: [{
        id: 'task-undated', title: 'Retomar proposta pendente',
        source: 'crm_next_action', status: 'pendente',
        scheduled_date: null, due_date: null,
      }],
    }),
    loadTasks: async () => [],
  }));
  assert(officialUndated.operational?.obligation?.title === 'Retomar proposta pendente'
    && officialUndated.operational.obligation.source === 'official_task'
    && officialUndated.operational.obligation.dueAt === null,
    'IA e Inbox devem preservar tarefa oficial sem data, inclusive sem next_action_text.');
  assert(officialUndated.operational?.priority.reason !== 'next_action_today'
    && officialUndated.operational?.priority.reason !== 'next_action_overdue',
    'Tarefa sem data não pode receber prioridade temporal artificial.');

  const timedAction = await buildCrmAiContext('c1', 'conv1', sources({
    loadOperationalSignals: async () => ({
      lastResultEvent: {
        event_code: 'contact_attempted', interaction_date: '2026-10-09T17:00:00Z',
        event_metadata: { result_code: 'CRM-RES-020', handoff_required: true },
      },
      lastReviewedAt: null,
      officialTasks: [{
        id: 'official-1', title: 'Acompanhar pós-venda', source: 'crm_next_action',
        status: 'pendente', scheduled_date: '2026-10-12', scheduled_time: '09:00:00',
      }],
    }),
  }));
  assert(timedAction.operational?.obligation?.source === 'official_task'
    && timedAction.operational.obligation.dueAt === new Date('2026-10-12T09:00:00').toISOString(),
    'tarefa oficial de pós-venda deve preservar dia e horário da fonte.');
  assert(timedAction.operational?.priority.reason !== undefined,
    'projeção deve incluir classificação canônica calculada.');


  let blockedCrossContact = false;
  try {
    await buildCrmAiContext('c1', 'conv1', sources({
      loadConversation: async () => ({ id: 'conv1', contact_id: 'outro-contato' }),
    }));
  } catch { blockedCrossContact = true; }
  assert(blockedCrossContact, 'conversa de outro contato deve ser rejeitada antes de montar a IA.');


  // CRM19: a registered order is linked by authoritative identity, never recency.
  const linkedEvent={event_code:'contact_attempted',interaction_date:'2026-12-12T12:00:00Z',event_metadata:{result_code:'CRM-RES-021',conversation_id:'conv1',order_id:'o1'}};
  const linkedRow={id:'o1',contact_id:'c1',order_number:'legacy100',internal_order_number:'PED-12345',channel:'whatsapp',status:'pendente',operational_status:'preparing'};
  const linkedOrders=[{...linkedRow,id:'o2',internal_order_number:'PED-12346'},linkedRow];
  const linked=await buildCrmAiContext('c1','conv1',sources({
    loadOperationalSignals:async()=>({lastResultEvent:linkedEvent,lastReviewedAt:null,officialTasks:[]}),
    loadOrders:async()=>linkedOrders
  }));
  assert(linked.linkedOrderReference?.number==='PED-12345'&&linked.linkedOrderReference.orderId==='o1','exact canonical order, not the first recent order or external display number');
  assert(!('linkedOrderReference' in buildCrmAiRequestContext(linked,'reply')),'verified reference stays in local source routing');
  assert(resolveCrmLinkedOrderReference('c1','conv2',linkedEvent,linkedOrders)===null,'other conversation not reused');
  assert(resolveCrmLinkedOrderReference('c2','conv1',linkedEvent,linkedOrders)===null,'other contact excluded');
  assert(resolveCrmLinkedOrderReference('c1','conv1',linkedEvent,[linkedOrders[0]])===null,'missing exact order does not substitute newest');
  assert(resolveCrmLinkedOrderReference('c1','conv1',linkedEvent,[{...linkedRow,operational_status:'cancelled'}])===null,'cancelled order does not become active reference');
  assert(resolveCrmLinkedOrderReference('c1','conv1',linkedEvent,[{...linkedRow,internal_order_number:null}])===null,'display number is not canonical PED');
  assert(resolveCrmLinkedOrderReference('c1','conv1',{...linkedEvent,event_metadata:{...linkedEvent.event_metadata,result_code:'CRM-RES-007'}},linkedOrders)===null,'proposal accepted is not recorded order');
  assert(resolveCrmLinkedOrderReference('c1','conv1',{...linkedEvent,event_metadata:{...linkedEvent.event_metadata,result_code:'CRM-RES-020'}},linkedOrders)?.number==='PED-12345','verified payment result retains the exact order reference, not receipt proof');
  const postSaleEvent={...linkedEvent,event_metadata:{conversation_id:'conv1',result_code:'CRM-RES-024',post_sale_order_id:'o1'}};
  assert(resolveCrmLinkedOrderReference('c1','conv1',postSaleEvent,linkedOrders)?.number==='PED-12345','post-sale result retains its exact order identity');
  assert(resolveCrmLinkedOrderReference('c1','conv1',{...postSaleEvent,event_metadata:{...postSaleEvent.event_metadata,post_sale_order_id:null}},linkedOrders)===null,'missing post-sale link never substitutes a recent purchase');
  const historicalOnly=await buildCrmAiContext('c1','conv1',sources({loadHistory:async()=>[linkedEvent],loadOrders:async()=>linkedOrders,loadOperationalSignals:async()=>{throw Error('unavailable')}}));
  assert(!historicalOnly.linkedOrderReference,'failed authoritative read does not promote historical guess');
  // G. nenhum efeito colateral: apenas leituras
  const calls: string[] = [];
  const base = sources();
  const spy = (name: string, fn: any) => async (...args: any[]) => { calls.push(name); return fn(...args); };
  await buildCrmAiContext('c1', 'conv1', {
    loadContact: spy('contact', base.loadContact), loadConversation: spy('conversation', base.loadConversation),
    loadMessages: spy('messages', base.loadMessages), loadHistory: spy('history', base.loadHistory),
    loadTasks: spy('tasks', base.loadTasks), loadOrders: spy('orders', base.loadOrders),
    loadTags: spy('tags', base.loadTags), loadCampaign: spy('campaign', base.loadCampaign),
  });
  assert(calls.length === 8 && new Set(calls).size === 8, 'apenas as oito leituras previstas devem ocorrer, sem escrita.');

  // Derivação do último Resultado
  const derived = deriveLastCanonicalResult([
    { event_metadata: { source: 'nota' }, interaction_date: '2026-08-30T12:00:00.000Z' },
    { event_metadata: { result_code: 'CRM-RES-020' }, interaction_date: '2026-08-30T11:00:00.000Z' },
    { event_metadata: { result_code: 'CRM-RES-001' }, interaction_date: '2026-08-29T11:00:00.000Z' },
  ]);
  assert(derived.result?.code === 'CRM-RES-020', 'o Resultado mais recente válido deve prevalecer.');
  assert(deriveLastCanonicalResult([{ event_metadata: {}, interaction_date: 'x' }]).result === null, 'sem result_code o último Resultado deve ser null.');
}

run().then(() => console.log('aiContext.test: OK'));
