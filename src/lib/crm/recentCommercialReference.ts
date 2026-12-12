/** R02: only evidence from the already loaded current conversation.
 * A mention is NOT a verified commitment; no drafting, send or writer here.
 */
export interface CommercialReferenceMessage {
  id: string;
  conversation_id: string;
  sender: string;
  content?: string | null;
  created_at?: string | null;
  source?: string | null;
  message_type?: string | null;
  delivery_status?: string | null;
}
export type CommercialReferenceKind = 'data/prazo' | 'valor/condição' | 'quantidade';
export function commercialReferenceKinds(text: string): CommercialReferenceKind[] {
  const value = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const kinds: CommercialReferenceKind[] = [];
  if (/\b(?:segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha|hoje|prazo|entrega|retirada)\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b|\b\d{1,2}(?::\d{2}|h\d{0,2})\b/u.test(value)) kinds.push('data/prazo');
  if (/\br\$\s*\d|\b\d+(?:[.,]\d+)?\s*(?:reais|%|por cento)|\b(?:preco|valor|desconto|frete|parcelas?|pagamento|condic(?:ao|oes))\b/u.test(value)) kinds.push('valor/condição');
  if (/\b\d+(?:[.,]\d+)?\s*(?:unidades?|un|trufas?|alfajores?|caixas?|pacotes?|kits?|kg|quilos?|gramas?)\b|\bquantidade\b/u.test(value)) kinds.push('quantidade');
  return kinds;
}
export function recentCommercialReferences(
  messages: readonly CommercialReferenceMessage[],
  conversationId: string | null,
  draft: string,
): { message: CommercialReferenceMessage; kinds: CommercialReferenceKind[] }[] {
  if (!conversationId || !draft.trim()) return [];
  const found: { message: CommercialReferenceMessage; kinds: CommercialReferenceKind[] }[] = [];
  const covered = new Set<CommercialReferenceKind>();
  const latest = messages.filter(m => m.conversation_id === conversationId && m.sender === 'agent'
    && m.message_type === 'text' && ['crm','mobile','provider','legacy'].includes(m.source ?? '')
    && ['sent','delivered','read'].includes(m.delivery_status ?? '')
    && Number.isFinite(Date.parse(m.created_at ?? '')) && Boolean(m.content?.trim()))
    .sort((a,b) => Date.parse(b.created_at!) - Date.parse(a.created_at!) || b.id.localeCompare(a.id));
  for (const message of latest) {
    const kinds = commercialReferenceKinds(message.content ?? '').filter(k => !covered.has(k));
    if (!kinds.length) continue;
    kinds.forEach(k => covered.add(k));
    found.push({ message, kinds });
    if (covered.size === 3) break;
  }
  return found;
}


/** Recognize a narrow proposal revision in the active thread. The original
 * text is a reference, not proof of delivery, acceptance or a binding price. */
export function currentCrmProposalRevision(
  messages:readonly {direction:string;content:string;createdAt:string;contentAvailability?:string}[],
):{kind:'composition'|'retain_value';previous:string;requested:string}|null{
  const last=messages.at(-1),previous=messages.at(-2);
  if(!last||!previous||last.direction!=='inbound'||previous.direction!=='outbound'
    ||last.contentAvailability==='audio_untranscribed'||previous.contentAvailability==='audio_untranscribed')return null;
  const at=Date.parse(last.createdAt),priorAt=Date.parse(previous.createdAt);
  if(!Number.isFinite(at)||!Number.isFinite(priorAt)||priorAt>at||at-priorAt>30*86400000)return null;
  const norm=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
  const quote=norm(previous.content),request=norm(last.content);
  if(!/\b(?:total|orcamento|proposta)\b/.test(quote)||!/\br\$\s*\d/.test(quote)
    ||!/\b(?:trufas?|alfajor(?:es)?|chocoim|caseirinho|torrao|pe de moca)\b/.test(quote))return null;
  // A message reporting a completed/confirmed order is not a quote.
  if(/\b(?:pagamento confirmado|pedido confirmado|pedido pago|pedido enviado|ja foi pago|pedido entregue|pedido cancelado)\b|\bped-\d{5,12}\b/.test(quote))return null;
  if(/^(?:e\s+)?(?:voce\s+)?(?:mantem|pode manter|consegue manter)\s+(?:o mesmo|esse|este|o)\s+(?:valor|preco|total)\s*[?.!]*$/.test(request)){
    return {kind:'retain_value',previous:previous.content,requested:last.content};
  }
  // Exact quantities and familiar family/presentation labels, not a generic
  // "retirar" (which may mean pickup), or an inferred change from a question.
  const product=String.raw`(?:trufas?(?:\s+(?:30|40)\s*g)?|alfajor(?:es)?(?:\s+60\s*g)?|chocoim(?:\s+34\s*g)?|caseirinho(?:\s+32\s*g)?|torrao(?:\s+70\s*g)?|pe de moca(?:\s+35\s*g)?)`;
  const line=String.raw`[1-9]\d{0,5}\s+(?:(?:unidades?|bandejas?|caixas?|kits?|displays?)\s+de\s+)?${product}`;
  const change=new RegExp(String.raw`^(?:(?:e\s+)?se\s+(?:forem|fossem)|(?:pode|consegue|podemos)\s+(?:mudar|alterar|trocar)\s+para|(?:quero|vamos)\s+(?:mudar|alterar|trocar)\s+para|(?:pode|consegue|quero)\s+acrescentar)\s+${line}(?:\s*,?\s*quanto\s+(?:fica|ficaria))?\s*[?.!]*$`);
  const remove=new RegExp(String.raw`^(?:pode|consegue|quero)\s+(?:retirar|remover)\s+${line}\s+da\s+proposta\s*[?.!]*$`);
  if(change.test(request)||remove.test(request))return {kind:'composition',previous:previous.content,requested:last.content};
  return null;
}
