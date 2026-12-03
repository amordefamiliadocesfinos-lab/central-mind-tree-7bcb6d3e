import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {Readable} from 'node:stream';
import {makeLivePushPublicHandler} from '../src/shopee-push-live-public-candidate.mjs';
import {makeScopedPushPersistence} from '../src/shopee-push-persistence-transport-candidate.mjs';
const path='/callbacks/shopee/order-status',callbackUrl='https://fixture.invalid'+path;
const partnerKey='synthetic-partner-key',persistenceSecret='synthetic-persistence-key';
function request(url=path,method='POST',tamper=false,value={code:3,shop_id:101,timestamp:101,data:{ordersn:'FIXTURE1',status:'READY_TO_SHIP',update_time:100}}){
 const body=Buffer.from(JSON.stringify(value));
 const sig=createHmac('sha256',partnerKey).update(callbackUrl+'|').update(body).digest('hex');
 return Object.assign(Readable.from([body]),{url,method,rawHeaders:['Authorization',tamper?'0'.repeat(64):sig,'Content-Length',String(body.length)]});
}
test('public Live shadow surface excludes all commercial and scheduler routes',async()=>{
 let calls=0;
 const handler=makeLivePushPublicHandler({enabled:true,callbackUrl,partnerId:2047685,partnerKey,persistenceSecret,send:async()=>{calls++;throw Error('not used');}});
 for(const route of ['/internal/shopee/d11/cycle/run','/','/orders','/callbacks/shopee/order-status?foo=1'])assert.equal((await handler(request(route))).status,404);
 assert.equal((await handler(request('/health','GET'))).status,204);
 assert.equal((await handler(request(path,'GET'))).status,405);
 assert.equal((await handler(request(path,'POST',true))).status,401);
 assert.equal(calls,0);
});
test('public receiver defaults off and refuses shared secrets or other partner',async()=>{
 for(const opts of [{},{enabled:true,partnerId:99},{enabled:true,persistenceSecret:partnerKey}]){
  const h=makeLivePushPublicHandler({callbackUrl,partnerId:2047685,partnerKey,persistenceSecret,send:async()=>{throw Error('must not call');},...opts});
  assert.equal((await h(request())).status,503);
 }
});
test('public callback ACK requires matching committed receipt; ambiguous commit retries same event',async()=>{
 const records=new Map();
 const core=makeScopedPushPersistence({enabled:true,secret:persistenceSecret,partnerId:2047685,commit:async e=>{
  const status=records.has(e.eventKey)?'duplicate':'stored';records.set(e.eventKey,e);return {status,eventKey:e.eventKey};
 }});
 let lose=true;
 const h=makeLivePushPublicHandler({enabled:true,callbackUrl,partnerId:2047685,partnerKey,persistenceSecret,send:async req=>{const r=await core(req);if(lose){lose=false;throw Error('lost receipt');}return r;}});
 assert.equal((await h(request())).status,503);
 assert.equal(records.size,1);
 assert.equal((await h(request())).status,204);
 assert.equal(records.size,1);
});

test('public Live boundary admits only authenticated technical probes in the window, never calls Core for them',async()=>{
 let calls=0;
 const options={enabled:true,callbackUrl,partnerId:2047685,partnerKey,persistenceSecret,send:async()=>{calls++;throw Error('fixture offline');}};
 const h=makeLivePushPublicHandler({...options,verifyProbeUntil:Date.now()+60000});
 const probe={code:0,data:{}};
 assert.equal((await h(request(path,'POST',false,probe))).status,204);
 assert.equal((await h(request(path,'POST',true,probe))).status,401);
 const duplicate=request(path,'POST',false,probe);
 duplicate.rawHeaders.push('Authorization',duplicate.rawHeaders[1]);
 assert.equal((await h(duplicate)).status,401);
 assert.equal(calls,0);
 assert.equal((await h(request())).status,503);
 assert.equal(calls,1);
 for(const extra of [{},{verifyProbeUntil:Date.now()-1},{enabled:false,verifyProbeUntil:Date.now()+60000}]){
  const off=makeLivePushPublicHandler({...options,...extra});
  assert.equal((await off(request(path,'POST',false,probe))).status,extra.enabled===false?503:422);
 }
 assert.equal(calls,1);
});
