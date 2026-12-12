/**
 * FRENTE 4.1 — Inteligência Assistida CRM: contexto inteligente.
 *
 * Camada SOMENTE LEITURA. Monta o contexto mínimo de um atendimento para que,
 * em fases futuras, sugestões de IA possam ser geradas a partir de um payload
 * único e serializável. Nesta fase NÃO existe chamada de IA, nenhuma escrita,
 * nenhum efeito colateral em Inbox, Prioridade, Resultado, tarefas ou campanhas.
 */
import { supabase } from '@/integrations/supabase/client';
import { CRM_CANONICAL_RESULTS, getCanonicalResult } from './canonical/results';
import { CRM_CANONICAL_NEXT_ACTIONS, getCanonicalNextAction } from './canonical/nextActions';
import { resolveCampaignContext, type CampaignContext } from './campaignContext';
import { ensureCrmLiveContext, getCrmLiveContext, type CrmContactLiveContext } from './liveContext';
import { getCrmOperationalTaskDueAt, indexCrmOperationalTasks, projectCrmOperationalState, type CrmOperationalProjection } from './operationalProjection';

import { deriveCrmCommercialDirection, type CrmCommercialDirection } from './commercialDirection';

import { isVerifiedCrmContinuityConversation, selectCrmContinuityMessages, type CrmContinuityConversation, type CrmContinuityMessage } from './contextContinuity';

const db = supabase as any;

/** Limites fixos: o contexto é mínimo por definição. */
export interface CrmAiContextLimits {
  messages: number;
  historyEvents: number;
  tasks: number;
  orders: number;
}

/** Janela usada quando a memória interpretativa ainda não existe. */
export const CRM_AI_CONTEXT_LIMITS: CrmAiContextLimits = {
  messages: 15,
  historyEvents: 8,
  tasks: 3,
  orders: 3,
};

/**
 * Com memória válida, a IA não precisa receber a mesma história inteira
 * novamente. A janela continua suficiente para prevalecerem fatos recentes
 * (inclusive uma nova mensagem, tarefa ou Resultado).
 */
export const CRM_AI_LIVE_MEMORY_LIMITS: CrmAiContextLimits = {
  messages: 8,
  historyEvents: 4,
  tasks: 3,
  orders: 2,
};

export interface CrmAiCatalogItem {
  code: string;
  label: string;
  description: string;
}

export interface CrmAiContactSummary {
  id: string;
  name: string | null;
  /** Classificação do cadastro, não a intenção desta conversa. */
  relationshipType?: string | null;
  contactType?: string | null;
  stage: string | null;
  origin: string | null;
  optOut: boolean;
  temperature: string | null;
}

export interface CrmAiConversationSummary {
  id: string;
  platformId: string | null;
  state: string | null;
  status: string | null;
  needsReply: boolean;
  returnAt: string | null;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
}

export interface CrmAiMessage {
  direction: 'inbound' | 'outbound' | 'unknown';
  sender: string | null;
  content: string;
  createdAt: string;
  /** B1: não interpretar marcador de áudio como transcrição. */
  contentAvailability?: 'audio_untranscribed';
}

export interface CrmAiHistoryEvent {
  eventType: string | null;
  eventCode: string | null;
  description: string | null;
  at: string;
}

export interface CrmAiTask {
  id: string;
  title: string;
  dueAt: string | null;
  source: string | null;
}

export interface CrmAiOrder {
  id: string;
  orderNumber: string | null;
  status: string | null;
  paymentStatus: string | null;
  totalValue: number | null;
  orderDate: string | null;
  operationalStatus?: string | null;
  deliveryDate?: string | null;
  logisticsMode?: string | null;
}

/** The authoritative result must identify this conversation and exact order.
 * The existing contact-scoped order read provides the canonical PED reference.
 * If the referenced order is outside the available window, remain unknown.
 */
