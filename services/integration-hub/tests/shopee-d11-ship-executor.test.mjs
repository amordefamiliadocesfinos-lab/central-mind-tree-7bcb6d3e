import test from 'node:test';
import assert from 'node:assert/strict';
import {CLAIM_NOT_DISPATCHED} from '../src/shopee-u03-engine-adapter.mjs';
import {createD11ShipExecutor} from '../src/shopee-d11-ship-executor.mjs';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',L='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',I='cccccccc-cccc-4ccc-8ccc-cccccccccccc',O='dddddddd-dddd-4ddd-8ddd-dddddddddddd',T='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',S='D11SYNTHETIC1';
const N=Date.parse('2026-11-28T12:00:00Z'),iso=t=>new Date(t).toISOString(),scope={accountId:A,leaseId:L,revision:1};
function fixture(accountId=A, fiscalMode='cpf_no_invoice_step', universal=false){
 const scope={accountId,leaseId:L,revision:1};
 const f={calls:[],time:N,flag:'true',base:{ok:true,...scope,partnerId:2047685,shopId:123,orderSn:S,workBudgetMs:48000,expiresAt:iso(N+120000)},
 effect:{status:'effect_scope',effect:'ship',...scope,observationId:I,shopId:123,orderSn:S,packageNumber:'PKG1',splitUp:false,fiscalMode,workBudgetMs:48000,expiresAt:iso(N+120000)},
 reconciliation:{ok:true,code:'d11_preflight_verified_existing',accountId,orderSn:S,orderId:O,observationId:I,ordersWritten:0,effects:0,effectAuthorized:false},
 proof:{ok:true,order_sn:S,shop_id:123,package_number:'PKG1',package_logistics_status:'LOGISTICS_READY',order_status:'READY_TO_SHIP',fiscal:fiscalMode==='pj_shopee_issuer'?'fiscal_valid':'cpf_flow_fiscal_check_passed',simple_dropoff_confirmed:true,modes:['dropoff'],split_up:false},
 claim:{status:'claimed',fresh:true,attempt_id:T}};
 const env=k=>({SHOPEE_D11_SHIP_EXECUTOR_ENABLED:f.flag,SHOPEE_U03_HUB_ENABLED:universal?'true':'false',SHOPEE_U03_ADMISSION_ENABLED:universal?'true':'false',SHOPEE_LIVE_PARTNER_KEY:'synthetic',SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY:'synthetic'})[k];
 f.run=createD11ShipExecutor({enabled:true,now:()=>f.time,getEnv:env,
 adapters:{
  readScope:async()=>f.base,
  readEffectScope:async()=>{f.reads=(f.reads??0)+1;return f.effect},
  claimEffect:async p=>{f.calls.push('claim');assert.equal(p.observationId,I);assert.equal(p.packageNumber,'PKG1');f.hash=p.requestHash;
   if(f.pauseAfterClaim)f.effect=null;if(f.expireAfterClaim)f.time=N+48001;if(f.shortAfterClaim)f.time=N+41000;return f.claim;},
  resolveEffect:async p=>{f.resolution=p;f.calls.push('resolve:'+p.outcome);assert.equal(p.attemptId,T);assert.equal(p.requestHash,f.hash);assert.equal(p.observationId,I);return f.resolveMissing?null:{status:'resolved',state:p.outcome};}
 },
 reconcile:async()=>{f.calls.push('reconcile');return f.reconciliation;},
 makePreflight:()=>async()=>{f.calls.push('preflight');if(f.shortBeforeClaim)f.time=N+34000;return f.proof;},
 readConnection:async()=>({ok:true,payload:{shop_id:123,partner_id:2047685,access_token_expires_at:iso(N+120000),access_token_ciphertext:'fixture'}}),
 guardOptions:{decryptToken:async()=> 'synthetic',logDiagnostic:e=>(f.logs??=[]).push(e),
 ship:async p=>{assert.equal(p.omitPackageNumber,!f.effect?.splitUp);const response=await p.fetchImpl('https://partner.shopeemobile.com/api/v2/logistics/ship_order',{method:'POST'});return {response,payload:await response.json()};}},
 fetchImpl:async()=>{f.calls.push('post');if(f.transportFailure)throw Error('fixture');return new Response(JSON.stringify({error:f.shopeeError??'',request_id:'synthetic'}),{status:200});}
 });
 return f;
}
test('D11 uses existing guard and protected bound claim for one acknowledged POST, never physical delivery',async()=>{
 const f=fixture(),r=await f.run(scope);assert.equal(r.ok,true);assert.equal(r.effects,1);assert.equal(r.physicalHandoffConfirmed,false);
 assert.deepEqual(f.calls,['reconcile','preflight','claim','post','resolve:succeeded']);
});
test('D11 default-off and missing canonical reconciliation cannot claim or send',async()=>{
 const f=fixture();f.flag='false';assert.equal((await f.run(scope)).code,'d11_ship_disabled');assert.deepEqual(f.calls,[]);
 const g=fixture();g.reconciliation.ok=false;assert.equal((await g.run(scope)).ok,false);assert.deepEqual(g.calls,['reconcile']);
});
test('D11 changed package, changed split or fiscal refusal never claims',async()=>{
 for(const change of [f=>f.proof.package_number='OTHERPKG',f=>f.proof.split_up=true,f=>f.proof.fiscal='invoice_pending_in_seller_center']){
 const f=fixture();change(f);assert.equal((await f.run(scope)).ok,false);assert.deepEqual(f.calls,['reconcile','preflight']);}
});
test('D11 pause or expiry after claim prevents POST and resolves uncertain once',async()=>{
 for(const k of ['pauseAfterClaim','expireAfterClaim']){
 const f=fixture();f[k]=true;const r=await f.run(scope);assert.equal(r.ok,false);assert.equal(r.effects,1);assert.equal(r.reconciliationRequired,true);
 assert.deepEqual(f.calls,['reconcile','preflight','claim','resolve:uncertain']);}
});
test('D11 lost claim ACK, failed transport or missing resolution never retry',async()=>{
 const f=fixture();f.claim=null;const r=await f.run(scope);assert.equal(r.effects,null);assert.equal(r.reconciliationRequired,true);assert.deepEqual(f.calls,['reconcile','preflight','claim']);
 const g=fixture();g.transportFailure=true;assert.equal((await g.run(scope)).ok,false);assert.deepEqual(g.calls,['reconcile','preflight','claim','post','resolve:uncertain']);
 const h=fixture();h.resolveMissing=true;assert.equal((await h.run(scope)).ok,false);assert.deepEqual(h.calls,['reconcile','preflight','claim','post','resolve:succeeded']);
});

