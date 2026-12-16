import test from 'node:test';
import assert from 'node:assert/strict';
import {handleRequest} from '../src/app.mjs';
import {createD11RecurringRound,createD11ScheduledCycle} from '../src/shopee-d11-recurring-round.mjs';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',L='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',I='cccccccc-cccc-4ccc-8ccc-cccccccccccc',O='dddddddd-dddd-4ddd-8ddd-dddddddddddd',S='D11SYNTHETIC1',N=Date.parse('2026-11-28T12:00:00Z');
function fixture({probe}={}){
 const f={calls:[],diagnostics:[],flag:'true',candidate:S,proof:{ok:true,code:'d11_preflight_verified_existing',accountId:A,orderSn:S,orderId:O,observationId:I,rawId:L,ordersWritten:0,effects:0,outcome:'pending',effectAuthorized:false},effect:'ship',response:{ok:true,code:'ship_order_api_acknowledged_not_collected',effects:1}};
 const maker=effect=>({reconcile})=>async scope=>{
  f.calls.push(effect);f.effectDeadline=scope.deadline;
  assert.equal((await reconcile({...scope,expectedOrderSn:S})).observationId,I);
  assert.equal((await reconcile({...scope,expectedOrderSn:S})).ok,false);
  if(f.throwEffect)throw Error('fixture');
  return f.response;
 };
 f.run=createD11RecurringRound({enabled:true,intakeCommitEnabled:true,now:()=>f.time??N,getEnv:k=>k==='SHOPEE_D11_RECURRING_ENABLED'?f.flag:undefined,
  adapters:{acquirePreflight:async()=>{f.calls.push('acquire');return {status:'acquired',channel_account_id:A,lease_id:L,policy_revision:1,work_budget_ms:48000,expires_at:new Date(N+120000).toISOString(),candidate_order_sn:f.candidate};},
   finishPreflight:async(s,code)=>{f.calls.push(code);assert.equal(s.leaseId,L);return f.loseFinish?null:{status:'finished'};},
   ...(probe?{tryFinishAvailable:async s=>{f.calls.push('probe');assert.equal(s.leaseId,L);assert.equal(s.orderSn,S);assert.ok(s.remainingMs>=5000);return probe();}}:{}),
   readEffectScope:async s=>{f.time=f.afterLookup;(f.lookups??=[]).push(s.effect);assert.equal(s.observationId,I);return s.effect===f.effect?{status:'effect_scope',effect:s.effect}:null;}},
  refresh:async()=>f.oauth??{ok:true,code:'d11_oauth_current'},
  preflight:async()=>{f.calls.push('preflight');return f.proof;},
  discover:async()=>{f.calls.push('discover');return {ok:true,code:'d11_discovery_checkpointed',ordersWritten:0,effects:0,leaseReleased:true};},
  logDiagnostic:entry=>f.diagnostics.push(entry),makeShip:maker('ship'),makeLabel:maker('label')});
 return f;
}
test('D11 discovery gets a turn even with pending work, and does not finish twice',async()=>{
 const f=fixture();assert.equal((await f.run({accountId:A,discoveryTurn:true})).ok,true);assert.deepEqual(f.calls,['acquire','discover']);
 const g=fixture();g.candidate=null;assert.equal((await g.run({accountId:A})).ok,true);assert.deepEqual(g.calls,['acquire','discover']);
});
test('D11 newly imported order is left pending for fresh reconciliation, no external effect',async()=>{
 const f=fixture();f.proof={...f.proof,code:'d11_intake_written',ordersWritten:1,separationId:L};
 const r=await f.run({accountId:A});assert.equal(r.ordersWritten,1);assert.equal(r.queueOutcome,'pending');
 assert.deepEqual(f.calls,['acquire','preflight','d11_intake_written']);
});
test('D11 fresh Core state chooses ship then separate label turns; completion is only queue completion',async()=>{
 const f=fixture();const r=await f.run({accountId:A});assert.equal(r.queueOutcome,'pending');assert.equal(r.effects,1);assert.equal(r.physicalHandoffConfirmed,false);
 assert.deepEqual(f.calls,['acquire','preflight','ship','d11_effect_pending']);
 f.calls=[];f.effect='label';f.response={ok:false,code:'document_task_created_check_later',effects:1,reconciliationRequired:false};
 assert.equal((await f.run({accountId:A})).queueOutcome,'pending');
 assert.deepEqual(f.calls,['acquire','preflight','label','d11_effect_pending']);
 f.calls=[];f.response={ok:true,code:'label_attached',effects:0,documentId:O};
 const done=await f.run({accountId:A});assert.equal(done.queueOutcome,'complete');assert.equal(done.physicalHandoffConfirmed,false);
 assert.deepEqual(f.calls,['acquire','preflight','label','d11_label_available']);
});
test('D11 uncertainty quarantines candidate, no retry; missing finish acknowledgement remains unknown',async()=>{
 const f=fixture();f.response={ok:false,effects:null,reconciliationRequired:true};assert.equal((await f.run({accountId:A})).queueOutcome,'blocked');
 assert.deepEqual(f.calls,['acquire','preflight','ship','d11_effect_requires_review']);
 const g=fixture();g.loseFinish=true;const r=await g.run({accountId:A});assert.equal(r.leaseReleased,false);assert.equal(r.reconciliationRequired,true);
 assert.deepEqual(g.calls,['acquire','preflight','ship','d11_effect_pending']);
});
test('D11 disabled round cannot acquire a lease',async()=>{const f=fixture();f.flag='false';assert.equal((await f.run({accountId:A})).code,'d11_round_disabled');assert.deepEqual(f.calls,[]);});

