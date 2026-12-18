import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateNewShopeeReceivable, FIN_RC01_C_BOUNDARY } from './fin-rc01-c-shopee-receivable-gate.mjs';

const order = {
  id: '11111111-1111-4111-8111-111111111111',
  channel: 'shopee', sale_origin: 'shopee_open_platform',
  channel_account_id: '22222222-2222-4222-8222-222222222222',
  order_number: '261218ABCDEF', total_value: 42.55, status: 'pendente',
};
const account = { id: order.channel_account_id, platform: 'shopee', active: true };
const evidence = {
  orderId: order.id, channelAccountId: order.channel_account_id,
  externalOrderId: order.order_number, source: 'shopee_order_detail_verified',
  commercialObligationConfirmed: true, verifiedAt: '2026-12-18T18:00:00-03:00',
};
const evaluate = overrides => evaluateNewShopeeReceivable({
  order, account, evidence, existingReceivables: [], financialWriterReady: true, ...overrides,
});

test('eligible new order creates only a receivable intent, not cash', () => {
  const r = evaluate();
  assert.equal(r.eligible, true);
  assert.equal(r.intent.grossCents, 4255);
  assert.equal(r.intent.cashAction, null);
  assert.equal(r.intent.settlementAction, null);
  assert.equal(FIN_RC01_C_BOUNDARY.requiresAtomicLedgerRecheck, true);
});
test('fail closed without independent commercial obligation verification', () => {
  assert.ok(evaluate({ evidence: { ...evidence, commercialObligationConfirmed: false } }).blockers.includes('commercial_obligation_not_verified'));
  assert.ok(evaluate({ evidence: null }).blockers.includes('commercial_obligation_not_verified'));
});
test('fail closed when the ledger is unavailable', () => {
  assert.ok(evaluate({ existingReceivables: null }).blockers.includes('ledger_read_unavailable'));
});
test('never recreate cancelled or already existing receivable', () => {
  assert.ok(evaluate({ existingReceivables: [{ lifecycle_status: 'cancelled', notes: 'FIN14_CORTE_OPERACIONAL_2026_12_18' }] }).blockers.includes('receivable_already_exists_review'));
  assert.ok(evaluate({ existingReceivables: [{ lifecycle_status: 'active' }] }).blockers.includes('receivable_already_exists_review'));
});
test('reject missing or mismatched shop, identity and money', () => {
  assert.ok(evaluate({ account: { ...account, id: '33333333-3333-4333-8333-333333333333' } }).blockers.includes('canonical_account_unverified'));
  assert.ok(evaluate({ order: { ...order, total_value: 42.555 } }).blockers.includes('gross_amount_unverified'));
  assert.ok(evaluate({ order: { ...order, order_number: '' } }).blockers.includes('seller_order_identity_missing'));
});
test('reject historical or cancelled orders', () => {
  assert.ok(evaluate({ order: { ...order, sale_origin: 'operacoes' } }).blockers.includes('not_new_hub_order'));
  assert.ok(evaluate({ order: { ...order, status: 'cancelado' } }).blockers.includes('order_not_eligible'));
});
test('no implicit authorization to write', () => {
  assert.ok(evaluate({ financialWriterReady: false }).blockers.includes('financial_writer_not_authorized'));
});
