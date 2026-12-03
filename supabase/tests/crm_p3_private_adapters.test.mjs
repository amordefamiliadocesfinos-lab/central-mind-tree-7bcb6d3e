import test from 'node:test';
import {privateReviewCandidate} from '../functions/_shared/crm/private-documents/review-gateway.mjs';
import assert from 'node:assert/strict';
import {privateRead,privateInbound,readBounded,validateDocument,MAX_BYTES} from '../candidates/crm_p3_private_adapters_LAB_ONLY.mjs';
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const data=new TextEncoder().encode('Cidade: Itapema\nProduto: Trufas');
const mime='text/plain';
const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).map(b=>b.toString(16).padStart(2,'0')).join('');
const conf={labOnly:true,enabled:true};
const asset={object_key:uid(8),sha256_hex:digest,bytes:data.length,mime};
const response=()=>new Response(data.slice(),{headers:{'Content-Type':mime}});
const req=(body={asset_id:uid(1),purpose:'read'},signal)=>new Request('https://lab.invalid/read',{method:'POST',headers:{authorization:'Bearer synthetic'},body:JSON.stringify(body),signal});
const readPorts=()=>({authenticate:async()=>({userId:uid(2),sessionId:uid(3)}),resolve:async()=>asset,storageDownload:async()=>response()});
test('disabled default and forged parameters never call privileged ports',async()=>{
  const ports=new Proxy({}, {get(){throw Error('no call')}});
  assert.equal((await privateRead(req(),{},ports)).status,404);
  assert.equal((await privateRead(req({...{asset_id:uid(1),purpose:'read'},contact_id:uid(9)}),conf,ports)).status,404);
});
test('read verifies before and after download, sends bytes only',async()=>{
  const p=readPorts();let count=0;p.resolve=async()=>{count++;return asset};
  const result=await privateRead(req(),conf,p);assert.equal(result.status,200);assert.equal(count,2);assert.equal(result.headers.get('Cache-Control'),'no-store, private');assert.deepEqual(new Uint8Array(await result.arrayBuffer()),data);
});
test('revocation, hash, MIME, authorization and cancellation deny',async()=>{
  let p=readPorts(),count=0;p.resolve=async()=>++count===1?asset:null;assert.equal((await privateRead(req(),conf,p)).status,404);
  p=readPorts();p.resolve=async()=>({...asset,sha256_hex:'0'.repeat(64)});assert.equal((await privateRead(req(),conf,p)).status,404);
  p=readPorts();p.storageDownload=async()=>new Response(data,{headers:{'Content-Type':'application/pdf'}});assert.equal((await privateRead(req(),conf,p)).status,404);
  p=readPorts();p.authenticate=async()=>null;assert.equal((await privateRead(req(),conf,p)).status,404);
  const c=new AbortController();c.abort();assert.equal((await privateRead(req(undefined,c.signal),conf,readPorts())).status,404);
});
test('bounded streaming and real format screening',async()=>{
  await assert.rejects(()=>readBounded(new Response(new Uint8Array(3)),undefined,2));
  await assert.rejects(()=>readBounded(new Response(data,{headers:{'content-length':String(MAX_BYTES+1)}})));
  assert.throws(()=>validateDocument(new Uint8Array([0,1,2]),mime));
  assert.throws(()=>validateDocument(new TextEncoder().encode('%PDF-1.7 fake'),'application/pdf'));
  assert.doesNotThrow(()=>validateDocument(data,mime));
});
const event={receiptId:uid(10),provider:'meta',direction:'inbound',sender:'customer',instance:'instance-lab',externalMessageId:'message-lab',mediaId:'media-lab',messageId:uid(11),conversationId:uid(12),contactId:uid(13),mime};
const reservation={state:'reserved',assetId:uid(1),objectKey:uid(8)};
const inboundPorts=()=>({verifiedReceipt:async()=>event,reserve:async()=>reservation,providerDownload:async()=>response(),privateUpload:async(k,bytes,m)=>{assert.equal(k,uid(8));assert.deepEqual(bytes,data);assert.equal(m,mime)},finish:async(e,r,m)=>{assert.equal(e,event);assert.equal(r,reservation);assert.deepEqual(m,{sha256:digest,bytes:data.length,mime});return 'ready'},markForReconciliation:async()=>{}});
test('inbound disabled or unverified does not download; trusted receipt ready',async()=>{
  const p=inboundPorts();assert.deepEqual(await privateInbound(uid(10),{},p),{state:'disabled'});
  assert.deepEqual(await privateInbound(uid(9),conf,p),{state:'ignored'});
  assert.deepEqual(await privateInbound(uid(10),conf,p),{state:'ready'});
});
test('idempotent ready/busy receipts do not download; uncertain commit reconciles, no public fallback',async()=>{
  const p=inboundPorts();p.reserve=async()=>({state:'ready'});p.providerDownload=async()=>{throw Error('must not download')};
  assert.deepEqual(await privateInbound(uid(10),conf,p),{state:'existing'});
  p.reserve=async()=>({state:'busy'});assert.deepEqual(await privateInbound(uid(10),conf,p),{state:'pending'});
  const bad=inboundPorts();let marked=0;bad.finish=async()=>{throw Error('transport uncertain')};bad.markForReconciliation=async()=>{marked++};
  assert.deepEqual(await privateInbound(uid(10),conf,bad),{state:'pending_reconciliation'});assert.equal(marked,1);
});

