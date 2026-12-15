/** Revisão social: orientação de leitura, nunca decisão automática sobre P0. */
export type CrmLastMessage = {
  direction: string | null;
  message_type: string | null;
  content?: string | null;
  created_at?: string | null;
};

const isSocial = (type: string | null) => type === 'reaction' || type === 'sticker';

/** RR03: signals only, never a classification or authority to ignore a contact.
 * Full content of text already read for the selected conversation may clarify
 * a truncated preview. No URL is visited, decoded or returned.
 */
function normalizeReviewText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
function hasGainOffer(value: string): boolean {
  return /\b(?:ganh(?:e|ar)\s+(?:(?:ate|mais de|dinheiro extra|dinheiro)\s+)?(?:dinheiro|r\s*\$\s*\d|\d[\d.,]*\s*reais)|renda extra|renda diaria|lucro garantido|ganhos garantidos|pagamento diario)\b/u.test(value)
    || /\bganh(?:e|ar)\s+(?:ate\s+)?r\s*\$\s*\d/u.test(value);
}
function hasLinkSignal(value: string): boolean {
  return /https?:\/\/|www\.|\b(?:wa\.me|t\.me)\//iu.test(value);
}
function contextualTextHint(content: string, previewOnly = false): string | null {
  const value = normalizeReviewText(content);
  if (!value) return null;
  if (hasGainOffer(value)) {
    if (hasLinkSignal(content)) return 'Possível spam — conferir sem abrir o link; preserve solicitações e obrigações legítimas.';
    if (previewOnly) return 'Possível oferta de ganho — conferir a mensagem completa sem abrir links.';
  }
  if (/^(?:\[(?:mensagem automatica|resposta automatica)\]|(?:mensagem|resposta) automatica(?:[.: -]|$))/.test(value)) {
    return 'Possível resposta automática — conferir contexto e obrigação.';
  }
  if (/\b(?:assunto pessoal|conversa pessoal|mensagem pessoal)\b/.test(value)) {
    return 'Possível assunto pessoal — conferir contexto.';
  }
  return null;
}


/** Compatibilidade para consumidores anteriores. */
export function getCrmSocialEventReviewHint(message: CrmLastMessage | null): string | null {
  return getCrmSocialContextReviewHint(message ? [message] : []);
}

/**
 * Mensagens mais recentes primeiro. Examina somente o trecho posterior ao
 * último outbound, evitando classificar uma figurinha isoladamente quando
 * a pergunta comercial anterior ainda está sem resposta.
 *
 * Este método apenas sugere o gesto de revisão: não modifica needs_reply,
 * não declara "sem fato novo" e nunca resolve a conversa.
 */
export function getCrmSocialContextReviewHint(
  latestFirst: readonly CrmLastMessage[],
): string | null {
  if (!latestFirst.length || latestFirst[0].direction !== 'inbound') return null;

  // A Meta pode entregar eventos cujo conteúdo não é exibível. São
  // pendências de verificação, não respostas que o CRM deva inventar.
  const inboundType = latestFirst[0].message_type;
  if (inboundType === 'unsupported' || inboundType === 'system') {
    return 'A última entrada não possui conteúdo interpretável neste CRM. Confira a mensagem no canal oficial e o histórico antes de responder ou registrar Resultado. A prioridade continua ativa até a conferência humana.';
  }
  const pendingInbound: CrmLastMessage[] = [];
  for (const message of latestFirst) {
    if (message.direction !== 'inbound') break;
    pendingInbound.push(message);
  }
  // RR03: examine each inbound text separately; never combine a gain phrase
  // from one message with a legitimate link from another. Do not inspect media.
  for (const message of pendingInbound) {
    if (message.message_type !== 'text' || !message.content) continue;
    const hint = contextualTextHint(message.content);
    if (hint) return hint + ' A leitura do trecho recente não conclui o atendimento.';
  }
  // R05: a leitura integral não deve perder a confirmação curta sinalizada
  // na prévia. Uma pergunta anterior ainda pendente prevalece sobre o "ok".
  const shortAcknowledgement = (message: CrmLastMessage) => message.message_type === 'text'
    && /^(?:obrigad[oa](?: pela atencao)?|tchau|ate mais|ate logo|ok|ta bom|esta bom|valeu)[.! ]*$/.test(normalizeReviewText(message.content ?? ''));
  if (shortAcknowledgement(latestFirst[0])) {
    const earlierDemand = pendingInbound.slice(1).some(message => !isSocial(message.message_type) && !shortAcknowledgement(message));
    return earlierDemand
      ? 'Confirmação curta após outra entrada ainda não respondida. Confira a solicitação anterior antes de decidir; preserve a prioridade.'
      : 'Possível interação social — confirmação curta. Confira o histórico e as obrigações oficiais antes de decidir se há fato novo.';
  }
  if (!isSocial(inboundType)) return null;
  // A ausência de texto não autoriza concluir que a conversa inteira é social:
  // limite de consulta e anexos desconhecidos exigem conferência do histórico.
  const earlierNonSocial = pendingInbound.slice(1).some(message =>
    !isSocial(message.message_type) && message.message_type !== 'system');
  const type = latestFirst[0].message_type === 'sticker' ? 'figurinha' : 'reação';
  if (earlierNonSocial) {
    return `A última interação é uma ${type}, mas há mensagem anterior de outro tipo desde a última resposta. Leia toda a solicitação antes de decidir o Resultado; não descarte a prioridade.`;
  }
  return `A última interação é uma ${type} e as mensagens recebidas examinadas desde a última resposta são sociais. Confira o histórico completo e as obrigações oficiais; só o operador pode confirmar ausência de fato novo.`;
}

