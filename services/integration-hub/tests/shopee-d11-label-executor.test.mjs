import test from 'node:test';
import assert from 'node:assert/strict';
import {CLAIM_NOT_DISPATCHED} from '../src/shopee-u03-engine-adapter.mjs';
import {createD11LabelExecutor} from '../src/shopee-d11-label-executor.mjs';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',L='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',I='cccccccc-cccc-4ccc-8ccc-cccccccccccc',O='dddddddd-dddd-4ddd-8ddd-dddddddddddd',T='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',S='D11SYNTHETIC1',N=Date.parse('2026-11-28T12:00:00Z');
const scope={accountId:A,leaseId:L,revision:1},iso=n=>new Date(n).toISOString();
const pdf=Buffer.from('%PDF-1.4\n1 0 obj\nendobj\n%%EOF\n');
const success=payload=>({response:{ok:true},payload:{error:'',response:payload}});
function fixture(){
 const f={calls:[],scopeReads:0,flag:'true',status:'READY',orderStatus:'PROCESSED',packageNumber:'PKG1',logistics:'LOGISTICS_REQUEST_CREATED',effect:{status:'effect_scope',effect:'label',...scope,observationId:I,shopId:123,orderSn:S,packageNumber:'PKG1',splitUp:false,fiscalMode:'cpf_no_invoice_step',expiresAt:iso(N+120000),workBudgetMs:48000}};
 f.run=createD11LabelExecutor({enabled:true,now:()=>N+(f.elapsed??0),getEnv:k=>({SHOPEE_D11_LABEL_EXECUTOR_ENABLED:f.flag,SHOPEE_LIVE_PARTNER_KEY:'fixture',SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY:'fixture'})[k],
 adapters:{
  readScope:async()=>({ok:true,...scope,partnerId:2047685,shopId:123,orderSn:S,workBudgetMs:48000,expiresAt:iso(N+120000)}),
  readEffectScope:async()=>{f.scopeReads++;return f.effect;},
  claimEffect:async p=>{f.calls.push('claim');assert.equal(p.effect,'label');assert.equal(p.observationId,I);f.hash=p.requestHash;if(f.pause)f.effect=null;return f.notDispatched?CLAIM_NOT_DISPATCHED:f.denyClaim?null:{status:'claimed',fresh:true,attempt_id:T};},
  resolveEffect:async p=>{f.calls.push('resolve:'+p.outcome);assert.equal(p.attemptId,T);assert.equal(p.requestHash,f.hash);return {status:'resolved',state:p.outcome};}
 },
 reconcile:async()=>({ok:true,code:'d11_preflight_verified_existing',accountId:A,orderSn:S,orderId:O,observationId:I,ordersWritten:0,effects:0,effectAuthorized:false}),
 readConnection:async()=>({ok:true,payload:{shop_id:123,partner_id:2047685,access_token_expires_at:iso(N+120000),access_token_ciphertext:'fixture'}}),
 readDetail:async()=>success({order_list:[{order_sn:S,order_status:f.orderStatus,split_up:false,package_list:[{package_number:f.packageNumber,logistics_status:f.logistics}]}]}),
 call:async({action,data})=>{if(f.coreAction)return f.coreAction({action,data});f.calls.push(action);assert.equal(data.channel_account_id,A);assert.equal(data.package_number,'PKG1');assert.equal(data.file_size,pdf.length);
  if(action.endsWith('.prepare')&&f.prepareFailure){f.recoveryHash=data.sha256;if(f.pauseAfterPrepare)f.effect=null;return {ok:false,status:f.prepareFailure,payload:{error:'label_upload_prepare_failed'}};}
  if(action.endsWith('.prepare'))f.preparedMetadata={...data};
  else if(f.prepareFailure)assert.equal(data.sha256, f.recoveryHash);
  return action.endsWith('.prepare')?{ok:true,payload:{status:'ok',upload_url:'https://xkskyutmtlhivvpfxkjg.supabase.co/storage/v1/object/upload/sign/shopee-labels/a.pdf?token=fixture'}}:
   f.loseCommit?null:{ok:true,payload:{status:'ok',document_id:O}};
 },
 uploadFetch:async()=>{f.calls.push('upload');if(f.uploadFailure)throw f.uploadFailure;return {ok:true};},
 fetchImpl:async(url)=>{if(new URL(url).pathname!=='/api/v2/logistics/create_shipping_document'){f.calls.push('read');if(f.pauseOnRead)f.effect=null;return new Response('{}',{status:200});}f.calls.push('create');return new Response(JSON.stringify({error:'',response:{result_list:[{order_sn:S,package_number:'PKG1'}]}}),{status:200});},
 labelOptions:{decryptToken:async()=> 'fixture',
  readParameter:async d=>{if(f.exerciseRead)await d.fetchImpl('https://partner.shopeemobile.com/api/v2/logistics/get_shipping_document_parameter',{method:'POST'});return success({result_list:[{order_sn:S,package_number:'PKG1',selectable_shipping_document_type:['NORMAL_AIR_WAYBILL']}]});},
  readDocumentResult:async()=>f.status==='MISSING'?{response:{ok:true},payload:{error:'logistics.shipping_document_should_print_first'}}:success({result_list:[{order_sn:S,package_number:'PKG1',status:f.status}]}),
  readTracking:async()=>success({tracking_number:'TRACK1'}),
  createDocument:async d=>{const r=await d.fetchImpl('https://partner.shopeemobile.com/api/v2/logistics/create_shipping_document',{method:'POST'});return {response:r,payload:await r.json()};},
  downloadDocument:async()=>{f.calls.push('download');if(f.downloadFailure)throw f.downloadFailure;if(f.bodyFailure)return {response:new Response(new ReadableStream({start(c){c.error(f.bodyFailure);}}),{headers:{'content-type':'application/pdf'}})};return {response:new Response(pdf,{headers:{'content-type':'application/pdf'}})};}
 }});
 return f;
}
test('D11 existing synchronizer creates one protected task, then waits without another create',async()=>{
 const f=fixture();f.status='MISSING';const r=await f.run(scope);
 assert.equal(r.code,'document_task_created_check_later');assert.equal(r.effects,1);assert.equal(r.reconciliationRequired,false);
 assert.deepEqual(f.calls,['claim','create','resolve:succeeded']);
 f.calls=[];f.status='PROCESSING';assert.equal((await f.run(scope)).code,'document_processing');assert.deepEqual(f.calls,[]);
});
test('D11 READY PDF uses exact existing private storage prepare/upload/commit, no new claim',async()=>{
 const f=fixture(),r=await f.run(scope);assert.equal(r.ok,true);assert.equal(r.documentId,O);assert.equal(r.effects,0);
 assert.deepEqual(f.calls,['download','shopee.shipping_label.prepare','upload','shopee.shipping_label.commit']);
});
test('D11 default off, unorganized or changed package cannot create or attach',async()=>{
 for(const change of [f=>f.flag='false',f=>f.orderStatus='READY_TO_SHIP',f=>f.packageNumber='OTHER',f=>f.logistics='LOGISTICS_READY']){
 const f=fixture();change(f);assert.equal((await f.run(scope)).ok,false);assert.deepEqual(f.calls,[]);}
});
test('D11 lost claim or pause after claim cannot repeat document creation',async()=>{
 const f=fixture();f.status='MISSING';f.denyClaim=true;const r=await f.run(scope);assert.equal(r.reconciliationRequired,true);assert.equal(r.effects,null);assert.deepEqual(f.calls,['claim']);
 const g=fixture();g.status='MISSING';g.pause=true;const t=await g.run(scope);assert.equal(t.reconciliationRequired,true);assert.deepEqual(g.calls,['claim','resolve:uncertain']);
});
test('D11 lost idempotent attachment acknowledgement remains retryable',async()=>{
 const f=fixture();f.loseCommit=true;const r=await f.run(scope);assert.equal(r.ok,false);assert.equal(r.reconciliationRequired,false);
 assert.deepEqual(f.calls,['download','shopee.shipping_label.prepare','upload','shopee.shipping_label.commit']);
});

