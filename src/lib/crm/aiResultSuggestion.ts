/**
 * FRENTE 4.2 — Inteligência Assistida CRM: sugestão de Resultado.
 *
 * Camada de leitura: monta o contexto (F4.1), chama a Edge Function
 * `crm-ai-assistant` e valida a resposta também no cliente. Nenhum efeito
 * colateral: não grava Resultado, etapa, tarefa, retorno, prioridade,
 * opt-out ou campanha, e não envia mensagem.
 */
import { supabase } from '@/integrations/supabase/client';
import { buildCrmAiContext, buildCrmAiRequestContext, isCrmAiPerformanceLoggingEnabled, type CrmAiContext, type CrmAiContextSources } from './aiContext';
import { getCanonicalResult } from './canonical/results';
import { getCrmAiEscalationReasons } from './aiModelRouting';
import { isCrmPixKeyRequest } from './aiReplySuggestion';
import { deriveCrmCommercialDirection, canUseCrmSalesContext } from './commercialDirection';
import { currentCrmProposalDecision } from './recentCommercialReference';
import { recognizeLinkedPostSaleFeedback } from './postSaleApproach';

/**
 * Limiar operacional já usado pela decisão de comunicação para marcar
 * `low_result_confidence`. Abaixo dele, a classificação continua visível como
 * hipótese, mas não pode dirigir Próxima Ação nem ser aplicada diretamente.
 */
/** Keep provider status separate from commercial inference. Never display
 * raw gateway payloads or assume that arbitrary text indicates a billing error. */
export type CrmAnalysisFailure = 'credits_exhausted' | 'generic';
export function classifyCrmAnalysisFailure(error:unknown):CrmAnalysisFailure{
  if(!error||typeof error!=='object')return 'generic';
  const candidate=error as {name?:unknown;context?:{status?:unknown}};
  return candidate.name==='FunctionsHttpError'&&candidate.context?.status===402?'credits_exhausted':'generic';
}

export const CRM_RESULT_ACTIONABLE_CONFIDENCE = 0.55;
const CRM_OPERATION_TIME_ZONE = 'America/Sao_Paulo';

const STRONG_RESULTS_REQUIRING_EXPLICIT_FACT = new Set(['CRM-RES-020', 'CRM-RES-021']);
const SHORT_CONFIRMATION = /^(?:sim|ok|okay|otimo|ótimo|beleza|pode ser|fechado|certo|perfeito)[!. ]*$/i;

function normalizedMessageText(value: unknown) {
  return String(value ?? '').trim();
}

/**
 * F5 — uma confirmação curta só responde ao turno anterior; ela não prova
 * sozinha pagamento confirmado ou pedido confirmado. Resultados fortes precisam
 * de um fato explícito/estruturado ou de texto suficientemente específico.
 */
export function guardShortConfirmationStrongResult(
  suggestion: CrmResultSuggestion,
  context: Pick<CrmAiContext, 'messages'>,
): CrmResultSuggestion {
  if (!suggestion.code || !STRONG_RESULTS_REQUIRING_EXPLICIT_FACT.has(suggestion.code)) return suggestion;
  const lastInbound = [...(context.messages ?? [])].reverse().find(message => message.direction === 'inbound');
  if (!lastInbound || !SHORT_CONFIRMATION.test(normalizedMessageText(lastInbound.content))) return suggestion;

  return {
    ...suggestion,
    code: null,
    label: null,
    tentativeCode: suggestion.code,
    tentativeLabel: suggestion.label,
    confidence: Math.min(suggestion.confidence, 0.5),
    reason: 'Confirmação curta não sustenta sozinha pagamento ou pedido confirmado. Confira a pergunta anterior e o fato operacional antes de registrar um Resultado forte.',
  };
}

export interface CrmResultSuggestion {
  /** null = não há Resultado confiável o bastante para dirigir ação operacional. */
  code: string | null;
  label: string | null;
  /** Hipótese preservada apenas para leitura quando a confiança é baixa. */
  tentativeCode?: string | null;
  tentativeLabel?: string | null;
  /** Normalizada em 0–1. */
  confidence: number;
  reason: string;
  /**
   * D2 — trechos literais de mensagens do atendimento que sustentam a leitura.
   * A validação literal é feita no servidor; aqui só normalizamos a forma.
   */
  evidenceQuotes: string[];
}

