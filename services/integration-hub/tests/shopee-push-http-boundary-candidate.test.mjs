import test from 'node:test';
import assert from 'node:assert/strict';
import { makePushHttpBoundary } from '../src/shopee-push-http-boundary-candidate.mjs';
const auth='a'.repeat(64);
function req({url='/push',method='POST',rawHeaders=['Authorization',auth],chunks=[Buffer.from('{"x":'),Buffer.from('1}')]}={}){
 return {url,method,rawHeaders,async *[Symbol.asyncIterator](){yield* chunks;}};
}
function setup(opts={}){
 const calls=[];
 const handle=makePushHttpBoundary({enabled:true,path:'/push',receive:async r=>{calls.push(r);return {status:204,body:''};},...opts});
 return {handle,calls};
}
test('HTTP boundary default off and exact route/method',async()=>{
 assert.equal((await setup({enabled:false}).handle(req())).status,503);
 const {handle,calls}=setup();
 assert.equal((await handle(req({url:'/push?x=1'}))).status,404);
 assert.equal((await handle(req({method:'GET'}))).status,405);
 assert.equal(calls.length,0);
});
test('HTTP boundary preserves exact bytes and accepts case-insensitive header name',async()=>{
 const {handle,calls}=setup();
 assert.deepEqual(await handle(req({rawHeaders:['aUtHoRiZaTiOn',auth,'Content-Length','7']})),{status:204,body:''});
 assert.deepEqual(calls[0].rawBody,Buffer.from('{"x":1}'));
 assert.equal(calls[0].authorization,auth);
});
test('HTTP boundary refuses duplicate authorization, including equal values',async()=>{
 const {handle,calls}=setup();
 assert.equal((await handle(req({rawHeaders:['Authorization',auth,'authorization',auth]}))).status,401);
 assert.equal(calls.length,0);
});
test('HTTP boundary rejects ambiguous length and encoding',async()=>{
 const {handle,calls}=setup();
 for(const headers of [['Content-Length','7','content-length','7'],['Content-Length','7','Transfer-Encoding','chunked'],['Content-Length','-1']])
  assert.equal((await handle(req({rawHeaders:['Authorization',auth,...headers]}))).status,400);
 assert.equal((await handle(req({rawHeaders:['Authorization',auth,'Content-Encoding','gzip']}))).status,415);
 assert.equal(calls.length,0);
});
test('HTTP boundary bounds streamed bytes and declared size',async()=>{
 const {handle,calls}=setup({maxBytes:6});
 assert.equal((await handle(req())).status,413);
 assert.equal((await handle(req({rawHeaders:['Authorization',auth,'Content-Length','7']}))).status,413);
 assert.equal(calls.length,0);
});
test('HTTP boundary refuses decoded chunks and length mismatch',async()=>{
 const {handle,calls}=setup();
 assert.equal((await handle(req({chunks:['abc']}))).status,400);
 assert.equal((await handle(req({rawHeaders:['Authorization',auth,'Content-Length','6']}))).status,400);
 assert.equal(calls.length,0);
});
test('HTTP boundary fails closed on slow ingress without invoking receiver later',async()=>{
 const {handle,calls}=setup({budgetMs:15});
 let release;const request=req();request[Symbol.asyncIterator]=async function*(){await new Promise(r=>release=r);yield Buffer.from('{}');};
 assert.equal((await handle(request)).status,503);
 release();await new Promise(r=>setImmediate(r));assert.equal(calls.length,0);
});
test('HTTP boundary refuses late or nonempty acknowledgments',async()=>{
 let release;const slow=setup({budgetMs:15,receive:()=>new Promise(r=>release=r)});
 assert.equal((await slow.handle(req())).status,503);release({status:204,body:''});
 assert.equal((await setup({receive:async()=>({status:204,body:'unexpected'})}).handle(req())).status,503);
});