test('R1.10.8 read-only parameter does not repeat scope; writes still revalidate',async()=>{
 const f=fixture();f.exerciseRead=true;const r=await f.run(scope);
 assert.equal(r.ok,true);assert.equal(f.scopeReads,4);
 assert.deepEqual(f.calls,['read','download','shopee.shipping_label.prepare','upload','shopee.shipping_label.commit']);
 const g=fixture();g.exerciseRead=true;g.pauseOnRead=true;g.status='MISSING';
 const denied=await g.run(scope);assert.equal(denied.ok,false);
 assert.deepEqual(g.calls,['read']);assert.equal(g.scopeReads,2);
});

test('D11 label exceptions identify exact stage without leaking error message or creating another task',async()=>{
 for(const [key,code,name,calls] of [
  ['downloadFailure','d11_label_pdf_download_timeout','TimeoutError',['download']],
  ['bodyFailure','d11_label_pdf_read_aborted','AbortError',['download']],
  ['uploadFailure','d11_label_storage_upload_type_error','TypeError',['download','shopee.shipping_label.prepare','upload']]
 ]){
  const f=fixture(); f[key]=name==='TypeError'?new TypeError('signed-url-sensitive-fixture'):new DOMException('signed-url-sensitive-fixture',name);
  const r=await f.run(scope);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.effects,0);assert.equal(r.reconciliationRequired,false);
  assert.equal(JSON.stringify(r).includes('signed-url-sensitive-fixture'),false);assert.deepEqual(f.calls,calls);
 }
});

