import assert from 'node:assert/strict';
import {normalizeEscrowAccounting,summarizeEscrowAccounting} from './shopeeEscrowAccounting.ts';
const a=normalizeEscrowAccounting({commission_fee:350,net_commission_fee:210,net_service_fee:0,voucher_from_shopee:921,final_shipping_fee:-123,buyer_user_name:'private',shipping_fee:500,order_selling_price:2021.1});
assert.equal(a.commission_fee,350);assert.equal(a.net_commission_fee,210);assert.equal(a.net_service_fee,0);assert.equal(a.final_shipping_fee,-123);assert(!('buyer_user_name' in a));assert(!('order_selling_price' in a));
const totals=summarizeEscrowAccounting([a,normalizeEscrowAccounting({net_commission_fee:100,voucher_from_shopee:0}),undefined]);
const get=k=>totals.find(r=>r.key===k);
assert.deepEqual([get('commission_fee').value,get('commission_fee').count],[350,1]);assert.deepEqual([get('net_commission_fee').value,get('net_commission_fee').count],[310,2]);assert.deepEqual([get('net_service_fee').value,get('net_service_fee').count],[0,1]);assert.deepEqual([get('voucher_from_seller').value,get('voucher_from_seller').count],[null,0]);
console.log('PASS: field-level aggregation only, missing vs zero, signed values, privacy whitelist.');
