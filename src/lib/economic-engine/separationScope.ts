import type { SeparationSourceItem } from '../orders/separationDisplay';

export function separationEconomicScope(items: readonly SeparationSourceItem[]) {
  // First pilot: one exact physical line and one verified commercial presentation.
  // Never cost each child of a mixed kit or repeat B3 on each order item.
  if (items.length !== 1 || items[0]?.commercial_group_id) return { ready:false as const, reason:'Pedido composto ou multilinha: incidência e agrupamento econômico ainda precisam de homologação.' };
  const item=items[0];
  const q=Number(item.commercial_quantity), factor=Number(item.commercial_conversion_factor), physical=Number(item.quantity);
  if (!item.product_id || !item.commercial_presentation_id || !item.physical_unit_label || !Number.isSafeInteger(q) || q<=0 || !Number.isFinite(factor) || factor<=0 || !Number.isFinite(physical) || physical<=0 || Math.abs(q*factor-physical)>0.000001) return { ready:false as const, reason:'Apresentação, unidade ou conversão não comprovada no pedido.' };
  return {ready:true as const,productId:item.product_id,variantId:item.variant_id??null,presentationId:item.commercial_presentation_id,commercialQuantity:q,physicalQuantity:physical,physicalUnit:item.physical_unit_label};
}
