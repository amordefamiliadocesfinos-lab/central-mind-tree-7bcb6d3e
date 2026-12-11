import test from 'node:test';
import assert from 'node:assert/strict';
import {partitionCardCycles} from './cardCycleGroups.ts';

test('prioritizes open cycles and preserves overpayment separately from paid',()=>{
 const rows=[{due_date:'2027-02-17',remaining:'602.69'},{due_date:'2026-11-10',remaining:'0.00'},{due_date:'2026-07-02',remaining:'-40'},{due_date:'2026-12-17',remaining:'5503.99'}];
 const original=structuredClone(rows);
 const result=partitionCardCycles(rows);
 assert.deepEqual(result.open,[rows[3],rows[0]]);
 assert.deepEqual(result.paid,[rows[1]]);
 assert.deepEqual(result.review,[rows[2]]);
 assert.deepEqual(rows,original);
});
test('unknown balances remain visible for review; no false paid classification',()=>{
 const rows=['','NaN','Infinity','-0.01'].map(remaining=>({due_date:'2026-12-11',remaining}));
 assert.deepEqual(partitionCardCycles(rows),{open:[],paid:[],review:rows});
});
test('empty list remains empty',()=>assert.deepEqual(partitionCardCycles([]),{open:[],paid:[],review:[]}));
