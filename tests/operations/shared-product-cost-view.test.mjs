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