test('D11 expired OAuth uses a separate turn; unknown rotation halts without processing',async()=>{
 const f=fixture();f.oauth={ok:true,code:'d11_oauth_refreshed'};const r=await f.run({accountId:A});
 assert.equal(r.oauthRefreshed,true);assert.deepEqual(f.calls,['acquire','d11_oauth_refreshed']);
 const g=fixture();g.oauth={ok:false,code:'cycle_refresh_or_discovery_uncertain'};const t=await g.run({accountId:A});
 assert.equal(t.reconciliationRequired,true);assert.deepEqual(g.calls,['acquire','cycle_refresh_or_discovery_uncertain']);
});

test('D11 shared scheduler selects account by Core with no request identity',async()=>{
 const calls=[];let flag='true',competing=false;
 const run=createD11ScheduledCycle({getEnv:k=>k==='SHOPEE_D11_RECURRING_ENABLED'?flag:k==='SHOPEE_D10_ENABLED'&&competing?'true':undefined,
  adapters:{selectAccount:async()=>{calls.push('select');return {status:'selected',accountId:A,discoveryTurn:true};}},
  round:async p=>{calls.push(p);return {ok:true,code:'d11_discovery_checkpointed',ordersWritten:0,effects:0};}});
 assert.equal((await run({accountId:O})).accountId,A);
 assert.deepEqual(calls,['select',{accountId:A,discoveryTurn:true}]);
 calls.length=0;competing=true;assert.equal((await run()).code,'d11_competing_writer_enabled');assert.deepEqual(calls,[]);
 competing=false;flag='false';assert.equal((await run()).code,'d11_cycle_disabled');
});

