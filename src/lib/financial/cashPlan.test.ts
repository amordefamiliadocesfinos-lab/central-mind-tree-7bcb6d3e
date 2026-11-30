import test from 'node:test';import assert from 'node:assert/strict';
import {compareCashPlan} from './cashPlan.ts';
test('blank plan is unknown; explicit zero is valid',()=>{
 assert.equal(compareCashPlan('','0',{incoming:20,outgoing:10}),null);
 assert.deepEqual(compareCashPlan('0','0',{incoming:20,outgoing:10})?.delta,{incoming:20,outgoing:10,net:10});
});
test('compares same cash-flow basis and separates expense excess from net',()=>{
 const actual={incoming:90,outgoing:55};
 assert.deepEqual(compareCashPlan('100','50',actual),{planned:{incoming:100,outgoing:50,net:50},realized:{incoming:90,outgoing:55,net:35},delta:{incoming:-10,outgoing:5,net:-15}});
 assert.deepEqual(actual,{incoming:90,outgoing:55});
});
test('rejects invalid plans and invalid actual; preserves fractional source rather than mutating',()=>{
 for(const value of ['-1','1.001','1e2','abc'])assert.throws(()=>compareCashPlan(value,'0',{incoming:1,outgoing:0}));
 assert.throws(()=>compareCashPlan('1','0',{incoming:NaN,outgoing:0}));
 assert.equal(compareCashPlan('0','0',{incoming:1.001,outgoing:0})?.realized.incoming,1.001);
});
