/** Revisão social: orientação de leitura, nunca decisão automática sobre P0. */
export type CrmLastMessage = {
  direction: string | null;
  message_type: string | null;
  content?: string | null;
  created_at?: string | null;
};

const isSocial = (type: string | null) => type === 'reaction' || type === 'sticker';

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
  if (!isSocial(inboundType)) return null;

  const pendingInbound: CrmLastMessage[] = [];
  for (const message of latestFirst) {
    if (message.direction === 'outbound') break;
    if (message.direction === 'inbound') pendingInbound.push(message);
  }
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
  if (!input.needsReply) return null;
  const inbound = Date.parse(input.lastInboundAt ?? '');
  const outbound = Date.parse(input.lastOutboundAt ?? '');
  const latest = Date.parse(input.lastMessageAt ?? '');
  if (!Number.isFinite(inbound) || !Number.isFinite(latest) || latest !== inbound
    || (Number.isFinite(outbound) && outbound >= inbound)) return null;
  const preview = input.preview?.trim() ?? '';
  if (!preview) return null;
  const normalized = preview.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ');
  if (/^\[(?:figurinha|sticker|reacao|reaction)\]$/.test(normalized)
    || /^(?:[\p{Extended_Pictographic}\uFE0F\u200D\p{Emoji_Modifier}\s])+$/u.test(preview)
    || /^(?:obrigad[oa](?: pela atencao)?|tchau|ate mais|ate logo|boa noite|bom dia|ok|valeu)[.! ]*$/.test(normalized)) {
    return 'Possível interação social — conferir mensagens anteriores antes de decidir.';
  }
  if (/^(?:\[(?:mensagem automatica|resposta automatica)\]|(?:mensagem|resposta) automatica(?:[.: -]|$))/.test(normalized)) {
    return 'Possível resposta automática — conferir contexto e obrigação.';
  }
  if (/\b(?:ganhe dinheiro|ganhar dinheiro|renda extra|ganhe r\$)\b/.test(normalized)
    && /https?:\/\/|www\./i.test(preview)) {
    return 'Possível spam — conferir sem abrir o link.';
  }
  if (/\b(?:assunto pessoal|conversa pessoal|mensagem pessoal)\b/.test(normalized)) {
    return 'Possível assunto pessoal — conferir contexto.';
  }
  return null;
}