test('R1.12 migrated accounts can use only admitted universal D11 ship path',async()=>{
 for(const [accountId,mode] of [['8a8ad166-0317-4597-8be6-e43fb46b4d1b','pj_shopee_issuer'],['b4027369-5abf-4ac1-ab24-862334fae892','cpf_no_invoice_step']]){
  const input={...scope,accountId};
  const blocked=fixture(accountId,mode,false);
  assert.equal((await blocked.run(input)).code,'d11_ship_scope_refused');
  assert.deepEqual(blocked.calls,[]);
  const admitted=fixture(accountId,mode,true);
  assert.equal((await admitted.run(input)).code,'ship_order_api_acknowledged_not_collected');
  assert.deepEqual(admitted.calls,['reconcile','preflight','claim','post','resolve:succeeded']);
  const paused=fixture(accountId,mode,true);paused.pauseAfterClaim=true;
  assert.equal((await paused.run(input)).reconciliationRequired,true);
  assert.deepEqual(paused.calls,['reconcile','preflight','claim','resolve:uncertain']);
 }
});
test('R1.12 PJ without fiscal confirmation returns exact waiting reason and never claims',async()=>{
 const accountId='8a8ad166-0317-4597-8be6-e43fb46b4d1b';
 const f=fixture(accountId,'pj_shopee_issuer',true);
 f.proof={ok:false,code:'fiscal_not_confirmed_by_shopee'};
 const r=await f.run({...scope,accountId});
 assert.equal(r.code,'fiscal_not_confirmed_by_shopee');assert.equal(r.effects,0);
 assert.deepEqual(f.calls,['reconcile','preflight']);
});

