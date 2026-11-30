/**
 * CRM B3 — sinal consultivo de possível mensagem repetida.
 * Sem bloqueio, sem writer, sem regra de campanha, sem envio e sem estado remoto.
 */
export interface CrmRecentOutboundMessage {
  sender?: string | null;
  content?: string | null;
  created_at?: string | null;
  message_type?: string | null;
}

/** Só aponta duplicação textual exata recente; conteúdo parecido não é prova. */
export function isRecentIdenticalCrmOutbound(
  draft: string,
  messages: readonly CrmRecentOutboundMessage[],
  now: Date = new Date(),
): boolean {
  const normalized = draft.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  if (normalized.length < 12) return false; // saudação curta não gera ruído
  const recent = messages.filter(m => {
    if (m.sender !== 'agent' || (m.message_type && m.message_type !== 'text')) return false;
    const ms = Date.parse(String(m.created_at ?? ''));
    const diff = now.getTime() - ms;
    return Number.isFinite(ms) && diff >= 0 && diff <= 24 * 60 * 60 * 1000;
  });
  return recent.some(m =>
    String(m.content ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR') === normalized);
}
