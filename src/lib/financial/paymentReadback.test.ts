import test from 'node:test';import assert from 'node:assert/strict';import {confirmedLegacyReceipt,confirmedUnifiedReceipt} from './paymentReadback.ts';
const row={id:'e',type:'receber',lifecycle_status:'active',value:'100.00',value_paid:'100.00',payment_date:'2026-11-30',contact_id:'c',order_id:'o'};
const expected={entryId:'e',contactId:'c',orderId:'o',date:'2026-11-30',value:100};
test('confirmed receipt retains canonical key and persisted principal and date',()=>{
 assert.deepEqual(confirmedLegacyReceipt(row,expected),{externalId:'financial-entry:e:paid',contactId:'c',metadata:{financialEntryId:'e',orderId:'o',paymentDate:'2026-11-30',amount:100}});
});
test('no payment event from incomplete, mismatched or ambiguous persisted receipt',()=>{
 for(const patch of [{value_paid:'90'},{value_paid:'101'},{value_paid:null},{value_paid:'100.001'},{payment_date:null},{payment_date:'2026-02-30'},{payment_date:'2026-11-29'},{type:'pagar'},{lifecycle_status:'cancelled'},{contact_id:'other'},{order_id:null},{id:'other'},{value:'0',value_paid:'0'}])assert.equal(confirmedLegacyReceipt({...row,...patch},expected),null);
 assert.equal(confirmedLegacyReceipt(null,expected),null);
 assert.equal(confirmedLegacyReceipt(row,{...expected,value:99}),null);
});

test('unified sale uses one confirmed movement date, not intended payment or invented date',()=>{
 const movement={entry_id:'e',account_id:'a',value:'100',movement_date:'2026-11-30'};
 const exp={...expected,accountId:'a'};
 assert.equal(confirmedUnifiedReceipt({...row,payment_date:null},[movement],exp)?.metadata.paymentDate,'2026-11-30');
 for(const ms of [[],[movement,movement],[{...movement,account_id:'other'}],[{...movement,value:'90'}],[{...movement,movement_date:'2026-11-29'}]])assert.equal(confirmedUnifiedReceipt({...row,payment_date:null},ms,exp),null);
 assert.equal(confirmedUnifiedReceipt({...row,payment_date:'2026-11-29'},[movement],exp),null);
});
