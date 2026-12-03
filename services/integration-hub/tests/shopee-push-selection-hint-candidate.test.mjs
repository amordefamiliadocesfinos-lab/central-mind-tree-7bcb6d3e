import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {makePushSelectionHintCandidate,comparePushHintDetail} from '../src/shopee-push-selection-hint-candidate.mjs';
import {pushTaskIdentity} from '../src/shopee-push-dispatch-candidate.mjs';
const now=1800000000000,accountId='d26c7a30-aa4a-4441-8012-600d70453689',shopId=1357031949,partnerId=2047685;
function event(delta={}){
 const e={accountId,shopId,partnerId,orderSn:'FIXTURE123',status:'TO_CONFIRM_RECEIVE',updateTime:now/1000-10,code:3,schemaVersion:1,dispatchState:'dispatched',...delta};
 e.eventKey=createHash('sha256').update(JSON.stringify(['shopee-order-status-v1',e.partnerId,e.shopId,e.orderSn,e.status,e.updateTime])).digest('hex');return e;
}
const e=event(),taskFor=e=>({eventKey:e.eventKey,taskId:pushTaskIdentity(e.eventKey)});
const admission={accountId,shopId,partnerId,generation:1,mode:'d11',active:true,enabled:true,paused:false,halted:false,policyRevision:1,leaseActive:false,checkedAt:now,intakeAdmitted:true,discoverAdmitted:true,discoverExpiresAt:now+120000};
function harness(opts={}){
 const calls=[];
 const run=makePushSelectionHintCandidate({enabled:true,now:()=>now,readVersionedEvent:async k=>{calls.push(['event',k]);return e;},readAdmission:async k=>{calls.push(['admission',k]);return admission;},...opts});
 return {run,calls};
}
const noEffects=r=>{assert.equal(r.shadow,true);assert.equal(r.ordersWritten,0);assert.equal(r.effects,0);};
test('G653 defaults off and rejects caller-supplied order or action without reads',async()=>{
 const off=harness({enabled:false});assert.equal((await off.run(taskFor(e))).code,'hint_disabled');assert.deepEqual(off.calls,[]);
 const h=harness();for(const t of [null,{...taskFor(e),orderSn:'OTHER123'},{...taskFor(e),action:'ship'},{...taskFor(e),taskId:'wrong'}]){const r=await h.run(t);assert.equal(r.code,'shadow_invalid_task');noEffects(r);}assert.deepEqual(h.calls,[]);
});
test('G653 canonical pilot event yields only immutable hint after two admissions; stable replay identity',async()=>{
 const h=harness(),a=await h.run(taskFor(e)),b=await h.run(taskFor(e));assert.equal(a.code,'hint_candidate_only');noEffects(a);assert.deepEqual(a,b);assert.equal(a.hint.eventKey,e.eventKey);assert.equal(a.hint.orderSn,e.orderSn);assert.equal(a.hint.policyRevision,1);assert.ok(Object.isFrozen(a.hint));assert.deepEqual(h.calls.map(x=>x[0]),['event','admission','admission','event','admission','admission']);
});
test('G653 rejects other accounts, partners, forged version, missing version and future event',async()=>{
 for(const x of [event({accountId:'f81cb160-badf-4382-863e-b8fd78bdfe7a',shopId:255964662}),event({partnerId:99}),{...e,updateTime:e.updateTime-1},event({updateTime:now/1000+1}),{...e,status:undefined},{...e,dispatchState:'pending'},{...e,extra:'unexpected'}]){
  const h=harness({readVersionedEvent:async()=>x});const r=await h.run(taskFor(x));assert.equal(r.code,'shadow_event_refused');assert.equal(r.hint,null);noEffects(r);assert.deepEqual(h.calls,[]);
 }
});
test('G653 preserves pause, busy, expiry, generation and revision refusals',async()=>{
 for(const [delta,code] of [[{paused:true},'shadow_not_admitted'],[{leaseActive:true},'shadow_busy'],[{discoverExpiresAt:now+90000},'shadow_policy_unconfirmed'],[{intakeAdmitted:false},'shadow_policy_unconfirmed']]){
  const r=await harness({readAdmission:async()=>({...admission,...delta})}).run(taskFor(e));assert.equal(r.code,code);assert.equal(r.hint,null);noEffects(r);
 }
 for(const delta of [{generation:2},{policyRevision:2},{leaseActive:true}]){
  let n=0;const r=await harness({readAdmission:async()=>++n===1?admission:{...admission,...delta}}).run(taskFor(e));assert.equal(r.code,'shadow_scope_changed');assert.equal(r.hint,null);
 }
});
test('G653 missing or failing read cannot produce hint',async()=>{
 for(const opts of [{readVersionedEvent:async()=>{throw Error('fixture');}},{readAdmission:async()=>{throw Error('fixture');}}]){
  const r=await harness(opts).run(taskFor(e));assert.equal(r.hint,null);noEffects(r);
 }
});
test('G653 official detail comparison retains divergent or newer versions without authority',async()=>{
 const {hint}=await harness().run(taskFor(e));
 const d={accountId,shopId,partnerId,orderSn:e.orderSn,status:e.status,updateTime:e.updateTime};
 for(const [delta,code] of [[{},'detail_exact_version'],[{updateTime:d.updateTime-1},'detail_older_version'],[{updateTime:d.updateTime+3},'detail_newer_same_status'],[{updateTime:d.updateTime+3,status:'COMPLETED'},'detail_newer_changed_status'],[{status:'COMPLETED'},'detail_same_version_conflict'],[{shopId:255964662},'detail_unconfirmed'],[{orderSn:'WRONG123'},'detail_unconfirmed'],[{updateTime:undefined},'detail_unconfirmed']]){
  const r=comparePushHintDetail(hint,{...d,...delta});assert.equal(r.code,code);noEffects(r);assert.equal(r.hint,null);
 }
 assert.equal(comparePushHintDetail({...hint,updateTime:1},d).code,'hint_invalid');
});
test('G653 same order with a later version retains distinct stable event identity',async()=>{
 const next=event({updateTime:e.updateTime+1});const a=await harness().run(taskFor(e)),b=await harness({readVersionedEvent:async()=>next}).run(taskFor(next));assert.equal(b.code,'hint_candidate_only');assert.equal(a.hint.orderSn,b.hint.orderSn);assert.notEqual(a.hint.eventKey,b.hint.eventKey);noEffects(b);
});
