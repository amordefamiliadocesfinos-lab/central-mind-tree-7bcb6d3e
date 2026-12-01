import test from 'node:test';
import assert from 'node:assert/strict';
import {makeD11PushShadow} from '../src/shopee-push-d11-shadow-candidate.mjs';
import {pushTaskIdentity} from '../src/shopee-push-dispatch-candidate.mjs';
const key='a'.repeat(64),account='00000000-0000-4000-8000-000000000101',other='00000000-0000-4000-8000-000000000102',now=1800000000000;
const task={eventKey:key,taskId:pushTaskIdentity(key)};
const event={eventKey:key,accountId:account,partnerId:2047685,shopId:101,dispatchState:'dispatched',code:3,schemaVersion:1,orderSn:'FIXTURE1'};
const admission={accountId:account,partnerId:2047685,shopId:101,generation:0,mode:'d11',active:true,enabled:true,paused:false,halted:false,policyRevision:1,leaseActive:false,checkedAt:now,intakeAdmitted:true,discoverAdmitted:true,discoverExpiresAt:now+100000};
function harness(opts={}){
 const calls=[],metrics=[];
 const run=makeD11PushShadow({enabled:true,now:()=>now,readEvent:async k=>{calls.push(['event',k]);return event;},readAdmission:async a=>{calls.push(['admission',a]);return admission;},observe:x=>metrics.push(x),...opts});
 return {run,calls,metrics};
}
async function check(run,input,code){
 assert.deepEqual(await run(input),{code,ordersWritten:0,effects:0,shadow:true});
}
test('shadow default off, invalid task and extra commercial input fail closed',async()=>{
 const off=harness({enabled:false});await check(off.run,task,'shadow_disabled');assert.equal(off.calls.length,0);
 const h=harness();for(const t of [{...task,action:'ship'},{...task,taskId:'wrong'},null])await check(h.run,t,'shadow_invalid_task');
 assert.equal(h.calls.length,0);
});
test('shadow only reads durable dispatched event and same account twice',async()=>{
 const h=harness();await check(h.run,task,'shadow_would_request_core_selection');
 assert.deepEqual(h.calls,[['event',key],['admission',account],['admission',account]]);
 assert.deepEqual(h.metrics,[{code:'shadow_would_request_core_selection'}]);
});
test('shadow refuses inconsistent event and unavailable event',async()=>{
 for(const e of [null,{...event,dispatchState:'leased'},{...event,eventKey:'b'.repeat(64)},{...event,orderSn:'x'},{...event,code:4}]){
 const h=harness({readEvent:async()=>e});await check(h.run,task,'shadow_event_refused');assert.equal(h.calls.length,0);
 }
 await check(harness({readEvent:async()=>{throw Error();}}).run,task,'shadow_event_unavailable');
});
test('shadow refuses cross account, partner, shop and invalid generation',async()=>{
 for(const delta of [{accountId:other},{shopId:102},{partnerId:99},{generation:-1}])
 await check(harness({readAdmission:async()=>({...admission,...delta})}).run,task,'shadow_scope_mismatch');
});
test('shadow refuses legacy, paused, disabled, halted or invalid policy',async()=>{
 for(const delta of [{mode:'legacy'},{mode:'transitioning'},{active:false},{paused:true},{enabled:false},{halted:true},{policyRevision:0}])
 await check(harness({readAdmission:async()=>({...admission,...delta})}).run,task,'shadow_not_admitted');
 await check(harness({readAdmission:async()=>({...admission,leaseActive:true})}).run,task,'shadow_busy');
});
test('shadow requires both canonical admissions, fresh snapshot and policy horizon',async()=>{
 for(const delta of [{intakeAdmitted:false},{discoverAdmitted:false},{discoverExpiresAt:now+90000},{checkedAt:now-5001},{checkedAt:now+1}])
 await check(harness({readAdmission:async()=>({...admission,...delta})}).run,task,'shadow_policy_unconfirmed');
});
test('shadow detects observed engine generation, policy and scheduler changes',async()=>{
 for(const delta of [{generation:1},{policyRevision:2},{leaseActive:true},{paused:true},{shopId:102},{checkedAt:now-1}]){
 let n=0;await check(harness({readAdmission:async()=>++n===1?admission:{...admission,...delta}}).run,task,'shadow_scope_changed');
 }
});
test('shadow handles unavailable admission and telemetry without commercial effects',async()=>{
 await check(harness({readAdmission:async()=>{throw Error();}}).run,task,'shadow_admission_unavailable');
 await check(harness({observe:()=>{throw Error();}}).run,task,'shadow_would_request_core_selection');
});
