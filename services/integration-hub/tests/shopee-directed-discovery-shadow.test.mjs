import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createDirectedDiscoveryShadow} from '../src/shopee-directed-discovery-shadow.mjs';
import {validateDirectedPayload,executeDirectedAction,DIRECTED_ACTION} from '../../../supabase/functions/integration-core-bridge/directed-shadow-bridge.mjs';
const now=1800000000000,account='d26c7a30-aa4a-4441-8012-600d70453689',lease='00000000-0000-4000-8000-000000000101';
const input={accountId:account,leaseId:lease,revision:1,deadline:now+48000};
const request={action:DIRECTED_ACTION,operation:'select',channel_account_id:account,lease_id:lease,revision:1};
const event={accountId:account,shopId:1357031949,partnerId:2047685,orderSn:'FIXTURE123',status:'PROCESSED',updateTime:now/1000-5};
event.eventKey=createHash('sha256').update(JSON.stringify(['shopee-order-status-v1',event.partnerId,event.shopId,event.orderSn,event.status,event.updateTime])).digest('hex');
const getEnv=k=>k.endsWith('_SINCE')?new Date(now-1000).toISOString():k.endsWith('_UNTIL')?new Date(now+10000).toISOString():'true';
test('G655 strict payload and double opt-in deny unrelated shop/operation',async()=>{
 assert.ok(validateDirectedPayload(request));for(const p of [{...request,order_sn:'FIXTURE123'},{...request,operation:'ship'},{...request,channel_account_id:'f81cb160-badf-4382-863e-b8fd78bdfe7a'}])assert.equal(validateDirectedPayload(p),false);
 let n=0;const core={rpc:async()=>{n++;return {data:{status:'idle'}};}};
 assert.equal((await executeDirectedAction(core,request)).status,503);assert.equal(n,0);
 assert.equal((await executeDirectedAction(core,request,{getEnv,now:()=>now})).body.status,'idle');assert.equal(n,1);
 assert.equal((await executeDirectedAction(core,request,{getEnv,now:()=>now+11000})).status,503);assert.equal(n,1);
});
test('G655 shadow off, other account and insufficient discovery budget do no calls',async()=>{
 let calls=0;const call=async()=>{calls++;return null;};
 await createDirectedDiscoveryShadow({call,getEnv:()=>undefined,now:()=>now})(input);
 const run=createDirectedDiscoveryShadow({call,getEnv,now:()=>now});
 await run({...input,accountId:'other'});await run({...input,deadline:now+39000});assert.equal(calls,0);
});
test('G655 transport passes only canonical event, lease and classification; no effects',async()=>{
 const calls=[],metrics=[];
 const run=createDirectedDiscoveryShadow({getEnv,now:()=>now,observe:x=>metrics.push(x),
 call:async a=>{calls.push(a);return {ok:true,payload:a.data.operation==='finish'?{status:'finished'}:{status:'scope',scope:{event,leaseId:lease,policyRevision:1,generation:0}}};},
 makeRead:({reserve,readScope,finish})=>async({hint,leaseId,deadline})=>{
 assert.equal(hint.eventKey,event.eventKey);assert.equal(leaseId,lease);assert.equal(deadline,now+12000);
 await reserve(hint);await readScope(hint);assert.equal(await finish({...hint,code:'detail_exact_version'}),true);
 return {code:'detail_exact_version',shadow:true,ordersWritten:0,effects:0,pollingRequired:true};
 }});
 await run(input);assert.deepEqual(calls.map(a=>a.data.operation),['select','reserve','scope','finish']);
 assert.ok(calls.every(a=>a.timeoutMs<=1000&&validateDirectedPayload({action:a.action,...a.data})));assert.deepEqual(metrics,[{event:'shopee_directed_shadow',code:'detail_exact_version'}]);
});
