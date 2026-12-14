import test from 'node:test';
import assert from 'node:assert/strict';
import {createD11MicrocycleDriver,createD11SingleRoundObserver,assessD11Continuation} from '../src/shopee-d11-microcycles.mjs';
const good=(code='d11_discovery_checkpointed',extra={})=>({ok:true,code,ordersWritten:0,effects:0,leaseReleased:true,...extra});
function fixture(results,durations=[],enabled=()=>true){
 let t=100000,i=0;const calls=[];
 const run=createD11MicrocycleDriver({now:()=>t,stillEnabled:enabled,roundOnce:async p=>{
  calls.push(p);t+=durations[i]??1000;const r=results[i++];if(r instanceof Error)throw r;return r;
 }});
 return {calls,run};
}
test('two independently selected rounds aggregate exact counts and do not report a single queue outcome',async()=>{
 const f=fixture([good('ship_order_api_acknowledged_not_collected',{effects:1}),
  good('document_task_created_check_later',{effects:1})]);
 const r=await f.run();assert.equal(f.calls.length,2);assert.deepEqual(f.calls,[{deadline:148000},{deadline:148000}]);
 assert.deepEqual(r,{ok:true,code:'d11_microcycles_completed',ordersWritten:0,effects:2,rounds:2,
  queueOutcome:null,reconciliationRequired:false,physicalHandoffConfirmed:false});
});
test('slow first round preserves envelope and exact single-round result',async()=>{
 const first=good('d11_intake_written',{ordersWritten:1});
 const f=fixture([first], [14000]);assert.deepEqual(await f.run(),first);assert.equal(f.calls.length,1);
});
test('ambiguous transport, lost release, denied eligibility, and unexpected codes stop immediately',async()=>{
 for(const r of [
  good('document_processing',{leaseReleased:false}),good('document_processing',{reconciliationRequired:true}),
  {ok:false,code:'d11_round_acquire_unconfirmed',ordersWritten:0,effects:0},
  good('fiscal_not_confirmed_by_shopee',{ok:false}),good('unexpected'),new Error('transport')
 ]){
  const f=fixture([r]);const out=await f.run();assert.equal(f.calls.length,1);
  if(r instanceof Error||r.leaseReleased===false||r.reconciliationRequired||r.code==='d11_round_acquire_unconfirmed')
   assert.equal(out.reconciliationRequired,true);
 }
});
test('second round uncertainty preserves unknown counters, never continues or fabricates completion',async()=>{
 const f=fixture([good('d11_intake_written',{ordersWritten:1}),new Error('transport')]);
 const r=await f.run();assert.equal(r.rounds,2);assert.equal(r.ok,false);assert.equal(r.ordersWritten,null);
 assert.equal(r.effects,null);assert.equal(r.reconciliationRequired,true);assert.equal(r.queueOutcome,null);
});
test('no second account preserves previous completed result, no fabricated extra round',async()=>{
 const first=good('label_attached',{queueOutcome:'complete'});
 const f=fixture([first,{ok:true,code:'d11_no_admitted_account',ordersWritten:0,effects:0}]);
 assert.deepEqual(await f.run(),first);assert.equal(f.calls.length,2);
});
test('disablement between rounds stops admission, and counters never exceed two',async()=>{
 let checks=0;const f=fixture([good('d11_intake_written',{ordersWritten:1})],[],()=>++checks===1);
 assert.equal((await f.run()).ordersWritten,1);assert.equal(f.calls.length,1);
});

test('shadow uses one invocation and returns exact result even when second is admissible',async()=>{
 let t=100000,calls=0;const logs=[],first=good('label_attached',{queueOutcome:'complete'});
 const run=createD11SingleRoundObserver({now:()=>t,log:x=>logs.push(x),roundOnce:async()=>{calls++;t+=6720;return first;}});
 assert.equal(await run(),first);assert.equal(calls,1);
 assert.deepEqual(logs,[{event:'d11_microcycle_admission',mode:'shadow',rounds:1,elapsed_ms:6720,remaining_ms:41280,continuation:'eligible',orders_written:0,effects:0}]);
});
test('shadow differentiates time, refusal and ambiguity without promoting generic 409',()=>{
 assert.equal(assessD11Continuation(good(),34999),'budget');
 assert.equal(assessD11Continuation(good(),35000),'eligible');
 assert.equal(assessD11Continuation(good('d11_round_reconciliation_refused',{ok:false}),41000),'result_not_admitted');
 assert.equal(assessD11Continuation(good('label_attached',{leaseReleased:false}),41000),'unconfirmed');
 assert.equal(assessD11Continuation(good('label_attached',{effects:null}),41000),'unconfirmed');
 assert.equal(assessD11Continuation(good(),NaN),'budget');
});
test('shadow logging errors are isolated from original outcome',async()=>{
 let calls=0;const first=good();const run=createD11SingleRoundObserver({now:()=>100,log:()=>{throw Error('log');},roundOnce:async()=>{calls++;return first;}});
 assert.equal(await run(),first);assert.equal(calls,1);
});