/** Aceita apenas array de strings, com trim, deduplicação, 180 chars e máximo 3. */
function normalizeEvidenceQuotes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const quotes: string[] = [];
  for (const item of raw) {
    if (quotes.length >= 3) break;
    if (typeof item !== 'string') continue;
    const quote = item.trim().slice(0, 180);
    if (!quote || seen.has(quote)) continue;
    seen.add(quote);
    quotes.push(quote);
  }
  return quotes;
}

function operationalDateKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CRM_OPERATION_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find(part => part.type === 'year')?.value;
  const month = parts.find(part => part.type === 'month')?.value;
  const day = parts.find(part => part.type === 'day')?.value;
  return year && month && day ? `${year}-${month}-${day}` : null;
}


/**
 * C3 — A confiança do modelo nunca supera o fato observado.
 * Uma hipótese permanece visível para o operador, mas deixa de dirigir a
 * transição canônica. Este leitor não cria Resultado nem altera a Inbox.
 */
function toCrmResultHypothesis(suggestion: CrmResultSuggestion, reason: string): CrmResultSuggestion {
  if (!suggestion.code) return suggestion;
  return {
    ...suggestion,
    code: null,
    label: null,
    tentativeCode: suggestion.code,
    tentativeLabel: suggestion.label,
    confidence: Math.min(suggestion.confidence, 0.5),
    reason,
    evidenceQuotes: [],
  };
}

function latestUnansweredInboundBlock(messages: CrmAiContext['messages']): string[] {
  if (!messages?.length || messages[messages.length - 1]?.direction !== 'inbound') return [];
  const pending: string[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.direction === 'outbound') break;
    if (message.direction === 'inbound') {
      const content = normalizedMessageText(message.content);
      if (content) pending.unshift(content);
    }
  }
  return pending;
}

function plainCrmText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

const ONLY_GREETING = /^(?:oi+e?|ola+|opa|e ai|bom dia|boa tarde|boa noite|tudo bem|oi+e? tudo bem|ola+ tudo bem)[!?.,\s]*$/;
const PAYMENT_REPORTED = /\b(?:ja fiz (?:o )?pix|fiz (?:o )?pix|ja paguei|paguei|efetuei (?:o )?pagamento|transferi|enviei (?:o )?comprovante|pix (?:feito|enviado)|pagamento (?:feito|realizado))\b/;

/**
 * C3 — reforço determinístico sobre o Resultado sugerido.
 * Histórico/memória podem orientar uma investigação, mas não transformar
 * saudação ou pedido de chave em fato comercial novo/confirmado.
 */
export function guardCrmResultFactualCoherence(
  suggestion: CrmResultSuggestion,
  context: Pick<CrmAiContext, 'messages'>,
): CrmResultSuggestion {
  if (!suggestion.code || !context.messages?.length) return suggestion;
  const pending = latestUnansweredInboundBlock(context.messages);
  if (!pending.length) {
    // Último ato foi do operador; não há nova fala do cliente para atribuir.
    return toCrmResultHypothesis(suggestion,
      'Sem nova manifestação do cliente após a resposta do operador. O histórico não comprova novo Resultado.');
  }
  const current = plainCrmText(pending.join(' ')).replace(/\s+/g, ' ');
  if (ONLY_GREETING.test(current)) {
    return toCrmResultHypothesis(suggestion,
      'Saudação isolada não comprova interesse, proposta aceita ou outra decisão comercial. Qualifique o motivo do contato.');
  }

  const lastInbound = plainCrmText(pending[pending.length - 1] ?? '');
  const choosingPixMethod = /^(?:pagamento\s*(?:por|no)?\s*pix|pix)[!?.,\s]*$/.test(lastInbound);
  if ((isCrmPixKeyRequest(context.messages) || choosingPixMethod)
      && ['CRM-RES-018', 'CRM-RES-019', 'CRM-RES-020'].includes(suggestion.code)) {
    return toCrmResultHypothesis(suggestion,
      'Solicitar a chave Pix não comprova pagamento pendente já orientado, pagamento informado ou pagamento confirmado. Primeiro confira e encaminhe os dados oficiais.');
  }

  if (suggestion.code === 'CRM-RES-018' && PAYMENT_REPORTED.test(current)) {
    return toCrmResultHypothesis(suggestion,
      'O cliente declarou que pagou; Aguardando pagamento não representa essa informação. Confira o pagamento antes de classificar.');
  }

  if (suggestion.code === 'CRM-RES-020' && PAYMENT_REPORTED.test(current)) {
    return toCrmResultHypothesis(suggestion,
      'Cliente informou que pagou, mas uma declaração ou comprovante enviado não confirma compensação. Confira a fonte financeira antes de registrar Pagamento confirmado.');
  }

  return suggestion;
}

