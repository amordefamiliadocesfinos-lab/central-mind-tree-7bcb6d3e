import {r2OriginalContract,r2OriginalProjectedLine} from './shopee-r2-original-p4-contract.mjs';
import { R1_ADAO_ACCOUNT_ID, R1_V16_PROTECTED_MODELS, R1_CP_PRESENTATIONS } from './shopee-rodada1-v16-physical-guard.mjs';
import { MALTO_ADAO_ACCOUNT_ID, MALTO_ADAO_MODELS, MALTO_MD1_PRESENTATION_ID, MALTO_MD2_PRESENTATION_ID } from './shopee-maltodextrina-adao-v14-guard.mjs';
import { GLUCODRY_ADAO_MODELS, GLUCODRY_GD1_PRESENTATION_ID, GLUCODRY_GD2_PRESENTATION_ID, GLUCODRY_ADAO_ACCOUNT_ID } from './shopee-glucodry-adao-v13-guard.mjs';
function nullableText(value) {
  const normalized = String(value ?? '').trim();
  return normalized === '' ? null : normalized;
}

function finiteNumber(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function finitePositive(value) {
  const parsed = finiteNumber(value);
  return parsed !== null && parsed > 0 ? parsed : null;
}

function dateOnly(value) {
  const normalized = nullableText(value);
  if (!normalized) return null;
  const date = new Date(normalized);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function lineUnitPrice(item) {
  const discounted = finiteNumber(item?.discountedUnitPrice);
  if (discounted !== null && discounted >= 0) return discounted;
  const original = finiteNumber(item?.originalUnitPrice);
  if (original !== null && original >= 0) return original;
  return null;
}

// Only proven, current Shopee identities can select a sealed presentation.
// Historical or unrecognized identities never inherit these semantics.
const CURRENT_SEALED_PRESENTATIONS = Object.freeze({
  '58253351845|179728184791':'fe7a5361-d53e-44ba-a340-1ba3079a3b5b',
  '58253351845|179728184792':'99b06603-c353-4ac6-91ae-ec8a94c65600',
  '23899479158|209190157982':'c8b30000-0000-4000-8000-000000000002',
  '23899479158|209190157983':'c8b30000-0000-4000-8000-000000000001',
  '58211774121|199622620371':'a3400000-0000-4000-8000-000000002400',
});
function sealedPresentationId(item, channelAccountId) {
  const key = String(item?.itemId)+'|'+String(item?.modelId);
  if (channelAccountId === GLUCODRY_ADAO_ACCOUNT_ID && Object.hasOwn(GLUCODRY_ADAO_MODELS, key)) {
    return GLUCODRY_ADAO_MODELS[key].kind === 'sealed_sack'
      ? GLUCODRY_GD2_PRESENTATION_ID : GLUCODRY_GD1_PRESENTATION_ID;
  }
  if (channelAccountId === MALTO_ADAO_ACCOUNT_ID && Object.hasOwn(MALTO_ADAO_MODELS, key)) {
    return MALTO_ADAO_MODELS[key].kind === 'sealed_sack'
      ? MALTO_MD2_PRESENTATION_ID : MALTO_MD1_PRESENTATION_ID;
  }
  // CP1 current identities only; model 179728941455 is historical, never aliased.
  if(channelAccountId===R1_ADAO_ACCOUNT_ID && Object.hasOwn(R1_V16_PROTECTED_MODELS,key)){
    const contract=R1_V16_PROTECTED_MODELS[key];
    if(contract.kind==='papelao')return R1_CP_PRESENTATIONS[contract.variant] ?? null;
  }
  return CURRENT_SEALED_PRESENTATIONS[key] ?? null;
}

function buildProjectionLines(item, channelAccountId) {
  if (item?.mappingStatus !== 'recognized' || !Array.isArray(item.components) || item.components.length === 0) {
    return [];
  }

  const commercialUnitPrice = lineUnitPrice(item);
  return item.components.map((component, index) => {
    // For ML1 the sold Shopee kit is Q offers, but the canonical operational
    // presentation is one intact 395g unit. All other models keep Q packages.
    const original = r2OriginalProjectedLine(item,component,channelAccountId);
    const originalReady = original && !original.blocked;
    return {
      productId: nullableText(component.productId),
      variantId: nullableText(component.variantId),
      quantity: originalReady ? original.physicalQuantity : finitePositive(component.physicalQuantity),
      physicalQuantity: originalReady ? original.physicalQuantity : finitePositive(component.physicalQuantity),
      commercialQuantity: originalReady ? original.commercialQuantity : finitePositive(component.commercialQuantity),
      physicalMultiplier: originalReady ? original.physicalMultiplier : finitePositive(component.physicalMultiplier),
      // Per canonical unit price: an ML1 kit price is shared across its 395g units.
      unitPrice: index === 0 && originalReady && commercialUnitPrice !== null
        ? commercialUnitPrice/r2OriginalContract(item,channelAccountId).unitsPerOffer
        : (index === 0 ? commercialUnitPrice : 0),
      externalItemKey: nullableText(item.externalItemKey),
      itemId: nullableText(item.itemId),
      modelId: nullableText(item.modelId),
      mappingId: nullableText(item.mappingId),
      commercialPresentationId: originalReady ? original.commercialPresentationId :
        (sealedPresentationId(item, channelAccountId)
          // Composite offers have separate physical lines: do not attach a
          // single-product snapshot to a mixed commercial group.
          ?? (item.components.length === 1 ? nullableText(item.commercialPresentationId) : null)
          ?? nullableText(component.commercialPresentationId)),
      ...(original?.blocked ? {r2ProjectionBlocker: original.blocked} : {}),
      compositionPosition: Number.isFinite(Number(component.position)) ? Number(component.position) : index,
    };
  });
}

function buildBlockers(normalizedOrder, mappingOrder, duplicate, channelAccountId) {
  const blockers = [];
  if (!nullableText(normalizedOrder?.orderSn)) blockers.push('missing_order_sn');
  if (!dateOnly(normalizedOrder?.createdAt)) blockers.push('missing_order_date');
  if (duplicate) blockers.push('already_imported');

  const normalizedItems = Array.isArray(normalizedOrder?.items) ? normalizedOrder.items : [];
  const mappedItems = Array.isArray(mappingOrder?.items) ? mappingOrder.items : [];

  if (normalizedItems.length === 0) blockers.push('no_items');
  if (normalizedItems.length !== mappedItems.length) blockers.push('mapping_item_count_mismatch');

  for (let index = 0; index < mappedItems.length; index += 1) {
    const item = mappedItems[index];
    const quantity = finitePositive(item?.quantity);
    if (!quantity) blockers.push(`item_${index}:invalid_commercial_quantity`);

    if (item?.mappingStatus !== 'recognized') {
      blockers.push(`item_${index}:mapping_${item?.mappingStatus ?? 'missing'}`);
      continue;
    }

    if (!Array.isArray(item.components) || item.components.length === 0) {
      blockers.push(`item_${index}:missing_components`);
      continue;
    }

    for (let componentIndex = 0; componentIndex < item.components.length; componentIndex += 1) {
      const component = item.components[componentIndex];
      if (component?.r2ProjectionBlocker) blockers.push(`item_${index}:${component.r2ProjectionBlocker}`);
      if (!nullableText(component?.productId)) blockers.push(`item_${index}:component_${componentIndex}:missing_product`);
      if (!finitePositive(component?.physicalMultiplier)) blockers.push(`item_${index}:component_${componentIndex}:invalid_multiplier`);
      const r2 = r2OriginalContract(item, channelAccountId);
      if (!finitePositive(component?.commercialQuantity)
        || finitePositive(component.commercialQuantity) !== quantity) {
        blockers.push(`item_${index}:invalid_commercial_quantity`);
      }
      if(r2 && r2OriginalProjectedLine(item, component, channelAccountId)?.blocked)
        blockers.push(`item_${index}:r2_original_projection_invalid`);
      if (r2 && item.components.length !== 1) blockers.push(`item_${index}:r2_original_composition_invalid`);
      const physicalQuantity = finitePositive(component?.physicalQuantity);
      const expectedQuantity = quantity * finitePositive(component?.physicalMultiplier);
      if (!physicalQuantity || !Number.isFinite(expectedQuantity) || physicalQuantity !== expectedQuantity) {
        blockers.push(`item_${index}:component_${componentIndex}:invalid_physical_quantity`);
      }
    }
  }

  return [...new Set(blockers)];
}

export function buildShopeeOrderProjectionPreview(
  normalizedPayload,
  mappingPreview,
  {
    marketplaceAccount,
    existingExternalOrderIds = new Set(),
  } = {},
) {
  if (!normalizedPayload || !Array.isArray(normalizedPayload.orders)) {
    throw new TypeError('normalized Shopee order payload is required');
  }
  if (!mappingPreview || !Array.isArray(mappingPreview.orders)) {
    throw new TypeError('Shopee mapping preview is required');
  }

  const account = nullableText(marketplaceAccount ?? mappingPreview.marketplaceAccount);
  if (!account) throw new TypeError('marketplaceAccount is required');

  const mappingByOrderSn = new Map(
    mappingPreview.orders.map((order) => [nullableText(order?.orderSn), order]),
  );

  const existing = existingExternalOrderIds instanceof Set
    ? existingExternalOrderIds
    : new Set(existingExternalOrderIds ?? []);

  const orders = normalizedPayload.orders.map((normalizedOrder) => {
    const orderSn = nullableText(normalizedOrder.orderSn);
    const mappingOrder = mappingByOrderSn.get(orderSn) ?? { orderSn, items: [] };
    const duplicate = orderSn ? existing.has(orderSn) : false;
    const blockers = buildBlockers(normalizedOrder, mappingOrder, duplicate, normalizedPayload.channelAccountId);
    const lines = (mappingOrder.items ?? []).flatMap(item => buildProjectionLines(item, normalizedPayload.channelAccountId));
    // Validate the canonical commercial snapshot after expanding Shopee offers
    // into intact units. This is distinct from the mapping's per-offer multiplier.
    for (const line of lines) {
      if (!r2OriginalContract(line, normalizedPayload.channelAccountId)) continue;
      if (line.r2ProjectionBlocker || line.quantity !== line.commercialQuantity*line.physicalMultiplier
        || !line.commercialPresentationId || !Number.isSafeInteger(line.commercialQuantity)) {
        blockers.push('r2_original_canonical_snapshot_invalid');
      }
    }

    return {
      orderSn,
      externalStatus: nullableText(normalizedOrder.externalStatus),
      projectionStatus: blockers.length === 0 ? 'ready' : 'blocked',
      blockers,
      duplicateStatus: duplicate ? 'already_imported' : 'new',
      candidate: {
        orderNumber: orderSn,
        channel: 'shopee',
        channelAccountId: nullableText(normalizedPayload.channelAccountId),
        marketplaceAccount: account,
        orderDate: dateOnly(normalizedOrder.createdAt),
        totalValue: finiteNumber(normalizedOrder.totalAmount),
        paymentMethod: nullableText(normalizedOrder.paymentMethod),
        buyerMessage: nullableText(normalizedOrder.buyerMessage),
        internalStatus: null,
        operationalStatus: null,
        orderType: null,
        stockEvent: null,
        financialAction: null,
        crmAction: null,
        marketplaceMetadata: {
          marketplace: 'shopee',
          externalStatus: nullableText(normalizedOrder.externalStatus),
          source: normalizedPayload.source,
          environment: normalizedPayload.environment,
        },
        items: lines,
      },
    };
  });

  return {
    schemaVersion: 1,
    source: normalizedPayload.source,
    environment: normalizedPayload.environment,
    channelAccountId: nullableText(normalizedPayload.channelAccountId),
    marketplaceAccount: account,
    operationalWrites: false,
    writeReady: false,
    requiresInternalContract: true,
    readyCount: orders.filter((order) => order.projectionStatus === 'ready').length,
    blockedCount: orders.filter((order) => order.projectionStatus === 'blocked').length,
    orders,
  };
}

export const SHOPEE_ORDER_PROJECTION_PREVIEW_CONTRACT = Object.freeze({
  operationalWrites: false,
  writeReady: false,
  requiresInternalContract: true,
  externalStatusDoesNotSetInternalStatus: true,
  stockEvent: null,
  financialAction: null,
  crmAction: null,
  projectionStatuses: ['ready', 'blocked'],
});
