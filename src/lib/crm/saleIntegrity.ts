import type { CommercialSaleDraftLine } from '@/lib/orders/commercialSaleDraft';

/** A confirmed discount belongs to the specific commercial composition and freight. */
export function getSaleDiscountBasis(lines: readonly CommercialSaleDraftLine[], freight: number): string {
  return JSON.stringify([freight, lines.map(line => [
    line.product_id, line.variant_id ?? null, line.commercial_presentation?.id ?? null,
    line.commercial_presentation?.conversion_factor ?? null,
    line.commercial_quantity, line.quantity, line.unit_price, line._unit_price_text ?? null,
  ])]);
}

/** A target above the gross amount cannot be represented by a nonnegative discount. */
export function discountForNegotiatedTotal(subtotal: number, shipping: number, target: string): number | null {
  if (!target.trim()) return null;
  const cents = [subtotal, shipping, Number(target)].map(value => Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : NaN);
  if (!cents.every(Number.isSafeInteger)) return null;
  const [base, freight, agreed] = cents;
  const gross = base + freight;
  if (!Number.isSafeInteger(gross) || agreed > gross) return null;
  return (gross - agreed) / 100;
}

export function isSaleDiscountReviewRequired(basis: string | null, current: string, subtotal: number, shipping: number, target: string, discount: number): boolean {
  if (basis !== null && basis !== current) return true;
  if (!target.trim()) return false;
  const expected = discountForNegotiatedTotal(subtotal, shipping, target);
  return expected === null || !Number.isFinite(discount) || Math.round(expected * 100) !== Math.round(discount * 100);
}

/** Eligibility is identity based. The caller must also verify the actual order
 * and exact contact/history row; no time-window or textual inference. */
export function canReconcileManualOrderResult(metadata: unknown, conversationId: string, verifiedOrderId: string): boolean {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) || !conversationId || !verifiedOrderId) return false;
  const m = metadata as Record<string, unknown>;
  return m.source === 'inbox_canonical_result' && m.result_code === 'CRM-RES-021'
    && m.conversation_id === conversationId && m.selection_origin === 'manual'
    && (m.order_id == null || m.order_id === verifiedOrderId);
}
