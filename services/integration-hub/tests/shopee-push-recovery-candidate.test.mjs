import test from 'node:test';
import assert from 'node:assert/strict';
import {assessPushRecovery} from '../src/shopee-push-recovery-candidate.mjs';
import {makePushDispatcher,pushTaskIdentity} from '../src/shopee-push-dispatch-candidate.mjs';
const eventKey='a'.repeat(64),taskId=pushTaskIdentity(eventKey),now=1000000;
const base={eventKey,dispatchedAt:now-1000,now};
const queue={eventKey,taskId,status:'accepted',observedAt:now-500};
const worker={eventKey,taskId,status:'running',observedAt:now-500,leaseUntil:now+1000};
test('E2.6 recovery distinguishes waiting, overdue and missing evidence',()=>{
 assert.equal(assessPushRecovery(base),'await_evidence');
 assert.equal(assessPushRecovery({...base,queue}),'await_worker');
 assert.equal(assessPushRecovery({...base,dispatchedAt:now-300000}),'review_missing_execution');
 assert.equal(assessPushRecovery({...base,dispatchedAt:now-300000,queue}),'review_queue_overdue');
 assert.equal(assessPushRecovery({...base,dispatchedAt:0,queue:{...queue,observedAt:1}}),'review_queue_stale');
});
test('E2.6 expired worker never counts as active or complete',()=>{
 assert.equal(assessPushRecovery({...base,worker}),'worker_active');
 assert.equal(assessPushRecovery({...base,worker:{...worker,leaseUntil:now}}),'review_worker_expired');
 assert.equal(assessPushRecovery({...base,worker:{...worker,status:'completed'}}),'shadow_completed');
 assert.equal(assessPushRecovery({...base,worker:{...worker,taskId:'wrong'}}),'review_worker_receipt');
 assert.equal(assessPushRecovery({...base,worker:{...worker,observedAt:now+1}}),'review_worker_receipt');
 assert.equal(assessPushRecovery({...base,worker:{...worker,observedAt:0}}),'review_worker_receipt');
 assert.equal(assessPushRecovery({...base,queue:{...queue,eventKey:'b'.repeat(64)}}),'review_queue_receipt');
 assert.equal(assessPushRecovery({...base,dispatchedAt:now+1}),'review_invalid');
});
test('E2.6 prolonged synthetic queue outage and dispatcher recreation preserve identity',async()=>{
 const tasks=new Map(),attempted=[],outcomes=[];
 let attempts=0,available=false,done=false;
 const make=()=>makePushDispatcher({enabled:true,claim:async()=>done||attempts>=8?null:{eventKey,generation:++attempts,attempt:attempts},
 enqueue:async t=>{attempted.push(t.taskId);if(!available)throw Error('outage');tasks.set(t.taskId,{...t,status:'accepted'});return tasks.get(t.taskId);},
 lookup:async id=>{if(!available)throw Error('outage');return tasks.get(id);},
 finish:async(k,g,o)=>{assert.equal(k,eventKey);assert.equal(g,attempts);outcomes.push(o);done=o==='accepted';return true;}});
 for(let i=0;i<5;i++)assert.equal((await make()()).result,'retry_scheduled');
 assert.equal(tasks.size,0);
 available=true;assert.equal((await make()()).result,'dispatched');
 assert.equal(tasks.size,1);assert.equal(new Set(attempted).size,1);
 assert.deepEqual(outcomes,['retry','retry','retry','retry','retry','accepted']);
 assert.equal((await make()()).result,'idle');
});
test('E2.6 out-of-order observations remain separate task identities',()=>{
 // Keys represent independent observations; no status ordering or effect authorization.
 const older='b'.repeat(64),newer='c'.repeat(64);
 assert.notEqual(pushTaskIdentity(older),pushTaskIdentity(newer));
 assert.equal(assessPushRecovery({...base,eventKey:older,worker:{...worker,eventKey:newer,taskId:pushTaskIdentity(newer)}}),'review_worker_receipt');
});
