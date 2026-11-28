import test from 'node:test';
import assert from 'node:assert/strict';
import {scenarioEntries} from './cashScenario.ts';
import {projectCash} from './cashProjection.ts';
const today='2026-11-28';
const accounts=[{id:'cash',type:'caixa',current_balance:100,is_active:true}];
const entries=[{id:'r',type:'receber',value:100,value_paid:20,due_date:'2026-11-29'},{id:'old',type:'receber',value:500,value_paid:0,due_date:'2026-11-27'},{id:'p',type:'pagar',value:140,value_paid:0,due_date:'2026-11-30'}];
test('zero assumptions exactly reproduce base and do not change source',()=>{
 const before=JSON.stringify(entries);
 assert.deepEqual(projectCash(accounts,scenarioEntries(entries,today,{receiptDelay:0,events:[]}),today,30),projectCash(accounts,entries,today,30));
 assert.equal(JSON.stringify(entries),before);
});
test('delayed open receipt creates temporary gap without postponing payments or assuming overdue recovery',()=>{
 const adjusted=scenarioEntries(entries,today,{receiptDelay:5,events:[]});
 const p=projectCash(accounts,adjusted,today,30);
 assert.equal(p.firstShortfall,'2026-11-30');assert.equal(p.peakFundingGap,40);assert.equal(p.closing,40);assert.equal(p.overdueReceivables,500);assert.equal(entries[0].due_date,'2026-11-29');
});
test('additional purchase, sale or funding are hypothetical and precision is preserved',()=>{
 const adjusted=scenarioEntries(entries,today,{receiptDelay:90,events:[{id:'1',type:'pagar',description:'Compra',amount:'25.15',date:today},{id:'2',type:'receber',description:'Financiamento',amount:'60.10',date:today}]});
 const p=projectCash(accounts,adjusted,today,30);
 assert.equal(p.incoming,60.1);assert.equal(p.outgoing,165.15);assert.equal(p.closing,-5.05);assert.equal(p.beyondIncoming,80);
 assert.equal(entries.length,3);
});
test('rejects invalid date, duplicate event, negative or fractional-cent value and delay',()=>{
 const event={id:'1',type:'pagar' as const,description:'Compra',amount:'12.34',date:today};
 for(const scenario of [{receiptDelay:0,events:[event,event]},{receiptDelay:0,events:[{...event,date:'2026-02-30'}]},{receiptDelay:0,events:[{...event,amount:'-1'}]},{receiptDelay:0,events:[{...event,amount:'1.001'}]},{receiptDelay:91,events:[]}])assert.throws(()=>scenarioEntries(entries,today,scenario));
});