test('image formats opt-in and structural screening',()=>{
 const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64'));
 const imageConfig={labOnly:true,enabled:true,allowImages:true};
 assert.throws(()=>validateDocument(png,'image/png',conf));
 assert.doesNotThrow(()=>validateDocument(png,'image/png',imageConfig));
 assert.throws(()=>validateDocument(png,'image/jpeg',imageConfig));
 assert.throws(()=>validateDocument(png.slice(0,-2),'image/png',imageConfig));
 const oversized=png.slice();new DataView(oversized.buffer).setUint32(16,12000001);
 assert.throws(()=>validateDocument(oversized,'image/png',imageConfig));
 assert.throws(()=>validateDocument(new Uint8Array([255,216,255,217]),'image/jpeg',imageConfig));
});

test('private review timings only on successful read, identical auth/scope/asset/storage calls',async()=>{
 const calls=[];let denyFinal=false;let resolves=0;
 const ports={authenticate:async()=>{calls.push('auth');return {userId:uid(2),sessionId:uid(3)}},rpc:async()=>{calls.push('scope');return uid(1)},resolve:async()=>{calls.push('asset');return ++resolves===2&&denyFinal?null:asset},storageDownload:async()=>{calls.push('storage');return response()}};
 const request=()=>req({action:'read',asset_id:uid(1),contact_id:uid(13),conversation_id:uid(12),message_id:uid(11),purpose:'ocr'});
 const r=await privateReviewCandidate(request(),conf,ports);assert.equal(r.status,200);assert.deepEqual(calls,['auth','scope','auth','scope','asset','storage','scope','asset']);assert.deepEqual(new Uint8Array(await r.arrayBuffer()),data);assert.equal(r.headers.get('Cache-Control'),'no-store, private');assert.match(r.headers.get('Server-Timing'),/^crm_auth;dur=\d+\.\d{2}, crm_scope;dur=\d+\.\d{2}, crm_asset;dur=\d+\.\d{2}, crm_storage;dur=\d+\.\d{2}$/);
 denyFinal=true;resolves=0;const denied=await privateReviewCandidate(request(),conf,ports);assert.equal(denied.status,404);assert.equal(denied.headers.get('Server-Timing'),null);
});

test('authorization 204 exposes only timing aggregates and retains exact checks; denied has no timings',async()=>{const calls=[];let allow=true;const ports={authenticate:async()=>{calls.push('auth');return {userId:uid(2),sessionId:uid(3)}},rpc:async()=>{calls.push('scope');return allow?uid(1):null},resolve:async()=>{throw Error('unexpected resolve')},storageDownload:async()=>{throw Error('unexpected download')}};const request=()=>req({action:'authorize',asset_id:uid(1),contact_id:uid(13),conversation_id:uid(12),message_id:uid(11),purpose:'ocr'});const res=await privateReviewCandidate(request(),conf,ports);assert.equal(res.status,204);assert.equal(await res.text(),'');assert.deepEqual(calls,['auth','scope']);assert.match(res.headers.get('Server-Timing'),/^crm_auth;dur=\d+\.\d{2}, crm_scope;dur=\d+\.\d{2}$/);assert.equal(res.headers.get('Cache-Control'),'no-store');allow=false;const denied=await privateReviewCandidate(request(),conf,ports);assert.equal(denied.status,404);assert.equal(denied.headers.get('Server-Timing'),null);console.log('CRM_IMG015_AUTHORIZATION_TIMING_SECURITY_PASS');});
