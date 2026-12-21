import test from 'node:test';
import assert from 'node:assert/strict';
import { createShopeeFinanceOrderEvidenceRead } from '../src/shopee-finance-order-evidence-read.mjs';

const actor = { id: 'finance-user' };
const account = '00000000-0000-4000-8000-000000000002';
const shop = 43;
const order = { id: '00000000-0000-4000-8000-000000000001', channel: 'shopee', channel_account_id: account, order_number: 'ORDER123', total_value: 12 };
const financial = { order, evidence: { settlement: { status: 'verified' }, b5Subtotal: 100 } };
const mapping = { channelAccountId: account, shopId: shop, active: true, environment: 'live' };
const creds = { ...mapping, partnerId: 42, partnerKey: 'fixture-key', accessToken: 'fixture-token' };
const sample = { status: 'observed_platform_escrow', orderSn: order.order_number, channelAccountId: account, shopId: shop, sourceEndpoint: '/api/v2/payment/get_escrow_detail', observedAt: '2026-12-19T19:46:18.923Z', observedEscrowAmount: 10, amounts: { escrow_amount: 10 } };
const request = {actor, orderId: order.id};
function scenario(overrides = {}) {
  const trace = [];
  const dependencies = {
    readAuthorizedFinancialOrder: async input => { trace.push('finance'); assert.equal(input.actor, actor); return financial; },
    readCanonicalShopMapping: async input => { trace.push('mapping'); assert.equal(input.channelAccountId, account); return mapping; },
    readScopedLiveCredentials: async input => { trace.push('credentials'); assert.equal(input.shopId, shop); return creds; },
    readEscrow: async input => { trace.push('official'); assert.equal(input.orderSn, order.order_number); return sample; },
    ...overrides,
  };
  return { trace, read: createShopeeFinanceOrderEvidenceRead(dependencies) };
}
test('reads authorized order evidence plus verified escrow twice without changing the settlement or exposing credentials', async () => {
  const {read, trace} = scenario();
  const first = await read(request);
  assert.deepEqual(await read(request), first);
  assert.equal(first.evidence, financial.evidence);
  assert.equal(first.shopeeEscrow.platformEscrowCents, 1000);
  assert.equal(first.shopeeEscrow.bankCreditConfirmed, false);
  assert.equal(first.shopeeEscrow.eligibleForReceivableWrite, false);
  assert.equal(first.shopeeEscrow.payoutSettledConfirmed, false);
  assert(!JSON.stringify(first).includes('fixture-token'));
  assert.deepEqual(trace, ['finance','mapping','credentials','official','finance','mapping','credentials','official']);
});
test('does not read any credentials for inaccessible orders, another channel, or invalid mappings', async () => {
  const denied = scenario({readAuthorizedFinancialOrder: async () => null});
  assert.equal(await denied.read(request), null);
  assert.deepEqual(denied.trace, []);
  const other = scenario({readAuthorizedFinancialOrder: async () => ({...financial,order:{...order,channel:'mercadolivre'}})});
  assert.equal((await other.read(request)).shopeeEscrow, null);
  assert.deepEqual(other.trace, []);
  const inactive = scenario({readCanonicalShopMapping: async () => ({...mapping,active:false})});
  assert.equal((await inactive.read(request)).shopeeEscrow.reason,'invalid_shop_mapping');
  assert.deepEqual(inactive.trace,['finance']);
});
test('does not contact Shopee for wrong scoped credentials and rejects wrong official shop', async () => {
  const cross = scenario({readScopedLiveCredentials: async () => ({...creds,shopId:57})});
  assert.equal((await cross.read(request)).shopeeEscrow.reason,'credential_scope_mismatch');
  assert.deepEqual(cross.trace,['finance','mapping']);
  const crossReply = scenario({readEscrow: async () => ({...sample,shopId:57})});
  assert.equal((await crossReply.read(request)).shopeeEscrow.reason,'official_shop_mismatch');
});
test('missing evidence or provider error leaves existing Finance result intact, and abort performs no read', async () => {
  for (const readEscrow of [async () => ({status:'missing_order_income'}), async () => {throw Error('private fake token');}]) {
    const {read} = scenario({readEscrow});
    const r = await read(request);
    assert.equal(r.evidence,financial.evidence);
    assert.equal(r.shopeeEscrow.status,'escrow_unavailable');
    assert(!JSON.stringify(r).includes('private fake token'));
  }
  const {read,trace} = scenario();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(read({...request,signal:controller.signal}), {name:'AbortError'});
  assert.deepEqual(trace,[]);
});
