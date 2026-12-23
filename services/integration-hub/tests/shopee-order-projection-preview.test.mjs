import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildShopeeOrderProjectionPreview,
  SHOPEE_ORDER_PROJECTION_PREVIEW_CONTRACT,
} from '../src/shopee-order-projection-preview.mjs';

const CHANNEL_ACCOUNT_ID = '8a8ad166-0317-4597-8be6-e43fb46b4d1b';
const ACCOUNT = 'SHOPEE VIVIANE';

function normalizedPayload() {
  return {
    source: 'shopee_open_platform',
    environment: 'live',
    channelAccountId: CHANNEL_ACCOUNT_ID,
    orders: [
      {
        orderSn: 'ORDER-ALFAJOR',
        externalStatus: 'READY_TO_SHIP',
        createdAt: '2026-10-13T20:00:00.000Z',
        totalAmount: 59.9,
        paymentMethod: 'Credit Card',
        items: [{
          itemId: '23298665306',
          modelId: '0',
          itemName: 'Alfajor 60g - Kit com 6 UNI. | SH-002-015',
          modelName: null,
          quantity: 2,
          originalUnitPrice: 29.95,
          discountedUnitPrice: 29.95,
        }],
      },
      {
        orderSn: 'ORDER-GLUCODRY',
        externalStatus: 'PROCESSED',
        createdAt: '2026-10-14T01:00:00.000Z',
        totalAmount: 39.9,
        paymentMethod: 'Pix',
        items: [{
          itemId: '58261505740',
          modelId: '149554569657',
          itemName: 'Glucose de Milho desidratada em Pó | SH-002-006',
          modelName: '1 Kg',
          quantity: 1,
          originalUnitPrice: 39.9,
          discountedUnitPrice: 39.9,
        }],
      },
    ],
  };
}

function mappingPreview() {
  return {
    source: 'shopee_open_platform',
    environment: 'live',
    channelAccountId: CHANNEL_ACCOUNT_ID,
    marketplaceAccount: ACCOUNT,
    operationalWrites: false,
    orders: [
      {
        orderSn: 'ORDER-ALFAJOR',
        externalStatus: 'READY_TO_SHIP',
        items: [{
          itemId: '23298665306',
          modelId: '0',
          quantity: 2,
          externalItemKey: 'code:SH-002-015|variation:',
          mappingStatus: 'recognized',
          mappingId: 'map-alfajor',
          components: [
            {
              productId: 'alfajor',
              variantId: 'branco',
              physicalMultiplier: 3,
              commercialQuantity: 2,
              physicalQuantity: 6,
              position: 0,
            },
            {
              productId: 'alfajor',
              variantId: 'meio-amargo',
              physicalMultiplier: 3,
              commercialQuantity: 2,
              physicalQuantity: 6,
              position: 1,
            },
          ],
          discountedUnitPrice: 29.95,
          originalUnitPrice: 29.95,
        }],
      },
      {
        orderSn: 'ORDER-GLUCODRY',
        externalStatus: 'PROCESSED',
        items: [{
          itemId: '58261505740',
          modelId: '149554569657',
          quantity: 1,
          externalItemKey: 'code:SH-002-006|variation:1 kg',
          mappingStatus: 'recognized',
          mappingId: 'map-glucodry',
          components: [{
            productId: 'glucodry',
            variantId: null,
            physicalMultiplier: 1000,
            commercialQuantity: 1,
            physicalQuantity: 1000,
            position: 0,
          }],
          discountedUnitPrice: 39.9,
          originalUnitPrice: 39.9,
        }],
      },
    ],
  };
}

test('builds ready internal order candidates without assigning internal status or operational effects', () => {
  const preview = buildShopeeOrderProjectionPreview(normalizedPayload(), mappingPreview(), {
    marketplaceAccount: ACCOUNT,
  });

  assert.equal(preview.readyCount, 2);
  assert.equal(preview.blockedCount, 0);
  assert.equal(preview.writeReady, false);
  assert.equal(preview.requiresInternalContract, true);

  for (const order of preview.orders) {
    assert.equal(order.projectionStatus, 'ready');
    assert.equal(order.candidate.channel, 'shopee');
    assert.equal(order.candidate.marketplaceAccount, ACCOUNT);
    assert.equal(order.candidate.internalStatus, null);
    assert.equal(order.candidate.operationalStatus, null);
    assert.equal(order.candidate.orderType, null);
    assert.equal(order.candidate.stockEvent, null);
    assert.equal(order.candidate.financialAction, null);
    assert.equal(order.candidate.crmAction, null);
    assert.equal(order.candidate.marketplaceMetadata.externalStatus, order.externalStatus);
  }
});

