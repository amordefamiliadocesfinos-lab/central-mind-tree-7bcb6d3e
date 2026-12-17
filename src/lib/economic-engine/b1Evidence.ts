import { acquisitionReference, type Acquisition } from '../financial/industrialEvidence';
import { buildB1Components, resolveB1Cost, type B1BomLine, type B1LossMode, type B1Process } from './b1';
import { composeEconomicResult } from './composer';
import type { EconomicComponent } from './domain';

export type B1EvidenceBom = {
  id: string;
  component_id: string;
  variant_id: string | null;
  product_variant_id: string | null;
  qty_per_unit: number;
  component?: { id: string; name: string; category: string | null; unit: string | null; cost: number | null } | null;
  component_variant?: { id: string; variant_name: string; unit: string | null; cost_override: number | null } | null;
};
export type B1EvidenceProcess = {
  id: string; process_id: string; cost_per_unit: number | null; is_active: boolean;
  process?: { id: string; name: string } | null;
};

function positive(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

// Map source facts once. The existing B1 and composer remain the calculation authorities.
export function resolveB1Evidence(input: {
  productId: string; variantId: string | null; bom: B1EvidenceBom[];
  processes: B1EvidenceProcess[]; purchases: Acquisition[];
  cutoff: string; lossMode: B1LossMode;
}) {
  const relevantBom = input.bom.filter(line => line.product_variant_id === input.variantId);
  const bomLines: B1BomLine[] = relevantBom.map(line => {
    const identityValid = line.component?.id === line.component_id &&
      (!line.variant_id || line.component_variant?.id === line.variant_id);
    const unit = identityValid ? line.component_variant?.unit ?? line.component?.unit ?? null : null;
    const reference = unit ? acquisitionReference(input.purchases, line.component_id, line.variant_id, unit, input.cutoff) : null;
    const override = unit && line.variant_id ? positive(line.component_variant?.cost_override) : null;
    const stored = unit && unit === line.component?.unit ? positive(line.component?.cost) : null;
    return {
      id: line.id, componentId: line.component_id, componentVariantId: line.variant_id,
      componentName: line.component?.name ?? 'Componente',
      componentVariantName: line.component_variant?.variant_name ?? null,
      category: line.component?.category ?? null, unit, qtyPerUnit: Number(line.qty_per_unit) || 0,
      latestPurchase: reference ? { source: 'latest_purchase', unitCost: reference.cost, sourceId: reference.sourceId,
        occurredAt: input.purchases.find(p => p.id === reference.sourceId)?.order?.billed_at ?? null } : null,
      variantOverride: override !== null ? { source: 'variant_override', unitCost: override, sourceId: line.variant_id } : null,
      productCost: stored !== null ? { source: 'product_cost', unitCost: stored, sourceId: line.component_id } : null,
    };
  });
  const processes: B1Process[] = input.processes.map(row => ({
    id: row.id, processId: row.process_id, processName: row.process?.name ?? 'Processo',
    costPerUnit: row.cost_per_unit === null ? null : Number(row.cost_per_unit), isActive: row.is_active,
  }));
  const components = buildB1Components({ productId: input.productId, variantId: input.variantId, bomLines, processes, lossMode: input.lossMode });
  if (!bomLines.length) {
    const key = 'b1:missing-bom:' + input.productId + ':' + (input.variantId ?? 'base');
    components.push({ id: key, economicKey: key, block: 'B1', subcategory: 'B1.1', itemName: 'Composição física não cadastrada',
      amount: null, currency: 'BRL', numericNature: 'FUTURE_UNDEFINED', costState: 'APPLICABLE_VALUE_PENDING',
      knowledgeState: 'UNKNOWN', incidence: 'I-U', sourceDomain: 'Produto/Operações', sourceEntity: 'product_components' });
  }
  const composition = composeEconomicResult({ components });
  const b1 = composition.blocks.B1;
  const counted = new Set(b1.countedComponentIds);
  const byId = new Map(components.map(row => [row.id, row]));
  const lines = bomLines.map(line => {
    const resolved = resolveB1Cost(line);
    const component = byId.get('b1:bom:' + line.id);
    return { line, resolved, component, counted: !!component && counted.has(component.id) };
  });
  const subtotal = (test: (row: EconomicComponent) => boolean) =>
    composeEconomicResult({ components: components.filter(row => counted.has(row.id) && test(row)) }).blocks.B1.knownNetAmount;
  return { components, composition, lines,
    materials: subtotal(row => row.subcategory === 'B1.1' || row.subcategory === 'B1.2'),
    processes: subtotal(row => row.subcategory === 'B1.3'),
    operationalCfu: b1.knownNetAmount, completeCfu: b1.amount,
    warning: b1.completeness === 'COMPLETE' ? null : 'CFU operacional usa somente componentes conhecidos; há pendências explícitas no B1.',
  };
}
