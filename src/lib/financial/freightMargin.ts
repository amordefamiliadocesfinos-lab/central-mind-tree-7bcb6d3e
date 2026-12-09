/** Diferença logística em centavos. Custo ausente não é custo zero. */
export function freightMargin(charged: number, cost: number | null | undefined): number | null {
  if (cost == null || !Number.isFinite(charged) || !Number.isFinite(cost) || charged < 0 || cost < 0) return null;
  return (Math.round(charged * 100) - Math.round(cost * 100)) / 100;
}
