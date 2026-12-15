import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRuntimeGateway,signRuntimeCall} from '../../../supabase/functions/shopee-push-runtime/protocol.mjs';
import {makePrivatePushRuntime,runBoundedDispatchBatch} from '../src/shopee-push-private-runtime-candidate.mjs';
import {pushTaskIdentity} from '../src/shopee-push-dispatch-candidate.mjs';
const dispatch='a'.repeat(64),worker='b'.repeat(64),key='c'.repeat(64);
const task={eventKey:key,taskId:pushTaskIdentity(key)};
const req=(role,secret,action,args,now)=>{const s=signRuntimeCall({role,secret,action,args,now});return {body:s.body,role,timestamp:s.headers['x-push-timestamp'],id:s.headers['x-push-request-id'],signature:s.headers['x-push-signature']};};
test('gateway scopes role, validates HMAC and freshness, default off',async()=>{
 let calls=0;const g=makeRuntimeGateway({enabled:{dispatch:true,worker:true},secrets:{dispatch,worker},execute:async()=>{calls++;return null;}});
 assert.equal((await g(req('dispatch',dispatch,'claim',{}))).status,200);
 assert.equal((await g(req('dispatch',worker,'claim',{}))).status,401);
 assert.equal((await g(req('worker',worker,'claim',{key},Date.now()-121000))).status,401);
 const tampered=req('worker',worker,'claim',{key});tampered.body=Buffer.from('{"action":"claim","args":{}}');assert.equal((await g(tampered)).status,401);
 assert.throws(()=>req('dispatch',dispatch,'event',{key}));
 assert.equal((await makeRuntimeGateway()(req('dispatch',dispatch,'claim',{}))).status,503);assert.equal(calls,1);
});
const body=value=>Buffer.from(JSON.stringify(value));
const call=(runtime,role,value)=>runtime({method:'POST',url:'/internal/shopee/push/'+role,body:body(value),headers:{'content-type':'application/json'}});
test('private runtime OFF, route segregation, no commercial route',async()=>{
 const d=makePrivatePushRuntime({role:'dispatch'});
 assert.equal(await call(d,'dispatch',{}),503);assert.equal(await call(d,'shadow',task),404);
 assert.equal(await d({method:'POST',url:'/internal/shopee/d11/cycle/run'}),404);
 assert.equal(await d({method:'GET',url:'/health'}),204);
});
test('worker early delivery retry, then durable result and duplicate receipt via gateway',async()=>{
 let dispatched=false,completed=false;let calls=[];
 const g=makeRuntimeGateway({enabled:{worker:true},secrets:{dispatch,worker},execute:async x=>{
  calls.push(x.action);assert.equal(x.role,'worker');
  if(x.action==='claim')return dispatched&&!completed?1:null;
  if(x.action==='receipt')return completed?{eventKey:key,status:'completed'}:null;
  if(x.action==='event')return {eventKey:key,accountId:'00000000-0000-4000-8000-000000000101',shopId:101,partnerId:2047685,code:3,schemaVersion:1,orderSn:'FIXTURE1',dispatchState:'dispatched'};
  if(x.action==='admission')return {accountId:'00000000-0000-4000-8000-000000000101',shopId:101,partnerId:2047685,generation:0,mode:'legacy',active:true};
  if(x.action==='finish'){assert.equal(x.args.code,'shadow_not_admitted');completed=true;return true;}
  throw Error('unexpected');
 }});
 const fetchImpl=async(url,opt)=>{assert.ok(url.endsWith('/shopee-push-runtime'));const h=opt.headers;const r=await g({body:opt.body,role:h['x-push-role'],timestamp:h['x-push-timestamp'],id:h['x-push-request-id'],signature:h['x-push-signature']});return new Response(JSON.stringify(r.body),{status:r.status});};
 const metrics=[];const w=makePrivatePushRuntime({role:'worker',enabled:true,secret:worker,fetchImpl,observe:x=>metrics.push(x)});
 assert.equal(await call(w,'shadow',task),503);dispatched=true;
 assert.equal(await call(w,'shadow',task),204);assert.equal(await call(w,'shadow',task),204);
 assert.equal(calls.filter(x=>x==='finish').length,1);assert.equal(await call(w,'dispatch',{}),404);
 assert.deepEqual(metrics.map(x=>x.result),['retry_required','acknowledged','acknowledged']);
 assert.ok(metrics.every(x=>x.role==='worker'&&x.operation==='shadow'&&x.elapsedMs>=0));
 assert.ok(!JSON.stringify(metrics).includes(key));assert.ok(!JSON.stringify(metrics).includes(worker));
});
test('dispatcher composes signed Core claim, Cloud Tasks receipt and fenced finish',async()=>{
 let finishes=0,claims=0,queued=0;
 const g=makeRuntimeGateway({enabled:{dispatch:true},secrets:{dispatch,worker},execute:async x=>{
  assert.equal(x.role,'dispatch');
  if(x.action==='claim'){claims++;return {eventKey:key,generation:2,attempt:1};}
  if(x.action==='finish'){assert.deepEqual(x.args,{key,generation:2,outcome:'accepted'});finishes++;return true;}
  throw Error('unexpected');
 }});
 const queueConfig={project:'fixture-project',region:'southamerica-east1',queue:'fixture-push',workerUrl:'https://fixture-worker.run.app/internal/shopee/push/shadow',invokerEmail:'fixture-invoker@fixture-project.iam.gserviceaccount.com'};
 const fetchImpl=async(url,opt)=>{
  if(url.startsWith('https://cloudtasks.googleapis.com/')){queued++;assert.equal(opt.headers.authorization,'Bearer fixture-token');return new Response(JSON.stringify(JSON.parse(opt.body).task));}
  const h=opt.headers;const r=await g({body:opt.body,role:h['x-push-role'],timestamp:h['x-push-timestamp'],id:h['x-push-request-id'],signature:h['x-push-signature']});return new Response(JSON.stringify(r.body),{status:r.status});
 };
 const d=makePrivatePushRuntime({role:'dispatch',enabled:true,secret:dispatch,queueConfig,fetchImpl,getAccessToken:async()=> 'fixture-token'});
 assert.equal(await call(d,'dispatch',{}),204);assert.equal(claims,1);assert.equal(queued,1);assert.equal(finishes,1);
});

