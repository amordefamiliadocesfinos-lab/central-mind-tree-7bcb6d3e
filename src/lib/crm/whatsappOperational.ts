import { buildWhatsAppUrl } from '@/lib/whatsapp';

export const META_CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Janela operacional da Meta para mensagem livre. O servidor continua sendo a
 * autoridade final; esta função existe para a UX antecipar uma tentativa que
 * já sabemos que será recusada.
 */
export function isMetaCustomerServiceWindowOpen(
  lastInboundAt: string | null | undefined,
  now = Date.now(),
): boolean {
  if (!lastInboundAt) return false;
  const inboundAt = Date.parse(lastInboundAt);
  if (!Number.isFinite(inboundAt)) return false;
  const elapsed = now - inboundAt;
  return elapsed >= 0 && elapsed <= META_CUSTOMER_SERVICE_WINDOW_MS;
}

/**
 * Alias operacional do CRM. A identidade/normalização do telefone permanece
 * sob a fonte canônica compartilhada em `@/lib/whatsapp`.
 */
export function getWhatsAppContactUrl(handle: string | null | undefined): string | null {
  return buildWhatsAppUrl(handle);
}

/** C4: texto educativo; não concede permissão de envio externo. */
export const CRM_EXTERNAL_WHATSAPP_NOTICE = 'Abrir o WhatsApp é uma navegação externa: não registra envio no CRM nem dispensa consentimento, opt-out e regras do canal.';

/** F03: descriptive state only. Send eligibility remains the existing authority. */
export function getMetaWindowPresentation(lastInboundAt: string | null | undefined, now = Date.now()) {
  const inbound = Date.parse(lastInboundAt ?? '');
  const unknown = !Number.isFinite(inbound) || !Number.isFinite(now) || inbound > now;
  const open = !unknown && isMetaCustomerServiceWindowOpen(lastInboundAt, now);
  return {
    state: unknown ? 'unknown' as const : open ? 'open' as const : 'closed' as const,
    remainingMs: open ? Math.max(0, inbound + META_CUSTOMER_SERVICE_WINDOW_MS - now) : null,
  };
}
/** Compare evidence for the same known conversation; never override its send guard. */
export function hasMetaWindowEvidenceMismatch(projected: string | null | undefined, observed: string | null | undefined): boolean {
  if (projected === undefined || observed === undefined) return false;
  const normalize = (value: string | null) => { const ms = Date.parse(value ?? ''); return Number.isFinite(ms) ? ms : null; };
  return normalize(projected) !== normalize(observed);
}
