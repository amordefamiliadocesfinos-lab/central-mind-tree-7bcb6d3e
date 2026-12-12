import test from 'node:test';
import assert from 'node:assert/strict';
import {createD11BridgeAdapters} from '../src/shopee-d11-bridge-adapter.mjs';
test('SHO-F12 scope transport cannot consume reserved finish time or start after its deadline',async()=>{
 const calls=[],a=createD11BridgeAdapters({enabled:true,call:async q=>{calls.push(q);return {ok:true,payload:{}};}});
 const scope={accountId:'a',leaseId:'l',revision:1,observationId:'o',effect:'label'};
 for(const method of ['readScope','readEffectScope']){
  for(const remainingMs of [20000,900,1,0,-1,NaN,Infinity])await a[method]({...scope,remainingMs});
 }
 assert.deepEqual(calls.map(q=>q.timeoutMs),[5000,900,1,5000,900,1]);
 assert.ok(calls.every(q=>!('remainingMs' in q.data)));
});
