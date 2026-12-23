import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildShopeeApiExternalItemKey,
  buildShopeeMappingPreview,
  SHOPEE_MAPPING_PREVIEW_CONTRACT,
} from '../src/shopee-mapping-preview.mjs';

const CHANNEL_ACCOUNT_ID = '8a8ad166-0317-4597-8be6-e43fb46b4d1b';
const ACCOUNT = 'SHOPEE VIVIANE';

function normalizedItem(overrides = {}) {
  return {
    itemId: '58261505740',
    modelId: '149554569657',
    itemSku: null,
    modelSku: null,
    itemName: 'Glucose de Milho desidratada em Pó - Glucodry - VARIAÇÃO 1 Kg a 4 Kg | SH-002-006',
    modelName: '1 Kg',
    quantity: 1,
    originalUnitPrice: 20,
    discountedUnitPrice: 18,
    identityEvidence: {
      itemId: '58261505740',
      modelId: '149554569657',
      itemSku: null,
      modelSku: null,
    },
    ...overrides,
  };
}

function normalizedPayload(items = [normalizedItem()]) {
  return {
    source: 'shopee_open_platform',
    environment: 'live',
    channelAccountId: CHANNEL_ACCOUNT_ID,
    orders: [{
      orderSn: '261014HX0XSUQU',
      externalStatus: 'READY_TO_SHIP',
      items,
    }],
  };
}

test('derives the legacy external item key from API item/model names', () => {
  assert.equal(
    buildShopeeApiExternalItemKey(normalizedItem()),
    'code:SH-002-006|variation:1 kg',
  );

  assert.equal(
    buildShopeeApiExternalItemKey({
      itemName: 'Produto',
      modelName: 'Variação A',
      modelSku: 'MODEL 123',
    }),
    'sku:model-123|variation:variacao a',
  );
});

test('recognizes an exact pilot-account mapping and preserves external item/model identity', () => {
  const preview = buildShopeeMappingPreview(normalizedPayload(), [{
    id: 'mapping-1',
    marketplace: 'shopee',
    channel_account_id: CHANNEL_ACCOUNT_ID,
    marketplace_account: ACCOUNT,
    external_item_key: 'code:SH-002-006|variation:1 kg',
    product_id: 'product-1',
    variant_id: 'variant-1',
    physical_multiplier: 1000,
    components: [{
      product_id: 'product-1',
      variant_id: 'variant-1',
      physical_multiplier: 1000,
      position: 0,
    }],
  }], { marketplaceAccount: ACCOUNT });

  const item = preview.orders[0].items[0];
  assert.equal(item.mappingStatus, 'recognized');
  assert.equal(item.itemId, '58261505740');
  assert.equal(item.modelId, '149554569657');
  assert.equal(item.mappingId, 'mapping-1');
  assert.equal(item.components[0].physicalQuantity, 1000);
  assert.equal(preview.operationalWrites, false);
});

test('does not match a different variation from the same listing code', () => {
  const preview = buildShopeeMappingPreview(normalizedPayload(), [{
    id: 'mapping-2kg',
    marketplace: 'shopee',
    channel_account_id: CHANNEL_ACCOUNT_ID,
    marketplace_account: ACCOUNT,
    external_item_key: 'code:SH-002-006|variation:2 kg',
    product_id: 'product-2kg',
    variant_id: null,
    physical_multiplier: 2000,
  }], { marketplaceAccount: ACCOUNT });

  assert.equal(preview.orders[0].items[0].mappingStatus, 'needs_mapping');
});

test('does not leak mappings from another Shopee account', () => {
  const preview = buildShopeeMappingPreview(normalizedPayload(), [{
    id: 'other-account',
    marketplace: 'shopee',
    channel_account_id: 'b4027369-5abf-4ac1-ab24-862334fae892',
    marketplace_account: 'SHOPEE ADÃO',
    external_item_key: 'code:SH-002-006|variation:1 kg',
    product_id: 'wrong-product',
    variant_id: null,
    physical_multiplier: 1,
  }], { marketplaceAccount: ACCOUNT });

  assert.equal(preview.orders[0].items[0].mappingStatus, 'needs_mapping');
});

