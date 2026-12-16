import test from 'node:test';
import assert from 'node:assert/strict';
import {createD11PushEvent} from '../src/shopee-d11-push-event.mjs';
import {handleRequest} from '../src/app.mjs';
import {makeCloudTasksPushAdapter} from '../src/shopee-push-cloud-tasks-candidate.mjs';
import {pushTaskIdentity} from '../src/shopee-push-dispatch-candidate.mjs';
import {executeD11BridgeAction,isD11BridgeActionEnabled} from '../../../supabase/functions/integration-core-bridge/d11-bridge.mjs';
const A='d26c7a30-aa4a-4441-8012-600d70453689',B='f81cb160-badf-4382-863e-b8fd78bdfe7a';
const L='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',M='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',K='c'.repeat(64),SN='FIXTUREA2001';
const N=Date.now(),iso=t=>new Date(t).toISOString(),sec=Math.floor(N/1000);
const on=k=>['SHOPEE_D11_PUSH_ENABLED','SHOPEE_U03_HUB_ENABLED','SHOPEE_U03_ADMISSION_ENABLED','SHOPEE_D11_RECURRING_ENABLED','SHOPEE_D11_INTAKE_ENABLED','SHOPEE_LIVE_PARTNER_KEY','SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY'].includes(k)?'true':undefined;
const scope={status:'reading',channel_account_id:A,lease_id:L,revision:1,shop_id:1357031949,partner_id:2047685,history_cutoff:sec-120,
 order_sn:SN,event_update_time:sec-1,event_status:'READY_TO_SHIP',lease_started_at:iso(N-1000),expires_at:iso(N+60000)};