export function resolveCrmLinkedOrderReference(contactId:string,conversationId:string|null,event:any,orders:readonly any[]):{orderId:string;number:string;resultAt:string}|null{
  const m=event?.event_metadata;
  const closing=['CRM-RES-020','CRM-RES-021'].includes(m?.result_code);
  const postSale=['CRM-RES-023','CRM-RES-024','CRM-RES-025','CRM-RES-026','CRM-RES-027','CRM-RES-028','CRM-RES-029'].includes(m?.result_code);
  const orderId=closing?m?.order_id:postSale?m?.post_sale_order_id:null;
  if(!contactId||!conversationId||m?.conversation_id!==conversationId||typeof orderId!=='string'||!orderId||!Number.isFinite(Date.parse(event.interaction_date)))return null;
  const matches=orders.filter(o=>o.id===orderId&&o.contact_id===contactId);
  if(matches.length!==1)return null;
  const order=matches[0];
  if(order.deleted_at||order.status==='cancelado'||order.operational_status==='cancelled'||!['whatsapp','direto'].includes(order.channel)||!/^PED-\d{5,12}$/.test(order.internal_order_number??''))return null;
  return {orderId:order.id,number:order.internal_order_number,resultAt:event.interaction_date};
}

export interface CrmContinuityRead {
  status: 'ok' | 'partial' | 'failed' | 'not_attempted';
  candidates: number | null;
  verified: number | null;
  textsRead: number | null;
  eligible: number | null;
  failedReads: number;
  failureStage?: 'identity' | 'conversations' | 'messages' | 'unknown';
}
export interface CrmContinuityReadResult {
  references: CrmContinuityMessage[];
  read: CrmContinuityRead;
}
export interface CrmAiContext {
  generatedAt: string;
  contact: CrmAiContactSummary;
  conversation: CrmAiConversationSummary | null;
  messages: CrmAiMessage[];
  /** Referências históricas separadas: não são manifestações novas da conversa ativa. */
  continuity?: CrmContinuityMessage[];
  continuityRead?: CrmContinuityRead;
  history: CrmAiHistoryEvent[];
  lastResult: CrmAiCatalogItem | null;
  lastResultAt: string | null;
  /** Local reference from the authoritative Result in this conversation, not a recent-order guess. */
  linkedOrderReference?: {orderId:string;number:string;resultAt:string};
  nextAction: (CrmAiCatalogItem & { dueAt: string | null }) | null;
  tasks: CrmAiTask[];
  purchases: { paidOrdersCount: number; lifetimeValue: number | null; lastOrders: CrmAiOrder[] };
  tags: string[];
  campaign: CampaignContext | null;
  /** F1-A: projeção de leitura compartilhada com a Inbox; não executa decisões. */
  operational?: CrmOperationalProjection;
  /** Camada interpretativa adicional; nunca é fonte de fatos canônicos. */
  liveContext: CrmContactLiveContext | null;
  catalogs: { results: CrmAiCatalogItem[]; nextActions: CrmAiCatalogItem[] };
  limits: CrmAiContextLimits;
}

/** Contexto transportado para cada modo da Edge Function. */
export type CrmAiRequestContext = Omit<CrmAiContext, 'catalogs'> & {
  catalogs?: Pick<CrmAiContext['catalogs'], 'results'>;
  commercialDirection?: CrmCommercialDirection;
};

const REQUEST_LIMITS = {
  messages: 8,
  history: 4,
  tasks: 3,
  orders: 2,
  text: 900,
  memoryItems: 6,
} as const;

function truncateRequestText(value: unknown, limit: number = REQUEST_LIMITS.text): string {
  return String(value ?? '').slice(0, limit);
}

function compactLiveMemory(liveContext: CrmContactLiveContext | null): CrmContactLiveContext | null {
  if (!liveContext) return null;
  const memory = liveContext.memory ?? {};
  const compactCollection = (value: unknown): string[] | undefined => Array.isArray(value)
    ? value.slice(0, REQUEST_LIMITS.memoryItems).map((item) => truncateRequestText(item, 180))
    : undefined;

  return {
    ...liveContext,
    summary: truncateRequestText(liveContext.summary),
    memory: {
      preferences: compactCollection(memory.preferences),
      interests: compactCollection(memory.interests),
      objections: compactCollection(memory.objections),
      persistent_facts: compactCollection(memory.persistent_facts),
      purchase_pattern: memory.purchase_pattern ?? {},
    },
  };
}

