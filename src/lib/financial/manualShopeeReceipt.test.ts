import test from 'node:test';import assert from 'node:assert/strict';
import {manualReceiptInput,manualReceiptId,manualReceiptDuplicates} from './manualShopeeReceipt.ts';
const input={shopId:'shop',date:'2026-11-30',amount:'463,22',accountId:'cash'};
test('manual receipt requires explicit shop, cash account, valid date and exact positive amount',()=>{
 assert.equal(manualReceiptInput(input).cents,46322);
 for(const patch of [{amount:'0'},{amount:'463.221'},{date:'2026-02-30'},{accountId:''},{shopId:''}])assert.throws(()=>manualReceiptInput({...input,...patch}));
});
test('same commercial receipt key is stable across sessions and account changes',async()=>{
 const id=await manualReceiptId(input);assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
 assert.equal(await manualReceiptId({...input,amount:'463.22',accountId:'other'}),id);
 assert.notEqual(await manualReceiptId({...input,shopId:'other'}),id);
 assert.notEqual(await manualReceiptId({...input,date:'2026-11-29'}),id);
});
test('manual historic receipt without canonical shop blocks duplicate; other identified shop does not',()=>{
 const base={value:'463.22',movement_date:input.date};
 const rows=[{...base,id:'legacy',entry:{marketplace_account:'SHOPEE VIVIANE',channel_account_id:null}},{...base,id:'same',entry:{channel_account_id:'shop'}},{...base,id:'other',entry:{channel_account_id:'other'}},{...base,id:'different',value:'463.23',entry:{channel_account_id:'shop'}}];
 assert.deepEqual(manualReceiptDuplicates(rows,input).map(r=>r.id),['legacy','same']);
});

test('legacy unknown origin is blocked across accounts; other date or amount is not an exact match',()=>{
 const base={value:'463.22',movement_date:input.date};
 const rows=[{...base,id:'unknown',entry:null},{...base,id:'other-day',movement_date:'2026-11-29',entry:null},{...base,id:'fraction',value:'463.221',entry:null}];
 assert.deepEqual(manualReceiptDuplicates(rows,{...input,accountId:'bank'}).map(r=>r.id),['unknown']);
});
