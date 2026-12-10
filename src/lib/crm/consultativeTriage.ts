/** S4.1: only a local review hint, never a decision to remove a contact from the queue. */
export function isCrmSimpleConfirmationCandidate(input:{
  inbound:string;previousOutbound:string;noReplySuggested:boolean;hasOpenCommitment:boolean;hasNewResult:boolean;
}):boolean {
  // Deliberately narrow: emoji alone is not proof of agreement or closure.
  return input.noReplySuggested && !input.hasOpenCommitment && !input.hasNewResult
    && /^(?:👍|👌|✅|🙏)(?:\uFE0F|[🏻-🏿])?$/u.test(input.inbound.trim())
    && /\b(?:obrigad[oa]|agrade[cç]o|combinado|confirmado|at[eé] logo|bom dia|boa tarde|boa noite)\b/iu.test(input.previousOutbound)
    && !/[?？]/u.test(input.previousOutbound)
    && !/\b(?:pix|pagar|pagamento|pedido|entrega|prazo|frete|pre[cç]o|valor|enviar|envio|amanh[aã]|retorno|retornar|aguard\w*|pendente|promet\w*|vou|iremos|precis\w*|confirmar|falta|faltam)\b/iu.test(input.previousOutbound);
}