test('allows exact legacy marketplace_account fallback only when channel_account_id is absent', () => {
  const preview = buildShopeeMappingPreview(normalizedPayload(), [{
    id: 'legacy-exact-account',
    marketplace: 'shopee',
    channel_account_id: null,
    marketplace_account: ACCOUNT,
    external_item_key: 'code:SH-002-006|variation:1 kg',
    product_id: 'legacy-product',
    variant_id: null,
    physical_multiplier: 1000,
  }], { marketplaceAccount: ACCOUNT });

  assert.equal(preview.orders[0].items[0].mappingStatus, 'recognized');
  assert.equal(preview.orders[0].items[0].mappingId, 'legacy-exact-account');
});

test('fails safely on ambiguous or invalid mappings without choosing a product', () => {
  const shared = {
    marketplace: 'shopee',
    channel_account_id: CHANNEL_ACCOUNT_ID,
    marketplace_account: ACCOUNT,
    external_item_key: 'code:SH-002-006|variation:1 kg',
  };

  const ambiguous = buildShopeeMappingPreview(normalizedPayload(), [
    { ...shared, id: 'a', product_id: 'p1', physical_multiplier: 1 },
    { ...shared, id: 'b', product_id: 'p2', physical_multiplier: 1 },
  ], { marketplaceAccount: ACCOUNT });
  assert.equal(ambiguous.orders[0].items[0].mappingStatus, 'ambiguous');

  const invalid = buildShopeeMappingPreview(normalizedPayload(), [
    { ...shared, id: 'invalid', product_id: null, physical_multiplier: 0 },
  ], { marketplaceAccount: ACCOUNT });
  assert.equal(invalid.orders[0].items[0].mappingStatus, 'invalid_mapping');
});

test('real observed pilot examples remain unresolved when the exact mapping is absent', () => {
  const items = [
    normalizedItem({
      itemId: '23298665306',
      modelId: '0',
      itemName: 'Alfajor 60g - Kit com 6 UNI. – Sabor Irresistível com Doce de Leite e Chocolate Premium | SH-002-015',
      modelName: null,
      quantity: 2,
    }),
    normalizedItem(),
  ];

  const realExistingMappingsSubset = [
    {
      id: 'existing-2kg',
      marketplace: 'shopee',
      channel_account_id: CHANNEL_ACCOUNT_ID,
      marketplace_account: ACCOUNT,
      external_item_key: 'code:SH-002-006|variation:2 kg',
      product_id: '92088a70-8cc0-40ef-a39d-564603df6866',
      variant_id: null,
      physical_multiplier: 2000,
    },
    {
      id: 'existing-alfajor-18',
      marketplace: 'shopee',
      channel_account_id: null,
      marketplace_account: ACCOUNT,
      external_item_key: 'code:SH-002-014|variation:',
      product_id: '62cf9f63-be04-4261-ad11-569028dd1125',
      variant_id: null,
      physical_multiplier: 18,
    },
  ];

  const preview = buildShopeeMappingPreview(normalizedPayload(items), realExistingMappingsSubset, {
    marketplaceAccount: ACCOUNT,
  });

  assert.deepEqual(
    preview.orders[0].items.map((item) => item.mappingStatus),
    ['needs_mapping', 'needs_mapping'],
  );
});

test('contract remains preview-only', () => {
  assert.equal(SHOPEE_MAPPING_PREVIEW_CONTRACT.marketplace, 'shopee');
  assert.equal(SHOPEE_MAPPING_PREVIEW_CONTRACT.operationalWrites, false);
  assert.deepEqual(
    SHOPEE_MAPPING_PREVIEW_CONTRACT.statuses,
    ['recognized', 'needs_mapping', 'ambiguous', 'invalid_mapping'],
  );
});

function exactMapping(overrides = {}) {
  return { id: 'exact', marketplace: 'shopee', channel_account_id: CHANNEL_ACCOUNT_ID,
    marketplace_account: ACCOUNT, external_item_key: 'code:SH-002-006|variation:1 kg',
    product_id: 'legacy', physical_multiplier: 1000, ...overrides };
}

