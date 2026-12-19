/**
 * FRENTE 4.4 — Inteligência Assistida CRM: resposta sugerida.
 *
 * Reutiliza o `CrmAiContext` (F4.1) — nenhum contexto paralelo é montado — e o
 * mesmo Edge Function `crm-ai-assistant` (modo `reply`).
 *
 * Camada de leitura pura: nunca envia mensagem (não chama `whatsapp-send`),
 * não grava Resultado/tarefa/return_at e não altera funil ou prioridade.
 * "Usar resposta" apenas preenche o composer no componente.
 */
import { supabase } from '@/integrations/supabase/client';
import { buildCrmAiRequestContext, isCrmAiPerformanceLoggingEnabled, type CrmAiContext } from './aiContext';
import type { CrmNextActionRecommendation } from './aiNextActionRecommendation';
import {
  DEFAULT_BUILDING_COMMUNICATION_PROFILE,
  type CommunicationProfile,
  type CrmCommunicationDecision,
  type CrmCommunicationDraft,
} from './communication';
import { getUnsupportedCrmLiveDataRequirement, isCrmCurrentPriceQuestion, type CrmUnsupportedLiveDataRequirement } from './dynamicLiveData';
import { describeCrmWaitingReferences } from './contextContinuity';
import { currentCrmProposalRevision, currentCrmProposalDecision, describeCurrentCrmConditionEvidence, describeCurrentCrmFreightInputs } from './recentCommercialReference';
import { recognizeLinkedPostSaleFeedback } from './postSaleApproach';
import { lookupOfficialWhatsappPriceQuote, requestedQuantity, parseCrmBudgetQuestion, parseCrmMixedBudgetQuestion, parseCrmResaleBudgetQuestion, buildCrmQualifiedBudgetReference, lookupOfficialWhatsappBudgetAlternatives } from './commercialPriceContext';
import { lookupRegisteredAvailability, lookupRegisteredCatalogOptions, lookupRegisteredBiscuitOptions, lookupRegisteredCommercialCatalog, parseCrmCatalogDiscovery, parseCrmCatalogPriceDiscovery, parseRegisteredPresentationPriceQuestion, parseRegisteredPresentationBudgetQuestion, parseRegisteredPresentationMixQuestion, parseRegisteredPresentationProposalQuestion, parseNaturalAlfajorPresentationQuestion } from './registeredAvailability';
import { lookupExistingOrderFacts, lookupCommercialInstructions, lookupStableCommercialPolicies, specialConditionGuidance } from './commercialFulfillmentContext';
import { isFreightPreparationQuestion,isPaymentMethodsQuestion,requestedOrderFacts,isCrmPaymentTermsQuestion,isQuotedValueInstallmentQuestion,explicitInternalOrderReferences } from './commercialFulfillmentIntent';
import { defaultCrmKnowledgeFetcher, resolveCrmKnowledgeContext, shouldQueryCrmKnowledge, type CrmKnowledgeContext } from './knowledgeContext';
import { getCrmAiEscalationReasons } from './aiModelRouting';
import { isWaitingCustomerState } from './priority';
import { canUseCrmSalesContext, deriveCrmCommercialDirection } from './commercialDirection';

export interface CrmReplySuggestion extends CrmCommunicationDraft {
  /** null = não há motivo real para responder agora. */
  reply: string | null;
  reason: string;
  tone: CrmCommunicationDraft['tone'];
}

export interface SuggestCrmReplyOptions {
  result?: { code: string; label: string | null } | null;
  nextAction?: Pick<CrmNextActionRecommendation, 'nextActionCode' | 'nextActionLabel'> | null;
  decision?: CrmCommunicationDecision;
  profile?: CommunicationProfile;
  knowledgeFetcher?: (platformId?: string | null) => Promise<CrmKnowledgeContext['items']>;
  invoke?: (payload: unknown) => Promise<any>;
  /** Explicit operator consultation: never reach the generative gateway. */
  localOnly?: boolean;
  priceLookup?: typeof lookupOfficialWhatsappPriceQuote;
  budgetLookup?: typeof lookupOfficialWhatsappBudgetAlternatives;
  availabilityLookup?: typeof lookupRegisteredAvailability;
  catalogLookup?: typeof lookupRegisteredCatalogOptions;
  biscuitLookup?: typeof lookupRegisteredBiscuitOptions;
  commercialCatalogLookup?: typeof lookupRegisteredCommercialCatalog;
  orderFactsLookup?: typeof lookupExistingOrderFacts;
}

const PASSIVE_OBJECTION_CLOSE = /\b(?:aguard(?:amos|o) (?:o )?seu retorno|fic(?:o|amos) no aguardo(?: do seu retorno)?|quando tiver novidades|quando puder(?:,)? (?:me )?cham[ae]|quando conseguir(?:,)? (?:me )?avis[ae])\b/i;

export function guardTreatableObjectionReply(
  suggestion: CrmReplySuggestion,
  decision?: CrmCommunicationDecision | null,
): CrmReplySuggestion {
  if (
    !suggestion.reply
    || decision?.commercialIntent !== 'objection'
    || decision.decisionState !== 'action_required'
    || decision.responsibility !== 'operator'
  ) return suggestion;

  // Pergunta ativa ou proposta de próximo movimento mantém a negociação viva.
  if (suggestion.reply.includes('?')) return suggestion;
  if (!PASSIVE_OBJECTION_CLOSE.test(suggestion.reply)) return suggestion;

  const reason = 'A objeção continua tratável e sob responsabilidade do operador; uma resposta de espera passiva encerraria a negociação cedo demais.';
  return {
    reply: null,
    message: null,
    reason,
    rationale: reason,
    tone: null,
    intent: 'none',
    length: 'short',
  };
}

export function normalizeReplyResponse(raw: any): CrmReplySuggestion {
  const text = typeof raw?.suggested_reply === 'string' ? raw.suggested_reply.trim() : '';
  const reply = text ? text : null;
  const reason = typeof raw?.reason === 'string' && raw.reason.trim()
    ? raw.reason.trim()
    : (reply ? 'Resposta alinhada ao contexto do atendimento.' : 'Nenhuma resposta necessária no momento.');
  const rawTone = typeof raw?.tone === 'string' ? raw.tone.trim() : '';
  const tone: CrmCommunicationDraft['tone'] = (['cordial', 'consultivo', 'objetivo', 'acolhedor'] as const).includes(rawTone as any)
    ? (rawTone as CrmCommunicationDraft['tone'])
    : null;
  const intent = ['answer', 'follow_up', 'clarify', 'acknowledge'].includes(raw?.intent) ? raw.intent : (reply ? 'answer' : 'none');
  const length = raw?.length === 'medium' ? 'medium' : 'short';
  return { reply, message: reply, reason, rationale: reason, tone, intent, length };
}

/**
 * Perguntas inbound consecutivas ainda aguardam resposta enquanto não houver
 * uma mensagem outbound posterior. Reunimos no máximo três consultas factuais
 * para responder o bloco pendente sem misturar assuntos mais antigos.
 */
function pendingFactualQuestions(messages: CrmAiContext['messages']): string | null {
  const pending: string[] = [];
  for (let index = (messages?.length ?? 0) - 1; index >= 0 && pending.length < 3; index -= 1) {
    const message = messages[index];
    if (message?.direction === 'outbound') break;
    if (message?.direction !== 'inbound') continue;
    const content = String(message.content ?? '').trim();
    // Encerramento explícito supera uma pergunta temática anterior que ainda
    // esteja no histórico da janela recente.
    if (/\b(resolvid[oa]?|resolvi|deu certo|ja resolvi|já resolvi|nao precisa|não precisa)\b/i.test(content)) break;
    if (content && shouldQueryCrmKnowledge(content)) pending.unshift(content);
  }
  return pending.length > 0 ? pending.join('\n') : null;
}

/**
 * F2-H: a proteção de fonte viva precisa observar o bloco inbound ainda
 * pendente, e não apenas a última mensagem. Uma pergunta dinâmica anterior
 * continua sem resposta até existir um outbound posterior que encerre o bloco.
 */
function pendingUnsupportedLiveData(
  messages: CrmAiContext['messages'],
): CrmUnsupportedLiveDataRequirement | null {
  const pending: string[] = [];
  for (let index = (messages?.length ?? 0) - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.direction === 'outbound') break;
    if (message?.direction === 'inbound') pending.unshift(String(message.content ?? ''));
  }
  // Classify the whole unanswered block so a newer price question cannot
  // override an earlier freight, ETA, stock or discount requirement.
  return getUnsupportedCrmLiveDataRequirement(pending.join('\n'));
}

/** F5: não solicitar novamente um formulário de envio já preenchido. */
export function hasCustomerSuppliedShippingData(messages: CrmAiContext['messages']): boolean {
  const inbound = (messages ?? []).filter(message => message?.direction === 'inbound')
    .slice(-8).map(message => String(message.content ?? '')).join('\n')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const indicators = [
    /\bcpf\s*[:\-]/, /\bcep\s*[:\-]/,
    /\bendereco(?: completo)?\s*[:\-]/, /\btelefone\s*[:\-]/,
    /\be-?mail\s*[:\-]/, /\bnome completo\s*[:\-]/,
  ];
  return indicators.filter(regex => regex.test(inbound)).length >= 3;
}

