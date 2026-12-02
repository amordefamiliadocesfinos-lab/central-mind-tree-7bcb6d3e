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