const processing={status:'processing',channel_account_id:A,lease_id:M,policy_revision:1,work_budget_ms:48000,candidate_order_sn:SN,expires_at:iso(N+120000)};
function fixture({busy=false,foreign=false,stale=false,unconfirmed=false,elapsed=0}={}){
 const calls=[];let phase='new',clock=N,reads=0,rounds=0;
 const run=createD11PushEvent({getEnv:on,now:()=>clock,observe:()=>{},
  call:async({action,data})=>{
   assert.equal(action,'shopee.d11.push.event');assert.equal(data.event_key,K);calls.push(data.operation);
   let payload;
   switch(data.operation){
    case 'reserve':payload=busy?{status:'retry'}:phase==='ready'?processing:scope;break;
    case 'scope':payload=foreign?{...scope,channel_account_id:B}:scope;break;
    case 'finish_read':assert.equal(data.lease_id,L);assert.match(data.payload_hash,/^[a-f0-9]{64}$/);phase='ready';payload={status:stale?'refused':'ready'};clock+=elapsed;break;
    case 'release_read':assert.equal(data.lease_id,L);payload={status:'retry'};break;
    case 'ack':assert.equal(data.lease_id,M);payload={status:'done'};break;
    default:assert.fail(data.operation);
   }
   return {ok:true,payload};
  },
  readConnection:async data=>{assert.equal(data.channel_account_id,A);return {ok:true,payload:{shop_id:scope.shop_id,partner_id:2047685,access_token_expires_at:iso(N+300000),access_token_ciphertext:'fixture'}}},
  decryptToken:async()=> 'fixture',
  detailOrders:async args=>{reads++;assert.deepEqual(args.orderSnList,[SN]);assert.equal(args.shopId,scope.shop_id);return {response:{ok:true},payload:{request_id:'a2_fixture_1',response:{order_list:[{order_sn:SN,order_status:'READY_TO_SHIP',create_time:sec-100,update_time:sec-1,split_up:false,package_list:[{package_number:'PKG1',logistics_status:'LOGISTICS_READY'}],item_list:[{item_id:1,model_id:2,model_quantity_purchased:1}]}]}}}},
  persistSnapshot:async x=>{assert.equal(x.channel_account_id,A);assert.equal(x.external_entity_id,SN);assert.equal(x.payload.request_id,'a2_fixture_1');return {ok:true}},
  makeAdapters:()=>({}),
  makeRound:({adapters})=>async q=>{rounds++;assert.equal(q.accountId,A);assert.equal(q.discoveryTurn,false);assert.equal(await adapters.acquirePreflight(B),null);assert.deepEqual(await adapters.acquirePreflight(A),{...processing,status:'acquired'});assert.equal(await adapters.acquirePreflight(A),null);return {leaseReleased:!unconfirmed,reconciliationRequired:unconfirmed}}
 });
 return {run,calls,counts:()=>({reads,rounds})};
}
test('A2 exact event reads official detail and runs same D11 with a separate lease',async()=>{
 const f=fixture();assert.deepEqual(await f.run(K),{status:'done'});
 assert.deepEqual(f.calls,['reserve','scope','scope','finish_read','reserve','ack']);
 assert.deepEqual(f.counts(),{reads:1,rounds:1});
});
test('A2 busy, foreign scope, stale proof, no time and uncertain D11 never replay effects',async()=>{
 for(const options of [{busy:true},{foreign:true},{stale:true},{elapsed:20000},{unconfirmed:true}]){
  const f=fixture(options);assert.equal((await f.run(K)).status,'retry');
  assert.equal(f.calls.includes('ack'),false);
  if(!options.unconfirmed)assert.equal(f.counts().rounds,0);
  if(options.foreign||options.stale)assert.equal(f.calls.at(-1),'release_read');
  if(options.busy)assert.equal(f.counts().reads,0);
 }
});
test('A2 default OFF and competing writer prevent admission; private route rejects arbitrary identity',async()=>{
 const f=createD11PushEvent({getEnv:()=>undefined,call:()=>assert.fail('disabled call')});
 assert.equal((await f(K)).status,'retry');
 const conflict=createD11PushEvent({getEnv:k=>k==='SHOPEE_LIVE_COMMIT_ENABLED'?'true':on(k),call:()=>assert.fail('competing writer')});
 assert.equal((await conflict(K)).status,'retry');
 const request={method:'POST',path:'/internal/shopee/d11/push',query:{},headers:{'x-shopee-push-event':K}};
 const opts={handleShopeeLive:async()=>null,getEnv:on,runD11Push:async k=>{assert.equal(k,K);return {status:'done'}}};
 assert.equal((await handleRequest(request,{...opts,getEnv:()=>undefined})).status,503);
 assert.equal((await handleRequest({...request,query:{account:A}},opts)).status,400);
 assert.equal((await handleRequest({...request,headers:{'x-shopee-push-event':'bad'}},opts)).status,400);
 assert.equal((await handleRequest(request,opts)).status,200);
});
test('A2 signed bridge accepts only event key, operation and exact receipt identity',async()=>{
 const action='shopee.d11.push.event';
 assert.equal(isD11BridgeActionEnabled(action,k=>k==='SHOPEE_D11_BRIDGE_ENABLED'?'true':undefined),false);
 let calls=0;const core={rpc:async(name,args)=>{calls++;assert.equal(name,'shopee_d11_push_event');assert.deepEqual(args.p_accounts,[A]);assert.equal(args.p_key,K);return {data:{status:'retry'}}}};
 const opts={enabled:true,universalAdmission:true,pushAccounts:A,pushSince:iso(N-60000),now:()=>N};
 assert.equal((await executeD11BridgeAction(core,{action,event_key:K,operation:'reserve',channel_account_id:A},opts)).status,400);
 assert.equal((await executeD11BridgeAction(core,{action,event_key:K,operation:'reserve'},{...opts,universalAdmission:false})).status,400);
 assert.equal((await executeD11BridgeAction(core,{action,event_key:K,operation:'reserve'},opts)).body.status,'retry');
 assert.equal(calls,1);
});
test('A2 wake uses distinct deterministic task, no body and exact private target',async()=>{
 const task={taskId:pushTaskIdentity(K),eventKey:K};
 let stored,gets=0;
 const adapter=makeCloudTasksPushAdapter({enabled:true,d11Wake:true,project:'fixture-project',region:'southamerica-east1',queue:'fixture-push',
  workerUrl:'https://fixture-hub.run.app/internal/shopee/d11/push',invokerEmail:'fixture-invoker@fixture-project.iam.gserviceaccount.com',getAccessToken:async()=> 'fixture-token',
  fetchImpl:async(url,opt)=>{
   if(opt.method==='POST'){
    stored=JSON.parse(opt.body).task;
    assert.ok(stored.name.endsWith('/sho-d11-v1-'+K));assert.equal(stored.dispatchDeadline,'90s');
    assert.equal(stored.httpRequest.body,undefined);assert.equal(stored.httpRequest.headers['X-Shopee-Push-Event'],K);
    return new Response(JSON.stringify(stored));
   }
   gets++;assert.ok(url.endsWith('/sho-d11-v1-'+K+'?responseView=FULL'));return new Response(JSON.stringify(stored));
  }});
 assert.equal((await adapter.enqueue(task)).eventKey,K);assert.equal((await adapter.lookup(task.taskId)).eventKey,K);assert.equal(gets,1);
});
