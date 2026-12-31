import test from 'node:test';
import assert from 'node:assert/strict';
import { openPurchaseEvidence, pendingPurchaseQuantity, purchaseEvidenceDateState, type PurchaseEvidence } from './purchaseEvidence.ts';
import { acquisitionReference } from '../financial/industrialEvidence.ts';

const base: PurchaseEvidence = {
  id: 'item-72', product_id: 'aurea', variant_id: null, unit_price: 81.9, conversion_factor: 9800, stock_unit_label: 'g',
  purchase_presentation_id: 'bucket', purchase_unit_label: 'balde', ordered_purchase_qty: 15, presentation_snapshot: { name: 'Balde 9,8 kg' },
  order: { id: 'pc72', internal_purchase_number: 'PC-00072', status: 'confirmado', billing_status: 'pending', billed_at: null, ordered_at: '2026-12-16T19:18:00Z', expected_at: '2026-12-17', supplier_contact_id: 's', supplier: { name: 'Ivoti' } }
};
const cutoff = '2026-12-16T23:00:00Z';
test('actual negotiated purchase is not acquisition; retain original item, supplier, presentation and unit', () => {
  const received: PurchaseEvidence = { ...base, id: 'received', unit_price: 83, order: { ...base.order!, status: 'recebido', billing_status: 'invoiced', billed_at: '2026-12-10T10:00:00Z', internal_purchase_number: 'PC-00066' } };
  const rows = [received, base];
  assert.equal(acquisitionReference(rows, 'aurea', null, 'g', cutoff)?.sourceId, 'received');
  assert.deepEqual(openPurchaseEvidence(rows, 'aurea', null, 'g', cutoff), [base]);
  assert.equal(base.unit_price / base.conversion_factor, 81.9 / 9800);
  assert.equal(purchaseEvidenceDateState(base.order!.expected_at, '2026-12-16'), 'previsao_registrada');
});
test('reject draft, cancelled, wrong identity, unit, missing presentation, invalid price/factor and future facts', () => {
  const changes: PurchaseEvidence[] = [
    { ...base, order: { ...base.order!, status: 'rascunho' } },
    { ...base, order: { ...base.order!, status: 'cancelado' } },
    { ...base, product_id: 'ivoti' }, { ...base, variant_id: 'other' },
    { ...base, stock_unit_label: 'cx' }, { ...base, purchase_presentation_id: null },
    { ...base, unit_price: 0 }, { ...base, conversion_factor: 0 }, { ...base, ordered_purchase_qty: 0 },
    { ...base, order: { ...base.order!, ordered_at: '2026-12-18T00:00:00Z' } },
  ];
  assert.deepEqual(openPurchaseEvidence(changes, 'aurea', null, 'g', cutoff), []);
});
test('do not invent a next shipment or collapse distinct open orders', () => {
  const old = { ...base, id: 'old', order: { ...base.order!, status: 'parcialmente_recebido', ordered_at: '2026-10-07T12:00:00Z', expected_at: '2026-10-12' } };
  const undated = { ...base, id: 'undated', order: { ...base.order!, ordered_at: null, expected_at: null } };
  assert.deepEqual(openPurchaseEvidence([undated, old, base], 'aurea', null, 'g', cutoff).map(x => x.id), ['item-72', 'old', 'undated']);
  assert.equal(purchaseEvidenceDateState(old.order.expected_at, '2026-12-16'), 'previsao_vencida');
  assert.equal(purchaseEvidenceDateState(null, '2026-12-16'), 'sem_previsao');
});

test('pending is commercial quantity minus confirmed receipts for the exact item, not stock', () => {
  assert.equal(pendingPurchaseQuantity(base), null);
  const partial: PurchaseEvidence = { ...base, order: { ...base.order!, status: 'parcialmente_recebido', receipts: [
    { status: 'confirmed', items: [{ purchase_order_item_id: base.id, received_purchase_qty: 10 }, { purchase_order_item_id: 'other', received_purchase_qty: 99 }] },
    { status: 'draft', items: [{ purchase_order_item_id: base.id, received_purchase_qty: 5 }] },
  ] } };
  assert.equal(pendingPurchaseQuantity(partial), 5);
  assert.equal(pendingPurchaseQuantity({ ...partial, ordered_purchase_qty: 10 }), 0);
  assert.equal(pendingPurchaseQuantity({ ...partial, order: { ...partial.order!, receipts: [{ status: 'confirmed' }] } }), null);
  assert.equal(pendingPurchaseQuantity({ ...base, order: { ...base.order!, receipts: [] } }), 15);
});

test('open replenishment excludes only fully received lines of a partially received order', () => {
  const partialOrder = { ...base.order!, status: 'parcialmente_recebido', expected_at: '2026-12-15',
    receipts: [{ status: 'confirmed', items: [{ purchase_order_item_id: 'received', received_purchase_qty: 9 }] }] };
  const completed: PurchaseEvidence = { ...base, id: 'received', ordered_purchase_qty: 9, order: partialOrder };
  const outstanding: PurchaseEvidence = { ...base, id: 'pending', ordered_purchase_qty: 1, order: partialOrder };
  const unknown: PurchaseEvidence = { ...base, id: 'unknown', order: { ...partialOrder, receipts: undefined } };
  assert.equal(pendingPurchaseQuantity(completed), 0);
  assert.equal(pendingPurchaseQuantity(outstanding), 1);
  assert.equal(pendingPurchaseQuantity(unknown), null);
  assert.deepEqual(openPurchaseEvidence([completed, outstanding, unknown], 'aurea', null, 'g', cutoff).map(row => row.id), ['pending', 'unknown']);
});

test('explicit expense-only purchase does not cover stock or supply physical acquisition cost', () => {
 const expense: PurchaseEvidence = {...base,presentation_snapshot:{name:'Despesa',expense_only:true,is_approximate:false}};
 assert.deepEqual(openPurchaseEvidence([expense], 'aurea',null,'g',cutoff), []);
 const completed = {...expense,order:{...expense.order!,status:'recebido',billing_status:'invoiced',billed_at:cutoff}};
 assert.equal(acquisitionReference([completed],'aurea',null,'g',cutoff),null);
});
