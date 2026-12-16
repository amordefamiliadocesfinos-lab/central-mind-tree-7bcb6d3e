import test from 'node:test';
import assert from 'node:assert/strict';
import {createD11BlockedProbe} from '../src/shopee-d11-blocked-probe.mjs';
test('directed probe skips insufficient budget without reading or reserving',async()=>{
 let calls=0;const run=createD11BlockedProbe({now:()=>1000,adapters:{reserveBlocked:async()=>{calls++;}}});
 assert.equal(await run({deadline:16000}),false);assert.equal(calls,0);
});
test('directed probe refuses foreign scope before OAuth or transport',async()=>{
 let calls=0;const run=createD11BlockedProbe({now:()=>1000,adapters:{reserveBlocked:async()=>({status:'reserved',channel_account_id:'foreign'})},readConnection:async()=>{calls++;}});
 assert.equal(await run({accountId:'a',deadline:20000}),false);assert.equal(calls,0);
});
