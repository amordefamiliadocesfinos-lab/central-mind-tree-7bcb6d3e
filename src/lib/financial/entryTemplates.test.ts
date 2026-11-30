import test from 'node:test';
import assert from 'node:assert/strict';
import {entryTemplates} from './entryTemplates.ts';
const base={id:'a',type:'pagar' as const,description:' Energia ',category_id:'c',value:200,account_id:'bank',due_date:'2026-11-30',payment_date:'2026-11-30',document_number:'NF',contact_id:'x'};
const cats=[{id:'c',type:'pagar' as const,is_active:true}];
test('reuses description and active compatible category only; no facts cloned',()=>{
 assert.deepEqual(entryTemplates([base,{...base,id:'b'}],cats,'pagar'),[{id:'a',description:'Energia',category_id:'c'}]);
 assert.deepEqual(entryTemplates([base],[{...cats[0],is_active:false}],'pagar'),[{id:'a',description:'Energia',category_id:''}]);
 assert.deepEqual(entryTemplates([base],cats,'receber'),[]);
});
test('linked, recurring, cancelled and transfer entries excluded',()=>{
 for(const extra of [{order_id:'x'},{purchase_order_id:'x'},{production_origin:{closing_id:'x'}},{marketplace_account:'x'},{sales_channel:'x'},{parent_entry_id:'x'},{recurrence_type:'mensal'},{recurrence_series_id:'x'},{lifecycle_status:'cancelled'},{description:'Transferência'},{notes:'FIN-F17'}])assert.deepEqual(entryTemplates([{...base,...extra}],cats,'pagar'),[]);
});
