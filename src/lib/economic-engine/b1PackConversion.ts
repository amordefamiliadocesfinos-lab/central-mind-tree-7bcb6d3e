import { acquisitionReference, type Acquisition } from '../financial/industrialEvidence';

/**
 * OPE-CAN01 E05.1 — referência consultiva de custo padrão para o B1.
 *
 * Converte o preço de uma caixa lacrada de fornecedor em custo por unidade do
 * componente SOMENTE quando o cadastro existente comprova o vínculo:
 *  - a variante lacrada declara `attributes.source_unit_variant_id` = variante em unidades;
 *  - as duas variantes pertencem ao mesmo produto e estão ativas;
 *  - existe exatamente uma apresentação ativa da variante em unidades (ex.: caixa ≈ 880 un);
 *  - existe apresentação ativa da variante lacrada equivalente a 1 caixa na mesma unidade de compra.
 *
 * Função pura e somente leitura: não converte saldo de estoque, não registra consumo
 * e não altera compras, variantes ou histórico. Sem comprovação, nada é inferido.
 */
export type PackCatalogVariant = {
  id: string; product_id: string; unit: string | null; is_active: boolean;
  attributes: Record<string, unknown> | null;
};
export type PackCatalogPresentation = {
  id: string; product_id: string; variant_id: string | null; conversion_factor: number | string;
  stock_unit_label: string; purchase_unit_label: string; is_active: boolean;
};
export type PackCatalog = { variants: PackCatalogVariant[]; presentations: PackCatalogPresentation[] };

export type PackConversionPendingReason =
  | 'link_missing' | 'identity_mismatch' | 'ambiguous_pack_variant'
  | 'unit_presentation_missing' | 'unit_presentation_ambiguous' | 'pack_presentation_missing';

type PackLink = {
  packVariantId: string; packUnit: string; unitVariantId: string;
  unitPresentationId: string; packPresentationId: string; unitsPerPack: number;
};
export type PackConversion =
  | { state: 'not_applicable' }
  | { state: 'pending'; reason: PackConversionPendingReason; packVariantIds: string[] }
  | ({ state: 'linked_no_purchase' } & PackLink)
  | ({ state: 'converted'; cost: number; packCost: number; sourceId: string } & PackLink);

const SEALED = 'sealed_supplier_box';
const attr = (variant: PackCatalogVariant, key: string) => {
  const value = variant.attributes?.[key];
  return typeof value === 'string' && value ? value : null;
};

export function packConversionReference(input: {
  purchases: Acquisition[]; catalog: PackCatalog; componentId: string;
  unitVariantId: string | null; unit: string; cutoff: string;
}): PackConversion {
  const { catalog, componentId, unitVariantId, unit } = input;
  if (!unitVariantId) return { state: 'not_applicable' };
  const own = catalog.variants.filter(v => v.product_id === componentId);
  const ownIds = new Set(own.map(v => v.id));
  const claims = catalog.variants.filter(v => v.is_active && attr(v, 'source_unit_variant_id') === unitVariantId);
  // Caixa lacrada do mesmo produto sem vínculo declarado válido: nada é inferido.
  const orphans = own.filter(v => v.is_active && attr(v, 'physical_form') === SEALED &&
    !ownIds.has(attr(v, 'source_unit_variant_id') ?? ''));
  if (!claims.length) {
    return orphans.length
      ? { state: 'pending', reason: 'link_missing', packVariantIds: orphans.map(v => v.id).sort() }
      : { state: 'not_applicable' };
  }
  const pending = (reason: PackConversionPendingReason): PackConversion =>
    ({ state: 'pending', reason, packVariantIds: claims.map(v => v.id).sort() });
  const unitVariant = own.find(v => v.id === unitVariantId);
  if (!unitVariant || !unitVariant.is_active || unitVariant.unit !== unit) return pending('identity_mismatch');
  if (claims.some(v => v.product_id !== componentId || attr(v, 'physical_form') !== SEALED || !v.unit || v.unit === unit)) {
    return pending('identity_mismatch');
  }
  if (claims.length > 1) return pending('ambiguous_pack_variant');
  const pack = claims[0]!;
  const packUnit = pack.unit!;
  const active = catalog.presentations.filter(p => p.is_active && p.product_id === componentId);
  const unitPresentations = active.filter(p => p.variant_id === unitVariantId && p.stock_unit_label === unit &&
    Number.isFinite(Number(p.conversion_factor)) && Number(p.conversion_factor) > 1);
  if (!unitPresentations.length) return pending('unit_presentation_missing');
  if (unitPresentations.length > 1) return pending('unit_presentation_ambiguous');
  const unitPresentation = unitPresentations[0]!;
  const packPresentation = active.filter(p => p.variant_id === pack.id && p.stock_unit_label === packUnit &&
    Number(p.conversion_factor) === 1 && p.purchase_unit_label === unitPresentation.purchase_unit_label)
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  if (!packPresentation) return pending('pack_presentation_missing');
  const link: PackLink = {
    packVariantId: pack.id, packUnit, unitVariantId, unitPresentationId: unitPresentation.id,
    packPresentationId: packPresentation.id, unitsPerPack: Number(unitPresentation.conversion_factor),
  };
  // Mesma regra rigorosa de aquisição (recebido + faturado + data de corte), na identidade da caixa.
  const reference = acquisitionReference(input.purchases, componentId, pack.id, packUnit, input.cutoff);
  if (!reference) return { state: 'linked_no_purchase', ...link };
  const cost = reference.cost / link.unitsPerPack;
  if (!Number.isFinite(cost) || cost <= 0) return { state: 'linked_no_purchase', ...link };
  return { state: 'converted', cost, packCost: reference.cost, sourceId: reference.sourceId, ...link };
}

export function packConversionPendingLabel(reason: PackConversionPendingReason) {
  if (reason === 'link_missing') return 'caixa lacrada sem vínculo declarado com a variante em unidades';
  if (reason === 'identity_mismatch') return 'identidade entre caixa lacrada e variante em unidades não comprovada';
  if (reason === 'ambiguous_pack_variant') return 'mais de uma caixa lacrada vinculada à mesma variante';
  if (reason === 'unit_presentation_missing') return 'sem apresentação ativa de caixa em unidades';
  if (reason === 'unit_presentation_ambiguous') return 'mais de uma apresentação ativa de caixa em unidades';
  return 'sem apresentação ativa de 1 caixa lacrada na mesma unidade de compra';
}