test('expands mapping composition into physical candidate lines while preserving commercial quantity', () => {
  const preview = buildShopeeOrderProjectionPreview(normalizedPayload(), mappingPreview(), {
    marketplaceAccount: ACCOUNT,
  });
  const alfajor = preview.orders[0].candidate.items;

  assert.equal(alfajor.length, 2);
  assert.equal(alfajor[0].quantity, 6);
  assert.equal(alfajor[1].quantity, 6);
  assert.equal(alfajor[0].commercialQuantity, 2);
  assert.equal(alfajor[1].commercialQuantity, 2);
  assert.equal(alfajor[0].unitPrice, 29.95);
  assert.equal(alfajor[1].unitPrice, 0);
  assert.equal(alfajor[0].itemId, '23298665306');
  assert.equal(alfajor[0].modelId, '0');
});

test('blocks duplicate external orders without mutating the candidate payload', () => {
  const preview = buildShopeeOrderProjectionPreview(normalizedPayload(), mappingPreview(), {
    marketplaceAccount: ACCOUNT,
    existingExternalOrderIds: new Set(['ORDER-ALFAJOR']),
  });

  assert.equal(preview.orders[0].projectionStatus, 'blocked');
  assert.equal(preview.orders[0].duplicateStatus, 'already_imported');
  assert.deepEqual(preview.orders[0].blockers, ['already_imported']);
  assert.equal(preview.orders[1].projectionStatus, 'ready');
});

test('blocks unresolved mapping instead of inventing an internal product', () => {
  const mappings = mappingPreview();
  mappings.orders[0].items[0] = {
    ...mappings.orders[0].items[0],
    mappingStatus: 'needs_mapping',
    components: [],
  };

  const preview = buildShopeeOrderProjectionPreview(normalizedPayload(), mappings, {
    marketplaceAccount: ACCOUNT,
  });

  assert.equal(preview.orders[0].projectionStatus, 'blocked');
  assert.deepEqual(preview.orders[0].blockers, ['item_0:mapping_needs_mapping']);
  assert.equal(preview.orders[0].candidate.items.length, 0);
});

test('blocks invalid physical composition', () => {
  const mappings = mappingPreview();
  mappings.orders[1].items[0].components[0].physicalQuantity = 0;

  const preview = buildShopeeOrderProjectionPreview(normalizedPayload(), mappings, {
    marketplaceAccount: ACCOUNT,
  });

  assert.equal(preview.orders[1].projectionStatus, 'blocked');
  assert.ok(preview.orders[1].blockers.includes('item_0:component_0:invalid_physical_quantity'));
});

test('does not map external Shopee status to internal order status', () => {
  const preview = buildShopeeOrderProjectionPreview(normalizedPayload(), mappingPreview(), {
    marketplaceAccount: ACCOUNT,
  });

  assert.equal(preview.orders[0].externalStatus, 'READY_TO_SHIP');
  assert.equal(preview.orders[0].candidate.internalStatus, null);
  assert.equal(preview.orders[0].candidate.operationalStatus, null);
});

test('blocks a candidate with no valid order date', () => {
  const normalized = normalizedPayload();
  normalized.orders[0].createdAt = null;
  const preview = buildShopeeOrderProjectionPreview(normalized, mappingPreview(), {
    marketplaceAccount: ACCOUNT,
  });

  assert.equal(preview.orders[0].projectionStatus, 'blocked');
  assert.ok(preview.orders[0].blockers.includes('missing_order_date'));
});

test('contract is preview-only and side-effect free by design', () => {
  assert.deepEqual(SHOPEE_ORDER_PROJECTION_PREVIEW_CONTRACT, {
    operationalWrites: false,
    writeReady: false,
    requiresInternalContract: true,
    externalStatusDoesNotSetInternalStatus: true,
    stockEvent: null,
    financialAction: null,
    crmAction: null,
    projectionStatuses: ['ready', 'blocked'],
  });
});

const blockerCases = [
  ['missing_order_sn', (n) => { n.orders[0].orderSn = null; }],
  ['missing_order_date', (n) => { n.orders[0].createdAt = 'invalid'; }],
  ['no_items', (n, m) => { n.orders[0].items = []; m.orders[0].items = []; }],
  ['mapping_item_count_mismatch', (n, m) => { m.orders[0].items = []; }],
  ['invalid_commercial_quantity', (n, m) => { m.orders[0].items[0].quantity = true; }],
  ...['needs_mapping', 'ambiguous', 'invalid_mapping'].map(status => [`mapping_${status}`, (n, m) => { m.orders[0].items[0].mappingStatus = status; }]),
  ['missing_components', (n, m) => { m.orders[0].items[0].components = []; }],
  ['missing_product', (n, m) => { m.orders[0].items[0].components[0].productId = null; }],
  ['invalid_multiplier', (n, m) => { m.orders[0].items[0].components[0].physicalMultiplier = Infinity; }],
  ['invalid_physical_quantity', (n, m) => { m.orders[0].items[0].components[0].physicalQuantity = 7; }],
];