test('SKU priority and normalized title fallback match the legacy key format', () => {
  assert.equal(buildShopeeApiExternalItemKey({ modelSku: 'MODEL', itemSku: 'ITEM', modelName: '1 Kg' }), 'sku:model|variation:1 kg');
  assert.equal(buildShopeeApiExternalItemKey({ modelSku: ' ', itemSku: 'ITEM', modelName: '1 Kg' }), 'sku:item|variation:1 kg');
  assert.equal(buildShopeeApiExternalItemKey({ itemName: 'Açúcar Especial!', modelName: 'Pacote 1 Kg' }), 'title:acucar especial|pacote 1 kg');
});

test('named legacy mappings from every other account and mismatched scoped mappings are excluded', () => {
  for (const account of ['SHOPEE ADÃO', 'SHOPEE PRISCILA', 'SHOPEE CELIVIO']) {
    const preview = buildShopeeMappingPreview(normalizedPayload(), [exactMapping({ channel_account_id: null, marketplace_account: account })], { marketplaceAccount: ACCOUNT });
    assert.equal(preview.orders[0].items[0].mappingStatus, 'needs_mapping');
  }
  for (const mapping of [exactMapping({ channel_account_id: 'different' }), exactMapping({ marketplace: 'other' }), exactMapping({ marketplace: 'SHOPEE' }), exactMapping({ external_item_key: 'code:SH-002-006|variation:1 kg extra' })]) {
    assert.equal(buildShopeeMappingPreview(normalizedPayload(), [mapping], { marketplaceAccount: ACCOUNT }).orders[0].items[0].mappingStatus, 'needs_mapping');
  }
});

test('explicit composition is complete, ordered and supersedes the legacy header', () => {
  const input = normalizedPayload([normalizedItem({ quantity: 3, itemSku: null, modelSku: null })]);
  const mappings = [exactMapping({ components: [
    { product_id: 'second', variant_id: 'variant-second', physical_multiplier: 2, position: 2 },
    { product_id: 'first', variant_id: null, physical_multiplier: 5, position: 1 },
  ] })];
  const before = JSON.stringify({ input, mappings });
  const item = buildShopeeMappingPreview(input, mappings, { marketplaceAccount: ACCOUNT }).orders[0].items[0];
  assert.deepEqual(item.components.map(c => [c.productId, c.physicalQuantity]), [['first', 15], ['second', 6]]);
  assert.equal(item.itemId, '58261505740');
  assert.equal(item.modelId, '149554569657');
  assert.equal('productId' in item, false);
  assert.equal('variantId' in item, false);
  assert.equal(JSON.stringify({ input, mappings }), before);
});

test('invalid explicit composition fails closed without dropping rows or using the legacy header', () => {
  for (const components of [
    [{ product_id: 'p', physical_multiplier: Infinity }],
    [{ product_id: null, physical_multiplier: 1 }],
    [{ product_id: 'good', physical_multiplier: 1 }, { product_id: 'bad', physical_multiplier: 0 }],
    { product_id: 'p', physical_multiplier: 1 },
  ]) {
    const item = buildShopeeMappingPreview(normalizedPayload(), [exactMapping({ components })], { marketplaceAccount: ACCOUNT }).orders[0].items[0];
    assert.equal(item.mappingStatus, 'invalid_mapping');
    assert.deepEqual(item.components, []);
  }
});

test('legacy header is used only when explicit composition is absent or empty', () => {
  for (const components of [undefined, []]) {
    const item = buildShopeeMappingPreview(normalizedPayload([normalizedItem({ quantity: 2 })]), [exactMapping({ components })], { marketplaceAccount: ACCOUNT }).orders[0].items[0];
    assert.equal(item.mappingStatus, 'recognized');
    assert.equal(item.components[0].physicalQuantity, 2000);
  }
});

test('external SKU identity is preserved and duplicate scoped and legacy matches remain ambiguous', () => {
  const input = normalizedPayload([normalizedItem({ itemSku: 'ITEM', modelSku: 'MODEL' })]);
  const key = 'sku:model|variation:1 kg';
  const item = buildShopeeMappingPreview(input, [exactMapping({ external_item_key: key })], { marketplaceAccount: ACCOUNT }).orders[0].items[0];
  assert.equal(item.itemSku, 'ITEM');
  assert.equal(item.modelSku, 'MODEL');
  const ambiguous = buildShopeeMappingPreview(input, [exactMapping({ external_item_key: key }), exactMapping({ id: 'legacy', external_item_key: key, channel_account_id: null })], { marketplaceAccount: ACCOUNT }).orders[0].items[0];
  assert.equal(ambiguous.mappingStatus, 'ambiguous');
  assert.deepEqual(ambiguous.components, []);
});