export function guardShippingDataRepeat(
  suggestion: CrmReplySuggestion,
  messages: CrmAiContext['messages'],
): CrmReplySuggestion {
  if (!suggestion.reply) return suggestion;
  // Only reduce an existing blank shipping form, using explicit labeled values
  // in the current unanswered block. Do not copy personal data into a reply.
  const pending: string[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].direction === 'outbound') break;
    if (messages[i].direction === 'inbound') pending.unshift(messages[i].content);
  }
  const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const field = /^(nome completo|telefone|e-?mail|cpf|endereco completo|cep)\s*:\s*(.*)$/;
  const supplied = new Set<string>();
  for (const line of pending.join('\n').split(/\r?\n|(?<=[.!?])\s+(?=nome completo\s*:)/i)) {
    const m = plain(line.trim()).match(field);
    if (!m) continue;
    const key = m[1].replace(/^email$/, 'e-mail');
    const value = m[2].trim();
    const digits = value.replace(/\D/g, '');
    const filled = key === 'cpf' ? digits.length === 11 && /^[\d.\-]+$/.test(value)
      : key === 'cep' ? digits.length === 8 && /^[\d\-]+$/.test(value)
      : key === 'telefone' ? digits.length >= 10 && digits.length <= 15 && /^[\d()+\s-]+$/.test(value)
      : key === 'e-mail' ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
      : /[a-z]{2}/.test(value) && !/^(?:nao sei|nao informado|a definir|pendente|falta|xxxx+|nome completo|endereco completo)$/.test(value);
    if (filled) supplied.add(key);
  }
  const lines = suggestion.reply.split(/\r?\n/);
  const blankField = (line: string) => {
    const m = plain(line.trim()).match(field);
    return m && !m[2].trim() ? m[1].replace(/^email$/, 'e-mail') : null;
  };
  const formHeader = lines.findIndex(line => /^precisamos dos dados para envio:\s*$/.test(plain(line.trim())));
  const blankKeys = lines.map(blankField).filter(Boolean);
  // Preserve free-form or mixed replies; only edit the recognized form lines.
  const standaloneForm = formHeader >= 0 && lines.every((line,index) => !line.trim() || index === formHeader
    || blankField(line) !== null || /^(?:complemento \(se houver\):|alguma observacao na sua entrega\?)$/.test(plain(line.trim())));
  if (standaloneForm && blankKeys.length >= 3 && blankKeys.some(key => supplied.has(key!))) {
    const remaining = lines.map((line,index) => index === formHeader ? 'Para completar os dados de envio, faltam:' : line).filter(line => !supplied.has(blankField(line) ?? ''));
    const missing = remaining.map(blankField).filter(Boolean);
    if (!missing.length) {
      const reason = 'O cliente já forneceu os campos principais solicitados no atendimento. Confira os dados recebidos antes de prosseguir.';
      return { ...suggestion, reply: null, message: null, reason, rationale: reason, intent: 'none' };
    }
    const reply = remaining.join('\n').trim();
    const note = 'Campos explicitamente preenchidos nesta solicitação foram omitidos do formulário; confira os dados recebidos.';
    return { ...suggestion, reply, message: reply, reason: [suggestion.reason,note].filter(Boolean).join(' '), rationale: [suggestion.rationale,note].filter(Boolean).join(' ') };
  }
  if (standaloneForm || !hasCustomerSuppliedShippingData(messages)) return suggestion;
  const reply = suggestion.reply.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const fields = [/\bnome completo\b/, /\bcpf\b/, /\bcep\b/, /\bendereco completo\b/, /\btelefone\b/, /\be-?mail\b/];
  if (fields.filter(regex => regex.test(reply)).length < 3) return suggestion;
  const reason = 'O cliente já forneceu dados de envio no atendimento. O formulário repetido foi descartado para revisão humana.';
  return { ...suggestion, reply: null, message: null, reason, rationale: reason, intent: 'none' };
}

/** Resposta curta "Pix" só autoriza recuperar uma chave oficial existente. */
export function isPixPaymentMethodChoice(messages: CrmAiContext['messages']): boolean {
  const last = messages?.[messages.length - 1];
  if (last?.direction !== 'inbound' || !/^\s*pix[.!]?\s*$/i.test(String(last.content ?? ''))) return false;
  const previous = [...messages.slice(0, -1)].reverse().find(message => message?.direction === 'outbound');
  return Boolean(previous && /\b(forma|meio|modo|opcao|opção).{0,35}pagamento\b|\bpagamento.{0,35}(forma|meio|modo|opcao|opção)\b|\b(pix|cartao|cartão)\b/i.test(String(previous.content ?? '')));
}

export function isUnsafePixReply(reply: string): boolean {
  const normalized = reply.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /\b(?:pix|chave|cnpj)\b/.test(normalized)
    && (/\b0{2}\.0{3}\.0{3}\/0{4}-0{2}\b/.test(normalized)
      || /\b0{11,14}\b/.test(normalized)
      || /\b(?:chave|cnpj)\s*(?:pix)?\s*[:=-]?\s*(?:xxxx+|000[.\d\/-]*)\b/.test(normalized));
}


/**
 * C2: uma solicitação de DADOS Pix (diferente de informar que pagou)
 * jamais deve acionar geração livre de identificadores financeiros.
 * Ex.: "Me manda a chave Pix pfv", "Qual é o Pix?", "Dados do Pix".
 */
export function isCrmPixKeyRequest(messages: CrmAiContext['messages']): boolean {
  const pending: string[] = [];
  for (let i = (messages?.length ?? 0) - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg?.direction === 'outbound') break;
    if (msg?.direction === 'inbound') pending.push(String(msg.content ?? ''));
  }
  if (pending.length === 0) return false;
  const joined = pending.join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // "Fiz o Pix"/"enviei comprovante" não solicita dados bancários.
  return /\bpix\b/.test(joined) && (
    /\b(chave|dados|qual|qual e|qual o|numero|telefone|cnpj|cpf|envia|enviar|mande|manda|passa|passar|informa|informar|me diz|pode mandar|pra pagar|para pagar)\b/.test(joined)
    || isPixPaymentMethodChoice(messages)
  ) && !/\b(j[aá] (?:fiz|paguei|enviei)|pagamento (?:feito|confirmado)|comprovante)\b/.test(joined);
}

