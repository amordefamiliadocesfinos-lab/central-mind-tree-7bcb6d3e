import type { Acquisition } from '../financial/industrialEvidence';

export type PurchaseEvidence = Omit<Acquisition, 'order'> & {
  purchase_presentation_id: string | null;
  purchase_unit_label: string;
  ordered_purchase_qty: number;
  presentation_snapshot: { name?: string; is_approximate?: boolean } | null;
  order: (NonNullable<Acquisition['order']> & {
    id: string;
    internal_purchase_number: string;
    ordered_at: string | null;
    expected_at: string | null;
    supplier_contact_id: string;
    supplier: { name: string } | null;
  }) | null;
};

const OPEN_STATES = new Set(['confirmado', 'em_transito', 'parcialmente_recebido']);

// This is a projection of actual negotiated orders, not another price suggestion
// policy. Purchases' get_purchase_price_reference remains the supplier-specific
// suggestion authority. Never choose a quote, price forecast or stock quantity here.
export function openPurchaseEvidence(rows: PurchaseEvidence[], productId: string, variantId: string | null, unit: string, cutoff: string) {
  const at = Date.parse(cutoff);
  if (!unit || !Number.isFinite(at)) return [];
  return rows.filter(row => {
    const order = row.order;
    if (!order || !OPEN_STATES.has(order.status) || row.product_id !== productId || row.variant_id !== variantId || row.stock_unit_label !== unit) return false;
    const price = Number(row.unit_price), factor = Number(row.conversion_factor), qty = Number(row.ordered_purchase_qty);
    if (!row.purchase_presentation_id || !row.purchase_unit_label || !Number.isFinite(price) || price <= 0 || !Number.isFinite(factor) || factor <= 0 || !Number.isFinite(price / factor) || !Number.isFinite(qty) || qty <= 0) return false;
    // Unknown dates are not invented from created_at. They are disclosed, not ranked as newest.
    return !order.ordered_at || (Number.isFinite(Date.parse(order.ordered_at)) && Date.parse(order.ordered_at) <= at);
  }).sort((a, b) => {
    const date = (r: PurchaseEvidence) => r.order?.ordered_at ? Date.parse(r.order.ordered_at) : -Infinity;
    return (date(b) - date(a)) || a.id.localeCompare(b.id);
  });
}

export function purchaseEvidenceDateState(expectedAt: string | null, today: string) {
  if (!expectedAt || !/^\d{4}-\d{2}-\d{2}$/.test(expectedAt)) return 'sem_previsao';
  return expectedAt < today ? 'previsao_vencida' : 'previsao_registrada';
}
