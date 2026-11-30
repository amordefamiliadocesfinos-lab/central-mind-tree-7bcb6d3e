import test from 'node:test';import assert from 'node:assert/strict';import {directOrderCash,attributedNetCash} from './economicCashEvidence.ts';
const entry={id:'e',order_id:'o',type:'receber',lifecycle_status:'active',value_paid:'100.00'};
const movement={id:'m',entry_id:'e',account_id:'bank',movement_date:'2026-11-30',value:'100'};
test('direct cash only from distinct movements with explicit order and account; shared not imputed',()=>{
 assert.deepEqual(directOrderCash('o',[entry],[movement],[]),{amount:100,movementIds:['m'],entryAmounts:{e:100},complete:true,source:'legacy_direct_movements'});
 for(const [entries,moves,links] of [[[entry],[],[]],[[entry],[movement,movement],[]],[[entry],[{...movement,value:'99'}],[]],[[entry],[{...movement,account_id:null}],[]],[[entry],[movement],[{financial_entry_id:'e',order_id:'other'}]]] as const)assert.equal(directOrderCash('o',[...entries],[...moves],[...links]),null);
 const other={...entry,id:'f',order_id:'o'};
 const result=directOrderCash('o',[entry,other],[movement,{...movement,id:'n',entry_id:'f'}],[{financial_entry_id:'f',order_id:'other'}]);
 assert.equal(result?.amount,100);assert.equal(result?.complete,false);
});
test('attributed effective movements subtract explicit fee once, do not subtract it twice',()=>{
 const receipt={id:'m',direction:'receber' as const,value:'100'};
 const fee={id:'f',direction:'pagar' as const,value:'5'};
 assert.deepEqual(attributedNetCash([receipt,fee]),{amount:95,movementIds:['m','f']});
 assert.deepEqual(attributedNetCash([{...receipt,value:'95'}]),{amount:95,movementIds:['m']});
 assert.equal(attributedNetCash([receipt,fee,fee]),null);
});