test('F1.1 official item/model identity has precedence over provisional title mappings', () => {
  const mappings = [
    exactMapping({ id: 'provisional', product_id: 'wrong', physical_multiplier: 999 }),
    exactMapping({
      id: 'official', external_item_id: '58261505740',
      external_model_id: '149554569657', external_item_key: 'outdated-title',
      product_id: 'correct', physical_multiplier: 2,
    }),
  ];
  const item = buildShopeeMappingPreview(normalizedPayload(), mappings, { marketplaceAccount: ACCOUNT }).orders[0].items[0];
  assert.equal(item.mappingStatus, 'recognized');
  assert.equal(item.mappingId, 'official');
  assert.equal(item.components[0].productId, 'correct');
  assert.equal(item.components[0].physicalQuantity, 2);
});

test('F1.1 model ID differentiates variants and account boundary remains mandatory', () => {
  const mappings = [
    exactMapping({ id: 'wrong-model', external_item_id: '58261505740',
      external_model_id: 'different-model', external_item_key: 'outdated' }),
    exactMapping({ id: 'wrong-account', channel_account_id: 'another-account',
      external_item_id: '58261505740', external_model_id: '149554569657',
      external_item_key: 'outdated' }),
  ];
  const item = buildShopeeMappingPreview(normalizedPayload(), mappings, { marketplaceAccount: ACCOUNT }).orders[0].items[0];
  assert.equal(item.mappingStatus, 'needs_mapping');
});

test('F1.1 does not fallback from identity-bound mismatches to legacy title matching', () => {
  const item = buildShopeeMappingPreview(normalizedPayload(), [
    exactMapping({ id: 'bound-other-model', external_item_id: '58261505740',
      external_model_id: 'different-model' }),
  ], { marketplaceAccount: ACCOUNT }).orders[0].items[0];
  assert.equal(item.mappingStatus, 'needs_mapping');
});

test('F1.1 official non-variation model zero must be explicitly mapped', () => {
  const zero = normalizedItem({ itemId: '23393253848', modelId: '0',
    itemName: 'Alfajor Kit 18', modelName: '' });
  const item = buildShopeeMappingPreview(normalizedPayload([zero]), [
    exactMapping({ id: 'nonvariant', external_item_id: '23393253848',
      external_model_id: '0', external_item_key: 'outdated', physical_multiplier: 18 }),
  ], { marketplaceAccount: ACCOUNT }).orders[0].items[0];
  assert.equal(item.mappingStatus, 'recognized');
  assert.equal(item.mappingId, 'nonvariant');
});

test('F1.1 duplicate official identities fail closed instead of picking a product', () => {
  const identity = { external_item_id: '58261505740', external_model_id: '149554569657' };
  const item = buildShopeeMappingPreview(normalizedPayload(), [
    exactMapping({ ...identity, id: 'first', external_item_key: 'other' }),
    exactMapping({ ...identity, id: 'second', external_item_key: 'other' }),
  ], { marketplaceAccount: ACCOUNT }).orders[0].items[0];
  assert.equal(item.mappingStatus, 'ambiguous');
  assert.deepEqual(item.components, []);
});

test('F1 mixed official catalog refuses legacy match for another variant of the same Item ID', () => {
  const mappings = [
    exactMapping({ id: 'official-model-a', external_item_id: '58261505740',
      external_model_id: '111', external_item_key: 'unrelated', product_id: 'model-a' }),
    exactMapping({ id: 'provisional-title', product_id: 'wrong-legacy' }),
  ];
  const item = buildShopeeMappingPreview(normalizedPayload(), mappings, { marketplaceAccount: ACCOUNT }).orders[0].items[0];
  assert.equal(item.mappingStatus, 'needs_mapping');
  assert.deepEqual(item.components, []);
});