/** F02: latest inbound evidence independent of the priority engine. */
export function hasCrmUnansweredLatestInbound(input: {
  lastInboundAt?: string | null; lastOutboundAt?: string | null; lastMessageAt?: string | null;
}): boolean {
  const inbound = Date.parse(input.lastInboundAt ?? '');
  const outbound = Date.parse(input.lastOutboundAt ?? '');
  const latest = Date.parse(input.lastMessageAt ?? '');
  return Number.isFinite(inbound) && Number.isFinite(latest) && latest === inbound
    && (!Number.isFinite(outbound) || outbound < inbound);
}
export function shouldReadCrmContextReview(input: {
  needsReply: boolean; lastInboundAt?: string | null; lastOutboundAt?: string | null; lastMessageAt?: string | null;
}): boolean {
  return input.needsReply || hasCrmUnansweredLatestInbound(input);
}
/** No new reply obligation: when needsReply is false show only a strong, recent spam signal. */
export function getCrmSelectedContextReviewHint(latestFirst: readonly CrmLastMessage[], needsReply: boolean): string | null {
  if (needsReply) return getCrmSocialContextReviewHint(latestFirst);
  if (latestFirst[0]?.direction !== 'inbound') return null;
  for (const message of latestFirst) {
    if (message.direction !== 'inbound') break;
    if (message.message_type === 'text' && message.content && hasGainOffer(normalizeReviewText(message.content)) && hasLinkSignal(message.content))
      return 'Possível spam — conferir sem abrir o link; preserve solicitações e obrigações legítimas. Não cria pendência de resposta.';
  }
  return null;
}

/** R03: a prévia não é a conversa inteira. Apenas sinal de revisão do cartão.
 * Nunca reclassifica P0–P4, não conclui atendimento e não cria Resultado.
 * Não carrega mensagens adicionais, não consulta links, nem classifica por
 * emoji quando há texto comercial junto. Contexto integral segue no fluxo F3.
 */
export function getCrmQueuePreviewReviewHint(input: {
  preview: string | null;
  needsReply: boolean;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  lastMessageAt: string | null;
}): string | null {
  if (!hasCrmUnansweredLatestInbound(input)) return null;
  const preview = input.preview?.trim() ?? '';
  if (!preview) return null;
  // Only high-confidence combined signals when no reply is required.
  if (!input.needsReply) return hasGainOffer(normalizeReviewText(preview)) && hasLinkSignal(preview)
    ? 'Possível spam — conferir sem abrir o link; não cria pendência de resposta.'
    : null;
  const normalized = preview.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ');
  if (/^\[(?:figurinha|sticker|reacao|reaction)\]$/.test(normalized)
    || /^(?:[\p{Extended_Pictographic}\uFE0F\u200D\p{Emoji_Modifier}\s])+$/u.test(preview)
    || /^(?:obrigad[oa](?: pela atencao)?|tchau|ate mais|ate logo|ok|ta bom|esta bom|valeu)[.! ]*$/.test(normalized)) {
    return 'Possível interação social — conferir mensagens anteriores antes de decidir.';
  }
  return contextualTextHint(preview, true);
}

/** CLEAN-01: use complete post-exclusion evidence, never a truncated preview. */
export function isCrmIrrelevantAfterExclusion(
  messages: readonly (CrmLastMessage & { provider_timestamp?: string | null })[],
  lastInboundAt: string | null, excludedAt: string,
): boolean {
  const boundary = Date.parse(excludedAt), latest = Date.parse(lastInboundAt ?? '');
  if (!Number.isFinite(boundary) || !Number.isFinite(latest) || latest <= boundary
    || !messages.length || messages.length > 50) return false;
  const times = messages.map(m => Date.parse(m.provider_timestamp || m.created_at || ''));
  if (times.some(t => !Number.isFinite(t) || t <= boundary) || Math.max(...times) !== latest) return false;
  return messages.every(m => {
    if (m.direction !== 'inbound') return false;
    if (m.message_type === 'reaction' || m.message_type === 'sticker') return true;
    if (m.message_type !== 'text') return false;
    const value = normalizeReviewText(m.content ?? '');
    if (/^(?:obrigad[oa](?: pela atencao)?|muito obrigad[oa]|tchau|ate mais|ate logo|ok|ta bom|esta bom|valeu)[.! ]*$/.test(value)) return true;
    if (/^(?:resposta|mensagem) automatica[: -]+(?:recebemos (?:a |sua )?mensagem|agradecemos (?:o |seu )?contato)[.! ]*$/.test(value)) return true;
    return hasGainOffer(value) && hasLinkSignal(m.content ?? '') && !/[?？]/u.test(value)
      && !/\b(?:pedido|entrega|prazo|pagamento|pix|frete|orcamento|comprar|cotacao|preciso|solicito|confirmar|devolucao|reembolso)\b/u.test(value);
  });
}
/** CLEAN-02: represent the known type without inventing missing original text. */
export function getCrmProviderEventPresentation(type: string | null | undefined, content: string | null | undefined) {
  const labels: Record<string, string> = {
    unsupported: 'Conteúdo não suportado', edit: 'Evento de edição', revoke: 'Evento de revogação',
    system: 'Aviso de sistema', order: 'Pedido recebido pelo canal',
  };
  const label = labels[(type ?? '').toLowerCase()];
  if (!label) return null;
  const body = content?.trim();
  const generic = !body || /^mensagem n[aã]o suportada[.!]?$/iu.test(body);
  return { label, body: generic ? null : body, limitation: generic ? 'O conteúdo original não está disponível neste registro do CRM. Confira no canal oficial se necessário.' : null };
}
