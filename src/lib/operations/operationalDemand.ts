/** Shared operational demand rule, extracted from the MRP. It is planning, not a reservation. */
export function isPendingOperationalDemand(order: {status: string | null; operational_status: string | null}): boolean {
  return !['cancelado', 'concluido', 'entregue'].includes(order.status ?? '')
    && !['finalized', 'finalizado', 'concluido', 'cancelado'].includes(order.operational_status ?? '');
}
export const physicalIdentityKey = (productId: string, variantId: string | null) => `${productId}:${variantId ?? '__simple__'}`;
