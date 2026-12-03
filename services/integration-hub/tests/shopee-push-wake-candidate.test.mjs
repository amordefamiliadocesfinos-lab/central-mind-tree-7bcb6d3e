import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {makeOrderStatusReceiver} from '../src/shopee-push-order-status-candidate.mjs';
import {makePushWakeSender,WAKE_PARENT,WAKE_ORIGIN} from '../src/shopee-push-wake-candidate.mjs';
const callbackUrl='https://example.test/callbacks/shopee/order-status',partnerKey='fixture-key',partnerId=2047685;
const body=Buffer.from(JSON.stringify({code:3,shop_id:123,timestamp:100,data:{ordersn:'ABC12345',status:'READY_TO_SHIP',update_time:99}}));
const req={method:'POST',rawBody:body,authorization:createHmac('sha256',partnerKey).update(callbackUrl+'|').update(body).digest('hex'),remainingHttpMs:()=>1000};
const setup=(overrides={})=>makeOrderStatusReceiver({enabled:true,callbackUrl,partnerKey,partnerId,persist:async e=>({status:'stored',eventKey:e.eventKey}),...overrides});
test('wake happens only after matching durable commit and before ACK',async()=>{
 const order=[];
 const receive=setup({persist:async e=>{order.push('commit');return {status:'stored',eventKey:e.eventKey}},wakeAfterCommit:async k=>{assert.match(k,/^[a-f0-9]{64}$/);order.push('wake');return 'accepted'}});
 assert.equal((await receive(req)).status,204);assert.deepEqual(order,['commit','wake']);
});
test('duplicate, unconfirmed persistence, invalid HMAC, disabled and insufficient time do not wake',async()=>{
 let calls=0;const wakeAfterCommit=async()=>{calls++;return 'accepted'};
 for(const [opts,input,status] of [
 [{persist:async e=>({status:'duplicate',eventKey:e.eventKey})},req,204],
 [{persist:async()=>({status:'stored',eventKey:'bad'})},req,503],
 [{},{...req,authorization:'0'.repeat(64)},401],
 [{enabled:false},req,503],
 [{},{...req,remainingHttpMs:()=>249},204],
 [{},{...req,remainingHttpMs:undefined},204]])assert.equal((await setup({...opts,wakeAfterCommit})(input)).status,status);
 assert.equal(calls,0);
});
test('wake timeout or rejection cannot revoke durable ACK',async()=>{
 let aborted=false;const seen=[];
 const r=await setup({wakeAfterCommit:async(k,{signal})=>new Promise(resolve=>signal.addEventListener('abort',()=>{aborted=true;resolve('uncertain')})),onWake:x=>seen.push(x)})(req);
 assert.equal(r.status,204);assert.equal(aborted,true);assert.equal(seen[0].result,'timeout');
 assert.equal((await setup({wakeAfterCommit:async()=>{throw Error('fixture')}})(req)).status,204);
});
test('wake provider request is bounded and targets only fixed dispatcher with empty payload',async()=>{
 const key='a'.repeat(64),calls=[];
 const wake=makePushWakeSender({fetchImpl:async(url,opts)=>{calls.push({url,opts});if(calls.length===1)return new Response(JSON.stringify({access_token:'fixture-token',token_type:'Bearer'}),{headers:{'Metadata-Flavor':'Google'}});return new Response(JSON.stringify({name:WAKE_PARENT+'/tasks/sho-wake-v1-'+key}));}});
 assert.equal(await wake(key,{signal:new AbortController().signal}),'accepted');
 const t=JSON.parse(calls[1].opts.body).task;
 assert.equal(t.httpRequest.url,WAKE_ORIGIN+'/internal/shopee/push/dispatch');assert.equal(t.httpRequest.body,'e30=');assert.equal(t.httpRequest.oidcToken.audience,WAKE_ORIGIN);
 assert.equal(t.name,WAKE_PARENT+'/tasks/sho-wake-v1-'+key);assert.equal(calls.length,2);
 assert.equal(await wake('invalid',{signal:new AbortController().signal}),'refused');assert.equal(calls.length,2);
});
test('409 is uncertain, not a durable wake receipt',async()=>{
 let calls=0;const wake=makePushWakeSender({fetchImpl:async()=>++calls===1?new Response(JSON.stringify({access_token:'fixture-token',token_type:'Bearer'}),{headers:{'Metadata-Flavor':'Google'}}):new Response(null,{status:409})});
 assert.equal(await wake('a'.repeat(64),{signal:new AbortController().signal}),'uncertain');
});