test('R1.13 label recovery commits existing immutable PDF after prepare 503 without upload or another Shopee claim',async()=>{
 const f=fixture();f.prepareFailure=503;const r=await f.run(scope);
 assert.equal(r.ok,true);assert.equal(r.documentId,O);assert.equal(r.effects,0);
 assert.deepEqual(f.calls,['download','shopee.shipping_label.prepare','shopee.shipping_label.commit']);
});
test('R1.13 label recovery cannot attach absent or mismatched PDF, or bypass revoked scope',async()=>{
 const f=fixture();f.prepareFailure=503;f.loseCommit=true;const r=await f.run(scope);
 assert.equal(r.ok,false);assert.equal(r.code,'core_label_prepare_recovery_failed');assert.equal(r.reconciliationRequired,false);
 assert.deepEqual(f.calls,['download','shopee.shipping_label.prepare','shopee.shipping_label.commit']);
 const g=fixture();g.prepareFailure=503;g.pauseAfterPrepare=true;const v=await g.run(scope);assert.equal(v.ok,false);
 assert.deepEqual(g.calls,['download','shopee.shipping_label.prepare']);
 const h=fixture();h.prepareFailure=409;assert.equal((await h.run(scope)).code,'core_label_prepare_failed');
 assert.deepEqual(h.calls,['download','shopee.shipping_label.prepare']);
});

test('SHO-F12 D11 pins Core stored fingerprint instead of regenerated Shopee bytes, no upload or commercial replay',async()=>{
 const f=fixture();const storedHash='a'.repeat(64),storedSize=116584;
 f.coreAction=async({action,data})=>{
  f.calls.push(action);
  if(action.endsWith('.prepare'))return {ok:true,payload:{status:'ok',stored_object:true,sha256:storedHash,file_size:storedSize}};
  assert.equal(data.sha256,storedHash);assert.equal(data.file_size,storedSize);
  return {ok:true,payload:{status:'ok',document_id:O}};
 };
 const r=await f.run(scope);assert.equal(r.ok,true);assert.equal(r.effects,0);
 assert.deepEqual(f.calls,['download','shopee.shipping_label.prepare','shopee.shipping_label.commit']);
});
test('SHO-F12 stored recovery rejects invalid fingerprints and pause between prepare and commit',async()=>{
 for(const change of ['hash','size','pause']){
  const f=fixture();f.coreAction=async({action})=>{
   f.calls.push(action);assert.ok(action.endsWith('.prepare'));
   if(change==='pause')f.effect=null;
   return {ok:true,payload:{status:'ok',stored_object:true,sha256:change==='hash'?'invalid':'a'.repeat(64),file_size:change==='size'?4194305:116584}};
  };
  assert.equal((await f.run(scope)).ok,false);assert.deepEqual(f.calls,['download','shopee.shipping_label.prepare']);
 }
});
test('SHO-F12 latency crosses old 30s observation boundary but stays inside effect deadline; expiry stops commit',async()=>{
 for(const elapsed of [35000,44000]){
  const f=fixture();f.coreAction=async({action})=>{
   f.calls.push(action);f.elapsed=elapsed;
   return action.endsWith('.prepare')?{ok:true,payload:{status:'ok',stored_object:true,sha256:'a'.repeat(64),file_size:116584}}:{ok:true,payload:{status:'ok',document_id:O}};
  };
  const r=await f.run({...scope,deadline:N+43000});assert.equal(r.ok,elapsed===35000);
  assert.equal(f.calls.some(c=>c.endsWith('.commit')),elapsed===35000);assert.equal(r.reconciliationRequired??false,false);
 }
});

test('SHO20 label claim not dispatched stays pending without creating document',async()=>{
 const f=fixture();f.status='MISSING';f.notDispatched=true;
 const r=await f.run(scope);assert.equal(r.ok,false);assert.equal(r.effects,0);
 assert.equal(r.reconciliationRequired,false);assert.deepEqual(f.calls,['claim']);
});
