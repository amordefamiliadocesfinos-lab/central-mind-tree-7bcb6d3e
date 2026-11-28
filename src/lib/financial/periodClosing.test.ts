import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPeriodEntries} from './periodClosing.ts';
const e={id:'a',type:'pagar',value:100,value_paid:40,due_date:'2026-11-10',category_id:null,is_conciliated:false,payment_date:null};
test('review reports current remaining and unconfirmed payments, not historical balance',()=>{const r=reviewPeriodEntries([e,{...e,id:'b',type:'receber',value_paid:100,category_id:'c',is_conciliated:true}],'2026-11-01','2026-11-30');assert.equal(r.payable,60);assert.equal(r.receivable,0);assert.equal(r.uncategorized,1);assert.equal(r.unconfirmed,1);});
test('duplicate rows rejected',()=>assert.throws(()=>reviewPeriodEntries([e,e],'2026-11-01','2026-11-30')));