test('D11 private route is default off and rejects caller identity, body and query',async()=>{
 let enabled=false,calls=0;
 const deps={handleShopeeLive:async()=>null,getEnv:k=>k==='SHOPEE_D11_RECURRING_ENABLED'&&enabled?'true':undefined,
  runD11:async(...args)=>{assert.deepEqual(args,[]);calls++;return {ok:true,code:'label_attached',ordersWritten:0,effects:0,queueOutcome:'complete',physicalHandoffConfirmed:false};}};
 const request={path:'/internal/shopee/d11/cycle/run',method:'POST',headers:{'content-length':'0'}};
 assert.equal((await handleRequest(request,deps)).status,503);enabled=true;
 for(const q of [{...request,method:'GET'},{...request,query:{accountId:A}},{...request,body:'{}'},{...request,headers:{'transfer-encoding':'chunked'}}])
  assert.ok([400,405].includes((await handleRequest(q,deps)).status));
 assert.equal(calls,0);
 const r=await handleRequest(request,deps);assert.equal(r.status,200);assert.equal(calls,1);
 assert.deepEqual(JSON.parse(r.body),{status:'ok',code:'label_attached',orders_written:0,effects:0,queue_outcome:'complete',reconciliation_required:false,physical_handoff_confirmed:false});
});

test('G655 optional shadow failure preserves canonical discovery and skips other accounts',async()=>{
 const pilot='d26c7a30-aa4a-4441-8012-600d70453689';
 for(const [account,flag,expected] of [[pilot,'true',['shadow','discover']],[pilot,'false',['discover']],[A,'true',['discover']]]){
  const calls=[];
  const run=createD11RecurringRound({enabled:true,now:()=>N,getEnv:k=>k==='SHOPEE_D11_RECURRING_ENABLED'?'true':k==='SHOPEE_G655_DIRECTED_SHADOW_ENABLED'?flag:undefined,
   adapters:{acquirePreflight:async()=>({status:'acquired',channel_account_id:account,lease_id:L,policy_revision:1,work_budget_ms:48000,expires_at:new Date(N+120000).toISOString(),candidate_order_sn:null})},
   refresh:async()=>({ok:true,code:'d11_oauth_current'}),directedShadow:async()=>{calls.push('shadow');throw Error('fixture');},
   discover:async()=>{calls.push('discover');return {ok:true,code:'d11_discovery_checkpointed',ordersWritten:0,effects:0,leaseReleased:true};}});
  assert.equal((await run({accountId:account,discoveryTurn:true})).ok,true);assert.deepEqual(calls,expected);
 }
});

test('R1.11 atomically closed terminal candidate neither finishes again nor performs an effect',async()=>{
 const f=fixture();f.proof={ok:true,code:'external_order_terminal',accountId:A,orderSn:S,observationId:I,rawId:L,ordersWritten:0,effects:0,leaseReleased:true};
 const r=await f.run({accountId:A});assert.equal(r.queueOutcome,'complete');assert.equal(r.physicalHandoffConfirmed,false);
 assert.deepEqual(f.calls,['acquire','preflight']);
});

test('R1.12 keeps fiscal waiting pending and logs exact reason, without payload or additional effects',async()=>{
 const f=fixture();f.response={ok:false,code:'fiscal_not_confirmed_by_shopee',effects:0};
 const r=await f.run({accountId:A});
 assert.equal(r.queueOutcome,'pending');assert.equal(r.effects,0);assert.equal(r.code,'fiscal_not_confirmed_by_shopee');
 assert.deepEqual(f.diagnostics,[{event:'d11_effect_diagnostic',stage:'executor',code:'fiscal_not_confirmed_by_shopee',effect:'ship',observation_id:I,account_id:A,remaining_ms:48000}]);
 assert.deepEqual(f.calls,['acquire','preflight','ship','fiscal_not_confirmed_by_shopee']);
 const g=fixture();g.effect=null;await g.run({accountId:A});
 assert.equal(g.diagnostics[0].code,'d11_round_effect_not_eligible');
 assert.deepEqual(g.calls,['acquire','preflight','d11_effect_pending']);
});

