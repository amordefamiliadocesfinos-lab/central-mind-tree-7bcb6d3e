import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {executeLabelAction} from '../../../supabase/functions/integration-core-bridge/label-storage.mjs';
import {createD11LabelExecutor} from '../src/shopee-d11-label-executor.mjs';
import {createD11RecurringRound} from '../src/shopee-d11-recurring-round.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const pdf=Buffer.from('%PDF-1.4\nORIGINAL immutable label\n%%EOF\n');
const regenerated=Buffer.from('%PDF-1.7\nNEW metadata and binary content\n%%EOF\n');
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',O='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
function fixture(){
 const f={bytes:pdf,documents:[],uploads:0,inserts:0,paths:[],shop:123,orders:[{id:O,order_number:'PILOT0001'}]};
 f.payload={channel_account_id:A,shop_id:123,order_sn:'PILOT0001',package_number:'PKG1',sha256:hash(regenerated),file_size:regenerated.length};
 f.core={storage:{from:bucket=>{assert.equal(bucket,'shopee-labels');return {
  download:async path=>{f.paths.push(path);return f.storageFailure?{error:{statusCode:500}}:f.bytes?{data:new Blob([f.bytes])}:{error:{statusCode:404}};},
  createSignedUploadUrl:async path=>{f.uploads++;f.paths.push(path);return {data:{signedUrl:'https://xkskyutmtlhivvpfxkjg.supabase.co/storage/v1/object/upload/sign/shopee-labels/'+path}};}
 };}},from:table=>{
  const q={select:()=>q,eq:(key,value)=>{(q.filters??={})[key]=value;return q;},
   maybeSingle:async()=>({data:{shop_id:f.shop}}),
   limit:async()=>({data:table==='orders'?f.orders:f.documents.filter(d=>Object.entries(q.filters??{}).every(([k,v])=>d[k]===v))}),
   insert:row=>{q.row=row;return q;},single:async()=>{
    f.inserts++;const row={id:O,...q.row};if(f.insertFailure)return {error:{code:'XX000'}};
    f.documents.push(row);return f.concurrent?{error:{code:'23505'}}:{data:row};
   }};return q;
 }};
 f.run=(action,data={})=>executeLabelAction(f.core,{...f.payload,...data,action:'shopee.shipping_label.'+action},{activeChannelAccount:async()=>({ok:!f.inactive,unavailable:false})});
 return f;
}
test('Core recovers exact immutable locator despite different successive PDF bytes; commit hashes stored bytes',async()=>{
 const f=fixture();assert.notEqual(hash(pdf),hash(regenerated));
 const prepared=await f.run('prepare');assert.equal(prepared.status,200);assert.equal(prepared.body.stored_object,true);
 assert.equal(prepared.body.sha256,hash(pdf));assert.equal(prepared.body.file_size,pdf.length);assert.equal(f.uploads,0);assert.equal(f.inserts,0);
 assert.equal((await f.run('commit')).body.error,'label_integrity_mismatch');
 const done=await f.run('commit',{sha256:prepared.body.sha256,file_size:prepared.body.file_size});assert.equal(done.status,200);
 assert.equal(f.documents.length,1);assert.equal(f.documents[0].file_size,pdf.length);assert.equal(f.documents[0].file_url,null);
 assert.ok(f.paths.every(p=>p===O+'/shopee-'+hash(Buffer.from(A+':123:PILOT0001:PKG1'))+'.pdf'));
 assert.equal((await f.run('prepare')).body.already_exists,true);assert.equal(f.inserts,1);
});
test('Core new label uses private signed upload and strict commit; missing object cannot attach',async()=>{
 const f=fixture();f.bytes=null;assert.equal((await f.run('commit')).status,409);
 const p=await f.run('prepare');assert.match(p.body.upload_url,/upload\/sign\/shopee-labels/);assert.equal(f.uploads,1);
 f.bytes=regenerated;assert.equal((await f.run('commit')).status,200);assert.equal(f.documents.length,1);
});
test('Core refuses unavailable storage, bad PDF, wrong account/shop, ambiguous order and hash mutation',async()=>{
 for(const change of [f=>f.storageFailure=true,f=>f.bytes=Buffer.from('HTML pretending to be PDF'),f=>f.inactive=true,f=>f.shop=999,f=>f.orders.push({...f.orders[0]})]){
  const f=fixture();change(f);assert.notEqual((await f.run('prepare')).status,200);assert.equal(f.uploads,0);assert.equal(f.inserts,0);
 }
 const f=fixture(),p=await f.run('prepare');f.bytes=regenerated;
 assert.equal((await f.run('commit',{sha256:p.body.sha256,file_size:p.body.file_size})).status,409);assert.equal(f.inserts,0);
});
test('Core acknowledges concurrent unique locator only after matching row reread, persistence failure remains retryable',async()=>{
 const f=fixture();f.concurrent=true;assert.equal((await f.run('commit',{sha256:hash(pdf),file_size:pdf.length})).body.already_exists,true);
 const g=fixture();g.insertFailure=true;assert.equal((await g.run('commit',{sha256:hash(pdf),file_size:pdf.length})).status,503);
 assert.equal(g.documents.length,0);g.insertFailure=false;assert.equal((await g.run('commit',{sha256:hash(pdf),file_size:pdf.length})).status,200);
});
test('SHO-F12 integrated round/executor/synchronizer/Core: regenerated PDF, 35s prepare, persisted commit reply lost, automatic retry closes only integration queue',async()=>{
 const f=fixture(),N=Date.parse('2026-12-12T17:22:00Z'),L='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',I='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 let t=N,loseReply=true,roundStart=N,claims=0,uploads=0;
 const env=k=>({SHOPEE_D11_RECURRING_ENABLED:'true',SHOPEE_D11_LABEL_EXECUTOR_ENABLED:'true',SHOPEE_LIVE_PARTNER_KEY:'fixture',SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY:'fixture'})[k];
 const effect={status:'effect_scope',effect:'label',accountId:A,leaseId:L,revision:1,observationId:I,shopId:123,orderSn:'PILOT0001',packageNumber:'PKG1',splitUp:false,fiscalMode:'cpf_no_invoice_step',workBudgetMs:48000,expiresAt:new Date(N+300000).toISOString()};
 const adapters={acquirePreflight:async()=>({status:'acquired',channel_account_id:A,lease_id:L,policy_revision:1,work_budget_ms:48000,expires_at:effect.expiresAt,candidate_order_sn:'PILOT0001'}),
  readScope:async()=>({ok:true,...effect,partnerId:2047685}),
  readEffectScope:async q=>q.effect==='label'&&t-roundStart<48000?effect:null,
  claimEffect:async()=>{claims++;throw Error('must not repeat task');},
  finishPreflight:async(_scope,code)=>{t+=4000;if(code==='d11_label_available')assert.equal(f.documents.length,1);return {status:'finished'};}};
 const success=response=>({response:{ok:true},payload:{response}});
 const run=createD11RecurringRound({enabled:true,now:()=>t,getEnv:env,adapters,logDiagnostic:()=>{},
  refresh:async()=>({ok:true,code:'d11_oauth_current'}),
  preflight:async()=>({ok:true,code:'d11_preflight_verified_existing',accountId:A,orderSn:'PILOT0001',orderId:O,observationId:I,ordersWritten:0,effects:0,outcome:'pending',effectAuthorized:false}),
  makeLabel:options=>createD11LabelExecutor({...options,
   call:async({action,data})=>{const r=await f.run(action.split('.').at(-1),data);if(action.endsWith('.prepare'))t=roundStart+35000;
    if(action.endsWith('.commit')&&loseReply){loseReply=false;return {ok:false,status:503};}return {ok:r.status===200,status:r.status,payload:r.body};},
   readConnection:async()=>({ok:true,payload:{shop_id:123,partner_id:2047685,access_token_expires_at:effect.expiresAt,access_token_ciphertext:'fixture'}}),
   readDetail:async()=>success({order_list:[{order_sn:'PILOT0001',order_status:'PROCESSED',split_up:false,package_list:[{package_number:'PKG1',logistics_status:'LOGISTICS_REQUEST_CREATED'}]}]}),
   uploadFetch:async()=>{uploads++;throw Error('must preserve existing bytes');},
   labelOptions:{decryptToken:async()=> 'fixture',readParameter:async()=>success({result_list:[{order_sn:'PILOT0001',package_number:'PKG1',selectable_shipping_document_type:['NORMAL_AIR_WAYBILL']}]}),
    readDocumentResult:async()=>success({result_list:[{order_sn:'PILOT0001',package_number:'PKG1',status:'READY'}]}),
    downloadDocument:async()=>({response:new Response(regenerated,{headers:{'content-type':'application/pdf'}})})}
  })});
 const first=await run({accountId:A});assert.equal(first.queueOutcome,'pending');assert.equal(first.reconciliationRequired??false,false);assert.equal(f.documents.length,1);
 roundStart=t;const second=await run({accountId:A});assert.equal(second.queueOutcome,'complete');assert.equal(second.physicalHandoffConfirmed,false);
 assert.equal(f.documents.length,1);assert.equal(f.inserts,1);assert.equal(claims,0);assert.equal(uploads,0);assert.deepEqual(f.bytes,pdf);
 assert.ok(t-roundStart<48000);
});