/**
 * Evita transportar catálogos que o modo solicitado não consulta. Resultado
 * ainda recebe o catálogo soberano; Próxima Ação recebe candidatos explícitos
 * e Resposta não precisa de catálogo. O contexto semântico é preservado.
 */
export function buildCrmAiRequestContext(
  context: CrmAiContext,
  mode: 'result' | 'next_action' | 'reply',
): CrmAiRequestContext {
  const { catalogs, continuityRead: _localContinuityRead, linkedOrderReference: _localLinkedOrderReference, ...shared } = context;
  // Compilador de transporte: mantém autoridade canônica e a janela recente,
  // mas evita reenviar memória histórica extensa ou campos redundantes.
  const compactShared = {
    ...shared,
    commercialDirection: deriveCrmCommercialDirection(context),
    continuity: (shared.continuity ?? []).slice(-12).map(m => ({ ...m, content: truncateRequestText(m.content, 500) })),
    messages: shared.messages.slice(-REQUEST_LIMITS.messages).map((message) => ({
      ...message,
      content: truncateRequestText(message.content, 500),
    })),
    history: shared.history.slice(0, REQUEST_LIMITS.history).map((event) => ({
      ...event,
      description: truncateRequestText(event.description, 280),
    })),
    tasks: shared.tasks.slice(0, REQUEST_LIMITS.tasks),
    purchases: {
      ...shared.purchases,
      lastOrders: shared.purchases.lastOrders.slice(0, REQUEST_LIMITS.orders),
    },
    tags: shared.tags.slice(0, REQUEST_LIMITS.memoryItems),
    liveContext: compactLiveMemory(shared.liveContext),
  };
  return mode === 'result'
    ? { ...compactShared, catalogs: { results: catalogs.results } }
    : compactShared;
}

/** Métricas locais apenas em desenvolvimento ou no preview Lovable. */
export function isCrmAiPerformanceLoggingEnabled(): boolean {
  return import.meta.env.DEV
    || (typeof window !== 'undefined' && window.location.hostname.startsWith('id-preview--'));
}

function traceAiContext(timings: Record<string, number>, context: CrmAiContext, startedAt: number) {
  // Sem persistência e sem conteúdo de mensagens: somente métricas locais no
  // console para desenvolvimento/preview.
  if (!isCrmAiPerformanceLoggingEnabled()) return;
  console.debug('[CRM IA] contexto montado', {
    contextMs: Math.round(performance.now() - startedAt),
    queriesMs: Object.fromEntries(Object.entries(timings).map(([name, value]) => [name, Math.round(value)])),
    contextBytes: JSON.stringify(context).length,
  });
}

function serializeCatalog(items: readonly { code: string; label: string; description: string }[]): CrmAiCatalogItem[] {
  return items.map(({ code, label, description }) => ({ code, label, description }));
}

/** Catálogos canônicos serializáveis, sem duplicar as fontes oficiais. */
export const CRM_AI_RESULT_CATALOG = serializeCatalog(CRM_CANONICAL_RESULTS);
export const CRM_AI_NEXT_ACTION_CATALOG = serializeCatalog(CRM_CANONICAL_NEXT_ACTIONS);

export interface CrmOperationalSignals {
  lastResultEvent: any | null;
  lastReviewedAt: string | null;
  officialTasks: any[];
}

export interface CrmAiContextSources {
  loadContact(contactId: string): Promise<any | null>;
  /** Consulta específica dos fatos oficiais, sem depender da janela resumida da IA. */
  loadOperationalSignals?(contactId: string): Promise<CrmOperationalSignals>;
  loadConversation(contactId: string, conversationId?: string | null): Promise<any | null>;
  loadMessages(conversationId: string, limit: number): Promise<any[]>;
  loadContinuity?(active: CrmContinuityConversation, current: CrmAiMessage[], anchor: string): Promise<CrmContinuityMessage[] | CrmContinuityReadResult>;
  loadHistory(contactId: string, limit: number): Promise<any[]>;
  loadTasks(contactId: string, limit: number): Promise<any[]>;
  loadOrders(contactId: string, limit: number): Promise<any[]>;
  loadTags(contactId: string): Promise<any[]>;
  loadCampaign(params: { contactId: string; conversationId?: string | null; lastInboundAt?: string | null }): Promise<CampaignContext | null>;
  loadLiveContext?(contactId: string): Promise<CrmContactLiveContext | null>;
}

