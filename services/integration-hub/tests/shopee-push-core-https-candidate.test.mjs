import test from 'node:test';
import assert from 'node:assert/strict';
import {makePushCoreHttpsSender,PUSH_CORE_URL} from '../src/shopee-push-core-https-candidate.mjs';
const packet={body:Buffer.from('{}'),timestamp:'123',id:'fixture',mac:'a'.repeat(64)};
test('sender pins Core destination, blocks redirects and carries only scoped auth',async()=>{
 let calls=0;const send=makePushCoreHttpsSender({endpoint:PUSH_CORE_URL,fetchImpl:async(url,opts)=>{
  calls++;assert.equal(url,PUSH_CORE_URL);assert.equal(opts.redirect,'error');assert.equal(opts.method,'POST');
  assert.equal(opts.headers['x-push-signature'],packet.mac);assert.equal(opts.headers.authorization,undefined);assert.equal(opts.body,packet.body);
  return new Response('{"status":"stored"}',{status:200});
 }});
 assert.deepEqual(await send(packet),{status:200,body:{status:'stored'}});assert.equal(calls,1);
 await assert.rejects(makePushCoreHttpsSender({endpoint:'https://other.invalid',fetchImpl:()=>{throw Error('unexpected fetch');}})(packet),/push_core_unavailable/);
});
test('sender rejects oversized and malformed receipts and preserves failure status',async()=>{
 for(const body of ['x'.repeat(2049),'{'])await assert.rejects(makePushCoreHttpsSender({endpoint:PUSH_CORE_URL,fetchImpl:async()=>new Response(body)})(packet));
 assert.deepEqual(await makePushCoreHttpsSender({endpoint:PUSH_CORE_URL,fetchImpl:async()=>new Response('failed',{status:503})})(packet),{status:503});
 const abort=new AbortController();abort.abort();
 await assert.rejects(makePushCoreHttpsSender({endpoint:PUSH_CORE_URL})(packet,{signal:abort.signal}),/push_core_unavailable/);
});
