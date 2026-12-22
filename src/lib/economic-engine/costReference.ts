// Shared source selection only. Each block retains its own incidence, coverage,
// and treatment of historical references. No inventory valuation or write.
export type ReferenceSource = 'latest_purchase' | 'variant_override' | 'product_cost' | 'missing';
export type ReferenceCandidate = {
  source: Exclude<ReferenceSource, 'missing'>;
  unitCost: number;
  occurredAt?: string | null;
  sourceId?: string | null;
};
export type ReferenceCandidates = {
  latestPurchase?: ReferenceCandidate | null;
  variantOverride?: ReferenceCandidate | null;
  productCost?: ReferenceCandidate | null;
};
export function resolveCostReference(candidates: ReferenceCandidates) {
  const found = [candidates.latestPurchase, candidates.variantOverride, candidates.productCost]
    .find(candidate => candidate && Number.isFinite(candidate.unitCost) && candidate.unitCost > 0);
  return found ?? { source: 'missing' as const, unitCost: null, sourceId: null, occurredAt: null };
}
function positive(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}
// Input identity must be validated by the caller. A master price is not a
// reference for a different physical unit. No conversion is inferred here.
export function catalogCostCandidates(input: {
  productId: string;
  variantId: string | null;
  unit: string | null | undefined;
  masterUnit: string | null | undefined;
  masterCost?: unknown;
  variantCost?: unknown;
}): Pick<ReferenceCandidates, 'variantOverride' | 'productCost'> {
  const override = input.unit && input.variantId ? positive(input.variantCost) : null;
  const stored = input.unit && input.unit === input.masterUnit ? positive(input.masterCost) : null;
  return {
    variantOverride: override !== null ? { source:'variant_override', unitCost:override, sourceId:input.variantId } : null,
    productCost: stored !== null ? { source:'product_cost', unitCost:stored, sourceId:input.productId } : null,
  };
}