test('D11 validates scope three times and distinguishes local refusal from dispatch',async()=>{
 for(const mode of ['pauseAfterClaim','transportFailure','resolveMissing','success']){
  const f=fixture(); f[mode]=true;
  await f.run(scope);
  assert.equal(f.reads,3);
  assert.equal(f.logs.some(e=>e.phase==='fetch_invoked'),mode!=='pauseAfterClaim');
  assert.equal(f.logs.at(-1).category,({pauseAfterClaim:'pre_transport_exception',transportFailure:'transport_exception',
   resolveMissing:'acknowledged_unconfirmed',success:'api_acknowledged'})[mode]);
 }
});

import {createD11BridgeAdapters} from '../src/shopee-d11-bridge-adapter.mjs';
test('only transient Core confirmation loss with budget permits one identical replay',async()=>{
 for(const effect of ['ship','label'])for(const status of [409,429,502,503,504])for(const remainingMs of [100,8000]){
  const calls=[];
  const adapter=createD11BridgeAdapters({enabled:true,call:async q=>{
   calls.push(structuredClone(q));
   return calls.length===1?{ok:false,status}:{ok:true,payload:{status:'already_resolved',state:'succeeded'}};
  }});
  const r=await adapter.resolveEffect({...scope,effect,attemptId:T,observationId:I,requestHash:'a'.repeat(64),outcome:'succeeded',remainingMs});
  const retry=status>=502&&remainingMs===8000;
  assert.equal(calls.length,retry?2:1);
  if(retry){assert.deepEqual(calls[0],calls[1]);assert.equal(r.status,'already_resolved')}
  else assert.equal(r,null);
 }
});

if(process.env.SHO12_BENCH==='1')test('synthetic D11 burst with interrupted workers and skew',async()=>{
 for(const count of [100,400,1000,2000])for(const shops of [4,6,10,20]){
  const queues=Array.from({length:shops},()=>[]);
  for(let i=0;i<count;i++)queues[i%2?0:(i/2)%shops].push(i);
  const seen=new Set(),times=[];
  let reads=0,posts=0,interruptions=0;
  const start=performance.now();
  while(queues.some(q=>q.length))for(const [index,q] of queues.entries()){
   if(!q.length)continue;
   const key=q.shift(),accountId=A.slice(0,-4)+String(index).padStart(4,'0');
   const begin=performance.now();
   if(key%50===0){
    const stopped=fixture(accountId); stopped.reconciliation.ok=false;
    await stopped.run({...scope,accountId});assert.ok(!stopped.calls.includes('post'));interruptions++;
   }
   const f=fixture(accountId);
   assert.equal((await f.run({...scope,accountId})).ok,true);
   reads+=f.reads;posts+=f.calls.filter(x=>x==='post').length;
   assert.ok(!seen.has(key));seen.add(key);times.push(performance.now()-begin);
  }
  const ms=performance.now()-start;
  assert.equal(posts,count);assert.equal(seen.size,count);
  times.sort((a,b)=>a-b);
  console.log('BENCH',count,shops,reads,posts,interruptions,ms.toFixed(2),
   ...[.5,.95,.99].map(p=>times[Math.ceil(p*count)-1].toFixed(3)));
 }
});