test('F1 unmigrated provisional items still use legacy fallback outside official item family', () => {
  const mappings = [
    exactMapping({ id: 'another-official-item', external_item_id: '999', external_model_id: '111',
      external_item_key: 'unrelated' }),
    exactMapping({ id: 'unmigrated-legacy' }),
  ];
  const item = buildShopeeMappingPreview(normalizedPayload(), mappings, { marketplaceAccount: ACCOUNT }).orders[0].items[0];
  assert.equal(item.mappingStatus, 'recognized');
  assert.equal(item.mappingId, 'unmigrated-legacy');
});

test('F2 pilot Porto Gel 2kg resolves two physical 1kg sealed units without stock writes', () => {
  const item = normalizedItem({
    itemId: '23399466897',
    modelId: '209190015957',
    itemName: 'Emulsificante Porto Gel',
    modelName: '2 KG',
    quantity: 3,
  });
  const physicalUnit = {
    product_id: 'physical-porto-gel',
    variant_id: 'sealed-1kg',
    physical_multiplier: 2,
    position: 0,
    physical_identity: { active: true, unit: 'un', presentation_factors: [1] },
  };
  const official = exactMapping({
    id: 'candidate-not-production',
    external_item_id: '23399466897',
    external_model_id: '209190015957',
    external_item_key: 'historical-code-no-longer-relevant',
    components: [physicalUnit],
  });
  const result = buildShopeeMappingPreview(normalizedPayload([item]), [official], {
    marketplaceAccount: ACCOUNT,
    requirePhysicalValidation: true,
  });
  const mapped = result.orders[0].items[0];
  assert.equal(mapped.mappingStatus, 'recognized');
  assert.deepEqual(mapped.components.map(c => [c.productId, c.variantId, c.commercialQuantity, c.physicalQuantity]),
    [['physical-porto-gel', 'sealed-1kg', 3, 6]]);
  assert.equal(result.operationalWrites, false);
});

test('F2 physical validation blocks Porto Gel mapping without verified physical catalog identity', () => {
  const item = normalizedItem({ itemId: '23399466897', modelId: '209190015957', modelName: '2 KG' });
  const mapping = exactMapping({ external_item_id: '23399466897', external_model_id: '209190015957',
    components: [{ product_id: 'p', variant_id: 'sealed-1kg', physical_multiplier: 2 }] });
  const result = buildShopeeMappingPreview(normalizedPayload([item]), [mapping], {
    marketplaceAccount: ACCOUNT, requirePhysicalValidation: true,
  });
  assert.equal(result.orders[0].items[0].mappingStatus, 'physical_identity_unverified');
  assert.deepEqual(result.orders[0].items[0].components, []);
});

test('F2 Viviane Porto Gel 2kg Open Platform evidence resolves to existing physical presentation', () => {
  // Verified read-only sources: shopee_oauth_connections and marketplace_raw_snapshots
  // dated 2026-10-26. The physical composition comes from commercial_presentations
  // and commercial_presentation_components, and is not a production mapping insert.
  const item = normalizedItem({
    itemId: '23399466897', modelId: '209190015957',
    itemName: 'Emulsificante Porto Gel Variação de 1kg a 5 kg Du Porto | SH-002-011',
    modelName: '2 KG', quantity: 1,
  });
  const mappings = [{
    id: 'pilot-read-only-candidate',
    marketplace: 'shopee',
    channel_account_id: CHANNEL_ACCOUNT_ID,
    marketplace_account: ACCOUNT,
    external_item_id: '23399466897',
    external_model_id: '209190015957',
    external_item_key: 'code:SH-002-011|variation:2 kg',
    components: [{
      product_id: '6e757550-a9b6-4644-8164-8c802760e373',
      variant_id: 'ae7c8013-de6c-4806-9450-abcab2202aa9',
      physical_multiplier: 2,
      position: 0,
      physical_identity: { active: true, unit: 'un' },
    }],
  }];
  const preview = buildShopeeMappingPreview(normalizedPayload([item]), mappings, {
    channelAccountId: CHANNEL_ACCOUNT_ID,
    marketplaceAccount: ACCOUNT,
    requirePhysicalValidation: true,
  });
  const mapped = preview.orders[0].items[0];
  assert.equal(mapped.mappingStatus, 'recognized');
  assert.equal(mapped.components[0].physicalQuantity, 2);
  assert.equal(mapped.components[0].variantId, 'ae7c8013-de6c-4806-9450-abcab2202aa9');
  assert.equal(preview.operationalWrites, false);
});