export const defaultCrmAiContextSources: CrmAiContextSources = {
  async loadContact(contactId) {
    const { data } = await db.from('contacts')
      .select('id, name, type, contact_type, funnel_status, origem_lead, temperatura_lead, commercial_opt_out, paid_orders_count, lifetime_value, ultimo_contato, next_action_text, next_action_date')
      .eq('id', contactId).maybeSingle();
    return data ?? null;
  },
  async loadConversation(contactId, conversationId) {
    let query = db.from('service_conversations')
      .select('id, contact_id, channel, contact_handle, platform_id, attendance_state, status, needs_reply, return_at, last_inbound_at, last_outbound_at, last_message_at, updated_at');
    query = conversationId
      ? query.eq('id', conversationId).eq('contact_id', contactId)
      : query.eq('contact_id', contactId).order('last_message_at', { ascending: false }).limit(1);
    const { data } = await query.maybeSingle();
    return data ?? null;
  },
  async loadMessages(conversationId, limit) {
    const { data } = await db.from('service_messages')
      .select('content, sender, direction, created_at, message_type')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      // Eventos técnicos (reação/edição etc.) são descartados depois. Buscamos
      // uma pequena folga para eles não roubarem espaço das mensagens semânticas.
      .limit(Math.max(limit * 3, limit));
    return data ?? [];
  },
  async loadContinuity(active, current, anchor) {
    const read: CrmContinuityRead = {status:'ok',candidates:null,verified:null,textsRead:null,eligible:null,failedReads:0};
    if (!active.contact_id || !active.channel) return {references:[],read:{...read,status:'not_attempted',failureStage:'identity'}};
    const { data: candidates, error } = await db.from('service_conversations')
      .select('id,contact_id,channel,platform_id,contact_handle')
      .eq('contact_id', active.contact_id).eq('channel', active.channel)
      .neq('id', active.id).order('last_message_at', { ascending:false }).limit(12);
    if (error) return {references:[],read:{...read,status:'failed',failedReads:1,failureStage:'conversations'}};
    read.candidates = (candidates ?? []).length;
    const verified = (candidates ?? []).filter((row: CrmContinuityConversation) => isVerifiedCrmContinuityConversation(active, row)).slice(0, 3);
    read.verified = verified.length;
    const start = new Date(Date.parse(anchor)-30*86400000).toISOString();
    const batches = await Promise.allSettled([active, ...verified].map(async (row) => {
      const {data,error} = await db.from('service_messages')
        .select('content,direction,sender,created_at,message_type,conversation_id')
        .eq('conversation_id', row.id).eq('message_type','text')
        .gte('created_at',start).lte('created_at',anchor)
        .order('created_at',{ascending:false}).limit(40);
      if (error) throw error;
      return {count:(data ?? []).length, rows:(data ?? []).filter((m:any)=>m.conversation_id===row.id && isSemanticallyRelevantCrmAiMessage(m) && ['inbound','outbound'].includes(m.direction) && String(m.content??'').trim())
        .map((m:any)=>({conversationId:row.id,direction:m.direction,content:String(m.content??''),createdAt:m.created_at})) as CrmContinuityMessage[]};
    }));
    const successful = batches.flatMap(batch=>batch.status==='fulfilled'?[batch.value]:[]);
    read.failedReads = batches.length-successful.length;
    read.status = read.failedReads ? (successful.length?'partial':'failed') : 'ok';
    if(read.failedReads) read.failureStage='messages';
    read.textsRead = successful.length ? successful.reduce((sum,batch)=>sum+batch.count,0) : null;
    const eligible = successful.flatMap(batch=>batch.rows);
    read.eligible = successful.length ? eligible.length : null;
    return {references:selectCrmContinuityMessages(eligible,active.id,current.slice(-REQUEST_LIMITS.messages),anchor),read};
  },
  async loadHistory(contactId, limit) {
    const { data } = await db.from('contact_history')
      .select('event_type, event_code, event_metadata, description, interaction_date')
      .eq('contact_id', contactId)
      .order('interaction_date', { ascending: false })
      .limit(Math.max(limit, 30));
    return data ?? [];
  },
  async loadTasks(contactId, limit) {
    const { data } = await db.from('tasks')
      .select('id, title, due_date, scheduled_date, scheduled_time, source, status')
      .eq('contact_id', contactId)
      .is('deleted_at', null)
      // O status canônico usado pelo CRM é "concluído". Mantemos também as
      // grafias legadas fora do contexto para não ressuscitar obrigação antiga.
      .neq('status', 'concluído')
      .neq('status', 'concluida')
      .neq('status', 'concluido')
      .order('due_date', { ascending: true })
      .limit(limit);
    return data ?? [];
  },
  async loadOrders(contactId, limit) {
    const { data } = await db.from('orders')
      .select('id, contact_id, internal_order_number, channel, order_number, status, payment_status, total_value, order_date, operational_status, delivery_date, logistics_mode')
      .eq('contact_id', contactId)
      .is('deleted_at', null)
      .order('order_date', { ascending: false })
      .limit(limit);
    return data ?? [];
  },
  async loadTags(contactId) {
    const { data } = await db.from('contact_tag_assignments')
      .select('tag:contact_tags(name)')
      .eq('contact_id', contactId);
    return data ?? [];
  },
  loadCampaign: resolveCampaignContext,
  loadLiveContext: getCrmLiveContext,
  async loadOperationalSignals(contactId) {
    const [result, reviewed, tasks] = await Promise.all([
      db.from('contact_history')
        .select('interaction_date,event_code,event_metadata')
        .eq('contact_id', contactId)
        .not('event_metadata->>result_code', 'is', null)
        .neq('event_code', 'stage_changed')
        .order('interaction_date', { ascending: false }).limit(1),
      db.from('contact_history')
        .select('interaction_date')
        .eq('contact_id', contactId)
        .eq('event_code', 'crm_attendance_no_new_fact')
        .order('interaction_date', { ascending: false }).limit(1),
      db.from('tasks')
        .select('id,title,source,status,scheduled_date,scheduled_time,due_date')
        .eq('contact_id', contactId).in('source', ['crm_next_action', 'crm_reactivation'])
        .is('deleted_at', null).neq('status', 'concluído'),
    ]);
    if (result.error || reviewed.error || tasks.error) {
      throw result.error || reviewed.error || tasks.error;
    }
    return {
      lastResultEvent: result.data?.[0] ?? null,
      lastReviewedAt: reviewed.data?.[0]?.interaction_date ?? null,
      officialTasks: tasks.data ?? [],
    };
  },
};