/**
 * Uso real 21/09/2026: a fila classificava corretamente `return_at` como
 * "Retorno hoje", enquanto a explicação livre da IA chamou o mesmo instante
 * de "data futura" por observar apenas o timestamp. A fila continua soberana;
 * esta guarda corrige somente a linguagem apresentada pelo Assistente.
 */
export function normalizeSuggestionTemporalReason(
  suggestion: CrmResultSuggestion,
  context: Pick<CrmAiContext, 'generatedAt' | 'conversation'>,
): CrmResultSuggestion {
  const returnDay = operationalDateKey(context.conversation?.returnAt);
  const generatedDay = operationalDateKey(context.generatedAt);
  if (!returnDay || !generatedDay || returnDay !== generatedDay) return suggestion;
  if (!/\bfutur[ao]\b/i.test(suggestion.reason)) return suggestion;
  return {
    ...suggestion,
    reason: 'Retorno programado para hoje; não deve ser tratado como data futura.',
  };
}

/** Valida a resposta da IA no cliente: código canônico e confiança normalizada. */
export function normalizeSuggestionResponse(raw: any): CrmResultSuggestion {
  const rawCode = typeof raw?.suggested_result_code === 'string' ? raw.suggested_result_code.trim() : '';
  const canonical = rawCode ? getCanonicalResult(rawCode) : null;
  let confidence = Number(raw?.confidence);
  if (!Number.isFinite(confidence)) confidence = 0;
  if (confidence > 1) confidence = confidence / 100;
  confidence = Math.min(1, Math.max(0, confidence));
  const reason = typeof raw?.reason === 'string' && raw.reason.trim()
    ? raw.reason.trim()
    : 'Ainda aguardando resposta do cliente.';
  const evidenceQuotes = normalizeEvidenceQuotes(raw?.evidence_quotes);

  if (rawCode && !canonical) {
    // Código fora do catálogo canônico: descartado, nunca propagado à Inbox.
    return { code: null, label: null, confidence: 0, reason: 'A IA retornou um resultado fora do catálogo canônico.', evidenceQuotes: [] };
  }

  if (canonical && confidence < CRM_RESULT_ACTIONABLE_CONFIDENCE) {
    // F2-F: preserva a leitura da IA para o operador, mas não propaga o código
    // como Resultado acionável. Assim nenhuma Próxima Ação é derivada dele e o
    // fluxo de registro não recebe uma classificação abaixo do limiar já usado
    // pela própria decisão operacional do Assistente.
    return {
      code: null,
      label: null,
      tentativeCode: canonical.code,
      tentativeLabel: canonical.label,
      confidence,
      reason,
      evidenceQuotes,
    };
  }

  return {
    code: canonical?.code ?? null,
    label: canonical?.label ?? null,
    tentativeCode: null,
    tentativeLabel: null,
    confidence: canonical ? confidence : 0,
    reason,
    evidenceQuotes,
  };
}

