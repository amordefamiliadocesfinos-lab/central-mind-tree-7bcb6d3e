import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPeriodEntries,filterClosingFindings} from './periodClosing.ts';
const e={id:'a',type:'pagar',value:100,value_paid:40,due_date:'2026-11-10',category_id:null,is_conciliated:false,payment_date:null};
test('review reports current remaining and unconfirmed payments, not historical balance',()=>{const r=reviewPeriodEntries([e,{...e,id:'b',type:'receber',value_paid:100,category_id:'c',is_conciliated:true}],'2026-11-01','2026-11-30');assert.equal(r.payable,60);assert.equal(r.receivable,0);assert.equal(r.uncategorized,1);assert.equal(r.unconfirmed,1);});
test('duplicate rows rejected',()=>assert.throws(()=>reviewPeriodEntries([e,e],'2026-11-01','2026-11-30')));
test('findings correspond to summary and preserve origin without duplicating obligations',()=>{
 const rows=[{...e,id:'b',due_date:'2026-11-09',purchase_order_id:'purchase',value_paid:110},
 {...e,id:'a',category_id:'c',is_conciliated:true},
 {...e,id:'c',due_date:'2026-12-01'}, {...e,id:'d',value_paid:0}];
 const r=reviewPeriodEntries(rows,'2026-11-01','2026-11-30');
 assert.deepEqual(r.findings.map(f=>f.entry.id),['b','d']);
 assert.deepEqual(r.findings[0].issues,['overpaid','uncategorized','unconfirmed']);
 assert.equal(r.findings[0].entry.purchase_order_id,'purchase');
 assert.equal(filterClosingFindings(r.findings,'all').length,2);
 assert.equal(filterClosingFindings(r.findings,'uncategorized').length,r.uncategorized);
 assert.equal(filterClosingFindings(r.findings,'unconfirmed').length,r.unconfirmed);
 assert.equal(filterClosingFindings(r.findings,'overpaid').length,r.overpaid);
 assert.equal(r.payable,160);
});
test('no findings is not an assertion of bank conciliation',()=>{
 const r=reviewPeriodEntries([{...e,category_id:'c',value_paid:0}],'2026-11-01','2026-11-30');
 assert.equal(r.findings.length,0);assert.equal(r.payable,100);
});

test('FIN-F17 review includes marked active rows in the consulted period even without findings',()=>{
 const marker='FIN-F17:order-logistics · custo logístico real vinculado ao Pedido';
 const r=reviewPeriodEntries([
 {...e,id:'a',notes:marker,order_id:'order-a',category_id:'c',is_conciliated:true,value_paid:100},
 {...e,id:'b',notes:marker.toLowerCase(),order_id:'order-b'},
 {...e,id:'c',description:'Frete Pedido sem marcador'},
 {...e,id:'d',notes:marker,due_date:'2026-12-01'}
 ],'2026-11-01','2026-11-30');
 assert.deepEqual(r.logistics.map(f=>f.entry.id),['a','b']);
 assert.equal(r.logistics[0].issues.length,0);
 assert.equal(r.logistics[0].entry.order_id,'order-a');
 assert.equal(r.findings.length,2);
 assert.equal(r.unconfirmed,2);
});
