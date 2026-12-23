/**
 * Fonte canônica de equivalência funcional de matérias-primas.
 * A categoria/família comercial não implica substituição automática.
 * O grupo e os vínculos ativos são a única autorização para alternativas.
 * Funções puras; não fazem mutações no banco ou estoque.
 */
export type SupplyGroup = {
  id: string; name: string; comparison_unit: string; is_active: boolean;
};
export type SupplyGroupLink = {
  supply_group_id: string; product_id: string; variant_id: string | null; is_active: boolean;
};
export type SupplyProduct = {
  id: string; name: string; unit: string | null; is_active: boolean;
  deleted_at?: string | null; category?: string | null; is_purchased?: boolean; variation_mode?: string;
};
export type SupplyVariant = {
  id: string; product_id: string; variant_name: string; unit: string | null; is_active: boolean;
};
export type SupplyAlternative = {
  productId: string; variantId: string | null; name: string; unit: string; groupId: string;
};
export type SupplyCatalog = {
  groups: SupplyGroup[]; links: SupplyGroupLink[];
  products: SupplyProduct[]; variants: SupplyVariant[];
};
export function canonicalSupplyAlternatives(catalog: SupplyCatalog, groupId: string): SupplyAlternative[] {
  const group = catalog.groups.find(g => g.id === groupId && g.is_active);
  if (!group || !group.comparison_unit?.trim()) return [];
  const products = new Map(catalog.products.map(p => [p.id, p]));
  const variants = new Map(catalog.variants.map(v => [v.id, v]));
  const seen = new Set<string>();
  const results: SupplyAlternative[] = [];
  for (const link of catalog.links) {
    if (link.supply_group_id !== groupId || !link.is_active) continue;
    const product = products.get(link.product_id);
    if (!product?.is_active || product.deleted_at) continue;
    const variant = link.variant_id ? variants.get(link.variant_id) : null;
    if (link.variant_id && (!variant || !variant.is_active || variant.product_id !== product.id)) continue;
    if (product.variation_mode && product.variation_mode !== (variant ? 'variacoes_fisicas' : 'sem_variacao')) continue;
    const unit = variant?.unit ?? product.unit;
    if (unit !== group.comparison_unit) continue;
    const identity = JSON.stringify([product.id, variant?.id ?? null]);
    if (seen.has(identity)) continue;
    seen.add(identity);
    results.push({
      productId: product.id, variantId: variant?.id ?? null,
      name: product.name + (variant ? ' · ' + variant.variant_name : ''),
      unit, groupId,
    });
  }
  return results.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') ||
    a.productId.localeCompare(b.productId) || (a.variantId ?? '').localeCompare(b.variantId ?? ''));
}
export function validateSupplyGroupLink(input: {
  group: SupplyGroup; product: SupplyProduct; variant?: SupplyVariant | null;
}): string | null {
  const { group, product, variant } = input;
  if (!group.is_active) return 'Grupo inativo';
  if (!product.is_active || product.deleted_at) return 'Produto inativo ou excluído';
  if (variant && (!variant.is_active || variant.product_id !== product.id)) return 'Variante incompatível';
  if (product.variation_mode && product.variation_mode !== (variant ? 'variacoes_fisicas' : 'sem_variacao')) return 'Selecione a identidade física correta';
  if ((variant?.unit ?? product.unit) !== group.comparison_unit) return 'Unidade incompatível com o grupo';
  return null;
}
