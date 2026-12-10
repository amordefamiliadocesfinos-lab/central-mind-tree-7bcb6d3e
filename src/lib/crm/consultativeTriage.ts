import { hasCrmUnansweredLatestInbound } from './socialEventReview';

export function isCrmSimpleConfirmationPreview(value:string):boolean {
  return /^(?:👍|👌|✅|🙏)(?:\uFE0F|[🏻-🏿])?$/u.test(value.trim());
}

/** S4.2: preliminary classification of loaded queue rows, not a decision to close. */
export function classifyCrmQueueConfirmation(input:{
  preview:string|null;needsReply:boolean;lastInboundAt:string|null;lastOutboundAt:string|null;lastMessageAt:string|null;
  commercialEligible:boolean;hasVisibleCommitment:boolean;
}):'review_candidate'|'keep_commitment'|null {
  if (!input.commercialEligible || !input.needsReply || !hasCrmUnansweredLatestInbound(input)
    || !input.lastOutboundAt || !Number.isFinite(Date.parse(input.lastOutboundAt))
    || !isCrmSimpleConfirmationPreview(input.preview??'')) return null;
  return input.hasVisibleCommitment?'keep_commitment':'review_candidate';
}

/** S4.1: only a local review hint, never a decision to remove a contact from the queue. */
export function isCrmSimpleConfirmationCandidate(input:{
  inbound:string;previousOutbound:string;noReplySuggested:boolean;hasOpenCommitment:boolean;hasNewResult:boolean;
}):boolean {
  // Deliberately narrow: emoji alone is not proof of agreement or closure.
  return input.noReplySuggested && !input.hasOpenCommitment && !input.hasNewResult
    && isCrmSimpleConfirmationPreview(input.inbound)
    && /\b(?:obrigad[oa]|agrade[cç]o|combinado|confirmado|at[eé] logo|bom dia|boa tarde|boa noite)\b/iu.test(input.previousOutbound)
    && !/[?？]/u.test(input.previousOutbound)
    && !/\b(?:pix|pagar|pagamento|pedido|entrega|prazo|frete|pre[cç]o|valor|enviar|envio|amanh[aã]|retorno|retornar|aguard\w*|pendente|promet\w*|vou|iremos|precis\w*|confirmar|falta|faltam)\b/iu.test(input.previousOutbound);
}