const CLOSED_CRM_TASK_STATUSES = new Set(['concluído', 'concluida', 'concluido']);
const NON_SEMANTIC_AI_MESSAGE_TYPES = new Set(['reaction', 'edit', 'revoke', 'system', 'unsupported']);
const NON_SEMANTIC_AI_MESSAGE_CONTENT = new Set(['mensagem não suportada', 'reação recebida']);

export function isClosedCrmTaskStatus(status: unknown): boolean {
  return CLOSED_CRM_TASK_STATUSES.has(String(status ?? '').trim().toLocaleLowerCase('pt-BR'));
}

export function isSemanticallyRelevantCrmAiMessage(row: any): boolean {
  const type = String(row?.message_type ?? '').trim().toLocaleLowerCase('pt-BR');
  if (NON_SEMANTIC_AI_MESSAGE_TYPES.has(type)) return false;
  const content = String(row?.content ?? '').trim().toLocaleLowerCase('pt-BR');
  return !NON_SEMANTIC_AI_MESSAGE_CONTENT.has(content);
}

/** B1 — somente áudio sem texto semântico: o modelo deve enxergar a lacuna,
 * nunca uma transcrição inventada. Se uma transcrição REAL já veio em content,
 * ela é preservada (a origem ainda precisa ser validada pelo serviço de mídia).
 * Não altera a mensagem persistida nem acessa anexos. */
