import test from 'node:test';
import assert from 'node:assert/strict';
import {createMetaBoundedDownload,digest} from '../candidates/crm_pre_p4_meta_download_LAB_ONLY.mjs';
const bytes=new TextEncoder().encode('Cidade: Itapema\nProduto: Trufas'),sha=await digest(bytes);
const config={labOnly:true,enabled:true,phoneNumberId:'12345',graphVersion:'v27.0',accessToken:'synthetic-only'};
const event={provider:'meta',direction:'inbound',sender:'customer',instance:'12345',mediaId:'67890',mime:'text/plain'};
const metadata={id:event.mediaId,messaging_product:'whatsapp',mime_type:event.mime,file_size:bytes.length,sha256:sha,url:'https://lookaside.fbsbx.com/whatsapp_business/attachments/?synthetic=1'};
function fixture(over={},response=()=>new Response(bytes,{headers:{'Content-Type':'text/plain'}})){
 const calls=[];const download=createMetaBoundedDownload(config,async(u,opts)=>{calls.push([u.toString(),opts]);return calls.length===1?Response.json({...metadata,...over}):response()});
 return {download,calls};
}
test('metadata scoped to phone and media id, validated bytes and hash',async()=>{
 const {download,calls}=fixture(),r=await download(event);
 assert.deepEqual(new Uint8Array(await r.arrayBuffer()),bytes);
 assert.equal(calls.length,2);
 assert.equal(calls[0][0],'https://graph.facebook.com/v27.0/67890?phone_number_id=12345');
 assert.ok(calls.every(x=>x[1].redirect==='error'&&x[1].headers.Authorization==='Bearer synthetic-only'));
});
test('invalid instance/media id or inactive gate never sends a request',async()=>{
 const {download,calls}=fixture();
 await assert.rejects(()=>download({...event,instance:'999'}));await assert.rejects(()=>download({...event,mediaId:'../bad'}));
 assert.equal(calls.length,0);assert.throws(()=>createMetaBoundedDownload({...config,enabled:false},fetch));
});
test('reject provider metadata mismatch, oversize, malformed hash and unapproved URL before media download',async()=>{
 for(const over of [{id:'999'},{file_size:5242881},{mime_type:'application/pdf'},{sha256:'wrong'},{url:'https://example.test/file'},{url:'http://lookaside.fbsbx.com/file'},{url:'https://lookaside.fbsbx.com.evil.test/'},{url:'https://user@lookaside.fbsbx.com/file'},{url:'https://lookaside.fbsbx.com:8443/file'}]){
  const {download,calls}=fixture(over);await assert.rejects(()=>download(event));assert.equal(calls.length,1);
 }
});
test('refuse redirect, wrong mime, truncated, oversized or modified bytes',async()=>{
 for(const response of [()=>new Response(null,{status:302,headers:{location:'https://example.test'}}),()=>new Response(bytes,{headers:{'Content-Type':'application/pdf'}}),()=>new Response(bytes.slice(1),{headers:{'Content-Type':'text/plain'}}),()=>new Response(new Uint8Array(bytes.length+1),{headers:{'Content-Type':'text/plain'}}),()=>new Response(new Uint8Array(bytes.length).fill(65),{headers:{'Content-Type':'text/plain'}})]){
  const {download,calls}=fixture({},response);await assert.rejects(()=>download(event));assert.equal(calls.length,2);
 }
});
test('abort before metadata never sends network request',async()=>{
 const {download,calls}=fixture();const c=new AbortController();c.abort();await assert.rejects(()=>download(event,c.signal));assert.equal(calls.length,0);
});
test('accept provider base64 digest exactly equivalent to hex',async()=>{
 const {download}=fixture({sha256:Buffer.from(sha,'hex').toString('base64')});assert.equal((await download(event)).status,200);
});
