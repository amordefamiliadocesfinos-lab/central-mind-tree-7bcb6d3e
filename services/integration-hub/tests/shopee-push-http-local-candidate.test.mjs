import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { createHmac } from 'node:crypto';
import { makePushHttpBoundary } from '../src/shopee-push-http-boundary-candidate.mjs';
import { makeOrderStatusReceiver } from '../src/shopee-push-order-status-candidate.mjs';

const canonical='https://example.invalid/push';
const key='fixture-only';
const raw=Buffer.from('{"code":3, "shop_id":101,"timestamp":1800000000,"data":{"ordersn":"TEST1","status":"READY_TO_SHIP","update_time":1799999999}}');
const sign=b=>createHmac('sha256',key).update(canonical+'|').update(b).digest('hex');
async function harness(t){
 const events=new Map(),calls=[];
 const receiver=makeOrderStatusReceiver({enabled:true,callbackUrl:canonical,partnerId:99,partnerKey:key,persist:async e=>{
  calls.push(e);const status=events.has(e.eventKey)?'duplicate':'stored';events.set(e.eventKey,e);return {status,eventKey:e.eventKey};
 }});
 const boundary=makePushHttpBoundary({enabled:true,path:'/push',receive:receiver,maxBytes:512});
 const server=createServer(async(req,res)=>{
  const result=await boundary(req);res.writeHead(result.status,{'Connection':'close'});res.end(result.body);
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
 const send=(body=raw,headers={'Authorization':sign(body)},path='/push')=>new Promise((resolve,reject)=>{
  const r=request({hostname:'127.0.0.1',port:server.address().port,path,method:'POST',headers,agent:false},res=>{
   const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString()}));
  });r.on('error',reject);r.setTimeout(4000,()=>r.destroy(Error('fixture timeout')));
  r.write(body.subarray(0,9));r.end(body.subarray(9));
 });
 return {send,events,calls};
}
test('local HTTP composition: chunked bytes, valid signature and empty ACK',async t=>{
 const h=await harness(t);assert.deepEqual(await h.send(),{status:204,body:''});assert.equal(h.events.size,1);
});
test('local HTTP composition: tampered raw bytes never reach persistence',async t=>{
 const h=await harness(t);const changed=Buffer.concat([raw,Buffer.from(' ')]);
 assert.equal((await h.send(changed,{'Authorization':sign(raw)})).status,401);assert.equal(h.calls.length,0);
});
test('local HTTP composition: repeated delivery is idempotent in fixture',async t=>{
 const h=await harness(t);assert.equal((await h.send()).status,204);assert.equal((await h.send()).status,204);assert.equal(h.events.size,1);assert.equal(h.calls.length,2);
});
test('local HTTP composition: duplicate auth and noncanonical path rejected',async t=>{
 const h=await harness(t);assert.equal((await h.send(raw,['Host','127.0.0.1','Transfer-Encoding','chunked','Authorization',sign(raw),'Authorization',sign(raw)])).status,401);
 assert.equal((await h.send(raw,{'Authorization':sign(raw)},'/push?extra=1')).status,404);assert.equal(h.calls.length,0);
});
test('local HTTP composition: oversized streamed body rejected',async t=>{
 const h=await harness(t);assert.equal((await h.send(Buffer.alloc(513))).status,413);assert.equal(h.calls.length,0);
});
