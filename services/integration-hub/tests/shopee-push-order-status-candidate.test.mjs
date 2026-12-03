import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { makeOrderStatusReceiver } from '../src/shopee-push-order-status-candidate.mjs';

const url='https://example.invalid/shopee/push';
const key='synthetic-key-not-a-secret';
const fixture=(overrides={})=>({code:3,shop_id:101,timestamp:1800000000,
  data:{ordersn:'TESTORDER001',status:'READY_TO_SHIP',update_time:1799999999},...overrides});
function request(value=fixture(),signUrl=url,signKey=key){
  const rawBody=Buffer.isBuffer(value)?value:Buffer.from(JSON.stringify(value));
  return {method:'POST',rawBody,authorization:createHmac('sha256',signKey)
    .update(signUrl+'|').update(rawBody).digest('hex')};
}
function setup(options={}){
  const calls=[];
  const records=new Map();
  const persist=async event=>{
    calls.push(event);
    if(event.shopId!==101 && event.shopId!==102) return {status:'unknown_shop'};
    const status=records.has(event.eventKey)?'duplicate':'stored';
    if(status==='stored')records.set(event.eventKey,event);
    return {status,eventKey:event.eventKey};
  };
  const receive=makeOrderStatusReceiver({enabled:true,callbackUrl:url,partnerId:99,
    partnerKey:key,persist,...options});
  return {receive,calls,records};
}
test('default off even with valid signed body',async()=>{
  const {receive,calls}=setup({enabled:false});
  assert.equal((await receive(request())).status,503);assert.equal(calls.length,0);
});
test('incomplete or insecure configuration refuses',async()=>{
  for(const options of [{callbackUrl:'http://example.invalid'},{partnerKey:''},{partnerId:0},{budgetMs:3000}]){
    const {receive,calls}=setup(options);assert.equal((await receive(request())).status,503);assert.equal(calls.length,0);
  }
});
test('valid signed original bytes return empty 204 after persistence',async()=>{
  const {receive,calls}=setup();
  const raw=Buffer.from(JSON.stringify(fixture({unnecessary:'do-not-persist'}),null,2));
  assert.deepEqual(await receive(request(raw)),{status:204,body:''});
  assert.equal(calls.length,1);assert.equal(calls[0].shopId,101);
  assert.equal(calls[0].partnerId,99);assert.equal(Object.hasOwn(calls[0],'unnecessary'),false);
});
test('wrong key, URL, changed bytes and malformed header rejected before storage',async()=>{
  const {receive,calls}=setup();
  const changed=request();changed.rawBody=Buffer.concat([changed.rawBody,Buffer.from(' ')]);
  for(const r of [request(fixture(),url,'other-key'),request(fixture(),url+'/'),changed,
    {...request(),authorization:'zz'}, {...request(),authorization:[request().authorization]}])
    assert.equal((await receive(r)).status,401);
  assert.equal(calls.length,0);
});
test('method, raw body and size guards',async()=>{
  const {receive,calls}=setup({maxBodyBytes:400});
  assert.equal((await receive({...request(),method:'GET'})).status,405);
  assert.equal((await receive({...request(),rawBody:'{}'})).status,400);
  assert.equal((await receive(request(Buffer.alloc(401)))).status,413);
  assert.equal(calls.length,0);
});
test('invalid JSON and UTF8 rejected even when signed',async()=>{
  const {receive,calls}=setup();
  for(const bytes of [Buffer.from('{'),Buffer.from([0xff])])assert.equal((await receive(request(bytes))).status,400);
  assert.equal(calls.length,0);
});
test('unsupported or malformed envelope and wrong partner fail closed',async()=>{
  const {receive,calls}=setup();
  for(const value of [null,[],fixture({code:15}),fixture({shop_id:'101'}),fixture({timestamp:0}),
    fixture({partner_id:98}),fixture({data:null}),fixture({data:{ordersn:'X',status:'READY_TO_SHIP',update_time:0}})])
    assert.equal((await receive(request(value))).status,422);
  assert.equal(calls.length,0);
});
test('unknown shop cannot receive durable acknowledgement',async()=>{
  const {receive,records}=setup();
  assert.equal((await receive(request(fixture({shop_id:999})))).status,503);assert.equal(records.size,0);
});
test('retry with changed delivery timestamp deduplicates same business version',async()=>{
  const {receive,records}=setup();
  assert.equal((await receive(request())).status,204);
  assert.equal((await receive(request(fixture({timestamp:1800000300})))).status,204);
  assert.equal(records.size,1);
});
test('same order in another shop, newer or older version remain distinct',async()=>{
  const {receive,records}=setup();
  const base=fixture();
  for(const v of [base,fixture({shop_id:102}),fixture({data:{...base.data,update_time:1800000001}}),
    fixture({data:{...base.data,update_time:1799999998}}),fixture({data:{...base.data,status:'CANCELLED'}})])
    assert.equal((await receive(request(v))).status,204);
  assert.equal(records.size,5);
});
test('does not acknowledge uncommitted, mismatched or thrown persistence result',async()=>{
  for(const persist of [async()=>null,async e=>({status:'queued',eventKey:e.eventKey}),
    async()=>({status:'stored',eventKey:'other'}),async()=>{throw Error('synthetic');}]){
    assert.deepEqual(await setup({persist}).receive(request()),{status:503,body:''});
  }
});
test('waits for persistence receipt before acknowledgment',async()=>{
  let release, event, settled=false;
  const {receive}=setup({persist:e=>{event=e;return new Promise(r=>{release=r;});}});
  const pending=receive(request()).then(r=>{settled=true;return r;});
  await new Promise(r=>setImmediate(r));assert.equal(settled,false);
  release({status:'stored',eventKey:event.eventKey});
  assert.equal((await pending).status,204);
});
test('timeout fails closed and signals adapter even if commit arrives later',async()=>{
  let signal,release,event;
  const {receive}=setup({budgetMs:20,persist:(e,o)=>{event=e;signal=o.signal;return new Promise(r=>{release=r;});}});
  assert.deepEqual(await receive(request()),{status:503,body:''});
  assert.equal(signal.aborted,true);
  release({status:'stored',eventKey:event.eventKey});
});
test('elapsed budget checked before and after durable result',async()=>{
  let tick=0;const a=setup({budgetMs:100,now:()=>tick++===0?0:101});
  assert.equal((await a.receive(request())).status,503);assert.equal(a.calls.length,0);
  let time=0;const b=setup({budgetMs:100,now:()=>time,persist:async e=>{time=101;return {status:'stored',eventKey:e.eventKey};}});
  assert.equal((await b.receive(request())).status,503);
});

