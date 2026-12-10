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

/** S4.3: contextual triage executes automatically, but its result is local and
 * advisory. Never infer that a CRM obligation or reply flag can be cleared. */
export function classifyCrmConfirmationContext(input:{
  latestFirst:readonly {direction:string|null;message_type:string|null;content?:string|null;created_at?:string|null}[];
  lastInboundAt:string|null;lastOutboundAt:string|null;hasVisibleCommitment:boolean;
}):'confirmation_review'|'keep_attention' {
  const [last,previous]=input.latestFirst;
  if(input.hasVisibleCommitment || !last || !previous || last.direction!=='inbound'
    || previous.direction!=='outbound' || last.message_type!=='text' || previous.message_type!=='text'
    || !input.lastInboundAt || !input.lastOutboundAt
    || !Number.isFinite(Date.parse(input.lastInboundAt)) || !Number.isFinite(Date.parse(input.lastOutboundAt))
    || Date.parse(last.created_at??'')!==Date.parse(input.lastInboundAt)
    || Date.parse(previous.created_at??'')!==Date.parse(input.lastOutboundAt)
    || Date.parse(input.lastInboundAt)<=Date.parse(input.lastOutboundAt)) return 'keep_attention';
  // Only literal farewell/thanks combinations, not statements that merely
  // contain a cordial word. The existing contextual AI remains authoritative
  // for the reply suggestion; this does not impersonate its output.
  const closure=(previous.content??'').trim().normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  return isCrmSimpleConfirmationPreview(last.content??'')
    && /^(?:obrigad[oa]|muito obrigad[oa]|valeu|ate logo|ate mais|tchau)(?:[.! ,]+(?:obrigad[oa]|ate logo|ate mais|tchau))?[.! ]*$/.test(closure)
    ? 'confirmation_review':'keep_attention';
}

/** Activation candidate: availability is compiled in, actual execution requires
 * explicit session opt-in and the separately authorized database EXECUTE grant. */
export const CRM_PERSISTENT_CONFIRMATION_ENABLED:boolean = true;
export type CrmConfirmationExecution = 'recorded'|'already_recorded'|'not_eligible'|'unavailable'|'disabled';
/** Existing contextual flow delegates persistence to the installed atomic RPC.
 * No retries, optimistic state, or independent queue. */
export async function executeCrmContextualConfirmation(input:{
  enabled:boolean;admin:boolean;current:()=>boolean;classification:'confirmation_review'|'keep_attention'|'unavailable';
  conversationId:string;messageId:string|null;
  write:(conversationId:string,messageId:string)=>Promise<unknown>;
}):Promise<CrmConfirmationExecution>{
  if(!input.enabled||!input.admin)return 'disabled';
  if(!input.current()||input.classification!=='confirmation_review'||!input.conversationId||!input.messageId)return 'not_eligible';
  try {
    const result=await input.write(input.conversationId,input.messageId);
    return result==='recorded'||result==='already_recorded'||result==='not_eligible'?result:'unavailable';
  }catch{return 'unavailable'}
}
