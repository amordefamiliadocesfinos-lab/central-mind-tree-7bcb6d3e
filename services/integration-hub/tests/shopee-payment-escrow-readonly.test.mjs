import test from 'node:test';
import assert from 'node:assert/strict';
import { readShopeeEscrowEvidence, normalizeShopeeEscrowEvidence, SHOPEE_ESCROW_ENDPOINT } from '../src/shopee-payment-escrow-readonly.mjs';

const id = { orderSn: '261220BHHVBJVE', channelAccountId: 'account-a', shopId: 1156446003, observedAt: '2026-12-19T18:00:00Z' };
const response = {
  request_id: 'safe-req-1',
  response: { order_sn: id.orderSn, order_income: {
    buyer_total_amount: 25.99, commission_fee: 4.10,
    net_commission_fee: 3.90, service_fee: 1.2, net_service_fee: 0.8,
    pay_per_sale: 0, escrow_amount: 18.90,
  }},
};
test('observes platform escrow but never infers bank settlement, keeps gross and net fees separate', () => {
  const result = normalizeShopeeEscrowEvidence(response, id);
  assert.equal(result.status, 'observed_platform_escrow');
  assert.equal(result.observedEscrowAmount, 18.9);
  assert.equal(result.amounts.commission_fee, 4.1);
  assert.equal(result.amounts.net_commission_fee, 3.9);
  assert.equal(result.amounts.pay_per_sale, 0);
  assert.equal(result.amounts.actual_shipping_fee, null);
  assert.equal(result.bankCreditConfirmed, false);
  assert.equal(result.payoutSettledConfirmed, false);
  assert.equal(result.sourceEndpoint, SHOPEE_ESCROW_ENDPOINT);
  assert.equal(JSON.stringify(result).includes('access_token'), false);
});
test('fails closed on wrong order, missing identity, absent escrow and API access denial', () => {
  assert.equal(normalizeShopeeEscrowEvidence({response:{order_sn:'SOMEOTHER',order_income:{escrow_amount:12}}},id).status,'unverified_order_identity');
  assert.equal(normalizeShopeeEscrowEvidence({response:{order_income:{escrow_amount:12}}},id).status,'unverified_order_identity');
  assert.equal(normalizeShopeeEscrowEvidence({response:{order_sn:id.orderSn,order_income:{commission_fee:2}}},id).status,'missing_escrow_amount');
  assert.equal(normalizeShopeeEscrowEvidence({error:'error_permission_denied'},id).status,'api_error');
});
test('makes exactly one signed GET to official payment endpoint, no writes', async () => {
  let calls=0;
  const result = await readShopeeEscrowEvidence({
    ...id, partnerId: 2047685, partnerKey: 'dummy-key', accessToken:'dummy-access',
    timestamp: 1797700000,
    fetchImpl: async (url, options) => {
      calls++;
      assert.equal(url.origin,'https://partner.shopeemobile.com');
      assert.equal(url.pathname, SHOPEE_ESCROW_ENDPOINT);
      assert.equal(url.searchParams.get('order_sn'),id.orderSn);
      assert.equal(url.searchParams.get('shop_id'),String(id.shopId));
      assert.ok(url.searchParams.get('sign'));
      assert.equal(options.method,'GET');
      return {ok:true,json:async()=>response};
    },
  });
  assert.equal(calls,1);
  assert.equal(result.status,'observed_platform_escrow');
  await assert.rejects(()=>readShopeeEscrowEvidence({
    ...id,apiBaseUrl:'https://example.org',partnerId:2047685,partnerKey:'dummy-key',accessToken:'dummy-access',
    fetchImpl:()=>{throw new Error('should not call');},
  }),/official Shopee Live API/);
});

test('BR accounting fields preserve missing, zero, net and gross and rebate offsets without raw personal fields',()=>{
 const fixture={response:{order_sn:id.orderSn,buyer_user_name:'private-buyer',order_income:{escrow_amount:10.36,buyer_total_amount:1.15,order_selling_price:20.21,voucher_from_shopee:9.21,commission_fee:3.50,net_commission_fee:2.10,net_service_fee:0,seller_product_rebate:{amount:4.20,commission_fee_offset:1.40,service_fee_offset:0.10},tax_registration_code:'private-trn'}}};
 const r=normalizeShopeeEscrowEvidence(fixture,id);
 assert.equal(r.amounts.buyer_total_amount,1.15);
 assert.equal(r.amounts.order_selling_price,20.21);
 assert.equal(r.amounts.net_commission_fee,2.1);
 assert.equal(r.amounts.commission_fee,3.5);
 assert.equal(r.amounts.net_service_fee,0);
 assert.equal(r.amounts.voucher_from_seller,null);
 assert.equal(r.amounts.seller_product_rebate_amount,4.2);
 assert.equal(r.amounts.seller_product_rebate_commission_offset,1.4);
 assert(!JSON.stringify(r).includes('private-buyer'));assert(!JSON.stringify(r).includes('private-trn'));
});
