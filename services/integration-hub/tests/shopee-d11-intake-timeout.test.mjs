import test from 'node:test';
import assert from 'node:assert/strict';
import {createD11BridgeAdapters} from '../src/shopee-d11-bridge-adapter.mjs';
test('only intake read uses remaining budget, capped at 15 seconds',async()=>{
 const calls=[];const a=createD11BridgeAdapters({enabled:true,call:async p=>{calls.push(p);return {ok:true,payload:{}}}});
 const p={accountId:'a',leaseId:'l',revision:1,observationId:'o'};
 for(const remainingMs of [25000,8500,500,0,-1,NaN,Infinity])await a.readIntake({...p,remainingMs});
 await a.readIntake(p);await a.commitIntake(p,{});await a.readReconciliation(p);
 assert.deepEqual(calls.map(c=>c.timeoutMs),[15000,8500,500,5000,5000,5000]);
 assert.ok(calls.every(c=>!('remainingMs' in c.data)));
});

test('verify read uses bounded remaining budget and does not change commit timeout',async()=>{
 const calls=[];const a=createD11BridgeAdapters({enabled:true,call:async p=>{calls.push(p);return {ok:true,payload:{}}}});
 const p={accountId:'a',leaseId:'l',revision:1,observationId:'o'};
 for(const remainingMs of [25000,8500,0,-1,NaN,Infinity])await a.verifyReconciliation({...p,remainingMs},{});
 await a.verifyReconciliation(p,{});await a.commitIntake(p,{});
 assert.deepEqual(calls.map(c=>c.timeoutMs),[12000,8500,5000,5000]);
 assert.ok(calls.every(c=>!('remainingMs' in c.data)));
});