test('bounded dispatch batch keeps default single claim and stops on idle, uncertainty or limit',async()=>{
 let calls=0;
 const all=async()=>{calls++;return {result:'dispatched'};};
 assert.deepEqual(await runBoundedDispatchBatch({dispatch:all}),{status:204,result:'limit_reached',attempted:1,dispatched:1});
 assert.equal(calls,1);calls=0;
 assert.deepEqual(await runBoundedDispatchBatch({dispatch:all,maxClaims:32}),{status:204,result:'limit_reached',attempted:32,dispatched:32});
 assert.equal(calls,32);
 for(const result of ['idle','finish_unconfirmed','claim_lost','retry_scheduled']){
  calls=0;
  const r=await runBoundedDispatchBatch({maxClaims:32,dispatch:async()=>({result:++calls===1?'dispatched':result})});
  assert.equal(calls,2);assert.equal(r.dispatched,1);assert.equal(r.status,result==='idle'?204:503);
 }
 await assert.rejects(runBoundedDispatchBatch({dispatch:all,maxClaims:33}),/invalid_dispatch_batch/);
});
test('bounded dispatch batch reserves time for a complete final attempt',async()=>{
 let calls=0,clock=0;
 const r=await runBoundedDispatchBatch({maxClaims:32,clock:()=>clock,dispatch:async()=>{calls++;clock+=10000;return {result:'dispatched'};}});
 assert.deepEqual(r,{status:204,result:'budget_reached',attempted:3,dispatched:3});assert.equal(calls,3);
});

test('paced batch respects per-account interval, bounded idle retry, budget and uncertainty',async()=>{
 let clock=0, next=0, waits=0;
 const single=await runBoundedDispatchBatch({maxClaims:32,paceIdle:true,clock:()=>clock,
  sleep:async ms=>{waits++;clock+=ms;},dispatch:async()=>{
   if(clock<next)return {result:'idle'};
   next=clock+1000;clock+=200;return {result:'dispatched'};
  }});
 assert.equal(single.status,204);assert.ok(single.dispatched>=20);assert.ok(single.attempted<=64);
 assert.ok(clock<=29000);assert.ok(waits>0);
 let calls=0;waits=0;clock=0;
 const empty=await runBoundedDispatchBatch({maxClaims:32,paceIdle:true,clock:()=>clock,
  sleep:async ms=>{waits++;clock+=ms;},dispatch:async()=>({result:++calls===1?'dispatched':'idle'})});
 assert.deepEqual(empty,{status:204,result:'idle',attempted:3,dispatched:1});assert.equal(waits,1);
 calls=0;waits=0;
 const uncertain=await runBoundedDispatchBatch({maxClaims:32,paceIdle:true,clock:()=>clock,
  sleep:async()=>{waits++;},dispatch:async()=>({result:++calls===1?'dispatched':'retry_scheduled'})});
 assert.equal(uncertain.status,503);assert.equal(calls,2);assert.equal(waits,0);
 calls=0;
 const noWork=await runBoundedDispatchBatch({maxClaims:32,paceIdle:true,dispatch:async()=>{calls++;return {result:'idle'};}});
 assert.equal(noWork.attempted,1);
});