export function normalizeCrmAiMessageContent(row: any): Pick<CrmAiMessage, 'content' | 'contentAvailability'> {
  const content = String(row?.content ?? '');
  const type = String(row?.message_type ?? '').trim().toLowerCase();
  if (type !== 'audio' && type !== 'ptt' && type !== 'voice') return { content };
  const marker = content.trim().toLocaleLowerCase('pt-BR');
  const lacksTranscription = !marker
    || /^(?:áudio|audio)(?:\s+(?:recebido|enviado|indisponível|indisponivel))?\.?$/.test(marker)
    || /^\[(?:áudio|audio)(?:\s+(?:recebido|enviado))?\]$/.test(marker);
  if (!lacksTranscription) return { content };
  return {
    content: '[Áudio não transcrito: conteúdo falado indisponível. Não inferir fala, acordo, entrega ou resolução a partir deste marcador.]',
    contentAvailability: 'audio_untranscribed',
  };
}

function normalizeDirection(row: any): CrmAiMessage['direction'] {
  const raw = String(row?.direction ?? row?.sender ?? '').toLowerCase();
  if (raw.includes('in') || raw === 'contact' || raw === 'customer') return 'inbound';
  if (raw.includes('out') || raw === 'agent' || raw === 'me' || raw === 'operator') return 'outbound';
  return 'unknown';
}

/**
 * Deriva o último Resultado canônico usando a convenção já utilizada pelo CRM:
 * `contact_history.event_metadata.result_code`. Nenhuma coluna nova é criada e
 * nenhum texto legado é interpretado.
 */
export function deriveLastCanonicalResult(historyRows: any[]): { result: CrmAiCatalogItem | null; at: string | null; nextActionCode: string | null } {
  for (const row of historyRows) {
    if (row?.event_code === 'stage_changed') continue;
    const code = row?.event_metadata?.result_code;
    const canonical = getCanonicalResult(code);
    if (canonical) {
      return {
        result: { code: canonical.code, label: canonical.label, description: canonical.description },
        at: row.interaction_date ?? null,
        nextActionCode: row?.event_metadata?.next_action_code ?? null,
      };
    }
  }
  return { result: null, at: null, nextActionCode: null };
}