/** Não devolver ao operador nenhum número financeiro inventado pela IA. */
export function hasUnverifiedPaymentCredentials(reply: string): boolean {
  const value = reply.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const paymentContext = /\b(pix|chave|banco|agencia|conta bancari|dados bancari|cnpj|cpf)\b/.test(value);
  if (!paymentContext) return false;
  return /\b(chave|pix|cnpj|cpf|agencia|conta)\b.{0,35}(?:\+?\d[\d\s.()\-/@]{5,}|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i.test(value)
    || /(?:\+?\d[\d\s.()\-/]{7,})/.test(value);
}

function selectOfficialPixAnswer(items: CrmKnowledgeContext['items']): string | null {
  const exact = items.filter(item => /^\s*qual (?:e|é) o pix\??\s*$/i.test(item.question));
  if (exact.length !== 1) return null;
  const answer = exact[0].answer?.trim();
  // Conta apenas uma fonte explícita, ativa e já filtrada pelo canal no fetcher.
  if (!answer || !/\bpix\b/i.test(answer) || isUnsafePixReply(answer)) return null;
  return answer;
}

function blockedPixReply(reason: string): CrmReplySuggestion {
  return { reply: null, message: null, reason, rationale: reason, tone: null, intent: 'none', length: 'short' };
}

function canUsePendingFactualKnowledge(options: SuggestCrmReplyOptions | undefined, lastIsInbound: boolean): boolean {
  if (!lastIsInbound) return false;
  const decision = options?.decision;
  // A decisão operacional é soberana: não ressuscitamos uma FAQ histórica em
  // atendimentos encerrados ou que estão aguardando o outro lado.
  return !decision || (decision.shouldReply && !['closed', 'awaiting_counterparty'].includes(decision.decisionState));
}

/**
 * CRM11 R01 — ocorrência vigente não se encerra por silêncio ou resposta.
 * Reutiliza somente o Resultado registrado e a projeção já lida da obrigação.
 * Acrescenta orientação local ao card existente; não altera texto a enviar,
 * prioridade, recomendação canônica, tarefa, data nem qualquer escritor.
 * Último Resultado diferente de 024 não prova que ocorrências antigas fecharam.
 */
export function withOpenOccurrenceGuidance(
  context: CrmAiContext,
  suggestion: CrmReplySuggestion,
): CrmReplySuggestion {
  if (context.lastResult?.code !== 'CRM-RES-024') return suggestion;
  const projection = context.operational;
  const sameContext = Boolean(projection && context.contact
    && projection.contactId === context.contact.id
    && projection.conversationId === (context.conversation?.id ?? null)
    && projection.lastResultCode === 'CRM-RES-024');
  const obligation = sameContext ? projection?.obligation : null;
  let detail = 'Obrigação atual não confirmada neste contexto. Confira a ficha antes de criar ou alterar acompanhamento.';
  if (sameContext && obligation) {
    const source = obligation.source === 'official_task'
      ? 'Obrigação oficial ativa'
      : 'Referência na ficha (não comprova tarefa oficial ativa)';
    const title = obligation.title?.trim();
    const date = obligation.dueAt ? new Date(obligation.dueAt) : null;
    const due = date && Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(date)
      : obligation.dueAt ? 'prazo não verificável' : 'sem data registrada';
    detail = source + (title ? ': ' + title : '') + ' · ' + due + '. Confira o acompanhamento existente antes de modificar.';
  } else if (sameContext) {
    detail = 'Nenhuma obrigação retornada na projeção atual. Confira a ficha; ausência de dado não comprova tratamento concluído.';
  }
  const note = 'Ocorrência em acompanhamento — último Resultado registrado: Problema identificado. '
    + 'Resposta enviada ou ausência de nova mensagem não comprova resolução. '
    + 'Se houver nova informação sobre quantidade, lote ou comprovante, revise o tratamento interno sem presumir novo Resultado. '
    + detail;
  return { ...suggestion, reason: [suggestion.reason, note].filter(Boolean).join(' '), rationale: [suggestion.rationale, note].filter(Boolean).join(' ') };
}


/**
 * CRM11 RR02: a intenção de compra não autoriza afirmar a disponibilidade,
 * preparar pedido ou prometer cobrança. O contexto atual não contém vínculo
 * verificável entre a reposição corrente e uma reserva/pedido/cobrança.
 * Pedidos históricos, Resultado sugerido e meio de pagamento escolhido não
 * são essa prova. A guarda atua apenas na redação gerada, não no envio manual,
 * FAQ oficial, cotação verificada ou no catálogo canônico.
 */
export function guardPrematurePurchaseCommitment(
  suggestion: CrmReplySuggestion,
  options?: Pick<SuggestCrmReplyOptions, 'result' | 'decision'>,
): CrmReplySuggestion {
  if (!suggestion.reply) return suggestion;
  const code = options?.result?.code ?? options?.decision?.suggestedResult?.code ?? null;
  const purchaseUnderReview = options?.decision?.commercialIntent === 'repurchase'
    || ['CRM-RES-001', 'CRM-RES-004', 'CRM-RES-005', 'CRM-RES-007', 'CRM-RES-009', 'CRM-RES-031', 'CRM-RES-032'].includes(code ?? '');
  if (!purchaseUnderReview) return suggestion;
  const text = suggestion.reply.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const clauses = text.split(/(?<=[.!?;\n])\s*|\n+/u).filter(Boolean);
  // Só reconhece dependência explícita ANTES do compromisso na mesma frase.
  // "Vou preparar e depois conferir" não é uma condição de preparação.
  const checkedBefore = /(?:^|,\s*)(?:apos|depois de|assim que|quando|se)\s+(?:(?:a|uma)\s+)?(?:confirm\w*|confer\w*|valid\w*|verific\w*)[^.!?;]{0,150}?(?:disponibilidade|estoque)[^.!?;]{0,100}?\b(?:total|valor|condic(?:ao|oes))\b[^.!?;]{0,70}?,\s*/u;
  const checkedBeforeReverse = /(?:^|,\s*)(?:apos|depois de|assim que|quando|se)\s+(?:(?:a|uma)\s+)?(?:confirm\w*|confer\w*|valid\w*|verific\w*)[^.!?;]{0,150}?\b(?:total|valor|condic(?:ao|oes))\b[^.!?;]{0,100}?\b(?:disponibilidade|estoque)\b[^.!?;]{0,70}?,\s*/u;
  const risky = [
    /\b(?:vou|vamos|irei|iremos|ja vou|ja vamos|posso ja)\s+(?:ja\s+)?(?:preparar|montar|separar|reservar|fechar|confirmar|gerar|emitir|finalizar)\b[^.!?;]{0,50}\b(?:pedido|encomenda|cobranca|link|boleto)\b/u,
    /\b(?:prepararei|montarei|separarei|reservarei|confirmarei|gerarei|emitirei|finalizarei)\b[^.!?;]{0,50}\b(?:pedido|encomenda|cobranca|link|boleto)\b/u,
    /\b(?:vou|vamos|irei|iremos|ja vou|ja vamos)\s+(?:(?:te|lhe)\s+)?(?:enviar|mandar|passar|encaminhar)\b[^.!?;]{0,45}\b(?:link(?: de pagamento)?|boleto|cobranca)\b/u,
    /\b(?:te\s+|lhe\s+)?(?:envio|enviamos|enviarei|mando|mandarei|encaminho|encaminharei|passo|passarei|enviar|mandar)\b[^.!?;]{0,45}\b(?:link(?: de pagamento)?|boleto|cobranca)\b/u,
    /\b(?:pedido|encomenda|cobranca|link|boleto)\b[^.!?;]{0,35}\b(?:ja\s+(?:esta|foi|ficou)|esta|foi|ficou)\s+(?:confirmad[oa]|reservad[oa]|preparad[oa]|separad[oa]|pront[oa]|gerad[oa]|emitid[oa]|finalizad[oa])\b/u,
    /\b(?:pagamento\s+(?:ja\s+)?confirmado|ja\s+(?:confirmamos|recebemos)\s+(?:o\s+)?pagamento)\b/u,
    /\b(?:temos|ha|esta|estao)\s+(?:tudo\s+)?(?:disponivel|disponiveis|em estoque|pronta entrega)\b/u,
    /\b(?:https?:\/\/|www\.)\S+/u,
  ];
  // Uma URL gerada não se torna oficial mesmo depois de uma condição.
  const unverifiedLink = /\b(?:https?:\/\/|www\.)\S+/u.test(text);
  const premature = unverifiedLink || clauses.some(clause => {
    const match = risky.slice(0,-1).map(pattern => pattern.exec(clause)).filter(Boolean)
      .sort((a,b) => a!.index - b!.index)[0];
    if (!match) return false;
    const condition = checkedBefore.exec(clause) ?? checkedBeforeReverse.exec(clause);
    // Não dispensar revisão de afirmações de fato passado/presente ou pagamento
    // mesmo que outra condição apareça na mesma frase.
    const assertsFact = risky.slice(4,7).some(pattern => pattern.test(clause));
    return assertsFact || !condition || condition.index + condition[0].length > match.index;
  });
  if (!premature) return suggestion;
  const reason = 'A sugestão antecipava preparação do pedido, disponibilidade, cobrança ou pagamento sem comprovação para a compra atual. Confira quantidade, composição, disponibilidade, valor total e condição de pagamento; preserve o que o cliente já informou. Só depois confirme o pedido ou prepare a cobrança pelo recurso oficial. Nenhum pedido ou cobrança foi criado pelo Assistente.';
  return { ...suggestion, reply: null, message: null, reason, rationale: reason, tone: null, intent: 'none', length: 'short' };
}

export async function suggestCrmReplyFromContext(
  context: CrmAiContext,
  options?: SuggestCrmReplyOptions,
): Promise<CrmReplySuggestion> {
  if (options?.localOnly) {
    const conversation = context.conversation;
    const last = context.messages.at(-1);
    const pending = context.messages.slice(context.messages.map(m => m.direction).lastIndexOf('outbound') + 1);
    if (!conversation?.id || conversation.status !== 'open' || !conversation.needsReply
      || context.contact?.optOut !== false || context.contact.relationshipType === 'fornecedor'
      || !canUseCrmSalesContext(context) || !last || last.direction !== 'inbound'
      || !pending.length || pending.some(m => m.direction !== 'inbound' || m.contentAvailability === 'audio_untranscribed' || !m.content?.trim() || /^\s*\[/.test(m.content))) {
      const reason = 'Consulta comercial sem IA indisponível neste contexto. Confira o atendimento, a mensagem atual e as restrições comerciais; nenhuma classificação ou resposta foi inferida.';
      return { reply: null, message: null, reason, rationale: reason, tone: null, intent: 'none', length: 'short' };
    }
  }
  const suggestion = await suggestCrmReplyCore(context, options);
  const reviewed = withOpenOccurrenceGuidance(context, suggestion);
  return options?.decision?.shouldReply === false ? reviewed : withCommercialContinuationGuidance(context, reviewed);
}

/**
 * References to a previous purchase or resend need the old context, but do not
 * determine whether this is a new sale, replacement or correction. Reuse the
 * verified continuity window and recent official orders for operator review.
 * No new read, writer, result, outbound text or automatic order selection.
 */
export function withCommercialContinuationGuidance(
  context: CrmAiContext,
  suggestion: CrmReplySuggestion,
): CrmReplySuggestion {
  const last = context.messages.at(-1);
  if (!last || last.direction !== 'inbound' || last.contentAvailability === 'audio_untranscribed'
    || !context.conversation?.id || !canUseCrmSalesContext(context)) return suggestion;
  const pending: string[] = [];
  for (let i = context.messages.length - 1; i >= 0; i--) {
    const message = context.messages[i];
    if (message.direction === 'outbound') break;
    if (message.direction === 'inbound' && message.contentAvailability !== 'audio_untranscribed') pending.unshift(message.content);
  }
  const question = pending.join(' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const priorOrder = /\b(?:mesm[oa]|anterior|ultim[oa])\s+(?:pedido|encomenda|quantidade)\b|\b(?:pedido|encomenda|quantidade)\s+(?:mesm[oa]|anterior|ultim[oa])\b|\brepetir\s+(?:(?:o|a)\s+)?(?:pedido|encomenda)\b/.test(question);
  const resend = /\b(?:mandar|enviar|manda|envia)\s+(?:de novo|novamente)\b|\breenviar\b/.test(question)
    && /\b(?:pedido|encomenda|trufas?|alfajor(?:es)?|chocoim|caseirinho|torrao|pe de moca|quantidade|unidades?|bandejas?|caixas?)\b/.test(question);
  if (!priorOrder && !resend) return suggestion;
  const references = describeCrmWaitingReferences(context.conversation.id, context.messages, context.continuity ?? []);
  const orders = (context.purchases?.lastOrders ?? []).filter(order => Boolean(order.orderNumber?.trim())).slice(0, 2)
    .map(order => order.orderNumber + (order.orderDate ? ' (' + order.orderDate.slice(0,10) + ')' : ''));
  const note = 'Continuidade comercial: o cliente faz referência a um pedido ou envio anterior. Confira se é consulta de pedido existente, nova compra, repetição, reposição ou correção do atendimento anterior antes de definir a Próxima Ação. '
    + (orders.length ? 'Pedidos recentes do contato para conferência, sem vínculo presumido: ' + orders.join('; ') + '. ' : 'Nenhum número de pedido recente está disponível neste contexto. ')
    + (references || 'Nenhuma referência comercial relevante retornada na janela de continuidade; confira a conversa original.')
    + ' Preserve as informações já fornecidas; não confirme condição, quantidade, entrega ou cobrança por inferência.';
  return { ...suggestion, reason: [suggestion.reason, note].filter(Boolean).join(' '), rationale: [suggestion.rationale, note].filter(Boolean).join(' ') };
}

/** Read-only qualification for explicit resale statements. The active conversation
 * supplies facts; verified older conversations are references, not a current budget.
 */
export function qualifyCrmResaleConversation(context:CrmAiContext):(CrmReplySuggestion & {budgetReference?:string})|null{
  const last=context.messages.at(-1);
  if(!last||last.direction!=='inbound'||last.contentAvailability==='audio_untranscribed'
      ||!context.conversation?.id||context.contact?.optOut||!canUseCrmSalesContext(context)
      ||context.contact?.relationshipType==='fornecedor')return null;
  const normalize=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/[.!]+$/,'').trim();
  const purpose=(t:string)=>{
    if(/^(?:(?:e|seria|vai ser) para )?(?:consumo (?:final|proprio)|consumo pessoal)$|^(?:nao e para revenda|nao quero revender)$/.test(t))return 'consumption';
    if(/^(?:revenda|para revenda|e para revenda|seria para revenda|quero revender)$/.test(t))return 'resale';
    if(/^(?:quero |vou |estou )?(?:comecar|iniciar|comecando|iniciando) (?:a )?(?:vender|revender)(?: agora| aos poucos)?$/.test(t))return 'start';
    if(/^(?:quero |vou |estou )?(?:recomecar|voltar|retomar|recomecando|voltando) (?:a )?(?:vender|revender)(?: agora| aos poucos)?$/.test(t))return 'restart';
    if(/^(?:ja (?:vendo|revendo|trabalho com revenda)|quero ampliar (?:minha|a) revenda)$/.test(t))return 'existing';
    return null;
  };
  const budget=(t:string)=>{
    const m=/^(?:so posso investir|posso investir|consigo investir|tenho ate|meu orcamento e de)\s+r\$\s*(\d{1,7})(?:,(\d{1,2}))?(?: agora)?$/.exec(t);
    const cents=m?Number(m[1])*100+Number((m[2]??'').padEnd(2,'0')):0;
    return cents>0?cents:null;
  };
  const preference=(t:string)=>/^(?:prefiro|tenho interesse em|quero trabalhar com|ja vendo|ja revendo)\s+(?:(?:trufas?|alfajor(?:es)?|chocoim|caseirinho|torrao|pe de moca)(?:\s+\d+\s*g)?)(?:\s*(?:,| e )\s*(?:trufas?|alfajor(?:es)?|chocoim|caseirinho|torrao|pe de moca)(?:\s+\d+\s*g)?)*$/.test(t);
  const audience=(t:string)=>/^(?:vendo|revendo|pretendo vender|vou vender)\s+(?:em|no|na|para)\s+(?:uma? )?(?:escola|empresa|trabalho|loja|mercado|comercio|faculdade|amigos|colegas|clientes)(?:\s+[\p{L} ]{1,40})?$/u.test(t);
  const current=normalize(last.content);
  if(!purpose(current)&&!budget(current)&&!preference(current)&&!audience(current))return null;
  const anchor=Date.parse(last.createdAt);
  if(!Number.isFinite(anchor))return null;
  const inbound=context.messages.filter(m=>m.direction==='inbound'&&m.contentAvailability!=='audio_untranscribed'
    &&Number.isFinite(Date.parse(m.createdAt))&&Date.parse(m.createdAt)>=anchor-30*86400000&&Date.parse(m.createdAt)<=anchor)
    .map(m=>normalize(m.content));
  // A correction ends the earlier qualification; never carry its budget or
  // preferences into a newly stated purpose after that boundary.
  const boundary=inbound.reduce((index,t,i)=>purpose(t)==='consumption'||/\b(?:nao quero revender|nao e para revenda|mudei de ideia|nao quero mais|outro pedido|novo pedido)\b/.test(t)?i:index,-1);
  const active=inbound.slice(boundary+1);
  const latestPurpose=[...active].reverse().map(purpose).find(Boolean);
  if(!latestPurpose||latestPurpose==='consumption')return null;
  const knownStage=[...active].reverse().map(t=>purpose(t)??(preference(t)&&/^ja (?:vendo|revendo)\b/.test(t)?'existing':null)).find(p=>p==='start'||p==='restart'||p==='existing');
  const knownBudget=active.some(budget),knownPreference=active.some(preference),knownAudience=active.some(audience);
  const history=(context.continuity??[]).filter(m=>m.direction==='inbound'&&Number.isFinite(Date.parse(m.createdAt))
    &&Date.parse(m.createdAt)<anchor&&Date.parse(m.createdAt)>=anchor-30*86400000).map(m=>normalize(m.content));
  const historic=history.some(t=>Boolean(purpose(t))||budget(t)||preference(t)||audience(t));
  let reply:string;
  let missing:string;
  if(!knownBudget){
    reply=historic&&history.some(budget)?'Qual é o orçamento que você tem disponível para este pedido?':'Qual seria o valor que você pretende investir nesse pedido?';
    missing='orçamento atual';
  }else if(!knownPreference){
    reply='Quais produtos você tem interesse em revender?';
    missing='preferências de produtos';
  }else if(!knownStage){
    reply='Você está começando a revender ou já trabalha com esses produtos?';
    missing='momento da atividade';
  }else if(!knownAudience){
    reply='Onde você pretende revender esses produtos?';
    missing='público ou local de revenda';
  }else{
    reply='Com essas informações, vou conferir as apresentações e os valores vigentes para preparar uma proposta adequada.';
    missing='conferência da composição e fontes oficiais';
  }
  const reason='Qualificação consultiva de revenda: finalidade explícita na conversa atual. '
    +(knownStage?'Momento da atividade informado; não repetir. ':'')
    +(knownBudget?'Orçamento informado; não perguntar novamente. ':'')
    +(knownPreference?'Preferências informadas; preservar. ':'')
    +(knownAudience?'Público/local informado; preservar. ':'')
    +(historic?'Há referências de qualificação no histórico verificado; conferir se continuam aplicáveis, sem assumir orçamento ou preferência atuais. ':'')
    +'Próximo ponto: '+missing+'. Não presumir preço, margem, disponibilidade ou fechamento.';
  // Build a reference only from explicit current purchase preferences, never
  // from products the customer merely says they already sell. No assumed fixed
  // quantities or overwritten negotiated facts from an unrecognized statement.
  const explicitPreference=[...active].reverse().find(t=>preference(t)&&/^(?:prefiro|tenho interesse em|quero trabalhar com)\s+/.test(t));
  const latestBudget=[...active].reverse().map(budget).find(v=>v!==null);
  const reference=latestBudget&&explicitPreference&&active.every(t=>purpose(t)||budget(t)||preference(t)||audience(t)||/^(?:oi|ola|bom dia|boa tarde|boa noite|ok|sim|obrigad[oa])$/.test(t))
    ? buildCrmQualifiedBudgetReference(latestBudget,explicitPreference.replace(/^(?:prefiro|tenho interesse em|quero trabalhar com)\s+/,'').split(/\s*,\s*(?:e\s+)?|\s+e\s+/))
    :null;
  return {reply,message:reply,reason,rationale:reason,tone:'consultivo',intent:'clarify',length:'short',...(reference?{budgetReference:reference}:{})};
}

async function suggestCrmReplyCore(
  context: CrmAiContext,
  options?: SuggestCrmReplyOptions,
): Promise<CrmReplySuggestion> {
  // Guarda local: opt-out sem inbound recente jamais produz abordagem outbound.
  const lastMessage = context.messages?.[context.messages.length - 1] ?? null;
  const lastIsInbound = lastMessage?.direction === 'inbound';
  // A decisão operacional é soberana. Esta guarda vem antes de KB, gateway e
  // geração livre para que uma fala nunca contradiga a ausência de ação.
  if (options?.decision && !options.decision.shouldReply) {
    const reason = (options.decision.reason || 'A decisão operacional indica que não há resposta necessária no momento.')
      + describeCrmWaitingReferences(context.conversation?.id, context.messages ?? [], context.continuity ?? []);
    return {
      reply: null,
      message: null,
      reason,
      rationale: reason,
      tone: null,
      intent: 'none',
      length: 'short',
    };
  }
  if (context.contact?.optOut && !lastIsInbound) {
    return {
      reply: null,
      message: null,
      reason: 'Contato em opt-out comercial e sem mensagem recente do cliente: nova abordagem não é permitida.',
      rationale: 'Contato em opt-out comercial e sem mensagem recente do cliente: nova abordagem não é permitida.',
      tone: null,
      intent: 'none',
      length: 'short',
    };
  }

  // F2-D/F2-E: uma intenção de recompra não pode transformar automaticamente
  // um atendimento em estado equivalente a "aguardando cliente" em nova
  // abordagem outbound. Reutilizamos a mesma normalização da fila/prioridade.
  if (
    options?.decision?.commercialIntent === 'repurchase'
    && isWaitingCustomerState(context.conversation?.state)
    && !lastIsInbound
  ) {
    const reason = 'O atendimento está aguardando o cliente. A oportunidade de recompra pode permanecer visível, mas não deve gerar nova abordagem enquanto esse estado estiver ativo.';
    return {
      reply: null,
      message: null,
      reason,
      rationale: reason,
      tone: null,
      intent: 'none',
      length: 'short',
    };
  }

  // F2-B/F2-H: se qualquer pergunta ainda pendente no bloco inbound exige um
  // fato vivo que este contexto não transporta, não chamamos FAQ nem IA para
  // preencher a lacuna. Um outbound posterior encerra naturalmente esse bloco.
  const salesContext = canUseCrmSalesContext(context);
  const unsupportedLiveData = lastIsInbound
    ? pendingUnsupportedLiveData(context.messages)
    : null;
  const pendingCommercial:string[]=[];
  if(lastIsInbound)for(let i=context.messages.length-1;i>=0;i--){
    const m=context.messages[i];if(m.direction==='outbound')break;
    if(m.direction==='inbound')pendingCommercial.unshift(m.content);
  }
  const commercialQuestion=pendingCommercial.join(' ');
  const commercialText=commercialQuestion.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const commercialResult=(live:{reply:string|null;reason:string}):CrmReplySuggestion=>({
    reply:live.reply,message:live.reply,reason:live.reason,rationale:live.reason,
    tone:live.reply?'objetivo':null,intent:live.reply?'answer':'none',length:live.reply?'medium':'short'
  });
  // The explicit raw input name takes precedence over the substring "alfajor".
  // Only recognize a narrow complete pending request; mixed or unhandled facts
  // stay with the operator and never enter the finished-sweet price/stock route.
  if(options?.localOnly && /\b(?:bolachas?|biscoitos?)\s+(?:para|pra|de)\s+alfajor(?:es)?\b/.test(commercialText)){
    const lines=pendingCommercial.flatMap(t=>t.split(/\r?\n/)).map(t=>t.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/[.!?]+$/,'').trim()).filter(Boolean);
    const request=/^(?:(?:gostaria de saber|queria saber|quero saber)\s+se\s+)?(?:(?:voces?|vc|vcs)\s+)?(?:tem|teria|teriam|vendem|vende|trabalham com)\s+(?:(?:o|a|os|as)\s+)?(?:bolachas?|biscoitos?)\s+(?:para|pra|de)\s+alfajor(?:es)?$/;
    const greeting=/^(?:(?:oi|ola)[ ,]+)?(?:bom dia|boa tarde|boa noite)$|^(?:oi|ola)$/;
    const introduction=/^(?:consegui|peguei|recebi) o contato de voces$/;
    const location=/^sou (?:aqui )?(?:de|do|da) [a-z]+(?: [a-z]+){0,4}$/;
    const safeLocation=(line:string)=>location.test(line)&&! /\b(?:e|mas|quero|preciso|frete|preco|valor|pedido|pagamento|entrega)\b/.test(line);
    if(salesContext&&!context.contact?.optOut&&context.contact?.relationshipType!=='fornecedor'
      &&(!options.decision||(options.decision.shouldReply&&options.decision.decisionState==='action_required'&&options.decision.paymentState==='none'))
      &&lines.filter(line=>request.test(line)).length===1&&lines.every(line=>request.test(line)||greeting.test(line)||introduction.test(line)||safeLocation(line))){
      try{return commercialResult(await (options.biscuitLookup??lookupRegisteredBiscuitOptions)());}
      catch{/* no fabricated source */}
    }
    const priceQuery=parseCrmCatalogPriceDiscovery(pendingCommercial);
    if(salesContext&&priceQuery&&(!options.decision||(options.decision.shouldReply&&options.decision.decisionState==='action_required'&&options.decision.paymentState==='none'))){
      try{
        const evidence=await (options.commercialCatalogLookup??lookupRegisteredCommercialCatalog)(priceQuery);
        if(evidence)return commercialResult({reply:null,reason:evidence.reason+' Preserve a identidade do biscoito; não utilizar preço do alfajor pronto.'});
      }catch{/* existing abstention remains */}
    }
    // Preserve the input-product identity even when the request is freight.
    // A06.2's preparation evidence is independent of any product-price reader.
    const freightEvidence=salesContext&&unsupportedLiveData?.kind==='current_freight'
      &&canUsePendingFactualKnowledge(options,lastIsInbound)
      ?describeCurrentCrmFreightInputs(context.messages):null;
    return commercialResult({reply:null,reason:['Solicitação de biscoito para alfajor exige conferência das apresentações e condições próprias. Não utilizar preço, disponibilidade ou variantes do alfajor pronto.',freightEvidence].filter(Boolean).join(' ')});
  }
  // C01: a single complete commercial request, optionally accompanied by
  // a greeting. Do not reinterpret unrelated pending customer messages.
  if(options?.localOnly&&salesContext&&lastIsInbound&&!context.contact?.optOut
    &&context.contact?.relationshipType!=='fornecedor'
    &&lastMessage?.contentAvailability!=='audio_untranscribed'
    &&canUsePendingFactualKnowledge(options,lastIsInbound)
    &&(!options.decision||(options.decision.decisionState==='action_required'&&options.decision.paymentState==='none'))){
    const naturalRequests=pendingCommercial.filter(line=>parseNaturalAlfajorPresentationQuestion(line));
    const greeting=(line:string)=>/^(?:oi|ola|bom dia|boa tarde|boa noite)[!.]?$/i.test(line.normalize('NFD').replace(/\p{M}/gu,'').trim());
    if(naturalRequests.length===1&&pendingCommercial.every(line=>parseNaturalAlfajorPresentationQuestion(line)||greeting(line))){
      const prior=context.messages.slice(0,-1).some(m=>m.direction==='outbound'&&/(?:R\$\s*\d|\b(?:desconto|parcelamento|pre[cç]o negociado|valor combinado)\b)/i.test(m.content));
      if(prior)return commercialResult({reply:null,reason:'Existe referência comercial anterior nesta conversa. Confira as condições negociadas antes de recalcular saldo e preço; nenhum valor substituído.'});
      try{
        const live=await (options.availabilityLookup??lookupRegisteredAvailability)(naturalRequests[0]);
        if(live)return commercialResult({...live,reply:null});
      }catch{/* no invented commercial facts */}
      return commercialResult({reply:null,reason:'Não foi possível reconciliar apresentação, estoque e tabela oficial; confira as fontes.'});
    }
    if(naturalRequests.length)return commercialResult({reply:null,reason:'Há outras solicitações pendentes junto da consulta comercial. Confira o conjunto antes de calcular; nenhuma condição presumida.'});
  }
  // B03: explicitly named presentation(s) and goods budget, not a guessed
  // assortment. Keep the existing family-budget and proposal paths unchanged.
  if(options?.localOnly&&salesContext&&lastIsInbound&&!context.contact?.optOut
    &&lastMessage?.contentAvailability!=='audio_untranscribed'
    &&pendingCommercial.length===1&&canUsePendingFactualKnowledge(options,lastIsInbound)
    &&(!options.decision||(options.decision.decisionState==='action_required'&&options.decision.paymentState==='none'))
    &&(parseRegisteredPresentationBudgetQuestion(pendingCommercial[0])||parseRegisteredPresentationMixQuestion(pendingCommercial[0])||parseRegisteredPresentationProposalQuestion(pendingCommercial[0]))){
    const prior=context.messages.slice(0,-1).some(m=>m.direction==='outbound'
      &&/(?:R\$\s*\d|\b(?:desconto|parcelamento|pre[cç]o negociado|valor combinado)\b)/i.test(m.content));
    if(prior)return commercialResult({reply:null,reason:'Existe referência comercial anterior nesta conversa. Confira as condições negociadas antes de recalcular o orçamento; nenhum valor substituído.'});
    try{
      const live=await (options.availabilityLookup??lookupRegisteredAvailability)(pendingCommercial[0]);
      if(live)return commercialResult({...live,reply:null});
    }catch{/* no invented commercial facts */}
    return commercialResult({reply:null,reason:'Não foi possível reconciliar o orçamento, apresentação, saldo e tabela oficial; confira as fontes antes de cotar.'});
  }
  // Explicit linked customer feedback can use the existing human-reviewed
  // response path. Mixed live-data requests remain with their official reader.
  if(!unsupportedLiveData&&(!options?.decision||(options.decision.shouldReply&&options.decision.decisionState==='action_required'&&options.decision.paymentState==='none'))){
    const feedback=recognizeLinkedPostSaleFeedback(context);
    const selected=options?.result?.code??options?.decision?.suggestedResult?.code;
    if(feedback&&(!selected||selected===feedback.code)){
      return {reply:feedback.reply,message:feedback.reply,reason:feedback.reason,rationale:feedback.reason,tone:'consultivo',intent:'acknowledge',length:'medium'};
    }
  }
  // A proposal decision is not a completed order or a financial confirmation.
  if(salesContext&&context.conversation?.id&&lastIsInbound&&!context.contact?.optOut&&pendingCommercial.length===1
    &&(!unsupportedLiveData||unsupportedLiveData.kind==='current_price')
    &&!['CRM-RES-019','CRM-RES-020','CRM-RES-021','CRM-RES-024','CRM-RES-028','CRM-RES-033'].includes(context.lastResult?.code??'')
    &&(!options?.decision||(options.decision.shouldReply&&options.decision.decisionState==='action_required'&&options.decision.paymentState==='none'))){
    const proposal=currentCrmProposalDecision(context.messages);
    if(proposal){
      const code=proposal.kind==='accepted'?'CRM-RES-007':proposal.kind==='reviewing'?'CRM-RES-008':proposal.kind==='deferred'?'CRM-RES-013':'CRM-RES-009';
      const selected=options?.result?.code??options?.decision?.suggestedResult?.code;
      if(!selected||selected===code){
        const reply=proposal.kind==='accepted'
          ?'Perfeito! Vou conferir a composição, a disponibilidade e o valor combinado para dar continuidade ao pedido.'
          :proposal.kind==='counteroffer'
            ?'Vou verificar se conseguimos atender esse valor, considerando a composição e as condições da proposta.'
            :'Tudo bem! Quando decidir, podemos retomar a proposta.';
        const reason='Decisão explícita sobre a proposta anterior: '+proposal.previous.slice(0,500)+' | Cliente: '+proposal.requested.slice(0,180)+'. '
          +(proposal.kind==='accepted'?'Proposta aceita, não pedido ou pagamento confirmado. Após conferir os dados necessários, use Registrar venda na Inbox, pelo fluxo oficial de Operações e Financeiro. '
          :proposal.kind==='counteroffer'?'Contraproposta para revisão do operador, sem aprovar desconto ou substituir a condição original. '
          :'Respeitar o tempo do cliente; sem retorno agendado ou nova cobrança por inferência. ')
          +'Preserve os Resultados e a Próxima Ação canônicos.';
        return {reply,message:reply,reason,rationale:reason,tone:'consultivo',intent:proposal.kind==='accepted'||proposal.kind==='counteroffer'?'clarify':'acknowledge',length:'medium'};
      }
    }
  }
  // Preserve an immediately preceding proposal when the customer requests a
  // revision; don't silently replace negotiated values with default pricing.
  if(salesContext&&lastIsInbound&&!context.contact?.optOut&&pendingCommercial.length===1
    &&(!unsupportedLiveData||unsupportedLiveData.kind==='current_price')
    &&(!options?.decision||(options.decision.shouldReply&&options.decision.decisionState==='action_required'
      &&['interest','information_request','unknown','objection'].includes(options.decision.commercialIntent)))){
    const revision=currentCrmProposalRevision(context.messages);
    if(revision){
      const reply=revision.kind==='retain_value'
        ?'Vou conferir se conseguimos manter o valor informado nessa proposta.'
        :'Vou conferir essa alteração na proposta e atualizar o valor, considerando as condições já conversadas.';
      const reason='Revisão de proposta na conversa atual. Referência anterior (não comprova aceite): '+revision.previous.slice(0,500)
        +' | Alteração solicitada: '+revision.requested.slice(0,240)
        +'. Preserve os demais itens e condições; confira a composição, quantidade, apresentação, disponibilidade e total atualizado antes de confirmar. Não substituir automaticamente o valor negociado pela tabela padrão.';
      return {reply,message:reply,reason,rationale:reason,tone:'consultivo',intent:'clarify',length:'medium'};
    }
  }
  // Explicit budget request: surface computed alternatives for
  // operator review, not a confirmed customer-facing quote.
  if(lastIsInbound && pendingCommercial.length===1 && lastMessage?.contentAvailability!=='audio_untranscribed'
      && (parseCrmBudgetQuestion(commercialQuestion)||parseCrmMixedBudgetQuestion(commercialQuestion)||parseCrmResaleBudgetQuestion(commercialQuestion))){
    if(!salesContext||context.contact?.optOut||(options?.decision&&options.decision.decisionState!=='action_required')){
      return commercialResult({reply:null,reason:'A composição por orçamento não se aplica à decisão ou direção comercial atual.'});
    }
    try{
      const proposal=await (options?.budgetLookup??lookupOfficialWhatsappBudgetAlternatives)(commercialQuestion);
      if(proposal)return commercialResult({reply:null,reason:'Alternativas para avaliação do operador: '+proposal+' Preserve as condições anteriormente negociadas; não substituir a proposta existente automaticamente.'});
    }catch{/* no estimated price on read failure */}
    return commercialResult({reply:null,reason:'Não foi possível confirmar produto, unidade comercial ou tabela vigente para o orçamento informado. Confira as fontes oficiais antes de compor a proposta.'});
  }
  // Only a simple qualification response, never a pending factual request.
  if(lastIsInbound && pendingCommercial.length===1 && !unsupportedLiveData
      && (!options?.decision || (options.decision.shouldReply && options.decision.decisionState==='action_required'
        && ['interest','information_request','unknown'].includes(options.decision.commercialIntent)))){
    const qualification=qualifyCrmResaleConversation(context);
    if(qualification){
      const {budgetReference,...draft}=qualification;
      if(budgetReference){
        try{
          const proposal=await (options?.budgetLookup??lookupOfficialWhatsappBudgetAlternatives)(budgetReference);
          if(proposal)return commercialResult({reply:null,reason:'Alternativas para avaliação do operador a partir da qualificação atual, sem exigir perguntas adicionais: '+proposal+' A unidade comercial é referência da tabela vigente, não preferência de embalagem confirmada. Preserve as condições anteriormente negociadas; não substituir a proposta existente automaticamente.'});
        }catch{/* preserve qualification and no guessed price */}
        const reason=draft.reason+' Não foi possível confirmar a proposta pelas fontes oficiais; conferir antes de cotar.';
        return {...draft,reason,rationale:reason};
      }
      return draft;
    }
  }
  // A standalone explicit objection is not a new price inquiry. Reuse the
  // supervised commercial approach, only for an active operator decision.
  // Mixed requests continue through the official fact routes below.
  if(salesContext && !context.contact?.optOut && lastIsInbound
      && lastMessage?.contentAvailability!=='audio_untranscribed'
      && pendingCommercial.length===1 && options?.decision?.shouldReply
      && options.decision.commercialIntent==='objection'
      && options.decision.decisionState==='action_required'
      && options.decision.responsibility==='operator'){
    const statement=commercialText.trim().replace(/[.!]+$/,'').trim();
    const budgetKnown=/^(?:so posso investir|meu orcamento e de|consigo investir ate|tenho ate)\s+r\$\s*\d+(?:[.,]\d{1,2})?(?:\s+agora)?$/.test(statement);
    const budgetBarrier=/^(?:nao consigo (?:pagar|investir) (?:esse|este|o) valor(?: inteiro)?(?: agora)?|nao consegui juntar o valor inteiro|esta fora do meu orcamento)$/.test(statement);
    const priceBarrier=/^(?:(?:achei|ficou|esta)\s+)?(?:muito\s+)?car[oa]s?$/.test(statement);
    const paymentBarrier=/^nao consigo pagar (?:a vista|tudo de uma vez)(?: agora)?$/.test(statement);
    if(budgetKnown||budgetBarrier||priceBarrier||paymentBarrier){
      const reply=budgetKnown
        ? 'Entendi. Vou conferir se conseguimos ajustar a composição e a quantidade do pedido ao investimento que você informou, considerando os valores vigentes.'
        : paymentBarrier
          ? 'Entendi. Vou conferir quais condições de pagamento estão disponíveis para essa compra. Podemos avaliar também um pedido inicial menor.'
          : 'Entendi. Qual seria um valor mais viável para você agora? Podemos avaliar um pedido inicial menor ou ajustar a composição.';
      const reason='Objeção comercial explícita em atendimento ativo. '+(budgetKnown?'Aproveitar o limite de investimento já informado, sem perguntar novamente. ':paymentBarrier?'Conferir as condições oficiais antes de apresentar alternativas. ':'Explorar a capacidade de investimento e a composição do pedido, sem pressão. ')
        +'Preservar a proposta anterior como referência; conferir apresentação, faixas oficiais, disponibilidade e valor total antes de propor nova condição. Não conceder desconto, crédito ou parcelamento por inferência.';
      return {reply,message:reply,reason,rationale:reason,tone:'consultivo',intent:'clarify',length:'medium'};
    }
  }
  // Explicit follow-up on the value already communicated: acknowledge both
  // pending needs without replacing the proposal or promising credit.
  if(salesContext && unsupportedLiveData?.kind==='current_payment_terms'){
    const clauses=pendingCommercial.flatMap(message=>message.split(/(?<=[?!.])\s+|\n+/)).map(s=>s.trim()).filter(Boolean);
    const normalize=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
    const packaging=(s:string)=>/^(?:e\s+)?(?:a\s+)?embalagem\s+e\s+individual(?:\s*,?\s*certo)?\s*[?.!]*$/.test(normalize(s));
    const installment=clauses.filter(isQuotedValueInstallmentQuestion);
    const packing=clauses.filter(packaging);
    const previous=context.messages[context.messages.length-pendingCommercial.length-1];
    const quotedTotal=previous?.direction==='outbound'&&previous.contentAvailability!=='audio_untranscribed'
      && /\b(?:total|orcamento|valor)\b/.test(normalize(previous.content))
      && /(?:R\$\s*\d|\b\d+[.,]\d{2}\b)/i.test(previous.content);
    if(quotedTotal&&installment.length===1&&packing.length<=1&&clauses.length===installment.length+packing.length){
      const reply=packing.length
        ? 'Vou confirmar se a embalagem é individual e verificar a possibilidade de parcelamento do valor já informado, incluindo as condições.'
        : 'Vou verificar a possibilidade de parcelamento do valor já informado e as condições.';
      return commercialResult({reply,reason:'A conversa contém um valor total comunicado pelo operador. Preservar esse orçamento como referência; conferir a condição de parcelamento vigente'+(packing.length?' e a apresentação individual do produto':'')+' antes de confirmar. Não recalcular preço, presumir crédito ou afirmar embalagem sem fonte.'});
    }
  }
  // A06: exact, complete sets of stable commercial policy questions.
  // Never use a general policy as evidence of a live order or special terms.
  if(options?.localOnly&&salesContext&&lastIsInbound
    &&(!unsupportedLiveData||unsupportedLiveData.kind==='current_freight')
    &&canUsePendingFactualKnowledge(options,lastIsInbound)&&!isCrmPixKeyRequest(context.messages)){
    const policies=await lookupStableCommercialPolicies(pendingCommercial,context.conversation?.platformId??null,options.knowledgeFetcher??defaultCrmKnowledgeFetcher);
    if(policies){
      if(policies.reply&&hasUnverifiedPaymentCredentials(policies.reply))return blockedPixReply('Orientação comercial exige conferência de credenciais pela fonte oficial; nenhuma resposta preparada.');
      return guardShippingDataRepeat(commercialResult(policies),context.messages);
    }
  }
  if(unsupportedLiveData?.kind==='current_order'){
    if((salesContext||deriveCrmCommercialDirection(context)==='other')&&context.contact?.relationshipType!=='fornecedor'
      && !isCrmPaymentTermsQuestion(commercialQuestion)&&!isPaymentMethodsQuestion(commercialQuestion)
      && !/\b(?:estoque|disponibilidade|disponiveis|produzir|fabricar|precos?|quanto (?:custa|custaria|fica|ficaria|sai|sairia)|promocao|condicao especial|chave pix)\b/.test(commercialText)){
      // A demonstrative referring to the just-confirmed order can reuse the
      // exact canonical link; never choose the latest purchase by inference.
      const linked=context.linkedOrderReference;
      const at=Date.parse(lastMessage?.createdAt??'');
      const resultAt=Date.parse(linked?.resultAt??'');
      const explicit=explicitInternalOrderReferences(commercialQuestion);
      const canReuse=Boolean(linked&&context.conversation?.id&&lastIsInbound
        &&pendingCommercial.length===1&&!explicit.length
        &&/\b(?:esse|este) pedido\b/.test(commercialText)
        &&!/\b(?:outro|novo|anterior|antigo|proximo) pedido\b/.test(commercialText)
        &&Number.isFinite(at)&&Number.isFinite(resultAt)&&at>=resultAt&&at-resultAt<=30*86400000
        &&['CRM-RES-020','CRM-RES-021'].includes(context.lastResult?.code??'')
        &&context.lastResultAt===linked.resultAt&&/^PED-\d{5,12}$/.test(linked.number));
      const question=canReuse?commercialQuestion+' '+linked!.number:commercialQuestion;
      try{
        const facts=await (options?.orderFactsLookup??lookupExistingOrderFacts)(context.contact.id,question);
        return commercialResult(canReuse?{...facts,reason:'Referência do pedido proveniente do Resultado canônico desta conversa; '+facts.reason}:facts);
      }
      catch{/* no invented financial/logistics fact */}
    }
    return commercialResult({reply:null,reason:'Pedido ou necessidade comercial combinada exige conferência específica; não presumir pagamento, entrega, frete ou desconto.'});
  }
  if(salesContext&&lastIsInbound&&(
    (unsupportedLiveData?.kind==='current_freight'&&isFreightPreparationQuestion(commercialQuestion)&&!requestedOrderFacts(commercialQuestion).length
      && !/\b(?:preco|quanto custa|quanto fica|desconto|estoque|disponibilidade|prazo|pix|pagamento)\b/.test(commercialText))||
    (!unsupportedLiveData&&isPaymentMethodsQuestion(commercialQuestion)&&!isCrmPixKeyRequest(context.messages))
  )){
    const instruction=await lookupCommercialInstructions(commercialQuestion,context.conversation?.platformId??null,options?.knowledgeFetcher??defaultCrmKnowledgeFetcher);
    if(instruction&&!hasUnverifiedPaymentCredentials(instruction.reply??''))return commercialResult(instruction);
    return commercialResult({reply:null,reason:'Orientação comercial oficial não confirmada.'});
  }
  if (salesContext && unsupportedLiveData?.kind === 'current_price') {
    // Valores somente da tabela vigente aprovada para WhatsApp direto.
    // Uma mensagem pode perguntar preço e sabores no mesmo bloco inbound.
    const pending: string[] = [];
    for (let index = (context.messages?.length ?? 0) - 1; index >= 0; index -= 1) {
      const message = context.messages[index];
      if (message.direction === 'outbound') break;
      if (message.direction === 'inbound') pending.unshift(String(message.content ?? ''));
    }
    const question = pending.join(' ').trim();
    const normalized = question.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    // Preserva o pedido explícito de dados Pix junto ao preço, sem confundir
    // 'qual valor no Pix?' com solicitação de chave nem antecipar pagamento.
    const asksPixData = isCrmPixKeyRequest(context.messages) && (
      /\b(?:chave|dados)\s+(?:(?:do|de)\s+)?pix\b|\bqual\s+(?:e\s+)?(?:o\s+)?pix\b|\b(?:manda|mande|mandar|envia|envie|enviar|passa|passe|passar|informa|informe|informar)\s+(?:(?:me|a|o|os)\s+){0,2}pix\b/.test(normalized)
      || isPixPaymentMethodChoice(context.messages)
    );
    // Não converter uma pergunta de frete, estoque, prazo ou desconto em cotação.
    if (!/\b(frete|estoque|disponibilidade|prazo|desconto|promocao)\b/.test(normalized)) {
      try {
        // Uma condição já comunicada não deve ser substituída silenciosamente
        // pela tabela padrão. Preserve a referência para revisão do operador.
        const prior = [...context.messages.slice(0,-pending.length)].reverse().find(m=>m.direction==='outbound' && /\bR\$\s*\d/i.test(m.content) && /\b(?:trufas?|alfajor(?:es)?|chocoim|caseirinho|torrao|pé de moça)\b/i.test(m.content));
        if(prior && /\b(?:mesmo|anterior|combinad[oa]|or[cç]amento|mant[eé]m|mantido|aquele)\b/i.test(question)){
          const reason='Já existe condição comercial comunicada nesta conversa. Confira se a solicitação se refere à mesma proposta antes de substituir o valor pela tabela vigente. Referência: '+prior.content.slice(0,500)+(asksPixData?' O cliente também solicitou dados Pix; preserve a condição negociada e confira o total antes de orientar o pagamento.':'');
          return {reply:null,message:null,reason,rationale:reason,tone:null,intent:'none',length:'short'};
        }
        const quote = await (options?.priceLookup ?? lookupOfficialWhatsappPriceQuote)(question);
        if (quote) {
          let productText = '';
          if (/\btrufas?\b/.test(normalized) && /\bsabores?\b/.test(normalized)) {
            try {
              const optionsText=await (options?.catalogLookup??lookupRegisteredCatalogOptions)(question);
              productText=optionsText?' '+optionsText:' Preciso conferir as opções cadastradas.';
            } catch { productText=' Preciso conferir as opções cadastradas.'; }
          }
          if(isPaymentMethodsQuestion(question)){
            const methods=await lookupCommercialInstructions(question,context.conversation?.platformId??null,options?.knowledgeFetcher??defaultCrmKnowledgeFetcher);
            productText+=' '+(methods?.reply&&!hasUnverifiedPaymentCredentials(methods.reply)?methods.reply:'Preciso conferir as formas de pagamento vigentes.');
          }
          if (asksPixData) {
            // C2 permanece a única fonte de dados Pix. A sugestão não é uma
            // cobrança; o operador deve confirmar o total e disponibilidade.
            let officialPix: string | null = null;
            try {
              officialPix = selectOfficialPixAnswer(await (options?.knowledgeFetcher ?? defaultCrmKnowledgeFetcher)(context.conversation?.platformId ?? null));
            } catch { /* Sem fonte oficial, não gerar identificadores. */ }
            productText += officialPix
              ? ' Antes de efetuar o pagamento, vamos confirmar a disponibilidade e o valor total. Dados oficiais para Pix: ' + officialPix
              : ' Sobre o Pix, vou conferir os dados oficiais antes de orientar o pagamento.';
          }
          const reply = 'Olá! ' + quote + '.' + productText
            + ' Os valores são para atendimento direto pelo WhatsApp, sujeitos à confirmação da disponibilidade.'
            + (requestedQuantity(question)!==null || /\b(?:revenda|atacado|pedido minimo|quantidade minima|tabela)\b/.test(normalized) ? ''
              : /\b\d{1,6}\s*(?:caixas?|kits?|pacotes?|displays?)\b/.test(normalized)
                ? ' Vou conferir a composição da apresentação informada para calcular o total.'
                : ' Qual quantidade você pretende comprar?');
          return {
            reply, message: reply,
            reason: 'Preço por quantidade consultado na tabela WhatsApp aprovada e vigente nos produtos ativos.' + (asksPixData ? ' Pedido de dados Pix também considerado; conferir total e disponibilidade antes do pagamento.' : ''),
            rationale: 'Fonte comercial oficial consultada ao preparar a resposta; nenhum preço gerado pela IA.' + (asksPixData ? ' Dados Pix somente da fonte C2 oficial, quando disponível.' : ''),
            tone: 'objetivo', intent: 'answer', length: 'medium',
          };
        }
      } catch { /* Sem tabela comercial verificável, manter bloqueio de preços. */ }
    }
    // Preserve the catalog answer without inventing a price or using stale flavor FAQ.
    if (/\btrufas?\b/.test(normalized) && /\bsabores?\b/.test(normalized)) {
      try {
        const optionsText=await (options?.catalogLookup??lookupRegisteredCatalogOptions)(question);
        if(optionsText){
          const reply='Olá! '+optionsText+' Para informar os valores, preciso confirmar a tabela comercial vigente.';
          return {reply,message:reply,reason:'Variantes ativas no cadastro; preço não confirmado.',rationale:'Fonte canônica de catálogo, sem inventar preço.',tone:'consultivo',intent:'answer',length:'medium'};
        }
      }catch{ /* No verified source, keep the live-data guard. */ }
    }
  }
  // B02: narrow joint stock and price request. Do not relax the general
  // mixed-intent guards or turn negotiated terms into an official-table quote.
  if(options?.localOnly&&salesContext&&lastIsInbound&&unsupportedLiveData?.kind==='current_stock'
    &&pendingCommercial.length===1&&canUsePendingFactualKnowledge(options,lastIsInbound)
    &&parseRegisteredPresentationPriceQuestion(pendingCommercial[0])){
    const priorCommercialCondition=context.messages.slice(0,-1).some(m=>m.direction==='outbound'
      && /(?:R\$\s*\d|\b(?:desconto|parcelamento|pre[cç]o negociado|valor combinado)\b)/i.test(m.content));
    if(priorCommercialCondition)return commercialResult({reply:null,reason:'Existe referência comercial anterior nesta conversa. Confira a proposta e as condições negociadas antes de cruzar saldo e preço padrão. Nenhum valor substituído.'});
    try{
      const live=await (options.availabilityLookup??lookupRegisteredAvailability)(pendingCommercial[0]);
      if(live)return commercialResult({...live,reply:null});
    }catch{/* no invented commercial facts */}
    return commercialResult({reply:null,reason:'Não foi possível reconciliar a apresentação, estoque e tabela oficial. Confira as fontes antes de cotar.'});
  }
  // R05 / CRM18: catálogo e saldo vêm das fontes atuais, não de FAQ estática.
  if (salesContext && (unsupportedLiveData?.kind === 'current_stock' || unsupportedLiveData?.kind === 'current_production')) {
    const pending: string[] = [];
    for (let i = context.messages.length - 1; i >= 0; i--) {
      const m = context.messages[i];
      if (m.direction === 'outbound') break;
      if (m.direction === 'inbound') pending.unshift(m.content);
    }
    const question = pending.join(' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    if (!isCrmCurrentPriceQuestion(question) && !isCrmPaymentTermsQuestion(question)
      && !/\b(pix|pagamento|pago|frete|prazo|desconto|promocao|oferta|condicao especial)\b/.test(question.replace(/\bprazo de producao\b/g,''))) {
      try {
        const live = await (options?.availabilityLookup ?? lookupRegisteredAvailability)(pending.join(' '));
        if (live) {
          return {reply:live.reply,message:live.reply,reason:live.reason,rationale:live.reason,
            tone:live.reply?'objetivo':null,intent:live.reply?'answer':'none',length:live.reply?'medium':'short'};
        }
      } catch { /* Ausência/falha na fonte não autoriza FAQ ou geração de saldo. */ }
    }
  }
  if (unsupportedLiveData) {
    if(options?.localOnly&&salesContext&&unsupportedLiveData.kind==='current_price'
      &&(!options.decision||(options.decision.shouldReply&&options.decision.decisionState==='action_required'&&options.decision.paymentState==='none'))){
      const query=parseCrmCatalogPriceDiscovery(pendingCommercial);
      if(query){
        try{
          const evidence=await (options.commercialCatalogLookup??lookupRegisteredCommercialCatalog)(query);
          if(evidence)return commercialResult({reply:null,reason:evidence.reason+' Não substituir condições já negociadas.'});
        }catch{/* existing live-data abstention remains */}
      }
    }
    // A06.2: add evidence for the operator, never promote a prior message
    // to an approved condition or issue a new quote.
    let localConditionEvidence='';
    const kind=unsupportedLiveData.kind;
    if(options?.localOnly&&salesContext&&lastIsInbound&&canUsePendingFactualKnowledge(options,lastIsInbound)
      &&(kind==='current_discount'||kind==='current_payment_terms'||kind==='current_freight'||kind==='current_delivery_eta')){
      const evidence=describeCurrentCrmConditionEvidence(context.messages,kind);
      const freightInputs=kind==='current_freight'?describeCurrentCrmFreightInputs(context.messages):null;
      localConditionEvidence=[evidence,freightInputs].filter(Boolean).join(' ');
    }
    const baseReason = unsupportedLiveData.kind==='current_discount'?specialConditionGuidance():unsupportedLiveData.kind==='current_payment_terms'?unsupportedLiveData.reason+' Confira a condição específica antes de assumir compromisso.':unsupportedLiveData.kind==='current_freight'?unsupportedLiveData.reason+' Confira produtos, quantidades, apresentação e CEP de destino antes de solicitar cotação; não reutilizar custo ou frete histórico.':`${unsupportedLiveData.reason} O Assistente não sugere esse dado sem fonte viva disponível.`;
    const reason=[baseReason,localConditionEvidence].filter(Boolean).join(' ');
    return {
      reply: null,
      message: null,
      reason,
      rationale: reason,
      tone: null,
      intent: 'none',
      length: 'short',
    };
  }

  // C2: Pix por solicitação natural ou opção de pagamento é SEMPRE
  // recuperado da FAQ oficial ativa, sem passar ao modelo gerativo.
  if (salesContext && isCrmPixKeyRequest(context.messages)) {
    try {
      const items = await (options?.knowledgeFetcher ?? defaultCrmKnowledgeFetcher)(context.conversation?.platformId ?? null);
      const official = selectOfficialPixAnswer(items);
      if (official) {
        return { reply: official, message: official,
          reason: 'Dados Pix copiados da base oficial ativa, sem geração livre.',
          rationale: 'Dados Pix copiados da base oficial ativa, sem geração livre.',
          tone: 'objetivo', intent: 'answer', length: 'short' };
      }
    } catch {
      // Erro na fonte oficial não autoriza fallback gerativo.
    }
    return blockedPixReply('Não foi possível confirmar uma única chave Pix oficial ativa. Confira a base de conhecimento antes de responder.');
  }

  const invoke = options?.invoke ?? (async (payload: unknown) => {
    const startedAt = performance.now();
    const { data, error } = await supabase.functions.invoke('crm-ai-assistant', { body: payload });
    if (isCrmAiPerformanceLoggingEnabled()) {
      console.debug('[CRM IA] resposta sugerida', {
        edgeAndModelMs: Math.round(performance.now() - startedAt),
        payloadBytes: JSON.stringify(payload).length,
      });
    }
    if (error) throw error;
    return data;
  });

  // A Base de Conhecimento é consultada somente para dúvidas factuais estáveis.
  // Sua indisponibilidade é absorvida pelo helper e nunca bloqueia a resposta.
  const knowledgeContext = await resolveCrmKnowledgeContext({
    message: salesContext && canUsePendingFactualKnowledge(options, lastIsInbound)
      ? pendingFactualQuestions(context.messages)
      : null,
    platformId: context.conversation?.platformId ?? null,
  }, options?.knowledgeFetcher);

  // Um fato estável, específico e não ambíguo já vem da KB com sua redação
  // aprovada. Não chamamos o modelo para reescrever números, quantidades ou
  // endereços e, assim, eliminamos variação entre recarregamentos.
  // C2: um match genérico de FAQ não deve escapar da guarda financeira:
  // respostas contendo credenciais precisam da via oficial Pix acima.
  if (lastIsInbound && knowledgeContext.authoritativeAnswer
      && !hasUnverifiedPaymentCredentials(knowledgeContext.authoritativeAnswer)) {
    return guardShippingDataRepeat({
      reply: knowledgeContext.authoritativeAnswer,
      message: knowledgeContext.authoritativeAnswer,
      reason: 'Resposta baseada em conhecimento estável aplicável.',
      rationale: 'Resposta baseada em conhecimento estável aplicável.',
      tone: 'objetivo',
      intent: 'answer',
      length: 'short',
    }, context.messages);
  }

  if (options?.localOnly) {
    // Last consultative route only: preserve the established commercial
    // readers and approved answers above. Catalogue evidence is internal,
    // not an assertion that every registered item is offered for sale.
    const catalogQuery=salesContext&&lastIsInbound?parseCrmCatalogDiscovery(pendingCommercial):null;
    if(catalogQuery){
      try{
        const catalog=await (options.commercialCatalogLookup??lookupRegisteredCommercialCatalog)(catalogQuery);
        if(catalog)return commercialResult({...catalog,reply:null});
      }catch{
        return commercialResult({reply:null,reason:'Não foi possível consultar o cadastro comercial. Nenhuma oferta ou disponibilidade inferida.'});
      }
    }
    const reason = 'A consulta local não encontrou uma regra ou fonte oficial suficiente para esta solicitação. A interpretação completa exige IA ou avaliação humana; nenhum Resultado ou Próxima Ação foi inferido.';
    return { reply: null, message: null, reason, rationale: reason, tone: null, intent: 'none', length: 'short' };
  }
  const raw = await invoke({
    mode: 'reply',
    context: buildCrmAiRequestContext(context, 'reply'),
    result: options?.result ?? null,
    nextAction: options?.nextAction
      ? { code: options.nextAction.nextActionCode, label: options.nextAction.nextActionLabel }
      : null,
    decision: options?.decision,
    communicationProfile: salesContext ? (options?.profile ?? DEFAULT_BUILDING_COMMUNICATION_PROFILE) : { ...(options?.profile ?? DEFAULT_BUILDING_COMMUNICATION_PROFILE), approvedExamples: [] },
    knowledgeContext,
    routing: { escalationReasons: getCrmAiEscalationReasons(context, { decision: options?.decision }) },
  });
  if (raw?.error) throw new Error(String(raw.error));
  const suggestion = guardShippingDataRepeat(guardTreatableObjectionReply(normalizeReplyResponse(raw), options?.decision), context.messages);
  if (suggestion.reply && (isUnsafePixReply(suggestion.reply) || hasUnverifiedPaymentCredentials(suggestion.reply))) {
    return blockedPixReply('Sugestão financeira bloqueada: identificador não confirmado pela fonte oficial.');
  }
  if (deriveCrmCommercialDirection(context) === 'purchase' && suggestion.reply
      && /\b(?:quer que (?:eu|nos) (?:ja )?separe|posso (?:te )?separar|podemos (?:te )?vender|qual quantidade voce pretende comprar)\b/i.test(suggestion.reply.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) {
    const reason = 'A sugestão inverte a direção da compra. Revise a resposta ao fornecedor.';
    return { reply: null, message: null, reason, rationale: reason, tone: null, intent: 'none', length: 'short' };
  }
  return guardPrematurePurchaseCommitment(suggestion, options);
}
