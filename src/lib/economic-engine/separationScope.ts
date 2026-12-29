import type { SeparationSourceItem } from '../orders/separationDisplay';

export type EconomicKitPresentation = {
  id: string;
  product_id: string;
  variant_id: string | null;
  is_active: boolean;
  composition_mode: string;
  commercial_unit_label: string;
  conversion_factor: number;
  components: readonly { product_id: string; variant_id: string; quantity: number }[];
};

const whole = (n: number) => Number.isSafeInteger(n) && n > 0;
const positive = (n: number) => Number.isFinite(n) && n > 0;
const match = (a: number, b: number) => Math.abs(a - b) <= 0.000001;
const label = (s: string | null | undefined) => s?.trim().toLowerCase() ?? '';
const pending = (reason: string) => ({ ready: false as const, reason });

export function separationEconomicKitId(items: readonly SeparationSourceItem[]): string | null {
  const first = items[0];
  // A single physical line can be a canonical composite of identical articles.
  // Keep the group only as a candidate; separationEconomicScope validates the entire kit below.
  if (!first?.commercial_group_id || !first.commercial_presentation_id) return null;
  return items.every(i => i.commercial_group_id === first.commercial_group_id
    && i.commercial_presentation_id === first.commercial_presentation_id) ? first.commercial_presentation_id : null;
}

export function separationEconomicScope(items: readonly SeparationSourceItem[], kit?: EconomicKitPresentation | null) {
  const item = items[0];
  if (!item) return pending('Pedido sem itens para consulta econômica.');
  const q = Number(item.commercial_quantity);

  if (items.length === 1 && !item.commercial_group_id) {
    const factor = Number(item.commercial_conversion_factor), physical = Number(item.quantity);
    if (!item.product_id || !item.commercial_presentation_id || !item.physical_unit_label || !whole(q)
      || !positive(factor) || !positive(physical) || !match(q * factor, physical)) {
      return pending('Apresentação, unidade ou conversão não comprovada no pedido.');
    }
    return { ready: true as const, kind: 'single' as const, productId: item.product_id,
      variantId: item.variant_id ?? null, presentationId: item.commercial_presentation_id,
      commercialQuantity: q, physicalQuantity: physical, physicalUnit: item.physical_unit_label };
  }

  const kitId = separationEconomicKitId(items);
  if (!kitId) return pending('Pedido com mais de um grupo, ou kit incompleto: apuração conjunta pendente.');
  if (!kit || kit.id !== kitId || !kit.is_active || kit.composition_mode !== 'composite'
    || kit.product_id !== item.product_id || !label(kit.commercial_unit_label)) {
    return pending('A apresentação composta não está confirmada no cadastro.');
  }

  // One complete group of variants of the same product. Whole units and whole grams
  // are distinct native grains; no unit conversion or cross-grain summation is inferred.
  const physicalUnit = label(item.physical_unit_label);
  if (physicalUnit !== 'un' && physicalUnit !== 'g') {
    return pending('Unidade física da apresentação composta fora do recorte comprovado.');
  }
  // The catalog must confirm each variant and its quantity per kit, not just the total.
  const expected = new Map<string, number>();
  for (const c of kit.components) {
    const units = Number(c.quantity);
    if (c.product_id !== kit.product_id || !c.variant_id || expected.has(c.variant_id) || !whole(units)) {
      return pending('Composição cadastrada fora do recorte do piloto de kits.');
    }
    expected.set(c.variant_id, units);
  }
  const unitsPerKit = [...expected.values()].reduce((sum, n) => sum + n, 0);
  if (!whole(q) || expected.size !== items.length || !whole(unitsPerKit)
    || Number(kit.conversion_factor) !== unitsPerKit || !whole(unitsPerKit * q)
    || new Set(items.map(i => i.id)).size !== items.length || items.some(i => !i.id)) {
    return pending('A composição do kit não confere com o pedido.');
  }

  const variants = new Set<string>();
  for (const i of items) {
    const variant = i.variant_id;
    const units = variant ? expected.get(variant) : undefined;
    if (!variant || variants.has(variant) || units === undefined || i.product_id !== kit.product_id
      || Number(i.commercial_quantity) !== q || Number(i.commercial_conversion_factor) !== units
      || Number(i.quantity) !== units * q || label(i.physical_unit_label) !== physicalUnit
      || label(i.commercial_unit_label) !== label(kit.commercial_unit_label)) {
      return pending('As variantes, unidades ou quantidades do kit divergem do cadastro.');
    }
    variants.add(variant);
  }

  return { ready: true as const, kind: 'kit' as const, productId: kit.product_id, variantId: kit.variant_id,
    presentationId: kit.id, commercialQuantity: q, physicalQuantity: unitsPerKit * q,
    physicalUnit, componentVariantIds: [...variants].sort() };
}