for (const [blocker, mutate] of blockerCases) {
  test(`projection fails closed for ${blocker}`, () => {
    const n = normalizedPayload();
    const m = mappingPreview();
    mutate(n, m);
    const result = buildShopeeOrderProjectionPreview(n, m, { marketplaceAccount: ACCOUNT });
    assert.equal(result.orders[0].projectionStatus, 'blocked');
    assert.ok(result.orders[0].blockers.some(value => value.split(':').at(-1) === blocker));
    assert.equal(result.writeReady, false);
  });
}

test('missing prices and totals stay null and missing discounted price falls back to original', () => {
  for (const absent of [null, undefined, '', ' ', true, [], {}]) {
    const n = normalizedPayload();
    const m = mappingPreview();
    n.orders[0].totalAmount = absent;
    m.orders[0].items[0].discountedUnitPrice = absent;
    m.orders[0].items[0].originalUnitPrice = 30;
    const result = buildShopeeOrderProjectionPreview(n, m, { marketplaceAccount: ACCOUNT });
    assert.equal(result.orders[0].candidate.totalValue, null);
    assert.equal(result.orders[0].candidate.items[0].unitPrice, 30);
    m.orders[0].items[0].originalUnitPrice = absent;
    assert.equal(buildShopeeOrderProjectionPreview(n, m, { marketplaceAccount: ACCOUNT }).orders[0].candidate.items[0].unitPrice, null);
  }
});

test('component commercial quantity must agree with the external quantity', () => {
  for (const quantity of [null, true, 1, Infinity]) {
    const m = mappingPreview();
    m.orders[0].items[0].components[0].commercialQuantity = quantity;
    const result = buildShopeeOrderProjectionPreview(normalizedPayload(), m, { marketplaceAccount: ACCOUNT });
    assert.equal(result.orders[0].projectionStatus, 'blocked');
    assert.ok(result.orders[0].blockers.includes('item_0:invalid_commercial_quantity'));
  }
});

test('candidate preserves identity and commercial fields without mutating inputs', () => {
  const n = normalizedPayload();
  const m = mappingPreview();
  const before = JSON.stringify({ n, m });
  const result = buildShopeeOrderProjectionPreview(n, m, { marketplaceAccount: ACCOUNT });
  const candidate = result.orders[0].candidate;
  assert.equal(candidate.orderNumber, n.orders[0].orderSn);
  assert.equal(candidate.channelAccountId, CHANNEL_ACCOUNT_ID);
  assert.equal(candidate.orderDate, '2026-10-13');
  assert.equal(candidate.totalValue, 59.9);
  assert.equal(candidate.paymentMethod, 'Credit Card');
  assert.equal(result.operationalWrites, false);
  const lines = candidate.items;
  assert.deepEqual(lines.map(line => [line.itemId, line.modelId, line.mappingId, line.externalItemKey, line.productId, line.variantId, line.physicalQuantity, line.physicalMultiplier]), [
    ['23298665306', '0', 'map-alfajor', 'code:SH-002-015|variation:', 'alfajor', 'branco', 6, 3],
    ['23298665306', '0', 'map-alfajor', 'code:SH-002-015|variation:', 'alfajor', 'meio-amargo', 6, 3],
  ]);
  assert.equal(lines.reduce((sum, line) => sum + line.commercialQuantity * line.unitPrice, 0), 59.9);
  const glucodry = result.orders[1].candidate.items;
  assert.equal(glucodry.length, 1);
  assert.equal(glucodry[0].commercialQuantity, 1);
  assert.equal(glucodry[0].physicalMultiplier, 1000);
  assert.equal(glucodry[0].physicalQuantity, 1000);
  assert.equal(JSON.stringify({ n, m }), before);
});

test('unique simple presentation follows canonical Shopee origin through contract and order writer',async()=>{
 const {applyShopeeInternalOrderContract}=await import('../src/shopee-internal-order-contract.mjs');
 const {buildShopeeOrderCreateRequest}=await import('../src/shopee-order-writer.mjs');
 const mapped=mappingPreview();
 const presentation='9ed57c3f-a120-4efe-9d02-101bff226e1a';
 mapped.orders[1].items[0].commercialPresentationId=presentation;
 const projected=buildShopeeOrderProjectionPreview(normalizedPayload(),mapped,{marketplaceAccount:ACCOUNT});
 assert.equal(projected.orders[1].candidate.items[0].commercialPresentationId,presentation);
 assert.equal(projected.orders[0].candidate.items.every(x=>!x.commercialPresentationId),true,'composite remains pending');
 const contract=applyShopeeInternalOrderContract(projected.orders[1],{channelAccountId:CHANNEL_ACCOUNT_ID,marketplaceAccount:ACCOUNT});
 const request=buildShopeeOrderCreateRequest(contract);
 assert.equal(request.items[0].commercial_presentation_id,presentation);
 assert.equal(request.items[0].quantity,1000);
 assert.equal(request.items[0].commercial_quantity,1);
 assert.equal(request.items[0].physical_multiplier,1000);
 assert.equal(Object.hasOwn(request.items[0],'commercial_group_id'),false,'no invented group key');
});
