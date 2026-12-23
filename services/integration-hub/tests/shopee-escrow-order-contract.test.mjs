import test from 'node:test';
import assert from 'node:assert/strict';
import { projectShopeeEscrowToOrder } from '../src/shopee-escrow-order-contract.mjs';

const account='f81cb160-badf-4382-863e-b8fd78bdfe7a';
const order={id:'406ca634-f6d1-413b-b9cd-93f8ca7c8aa3',order_number:'2612199WDT7S6A',channel:'shopee',channel_account_id:account,total_value:97.85};
const evidence={status:'observed_platform_escrow',sourceEndpoint:'/api/v2/payment/get_escrow_detail',orderSn:order.order_number,channelAccountId:account,shopId:255964662,observedAt:'2026-12-19T19:46:18.923Z',requestId:'safe-id',observedEscrowAmount:61.88,amounts:{escrow_amount_after_adjustment:61.88,commission_fee:12.98,net_commission_fee:10.95,service_fee:26.59,net_service_fee:23.47}};
const run=(o=order,e=evidence,a=account)=>projectShopeeEscrowToOrder({order:o,evidence:e,expectedChannelAccountId:a,expectedShopId:255964662});
test('projects real-shaped escrow into order identity without financial write or payout inference',()=>{
 const r=run();
 assert.equal(r.status,'escrow_observed_not_settled');
 assert.equal(r.orderId,order.id);
 assert.equal(r.commercialGrossCents,9785);
 assert.equal(r.platformEscrowCents,6188);
 assert.equal(r.feeObservationsCents.commission_fee,1298);
 assert.equal(r.feeObservationsCents.net_commission_fee,1095);
 assert.equal(r.grossEqualsEscrow,false);
 assert.equal(r.eligibleForReceivableWrite,false);
 assert.equal(r.bankCreditConfirmed,false);
 assert.equal(r.payoutSettledConfirmed,false);
 assert.equal(r.nextGate,'official_payout_evidence');
});
test('rejects cross-shop, cross-order, missing source and invalid amount',()=>{
 assert.equal(run({...order,channel_account_id:'00000000-0000-4000-8000-000000000000'}).status,'identity_unverified');
 assert.equal(run(order,{...evidence,shopId:1156446003}).reason,'official_shop_mismatch');
 assert.equal(run(order,{...evidence,orderSn:'OTHERORDER'}).status,'identity_unverified');
 assert.equal(run(order,{...evidence,sourceEndpoint:'/other'}).status,'identity_unverified');
 assert.equal(run(order,{...evidence,observedEscrowAmount:61.881}).status,'identity_unverified');
 assert.equal(run(order,{...evidence,amounts:{escrow_amount_after_adjustment:50}}).status,'identity_unverified');
});
test('never uses settlement status supplied by external payload to infer credit',()=>{
 const r=run(order,{...evidence,bankCreditConfirmed:true,payoutSettledConfirmed:true});
 assert.equal(r.bankCreditConfirmed,false);
 assert.equal(r.payoutSettledConfirmed,false);
 assert.equal(r.eligibleForReceivableWrite,false);
});

test('projects only allowlisted accounting fields as exact cents, preserving sign and zero',()=>{
 const r=run(order,{...evidence,amounts:{...evidence.amounts,buyer_total_amount:1.15,escrow_amount_after_adjustment:61.88,voucher_from_shopee:9.21,net_service_fee:0,final_shipping_fee:-1.23,seller_product_rebate_amount:4.2,order_seller_discount:null,unknown_field:123,order_selling_price:20.211}});
 assert.equal(r.accountingObservationsCents.buyer_total_amount,115);
 assert.equal(r.accountingObservationsCents.voucher_from_shopee,921);
 assert.equal(r.accountingObservationsCents.net_service_fee,0);
 assert.equal(r.accountingObservationsCents.final_shipping_fee,-123);
 assert.equal(r.accountingObservationsCents.seller_product_rebate_amount,420);
 assert(!('unknown_field' in r.accountingObservationsCents));
 assert(!('order_seller_discount' in r.accountingObservationsCents));
 assert(!('order_selling_price' in r.accountingObservationsCents));
 assert.equal(r.eligibleForReceivableWrite,false);
});