/** The existing Result catalog expresses a decision, not the execution of a sale. */
export function suggestExplicitCrmProposalResult(context:CrmAiContext):CrmResultSuggestion|null{
  if(!context.conversation?.id||!context.contact||context.contact.optOut||!canUseCrmSalesContext(context))return null;
  const decision=currentCrmProposalDecision(context.messages);
  if(!decision)return null;
  // Keep a current occurrence/payment verification on its existing path.
  if(['CRM-RES-019','CRM-RES-020','CRM-RES-021','CRM-RES-024','CRM-RES-028','CRM-RES-033'].includes(context.lastResult?.code??''))return null;
  const code=decision.kind==='accepted'?'CRM-RES-007':decision.kind==='reviewing'?'CRM-RES-008':decision.kind==='deferred'?'CRM-RES-013':'CRM-RES-009';
  const canonical=getCanonicalResult(code);
  if(!canonical)return null;
  const reason=decision.kind==='accepted'
    ? 'O cliente aceitou explicitamente a proposta imediatamente anterior. Isso não comprova pedido registrado nem pagamento. Confira a composição, disponibilidade, total e condições antes de usar Registrar venda.'
    : decision.kind==='counteroffer'
      ? 'O cliente apresentou uma condição alternativa para a proposta anterior. Preserve a proposta e confira a viabilidade da alteração; não conceder desconto automaticamente.'
      : decision.kind==='reviewing'
        ? 'O cliente informou que está analisando a proposta; não há aceite nem retorno combinado.'
        : 'O cliente adiou a decisão; não há novo aceite nem data de retorno combinada.';
  return {code:canonical.code,label:canonical.label,confidence:0.9,reason,evidenceQuotes:[decision.requested.slice(0,180),decision.previous.slice(0,180)]};
}

/** Sugere o Resultado a partir de um contexto já montado (reuso na F4.3). */
export async function suggestCrmResultFromContext(
  context: CrmAiContext,
  invokeFn?: (context: CrmAiContext) => Promise<any>,
): Promise<CrmResultSuggestion> {
  const feedback=recognizeLinkedPostSaleFeedback(context);
  if(feedback){
    const canonical=getCanonicalResult(feedback.code);
    if(canonical)return {code:canonical.code,label:canonical.label,confidence:0.9,reason:feedback.reason,evidenceQuotes:[feedback.evidence]};
  }
  const explicitProposal=suggestExplicitCrmProposalResult(context);
  if(explicitProposal)return explicitProposal;
  const invoke = invokeFn ?? (async (ctx: CrmAiContext) => {
    const startedAt = performance.now();
    const requestContext = buildCrmAiRequestContext(ctx, 'result');
    const { data, error } = await supabase.functions.invoke('crm-ai-assistant', {
      body: {
        context: requestContext,
        routing: { escalationReasons: getCrmAiEscalationReasons(ctx) },
      },
    });
    if (isCrmAiPerformanceLoggingEnabled()) {
      console.debug('[CRM IA] sugestão de resultado', {
        edgeAndModelMs: Math.round(performance.now() - startedAt),
        payloadBytes: JSON.stringify({ context: requestContext }).length,
      });
    }
    if (error) throw error;
    return data;
  });
  const raw = await invoke(context);
  if (raw?.error) throw new Error(String(raw.error));
  const normalized = normalizeSuggestionTemporalReason(normalizeSuggestionResponse(raw), context);
  const guarded = guardCrmResultFactualCoherence(guardShortConfirmationStrongResult(normalized, context), context);
  // Não transformar confirmação de aquisição em handoff de venda.
  if (guarded.code === 'CRM-RES-021' && !canUseCrmSalesContext(context)) {
    return toCrmResultHypothesis(guarded, deriveCrmCommercialDirection(context) === 'purchase'
      ? 'A confirmação se refere à aquisição junto ao fornecedor, não a um pedido de venda. Preserve a informação para continuidade de Compras.'
      : 'A direção comercial não sustenta confirmação de pedido de venda. Confira a finalidade antes de encaminhar.');
  }
  return guarded;
}

export async function suggestCrmResult(
  contactId: string,
  conversationId?: string | null,
  options?: { sources?: CrmAiContextSources; invoke?: (context: CrmAiContext) => Promise<any> },
): Promise<CrmResultSuggestion> {
  const context = await buildCrmAiContext(contactId, conversationId, options?.sources);
  return suggestCrmResultFromContext(context, options?.invoke);
}
