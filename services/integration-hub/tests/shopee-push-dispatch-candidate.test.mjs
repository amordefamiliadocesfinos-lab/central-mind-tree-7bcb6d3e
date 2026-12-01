import test from 'node:test';
import assert from 'node:assert/strict';
import {makePushDispatcher,pushTaskIdentity,assessDispatchRecovery} from '../src/shopee-push-dispatch-candidate.mjs';
const key='a'.repeat(64),other='b'.repeat(64);
function harness(options={}){
 const tasks=new Map(),finishes=[],metrics=[];
 const claim=async()=>({eventKey:key,generation:1,attempt:1});
 const enqueue=async task=>{if(!tasks.has(task.taskId))tasks.set(task.taskId,{...task,status:'accepted'});return tasks.get(task.taskId);};
 const lookup=async id=>tasks.get(id);
 const finish=async(...args)=>{finishes.push(args);return true;};
 const dispatch=makePushDispatcher({enabled:true,claim,enqueue,lookup,finish,observe:x=>metrics.push(x),...options});
 return {dispatch,tasks,finishes,metrics,enqueue,lookup};
}
test('dispatch default off and deterministic opaque task identity',async()=>{
 const h=harness({enabled:false,claim:async()=>{throw Error('not called');}});
 assert.deepEqual(await h.dispatch(),{result:'disabled'});
 assert.equal(pushTaskIdentity(key),'sho-push-v1-'+key);
 assert.notEqual(pushTaskIdentity(key),pushTaskIdentity(other));
 assert.throws(()=>pushTaskIdentity('invalid'));
});
test('dispatch accepted only with matching queue receipt and current generation',async()=>{
 const h=harness();assert.deepEqual(await h.dispatch(),{result:'dispatched'});
 assert.equal(h.tasks.size,1);assert.deepEqual(h.finishes,[[key,1,'accepted']]);
 assert.deepEqual(h.metrics,[{result:'dispatched'}]);
});
test('dispatch lost response reconciles existing task without duplicate',async()=>{
 const base=harness();
 const h=harness({enqueue:async task=>{await base.enqueue(task);throw Error('response lost');},lookup:base.lookup});
 assert.equal((await h.dispatch()).result,'dispatched');assert.equal(base.tasks.size,1);
 assert.deepEqual(h.finishes,[[key,1,'accepted']]);
});
test('dispatch absent or mismatched receipt schedules retry, never success',async()=>{
 for(const receipt of [undefined,{taskId:pushTaskIdentity(other),eventKey:other,status:'accepted'},{taskId:pushTaskIdentity(key),eventKey:key,status:'unknown'}]){
  const h=harness({enqueue:async()=>receipt,lookup:async()=>receipt});
  assert.equal((await h.dispatch()).result,'retry_scheduled');assert.deepEqual(h.finishes,[[key,1,'retry']]);
 }
});
test('dispatch stale claim and uncertain finish are not acknowledged',async()=>{
 for(const [finish,result] of [[async()=>false,'claim_lost'],[async()=>{throw Error('lost');},'finish_unconfirmed']]){
  const h=harness({finish});assert.equal((await h.dispatch()).result,result);
 }
});
test('dispatch reattempt after lost finish retains identical task identity',async()=>{
 const tasks=new Map();let generation=0,finishCount=0;const seen=[];
 const dispatch=makePushDispatcher({enabled:true,claim:async()=>({eventKey:key,generation:++generation,attempt:generation}),
 enqueue:async t=>{seen.push(t.taskId);tasks.set(t.taskId,{...t,status:'accepted'});return tasks.get(t.taskId);},lookup:async id=>tasks.get(id),
 finish:async()=>{if(++finishCount===1)throw Error('receipt lost');return true;}});
 assert.equal((await dispatch()).result,'finish_unconfirmed');assert.equal((await dispatch()).result,'dispatched');
 assert.equal(tasks.size,1);assert.equal(seen[0],seen[1]);
});
test('dispatch rejects invalid claim and isolates metrics failures',async()=>{
 const h=harness({claim:async()=>({eventKey:key,generation:0,attempt:1}),observe:()=>{throw Error('metric failure');}});
 assert.equal((await h.dispatch()).result,'invalid_claim');assert.equal(h.tasks.size,0);
 assert.equal((await harness({claim:async()=>null}).dispatch()).result,'idle');
 assert.equal((await harness({claim:async()=>{throw Error();}}).dispatch()).result,'claim_unavailable');
});
test('dispatch recovery assessment distinguishes enqueue from completed work',()=>{
 const receipt={eventKey:key,taskId:pushTaskIdentity(key),status:'accepted'};
 assert.equal(assessDispatchRecovery({eventKey:key,queueReceipt:receipt}),'await_worker');
 assert.equal(assessDispatchRecovery({eventKey:key}),'review_missing_execution');
 assert.equal(assessDispatchRecovery({eventKey:key,workerReceipt:{eventKey:key,status:'running'}}),'worker_active');
 assert.equal(assessDispatchRecovery({eventKey:key,workerReceipt:{eventKey:key,status:'completed'}}),'completed');
 assert.equal(assessDispatchRecovery({eventKey:key,workerReceipt:{eventKey:other,status:'completed'}}),'review_missing_execution');
});