export async function buildCrmAiContext(
  contactId: string,
  conversationId?: string | null,
  sources: CrmAiContextSources = defaultCrmAiContextSources,
): Promise<CrmAiContext> {
  if (!contactId) throw new Error('contactId é obrigatório para montar o contexto de IA do CRM');

  const startedAt = performance.now();
  const timings: Record<string, number> = {};
  const timed = async <T,>(name: string, operation: Promise<T>): Promise<T> => {
    const started = performance.now();
    try { return await operation; }
    finally { timings[name] = performance.now() - started; }
  };

  const [contact, conversationRow, existingLiveContext] = await Promise.all([
    timed('contact', sources.loadContact(contactId)),
    timed('conversation', sources.loadConversation(contactId, conversationId)),
    sources.loadLiveContext
      ? timed('liveContext', sources.loadLiveContext(contactId).catch(() => null))
      : Promise.resolve(null),
  ]);
  if (!contact) throw new Error('Contato não encontrado');
  if (contact.id !== undefined && contact.id !== contactId) throw new Error('Contato divergente no contexto CRM');
  if (conversationRow && ((conversationRow.contact_id && conversationRow.contact_id !== contactId)
    || (conversationId && conversationRow.id !== conversationId))) {
    throw new Error('Conversa não pertence ao contato solicitado');
  }

  const conversation: CrmAiConversationSummary | null = conversationRow ? {
    id: conversationRow.id,
    platformId: conversationRow.platform_id ?? null,
    state: conversationRow.attendance_state ?? null,
    status: conversationRow.status ?? null,
    needsReply: Boolean(conversationRow.needs_reply),
    returnAt: conversationRow.return_at ?? null,
    lastInboundAt: conversationRow.last_inbound_at ?? null,
    lastOutboundAt: conversationRow.last_outbound_at ?? null,
  } : null;

  // IA-07.1: apenas no primeiro uso, tenta criar a memória interpretativa.
  // Qualquer falha é absorvida: o Assistente segue com os fatos atuais.
  let liveContext = existingLiveContext;
  if (!liveContext && sources === defaultCrmAiContextSources) {
    try {
      liveContext = await timed('liveContextBootstrap', ensureCrmLiveContext(contactId));
    } catch (error) {
      if (isCrmAiPerformanceLoggingEnabled()) console.debug('[CRM IA] Contexto Vivo indisponível', error);
    }
  }

  // Contexto Vivo é a memória histórica principal; as consultas abaixo ainda
  // preservam fatos atuais oficiais e uma janela recente de segurança.
  const limits = liveContext ? CRM_AI_LIVE_MEMORY_LIMITS : CRM_AI_CONTEXT_LIMITS;
  const [messageRows, historyRows, taskRows, orderRows, tagRows, campaign, operationalSignals] = await Promise.all([
    conversation ? timed('messages', sources.loadMessages(conversation.id, limits.messages)) : Promise.resolve([]),
    timed('history', sources.loadHistory(contactId, limits.historyEvents)),
    timed('tasks', sources.loadTasks(contactId, limits.tasks)),
    timed('orders', sources.loadOrders(contactId, limits.orders)),
    timed('tags', sources.loadTags(contactId)),
    timed('campaign', sources.loadCampaign({ contactId, conversationId: conversation?.id ?? null, lastInboundAt: conversation?.lastInboundAt ?? null }).catch(() => null)),
    sources.loadOperationalSignals
      ? timed('operationalSignals', sources.loadOperationalSignals(contactId)).catch(() => null)
      : Promise.resolve(null),
  ]);

  const messages: CrmAiMessage[] = (messageRows ?? [])
    .filter(isSemanticallyRelevantCrmAiMessage)
    .slice(0, limits.messages)
    .map(row => ({
      direction: normalizeDirection(row),
      sender: row.sender ?? null,
      ...normalizeCrmAiMessageContent(row),
      createdAt: row.created_at,
    }))
    .reverse();

  let continuity: CrmContinuityMessage[] = [];
  let continuityRead: CrmContinuityRead = {status:'not_attempted',candidates:null,verified:null,textsRead:null,eligible:null,failedReads:0};
  if(conversationRow && sources.loadContinuity && messages.length) {
    try {
      const loaded = await timed('continuity', sources.loadContinuity(conversationRow, messages, messages[messages.length-1].createdAt));
      if(Array.isArray(loaded)) {
        continuity=loaded;
        continuityRead={...continuityRead,status:'ok'};
      } else {
        continuity=loaded.references;
        continuityRead=loaded.read;
      }
    } catch {
      continuityRead={...continuityRead,status:'failed',failedReads:1,failureStage:'unknown'};
    }
  }

  const derived = deriveLastCanonicalResult(operationalSignals?.lastResultEvent
    ? [operationalSignals.lastResultEvent] : (historyRows ?? []));

  const history: CrmAiHistoryEvent[] = (historyRows ?? [])
    .slice(0, limits.historyEvents)
    .map(row => ({
      eventType: row.event_type ?? null,
      eventCode: row.event_code ?? null,
      description: row.description ?? null,
      at: row.interaction_date,
    }));

  const tasks: CrmAiTask[] = (taskRows ?? [])
    .filter(row => !isClosedCrmTaskStatus(row?.status))
    .slice(0, limits.tasks)
    .map(row => ({
      id: row.id,
      title: row.title,
      dueAt: getCrmOperationalTaskDueAt(row),
      source: row.source ?? null,
    }));

  // Próxima Ação oficial: código canônico registrado pelo próprio CRM, com o
  // prazo da tarefa oficial (source = crm_next_action) ou do contato.
  const canonicalNextAction = getCanonicalNextAction(derived.nextActionCode);
  const authoritativeTasks = operationalSignals?.officialTasks ?? (taskRows ?? []);
  const officialTasks = indexCrmOperationalTasks(authoritativeTasks
    .filter(row => !isClosedCrmTaskStatus(row.status))
    .map(row => ({ ...row, contact_id: contactId }))).get(contactId);
  const officialDueAt = officialTasks?.nextActionDueAt ?? null;
  const nextAction = canonicalNextAction ? {
    code: canonicalNextAction.code,
    label: canonicalNextAction.label,
    description: canonicalNextAction.description,
    dueAt: officialDueAt ?? contact.next_action_date ?? null,
  } : null;

  const tags = (tagRows ?? [])
    .map((row: any) => row?.tag?.name ?? row?.name ?? null)
    .filter((name: unknown): name is string => typeof name === 'string' && name.length > 0);

  // A prioridade recebe as mesmas fontes oficiais usadas na Inbox. O texto
  // sem data do contato permanece visível como obrigação, sem fabricar vencimento.
  // Falha na leitura específica não pode fabricar precisão operacional.
  // A IA permanece disponível com o histórico, mas sem projeção afirmativa.
  const operational = (!sources.loadOperationalSignals || operationalSignals) ? projectCrmOperationalState({
    contactId,
    conversationId: conversation?.id ?? null,
    funnel_status: contact.funnel_status ?? null,
    ultimo_contato: contact.ultimo_contato ?? null,
    needs_reply: conversation?.needsReply ?? false,
    // Sem conversa, o estado é desconhecido; não inventar atendimento concluído.
    status: conversation?.status ?? null,
    attendance_state: conversation?.state ?? null,
    return_at: conversation?.returnAt ?? null,
    next_action_date: officialDueAt,
    next_action_title: officialTasks?.nextActionTitle ?? null,
    official_task_present: officialTasks?.hasOfficialNextAction ?? false,
    next_action_text: contact.next_action_text ?? null,
    reactivation_at: officialTasks?.reactivationDueAt ?? null,
    next_contact_date: null,
    last_inbound_at: conversation?.lastInboundAt ?? null,
    last_outbound_at: conversation?.lastOutboundAt ?? null,
    last_message_at: conversationRow?.last_message_at ?? null,
    attendance_state_updated_at: conversationRow?.updated_at ?? null,
    last_result_at: derived.at,
    last_result_code: derived.result?.code ?? null,
    handoff_required: typeof operationalSignals?.lastResultEvent?.event_metadata?.handoff_required === 'boolean'
      ? operationalSignals?.lastResultEvent?.event_metadata?.handoff_required : null,
    last_no_new_fact_at: operationalSignals?.lastReviewedAt
      ?? (historyRows ?? []).find(row => row.event_code === 'crm_attendance_no_new_fact')?.interaction_date ?? null,
  }) : undefined;

  const context: CrmAiContext = {
    generatedAt: new Date().toISOString(),
    contact: {
      id: contact.id,
      name: contact.name ?? null,
      relationshipType: contact.type ?? null,
      contactType: contact.contact_type ?? null,
      stage: contact.funnel_status ?? null,
      origin: contact.origem_lead ?? null,
      optOut: Boolean(contact.commercial_opt_out),
      temperature: contact.temperatura_lead ?? null,
    },
    conversation,
    messages,
    continuity,
    continuityRead,
    history,
    lastResult: derived.result,
    lastResultAt: derived.at,
    linkedOrderReference: resolveCrmLinkedOrderReference(contactId,conversation?.id??null,operationalSignals?.lastResultEvent,orderRows??[])??undefined,
    nextAction,
    operational,
    tasks,
    purchases: {
      paidOrdersCount: Number(contact.paid_orders_count ?? 0),
      lifetimeValue: contact.lifetime_value ?? null,
      lastOrders: (orderRows ?? []).slice(0, limits.orders).map(row => ({
        id: row.id,
        orderNumber: row.order_number ?? null,
        status: row.status ?? null,
        paymentStatus: row.payment_status ?? null,
        totalValue: row.total_value ?? null,
        orderDate: row.order_date ?? null,
        operationalStatus: row.operational_status ?? null,
        deliveryDate: row.delivery_date ?? null,
        logisticsMode: row.logistics_mode ?? null,
      })),
    },
    tags,
    campaign: campaign ?? null,
    liveContext,
    catalogs: { results: CRM_AI_RESULT_CATALOG, nextActions: CRM_AI_NEXT_ACTION_CATALOG },
    limits,
  };
  traceAiContext(timings, context, startedAt);
  return context;
}