test('Live Verify window is opt-in, expires, and never persists code 0',async()=>{
 let wall=1800000000000;
 const traces=[];
 const probe={code:0,data:{}};
 const {receive,calls}=setup({verifyProbeUntil:wall+60000,wallNow:()=>wall,onVerifyProbe:v=>traces.push(v)});
 assert.equal((await receive(request(probe))).status,204);
 assert.equal(calls.length,0);
 assert.equal(traces[0].accepted,true);
 assert.equal((await receive(request(probe,url,'wrong'))).status,401);
 assert.equal(traces.length,1);
 for(const malformed of [{code:0},{...probe,shop_id:101},{...probe,timestamp:1},{...probe,partner_id:98},{code:4,data:{}},{...probe,data:'x'.repeat(4100)}]){
  assert.equal((await receive(request(malformed))).status,422);
 }
 assert.equal(calls.length,0);
 assert.equal((await receive(request())).status,204);
 assert.equal(calls.length,1);
 wall+=60000;
 assert.equal((await receive(request(probe))).status,422);
 assert.equal((await receive(request())).status,204);
 assert.equal(calls.length,2);
 assert.equal((await setup().receive(request(probe))).status,422);
 assert.equal((await setup({enabled:false,verifyProbeUntil:wall+60000,wallNow:()=>wall}).receive(request(probe))).status,503);
 assert.equal((await setup({verifyProbeUntil:wall+900001,wallNow:()=>wall}).receive(request(probe))).status,503);
});
test('Live Verify window cannot turn failed or pending commercial persistence into ACK',async()=>{
 const opts={verifyProbeUntil:Date.now()+60000};
 for(const persist of [async()=>null,async e=>({status:'queued',eventKey:e.eventKey}),async()=>{throw Error('fixture');}]){
  const {receive}=setup({...opts,persist});
  assert.equal((await receive(request({code:0,data:{}}))).status,204);
  assert.equal((await receive(request())).status,503);
 }
 let release,event,settled=false;
 const {receive}=setup({...opts,persist:e=>{event=e;return new Promise(r=>{release=r;});}});
 const pending=receive(request()).then(r=>{settled=true;return r;});
 await new Promise(r=>setImmediate(r));
 assert.equal(settled,false);
 assert.equal((await receive(request({code:0,data:{}}))).status,204);
 assert.equal(settled,false);
 release({status:'stored',eventKey:event.eventKey});
 assert.equal((await pending).status,204);
});