test('D11 confirmation bounds both attempts and handles truncated JSON, timeout and reset',async()=>{
 for(const failure of [null,{ok:false,status:408},{ok:false,status:200},{ok:true,status:200,payload:null},
  new DOMException('fixture','TimeoutError'),new DOMException('fixture','AbortError'),new TypeError('fixture')]){
  const calls=[];
  const adapter=createD11BridgeAdapters({enabled:true,call:async p=>{
   calls.push(p);
   if(calls.length===1){if(failure instanceof Error)throw failure;return failure}
   return {ok:true,payload:{status:'already_resolved',state:'succeeded'}};
  }});
  const p={...scope,effect:'ship',observationId:I,attemptId:T,requestHash:'a'.repeat(64),
   outcome:'succeeded',evidence:'acknowledged',remainingMs:2100};
  assert.equal((await adapter.resolveEffect(p)).state,'succeeded');
  assert.equal(calls.length,2);
  assert.ok(calls[0].timeoutMs<=1350&&calls[1].timeoutMs<=2100);
  assert.equal(calls[0].data,calls[1].data);
  for(const remainingMs of [0,-1,NaN,Infinity])assert.equal(await adapter.resolveEffect({...p,remainingMs}),null);
  assert.equal(calls.length,2);
 }
});

test('SHO20 ship claim not dispatched stays pending, a lost claim remains uncertain',async()=>{
 const f=fixture();f.claim=CLAIM_NOT_DISPATCHED;const r=await f.run(scope);
 assert.equal(r.ok,false);assert.equal(r.effects,0);assert.equal(r.reconciliationRequired,false);
 assert.deepEqual(f.calls,['reconcile','preflight','claim']);
 const g=fixture();g.claim={status:'not_dispatched'};const uncertain=await g.run(scope);
 assert.equal(uncertain.reconciliationRequired,true);assert.equal(uncertain.effects,null);
 assert.deepEqual(g.calls,['reconcile','preflight','claim']);
});

test('IP2.1 distinguishes unsupported logistics from technical failure before claim',async()=>{
 for(const modes of [['pickup'],['dropoff'],['dropoff','pickup']]){
  const f=fixture();Object.assign(f.proof,{modes,simple_dropoff_confirmed:false});
  assert.equal((await f.run(scope)).code,'d11_simple_dropoff_not_confirmed');
  assert.deepEqual(f.calls,['reconcile','preflight']);
 }
 const g=fixture();g.proof={ok:false,code:'shipping_parameter_rejected'};
 assert.equal((await g.run(scope)).code,'shipping_parameter_rejected');
 assert.deepEqual(g.calls,['reconcile','preflight']);
});

test('F06.1 defers before claim when remaining time cannot cover POST and resolution',async()=>{
 const f=fixture();f.shortBeforeClaim=true;const r=await f.run(scope);
 assert.equal(r.code,'d11_ship_budget_exhausted');assert.equal(r.effects,0);assert.equal(r.reconciliationRequired,false);
 assert.deepEqual(f.calls,['reconcile','preflight']);
});
test('F06.1 refuses short transport window after durable claim without replay',async()=>{
 const f=fixture();f.shortAfterClaim=true;const r=await f.run(scope);
 assert.equal(r.reconciliationRequired,true);assert.deepEqual(f.calls,['reconcile','preflight','claim','resolve:uncertain']);
 assert.equal(f.logs.some(e=>e.phase==='fetch_invoked'),false);
});

test('F06.2 persists only explicit fiscal rejection; still blocks and never repeats POST',async()=>{
 for(const error of ['logistics.lack_of_invoice_data','logistics.error_param']){
  const f=fixture();f.shopeeError=error;const r=await f.run(scope);
  assert.equal(r.reconciliationRequired,true);assert.equal(f.resolution.evidence,'negative_response');
  assert.equal(f.resolution.shopeeErrorCode,error==='logistics.lack_of_invoice_data'?error:undefined);
  assert.equal(r.code,error==='logistics.lack_of_invoice_data'?'ship_order_fiscal_rejected':'ship_order_uncertain_requires_reconciliation');
  assert.deepEqual(f.calls,['reconcile','preflight','claim','post','resolve:uncertain']);
 }
});