test('F1/F2 Porto Gel Viviane 1/2/3/4kg: official variants resolve distinct physical compositions', () => {
  const models = [
    { modelId: '209190015956', modelName: '1 KG', expected: [['ae7c8013-de6c-4806-9450-abcab2202aa9', 1]] },
    { modelId: '209190015957', modelName: '2 KG', expected: [['ae7c8013-de6c-4806-9450-abcab2202aa9', 2]] },
    { modelId: '209190015958', modelName: '3 KG', expected: [['5d4602ba-0db4-4095-8866-6e702fa192c5', 1]] },
    { modelId: '209190015959', modelName: '4 KG', expected: [
      ['5d4602ba-0db4-4095-8866-6e702fa192c5', 1],
      ['ae7c8013-de6c-4806-9450-abcab2202aa9', 1],
    ] },
  ];
  const mappings = models.map(({ modelId, expected }) => ({
    id: 'pilot-' + modelId,
    marketplace: 'shopee', channel_account_id: CHANNEL_ACCOUNT_ID, marketplace_account: ACCOUNT,
    external_item_id: '23399466897', external_model_id: modelId,
    external_item_key: 'code:SH-002-011|variation:legacy',
    components: expected.map(([variant_id, physical_multiplier], position) => ({
      product_id: '6e757550-a9b6-4644-8164-8c802760e373',
      variant_id, physical_multiplier, position, physical_identity: { active: true, unit: 'un' },
    })),
  }));
  const items = models.map(({ modelId, modelName }) => normalizedItem({
    itemId: '23399466897', modelId, modelName,
    itemName: 'Emulsificante Porto Gel Variação de 1kg a 5kg Du Porto | SH-002-011',
    quantity: 2,
  }));
  const preview = buildShopeeMappingPreview(normalizedPayload(items), mappings, {
    channelAccountId: CHANNEL_ACCOUNT_ID, marketplaceAccount: ACCOUNT, requirePhysicalValidation: true,
  });
  assert.equal(preview.operationalWrites, false);
  assert.equal(preview.orders[0].recognizedItems, 4);
  assert.equal(preview.orders[0].unresolvedItems, 0);
  for (let i = 0; i < models.length; i++) {
    const item = preview.orders[0].items[i];
    assert.equal(item.mappingStatus, 'recognized');
    assert.deepEqual(item.components.map(c => [c.variantId, c.physicalQuantity]),
      models[i].expected.map(([variantId, quantity]) => [variantId, quantity * 2]));
  }

  // A legacy 5kg listing must remain unmapped until its commercial and physical
  // offer is reconciled, even when 1-4kg identities already exist.
  const five = normalizedItem({ itemId: '23399466897', modelId: '209190015960', modelName: '5 KG',
    itemName: 'Emulsificante Porto Gel Variação de 1kg a 5kg Du Porto | SH-002-011' });
  const blocked = buildShopeeMappingPreview(normalizedPayload([five]), mappings, {
    channelAccountId: CHANNEL_ACCOUNT_ID, marketplaceAccount: ACCOUNT, requirePhysicalValidation: true,
  }).orders[0].items[0];
  assert.equal(blocked.mappingStatus, 'needs_mapping');
  assert.deepEqual(blocked.components, []);
});

test('recognized official mapping carries the exact catalog-derived presentation without inventing one', () => {
 const base={
  id:'mapping-exact',marketplace:'shopee',channel_account_id:CHANNEL_ACCOUNT_ID,
  marketplace_account:ACCOUNT,external_item_id:'58261505740',external_model_id:'149554569657',
  product_id:'product-1',variant_id:'variant-1',physical_multiplier:1000,
  commercial_presentation_id:'9ed57c3f-a120-4efe-9d02-101bff226e1a',
 };
 const known=buildShopeeMappingPreview(normalizedPayload(),[base],{marketplaceAccount:ACCOUNT});
 assert.equal(known.orders[0].items[0].commercialPresentationId,base.commercial_presentation_id);
 const unknown=buildShopeeMappingPreview(normalizedPayload(),[{...base,commercial_presentation_id:undefined}],{marketplaceAccount:ACCOUNT});
 assert.equal(Object.hasOwn(unknown.orders[0].items[0],'commercialPresentationId'),false);
});