test('SHO-F12 label executor leaves five seconds for Core queue confirmation within the original 48s',async()=>{
 let t=N,passedDeadline,finishedAt;
 const proof={ok:true,code:'d11_preflight_verified_existing',accountId:A,orderSn:S,orderId:O,observationId:I,ordersWritten:0,effects:0,outcome:'pending',effectAuthorized:false};
 const run=createD11RecurringRound({enabled:true,now:()=>t,getEnv:k=>k==='SHOPEE_D11_RECURRING_ENABLED'?'true':undefined,
  adapters:{acquirePreflight:async()=>({status:'acquired',channel_account_id:A,lease_id:L,policy_revision:1,work_budget_ms:48000,expires_at:new Date(N+120000).toISOString(),candidate_order_sn:S}),
   readEffectScope:async q=>q.effect==='label'?{status:'effect_scope',effect:'label'}:null,
   finishPreflight:async()=>{finishedAt=t;t+=4500;return {status:'finished'};}},
  refresh:async()=>({ok:true,code:'d11_oauth_current'}),preflight:async()=>proof,logDiagnostic:()=>{},
  makeLabel:()=>async q=>{passedDeadline=q.deadline;t=q.deadline-1;return {ok:true,code:'label_attached',documentId:O,effects:0};}});
 const r=await run({accountId:A});assert.equal(passedDeadline,N+43000);assert.ok(finishedAt<N+43000);
 assert.ok(t<N+48000);assert.equal(r.queueOutcome,'complete');assert.equal(r.physicalHandoffConfirmed,false);
});

test('SHO-F12 optional microcycles select fresh Core scope on each round and preserve caller isolation',async()=>{
 const calls=[];let t=N;
 const run=createD11ScheduledCycle({now:()=>t,
  getEnv:k=>['SHOPEE_D11_RECURRING_ENABLED','SHOPEE_D11_MICROCYCLES_ENABLED'].includes(k)?'true':undefined,
  adapters:{selectAccount:async()=>{const n=calls.filter(x=>x==='select').length;calls.push('select');
   return {status:'selected',accountId:n===0?A:O,discoveryTurn:n===0};}},
  round:async q=>{calls.push(q);t+=1000;return {ok:true,code:q.discoveryTurn?'d11_discovery_checkpointed':'ship_order_api_acknowledged_not_collected',
   ordersWritten:0,effects:q.discoveryTurn?0:1,leaseReleased:true};}});
 const r=await run({accountId:I});
 assert.deepEqual(calls,['select',{accountId:A,discoveryTurn:true,deadline:N+48000},'select',{accountId:O,discoveryTurn:false,deadline:N+48000}]);
 assert.equal(r.rounds,2);assert.equal(r.effects,1);assert.equal(r.queueOutcome,null);
});
test('SHO-F12 shortened invocation refuses lease before acquisition if insufficient budget',async()=>{
 let acquired=0;
 const run=createD11RecurringRound({enabled:true,now:()=>N,getEnv:k=>k==='SHOPEE_D11_RECURRING_ENABLED'?'true':undefined,
  adapters:{acquirePreflight:async()=>{acquired++;throw Error('fixture');}}});
 const r=await run({accountId:A,deadline:N+29000});
 assert.equal(r.code,'d11_round_budget_exhausted');assert.equal(acquired,0);
});
test('SHO-F12 private HTTP response reports two microcycles without inventing queue completion',async()=>{
 const r=await handleRequest({path:'/internal/shopee/d11/cycle/run',method:'POST',headers:{'content-length':'0'}},
 {handleShopeeLive:async()=>null,getEnv:k=>k==='SHOPEE_D11_RECURRING_ENABLED'?'true':undefined,
  runD11:async()=>({ok:true,code:'d11_microcycles_completed',ordersWritten:2,effects:0,rounds:2,queueOutcome:null})});
 assert.equal(r.status,200);
 assert.deepEqual(JSON.parse(r.body),{status:'ok',code:'d11_microcycles_completed',orders_written:2,effects:0,
  queue_outcome:null,rounds:2,reconciliation_required:false,physical_handoff_confirmed:false});
});

