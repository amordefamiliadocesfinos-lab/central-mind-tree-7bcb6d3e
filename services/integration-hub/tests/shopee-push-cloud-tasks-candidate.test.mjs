import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCloudTasksPushAdapter,makePushTaskDelivery} from '../src/shopee-push-cloud-tasks-candidate.mjs';
import {makePushDispatcher,pushTaskIdentity} from '../src/shopee-push-dispatch-candidate.mjs';
const key='a'.repeat(64),task={taskId:pushTaskIdentity(key),eventKey:key};
const project='fixture-project',region='southamerica-east1',queue='fixture-push';
const workerUrl='https://fixture-worker.run.app/internal/shopee/push/shadow',invokerEmail='fixture-invoker@fixture-project.iam.gserviceaccount.com';
const parent='https://cloudtasks.googleapis.com/v2/projects/'+project+'/locations/'+region+'/queues/'+queue+'/tasks';
const config={enabled:true,project,region,queue,workerUrl,invokerEmail,getAccessToken:async()=> 'fixture-token'};
const reply=(value,status=200)=>new Response(JSON.stringify(value),{status});
test('default OFF never requests token; invalid config and tasks fail closed',async()=>{
 const off=makeCloudTasksPushAdapter({getAccessToken:()=>{throw Error('unexpected');}});
 assert.equal(await off.enqueue(task),null);assert.equal(await off.lookup(task.taskId),null);
 for(const patch of [{workerUrl:'https://evil.invalid/internal/shopee/push/shadow'},{workerUrl:workerUrl+'?x=1'},{invokerEmail:'other@wrong.iam.gserviceaccount.com'},{queue:'x/../y'},{timeoutMs:99999}])
  assert.throws(()=>makeCloudTasksPushAdapter({...config,...patch}));
 const a=makeCloudTasksPushAdapter({...config,fetchImpl:()=>{throw Error('unexpected');}});
 await assert.rejects(a.enqueue({...task,orderSn:'private'}),/invalid_push_task/);
 await assert.rejects(a.lookup('../wrong'),/invalid_push_task/);
});
function fixture({lose=false,conflict=false,missing=false,mutate=x=>x}={}){
 let stored;const calls=[];
 const adapter=makeCloudTasksPushAdapter({...config,fetchImpl:async(url,opt)=>{
  calls.push([url,opt.method]);assert.equal(opt.redirect,'error');assert.equal(opt.headers.authorization,'Bearer fixture-token');
  if(opt.method==='POST'){
   assert.equal(url,parent);const p=JSON.parse(opt.body);assert.equal(p.responseView,'FULL');
   assert.equal(p.task.name,parent.slice('https://cloudtasks.googleapis.com/v2/'.length)+'/'+task.taskId);
   assert.deepEqual(JSON.parse(Buffer.from(p.task.httpRequest.body,'base64')),task);
   assert.deepEqual(p.task.httpRequest.oidcToken,{serviceAccountEmail:invokerEmail,audience:'https://fixture-worker.run.app'});
   assert.equal(p.task.httpRequest.url,workerUrl);assert.equal(p.task.httpRequest.httpMethod,'POST');
   stored=p.task;
   if(lose)throw Error('lost response fixture');
   if(conflict)return reply({},409);
   return reply(mutate(structuredClone(stored)));
  }
  assert.equal(url,parent+'/'+task.taskId+'?responseView=FULL');
  return missing?reply({},404):reply(mutate(structuredClone(stored)));
 }});
 return {adapter,calls};
}
test('create full receipt validates exact target, body and identity',async()=>{
 const {adapter,calls}=fixture();assert.deepEqual(await adapter.enqueue(task),{...task,status:'accepted'});
 assert.equal(calls.length,1);
});
test('lost create response and 409 reconcile by FULL get, never assume already exists',async()=>{
 for(const option of [{lose:true},{conflict:true},{conflict:true,missing:true}]){
  const {adapter,calls}=fixture(option);const finish=[];
  const dispatch=makePushDispatcher({enabled:true,claim:async()=>({eventKey:key,generation:1,attempt:1}),...adapter,finish:async(...a)=>{finish.push(a);return true;}});
  assert.equal((await dispatch()).result,option.missing?'retry_scheduled':'dispatched');
  assert.deepEqual(finish,[[key,1,option.missing?'retry':'accepted']]);assert.equal(calls.length,2);
 }
});
test('incorrect target, payload, name or OIDC never gives accepted receipt',async()=>{
 for(const mutate of [x=>({...x,name:'wrong'}),x=>({...x,httpRequest:{...x.httpRequest,url:'https://other.run.app/other'}}),x=>({...x,httpRequest:{...x.httpRequest,body:'e30='}}),x=>({...x,httpRequest:{...x.httpRequest,oidcToken:{}}}),x=>({name:x.name})]){
  const {adapter}=fixture({mutate});assert.equal(await adapter.enqueue(task),null);assert.equal(await adapter.lookup(task.taskId),null);
 }
});
test('provider failure, oversized response and malformed response remain unconfirmed',async()=>{
 for(const response of [()=>reply({},403),()=>reply({},429),()=>reply({},503),()=>new Response('x'.repeat(17000)),()=>new Response('not json')]){
  const a=makeCloudTasksPushAdapter({...config,fetchImpl:async()=>response()});
  await assert.rejects(a.enqueue(task),/push_queue_unconfirmed/);
 }
});
test('timeout remains unconfirmed and credential errors are sanitized',async()=>{
 const a=makeCloudTasksPushAdapter({...config,timeoutMs:100,fetchImpl:async(_url,{signal})=>new Promise((_,reject)=>{const keepAlive=setTimeout(()=>reject(Error('fixture timeout')),1000);signal.addEventListener('abort',()=>{clearTimeout(keepAlive);reject(Error('private fixture'));},{once:true});})});
 await assert.rejects(a.enqueue(task),/^Error: push_queue_unconfirmed$/);
 const b=makeCloudTasksPushAdapter({...config,getAccessToken:async()=>{throw Error('private fixture');}});
 await assert.rejects(b.enqueue(task),/^Error: push_queue_unconfirmed$/);
});
test('early delivery and live lease retry; completion receipt ACKs repeat or lost finish',async()=>{
 let phase='pending',receipt=null;
 const delivery=makePushTaskDelivery({enabled:true,worker:async()=>phase==='dispatched'?{code:'worker_shadow_recorded',ordersWritten:0,effects:0}:{code:'worker_not_claimed',ordersWritten:0,effects:0},readReceipt:async()=>receipt});
 assert.equal(await delivery(task),503);
 phase='leased';assert.equal(await delivery(task),503);
 phase='dispatched';assert.equal(await delivery(task),204);
 phase='done';receipt={eventKey:key,status:'completed'};assert.equal(await delivery(task),204);
 receipt={eventKey:'b'.repeat(64),status:'completed'};assert.equal(await delivery(task),503);
 const lost=makePushTaskDelivery({enabled:true,worker:async()=>({code:'worker_finish_unconfirmed'}),readReceipt:async()=>({eventKey:key,status:'completed'})});assert.equal(await lost(task),204);
});
test('delivery disabled, invalid, uncertain and review do not ACK',async()=>{
 assert.equal(await makePushTaskDelivery()(task),503);
 for(const code of ['worker_disabled','worker_assessment_unconfirmed','worker_claim_unconfirmed','worker_not_claimed']){
  const d=makePushTaskDelivery({enabled:true,worker:async()=>({code}),readReceipt:async()=>({eventKey:key,status:'review'})});
  assert.equal(await d(task),503);assert.equal(await d({...task,extra:1}),400);
 }
});
