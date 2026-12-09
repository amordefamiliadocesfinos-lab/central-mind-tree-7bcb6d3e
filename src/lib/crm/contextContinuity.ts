/** L01.2 — leitura complementar, não consolida conversas nem muda o destinatário. */
export interface CrmContinuityConversation {
  id: string;
  contact_id?: string | null;
  channel?: string | null;
  platform_id?: string | null;
  contact_handle?: string | null;
}
export interface CrmContinuityMessage {
  conversationId: string;
  direction: 'inbound' | 'outbound';
  content: string;
  createdAt: string;
}
const phone = (value: unknown) => {
  const text = String(value ?? '').trim();
  if (!/^\+?[\d ()-]+$/.test(text)) return '';
  const digits = text.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 ? digits : '';
};
export function isVerifiedCrmContinuityConversation(active: CrmContinuityConversation, candidate: CrmContinuityConversation): boolean {
  if (!active.contact_id || active.contact_id !== candidate.contact_id || !active.channel || active.channel !== candidate.channel) return false;
  if (active.id === candidate.id) return true;
  if (active.platform_id && candidate.platform_id && active.platform_id !== candidate.platform_id) return false;
  if (active.channel !== 'whatsapp') return Boolean(active.platform_id && active.platform_id === candidate.platform_id && active.contact_handle && active.contact_handle === candidate.contact_handle);
  const a = phone(active.contact_handle), b = phone(candidate.contact_handle);
  // Legado sem platform_id: somente mesmo cadastro, canal e número exato.
  // Nunca equiparar duas plataformas identificadas e distintas.
  return Boolean(a && a === b);
}
export function selectCrmContinuityMessages(rows: CrmContinuityMessage[], activeId: string, current: {content:string;createdAt:string;direction:string}[], anchor: string): CrmContinuityMessage[] {
  const anchorMs = Date.parse(anchor);
  if (!Number.isFinite(anchorMs)) return [];
  const cutoff = anchorMs - 30 * 86400000;
  const currentKeys = new Set(current.map(m => m.direction+'|'+m.createdAt+'|'+m.content));
  const seen = new Set<string>();
  return rows.filter(m => {
    const at = Date.parse(m.createdAt), key=m.conversationId+'|'+m.direction+'|'+m.createdAt+'|'+m.content;
    if (!Number.isFinite(at) || at < cutoff || at > anchorMs || !m.content.trim() || seen.has(key)) return false;
    if (m.conversationId === activeId && currentKeys.has(m.direction+'|'+m.createdAt+'|'+m.content)) return false;
    seen.add(key); return true;
  }).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,12).reverse();
}