test('SHO-F12 confirmed canonical PDF closes the integration queue without repeating label transport',async()=>{
 const f=fixture({probe:()=>({status:'finished'})});f.effect='label';
 const r=await f.run({accountId:A});
 assert.equal(r.code,'already_available');assert.equal(r.effects,0);assert.equal(r.queueOutcome,'complete');
 assert.equal(r.leaseReleased,true);assert.equal(r.physicalHandoffConfirmed,false);
 assert.deepEqual(f.calls,['acquire','preflight','probe']);
});
test('SHO-F12 definitive refusal preserves normal label processing and independent validation',async()=>{
 const f=fixture({probe:()=>({status:'refused'})});f.effect='label';
 f.response={ok:false,code:'document_task_created_check_later',effects:1};
 const r=await f.run({accountId:A});
 assert.equal(r.queueOutcome,'pending');assert.equal(r.effects,1);
 assert.deepEqual(f.calls,['acquire','preflight','probe','label','d11_effect_pending']);
});
test('SHO-F12 unknown conditional completion stops without label replay or second finish',async()=>{
 for(const probe of [()=>({status:'unconfirmed'}),()=>{throw Error('transport');}]){
  const f=fixture({probe});f.effect='label';
  const r=await f.run({accountId:A});
  assert.equal(r.leaseReleased,false);assert.equal(r.reconciliationRequired,true);assert.equal(r.effects,0);
  assert.deepEqual(f.calls,['acquire','preflight','probe']);
 }
});
test('SHO-F12 conditional PDF recovery never runs for shipment',async()=>{
 const f=fixture({probe:()=>{throw Error('must not run');}});
 await f.run({accountId:A});
 assert.deepEqual(f.calls,['acquire','preflight','ship','d11_effect_pending']);
});

test('ship reserves the same five seconds as label for finalization',async()=>{
 const f=fixture();
 assert.equal((await f.run({accountId:A})).ok,true);
 assert.equal(f.effectDeadline,N+43000);
});

test('receipt hints remove incompatible lookups without authorizing a fallback effect',async()=>{
 for(const hint of ['label','ship']){
  const f=fixture();f.proof.effectHint=hint;f.effect=hint==='label'?'ship':'label';
  const r=await f.run({accountId:A});
  assert.deepEqual(f.lookups,[hint]);
  assert.equal(r.effects,0);assert.equal(r.code,'d11_round_effect_not_eligible');
  assert.ok(!f.calls.includes('ship')&&!f.calls.includes('label'));
 }
});

test('IP2.1 distinguishes the confirmation reserve from scope denial without dispatch',async()=>{
 for(const effect of ['ship',null]){
  const f=fixture();f.effect=effect;f.afterLookup=N+43000;f.proof.effectHint='ship';
  const r=await f.run({accountId:A});
  assert.equal(r.queueOutcome,'pending');
  assert.deepEqual(f.calls,['acquire','preflight','d11_effect_pending']);
  assert.equal(f.diagnostics[0].code,'d11_round_budget_exhausted');
  assert.equal(f.diagnostics[0].observation_id,I);
 }
});

test('IP2.1 rejects mismatched reconciliation without logging foreign identifiers',async()=>{
 const f=fixture();f.proof.accountId=L;
 await f.run({accountId:A});
 assert.deepEqual(f.diagnostics,[{event:'d11_effect_diagnostic',stage:'reconciliation',
  code:'d11_round_reconciliation_refused',effect:null,account_id:A,remaining_ms:48000}]);
});

test('F02 fiscal reason is retained only for definite no-effect ship outcomes',async()=>{
 for(const code of ['invoice_pending_in_seller_center','fiscal_not_confirmed_by_shopee','fiscal_review_required','fiscal_profile_not_configured']){
  const f=fixture();f.response={ok:false,code,effects:0,reconciliationRequired:false};
  assert.equal((await f.run({accountId:A})).queueOutcome,'pending');assert.equal(f.calls.at(-1),code);
  const g=fixture();g.response={ok:false,code,effects:1,reconciliationRequired:true};
  assert.equal((await g.run({accountId:A})).queueOutcome,'blocked');assert.equal(g.calls.at(-1),'d11_effect_requires_review');
 }
});
