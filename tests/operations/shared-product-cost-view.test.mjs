import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const editor = read('src/components/operations/ProductCostEditor.tsx');
const view = read('src/components/operations/ProductCostMarginIntelligenceDialog.tsx');
const hook = read('src/hooks/useProductCosts.ts');

test('product card dialog and editor share the same reference component', () => {
  assert.match(view, /export function ProductCostMarginIntelligenceContent/);
  assert.match(view, /<ProductCostMarginIntelligenceContent productId=\{productId\} active=\{open\}/);
  assert.match(editor, /<ProductCostMarginIntelligenceContent productId=\{productId\} active=\{open\} refreshToken=\{refreshToken\}/);
  assert.match(view, /acquisitionReference\(purchaseHistory,/);
  assert.match(view, /\[active, productId, refreshToken\]/);
});

test('refresh is read-only and no duplicate product total writer remains', () => {
  assert.match(editor, /onClick=\{refreshReferences\}/);
  assert.doesNotMatch(editor + hook, /syncProductCost|calculateProductCost/);
  assert.doesNotMatch(hook, /\.from\(['"]products['"]\)/);
  assert.doesNotMatch(view, /\.(insert|update|upsert|delete)\(/);
});

test('process and optional editing remain in their source tables', () => {
  for (const name of ['addProductProcess', 'updateProductProcess', 'removeProductProcess', 'addOptionalCost', 'updateOptionalCost', 'deleteOptionalCost']) {
    assert.ok(editor.includes(name) && hook.includes(name), name);
  }
  assert.match(hook, /\.from\('product_processes'\)/);
  assert.match(hook, /\.from\('product_optional_costs'\)/);
});

test('inventory opens the same identity-specific view without legacy stock valuation', () => {
  const card = read('src/components/operations/ProductCard.tsx');
  const page = read('src/pages/Operacoes.tsx');
  const stock = read('src/components/operations/StockIdentityEvidence.tsx');
  assert.match(card, /inventoryContext=\{showInventoryActions\}/);
  assert.doesNotMatch(card, /balance \* \(product.cost/);
  assert.match(page, /variantId=\{stockCostIdentity\?\.variantId\}/);
  assert.match(page, /getPhysicalIdentityUnit\(product, variant\)/);
  assert.match(view, /<StockIdentityEvidence productId=\{product.id\} variantId=\{identity.variantId\}/);
  assert.match(stock, /\.eq\('product_id', productId\)/);
  assert.match(stock, /\.eq\('variant_id', variantId\)/);
  assert.match(stock, /\.is\('variant_id', null\)/);
  for (const source of ['chocolate_sealed_stock','glucodry_sealed_stock','trufa_pack_sealed_stock','maltodextrina_sealed_stock','amendoim_sealed_stock','p2_four_sealed_stock']) assert.ok(stock.includes(source), source);
  assert.doesNotMatch(stock, /\.(insert|update|upsert|delete|rpc)\(/);
});

test('Shopee V2 and manufactured product view use the same B1 authority', () => {
  const b1Hook = read('src/hooks/useEconomicB1.ts');
  const shopee = read('src/components/financial/ShopeeEconomicMotor.tsx');
  assert.match(b1Hook, /return resolveB1Evidence\(/);
  assert.match(shopee, /useEconomicB1\(/);
  assert.match(view, /const b1 = resolveB1Evidence\(/);
  assert.match(view, /const calculatedCost = b1\.operationalCfu/);
  assert.doesNotMatch(view, /materials \+ processCost \+ optionalCost/);
  assert.match(view, /summary\.completeness === 'COMPLETE' && optionalCount === 0/);
});

test('acquired products and variants use the common reference and preserve missing values', () => {
  const panel = read('src/components/operations/ProductVariantsPanel.tsx');
  const b1 = read('src/lib/economic-engine/b1Evidence.ts');
  const b23 = read('src/hooks/useEconomicB2B3.ts');
  assert.match(view, /const resolved = resolveCostReference\(/);
  assert.match(view, /const calculatedCost = resolved\.unitCost/);
  assert.doesNotMatch(view, /purchaseCost \?\? variantOverride/);
  assert.match(panel, /resolveCostReference\(catalogCostCandidates\(/);
  assert.doesNotMatch(panel, /getVariantValue\(variant\.cost_override/);
  assert.match(b1, /catalogCostCandidates\(/);
  assert.match(b23, /catalogCostCandidates\(/);
});
