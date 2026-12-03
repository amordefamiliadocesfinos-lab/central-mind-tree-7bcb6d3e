import test from 'node:test';import assert from 'node:assert/strict';
import {canRegularizeOrder,reviewCancelledOrders} from './cancellationReview.ts';
const active={id:'o',status:'pendente',operational_status:'todo',deleted_at:null};
test('blocks cancelled, soft deleted and unknown status',()=>{
 assert.equal(canRegularizeOrder(active),true);
 for(const delta of [{status:'cancelado'},{operational_status:'cancelled'},{deleted_at:'2026-11-30'},{status:null}])assert.equal(canRegularizeOrder({...active,...delta}),false);
});
test('classifies only visible evidence without treating paid as refund',()=>{
 const orders=[{...active,status:'cancelado'}, {...active,id:'b',deleted_at:'2026-11-30'}, {...active,id:'c',operational_status:'cancelled'}, {...active,id:'d',status:'cancelado'},active];
 const rows=[{id:'e',order_id:'o',type:'receber',value:100,value_paid:30,is_conciliated:false},{id:'f',order_id:'b',type:'pagar',value:20,value_paid:0,is_conciliated:false}];
 const review=reviewCancelledOrders(orders,rows,[{order_id:'c',financial_entry_id:'shared',allocated_value:15}]);
 assert.deepEqual(review.map(r=>r.classification),['pagamento_ou_conciliacao_registrado','obrigacao_ativa','vinculo_compartilhado','sem_vinculo_visivel']);
 assert.equal(review[0].direct[0].value_paid,30);
});
test('inconsistent amounts do not become a refund or deletion instruction',()=>{
 const [r]=reviewCancelledOrders([{...active,status:'cancelado'}],[{id:'e',order_id:'o',type:'receber',value:10,value_paid:11,is_conciliated:false}],[]);
 assert.equal(r.classification,'inconsistente');
});

import {operationStatusView,readOperationRequest,readProtectedReference,reserveProtectedReference,acknowledgeProtectedReference,recoveredOperationIdentity,releaseExecutedReference,recoverReferenceFromStatus,releaseClosedReference,readOwnerOperationReview,readGr01CutMode} from './protectedOperationView.ts';
import {previewReversal,type ReversalFact,type ReversalInput} from './reversalPreviewCandidate.ts';
const now=Date.parse('2026-12-02T23:00:00Z');
const identity={requestId:'request-1',kind:'transfer' as const,payloadHash:'a'.repeat(64)};
const status={contract:'fin-e3-operation-status-v1',request_id:identity.requestId,kind:identity.kind,payload_hash:identity.payloadHash,state:'pending',request_expires_at:'2026-12-03T00:00:00Z',approved_until:null,completed_at:null,receipt:null};
test('protected status never authorizes on unknown identity, response or uncertain prior write',()=>{
 assert.equal(operationStatusView(status,identity,now).state,'pending');
 const approved={...status,state:'approved',approved_until:'2026-12-03T00:00:00Z'};
 assert.equal(operationStatusView(approved,identity,now).canExecute,true);
 assert.equal(operationStatusView(approved,identity,now,true).canExecute,false);
 assert.equal(operationStatusView(approved,{...identity,payloadHash:'b'.repeat(64)},now).state,'review');
 assert.equal(operationStatusView(approved,identity,Date.parse('2026-12-03T00:00:00Z')).state,'expired');
 assert.equal(operationStatusView(null,identity,now).canExecute,false);
});
test('historical receipt remains consultive after expiry, malformed receipts fail closed',()=>{
 const receipt={contract:'fin-e3-operation-v1',request_id:identity.requestId,kind:'transfer',debit:'d',credit:'c',replayed:false};
 const executed={...status,state:'executed',completed_at:'2026-12-02T22:00:00Z',receipt};
 assert.equal(operationStatusView(executed,identity,now).state,'executed');
 assert.equal(operationStatusView(executed,identity,now).canExecute,false);
 assert.equal(operationStatusView({...executed,receipt:{...receipt,credit:'d'}},identity,now).state,'review');
 assert.equal(operationStatusView({...executed,receipt:{...receipt,request_id:'other'}},identity,now).state,'review');
});
const fact:ReversalFact={movementId:'m',entryId:'e',accountId:'a',direction:'receber',movementDate:'2026-12-01',principal:'100.00',cash:'100.00',reversedPrincipal:'20.00',reversedCash:'20.00',principalKnown:true,conciliated:false,active:true,hasAdjustments:false,sharedAllocation:false};
const refund:ReversalInput={kind:'commercial_refund',amount:'30.12',date:'2026-12-02',reason:'devolução',evidenceRef:'documento',cashConfirmed:true};
test('refund and settlement reversal remain distinct and retain historical origin',()=>{
 const x=previewReversal(fact,refund);
 assert.equal(x.state,'preview');
 if(x.state==='preview'){assert.equal(x.cashDirection,'pagar');assert.equal(x.principalReopenedCents,0);assert.equal(x.remainingReversibleCashCents,4988);assert.equal(x.originalMovementId,'m');assert.equal(x.canPost,false);}
 const y=previewReversal({...fact,direction:'pagar'},{...refund,kind:'settlement_reversal'});
 if(y.state==='preview'){assert.equal(y.cashDirection,'receber');assert.equal(y.principalReopenedCents,3012);}else assert.fail('expected preview');
});
test('reversal refuses unknown principal, adjustments, shared allocations, absent cash evidence and excess',()=>{
 for(const delta of [{principalKnown:false},{conciliated:true},{hasAdjustments:true},{sharedAllocation:true},{cash:'99.99'}])assert.equal(previewReversal({...fact,...delta},refund).state,'review');
 for(const delta of [{amount:'80.01'},{amount:'1.001'},{cashConfirmed:false},{evidenceRef:''},{date:'2026-11-30'}])assert.equal(previewReversal(fact,{...refund,...delta}).state,'review');
});

test('prior commercial refund consumes cash but not reopened principal',()=>{
 const x=previewReversal({...fact,reversedPrincipal:'0.00',reversedCash:'20.00'},{...refund,kind:'settlement_reversal',amount:'80.00'});
 if(x.state==='preview'){assert.equal(x.principalReopenedCents,8000);assert.equal(x.remainingReversibleCashCents,0);}else assert.fail('expected remaining cash cap');
 assert.equal(previewReversal({...fact,reversedPrincipal:'30.00',reversedCash:'20.00'},refund).state,'review');
});

test('protected request acknowledgement supplies matching identity, never execution authority',()=>{
 const ack={contract:'fin-e3-operation-request-v1',request_id:identity.requestId,kind:identity.kind,payload_hash:identity.payloadHash,expires_at:'2026-12-03T00:00:00Z',state:'pending'};
 assert.deepEqual(readOperationRequest(ack,identity.requestId,identity.kind),identity);
 assert.deepEqual(readOperationRequest({...ack,state:'executed'},identity.requestId,identity.kind),identity);
 for(const delta of [{request_id:'other'},{kind:'invoice'},{payload_hash:'bad'},{state:'unknown'},{expires_at:'invalid'}])assert.throws(()=>readOperationRequest({...ack,...delta},identity.requestId,identity.kind));
});

test('protected request recovery retains unresolved identity before dispatch, no automatic retry or clearing',()=>{
 const m=new Map<string,string>();const storage={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};
 const id={...identity,requestId:'11111111-1111-4111-8111-111111111111'};
 reserveProtectedReference(storage,'transfer',id.requestId);
 assert.deepEqual(readProtectedReference(storage,'transfer'),{requestId:id.requestId,kind:'transfer',payloadHash:null});
 assert.equal(recoveredOperationIdentity(storage,'transfer'),null);
 assert.throws(()=>reserveProtectedReference(storage,'transfer','22222222-2222-4222-8222-222222222222'));
 assert.throws(()=>releaseExecutedReference(storage,'transfer',null,now,true));
 acknowledgeProtectedReference(storage,id);assert.deepEqual(recoveredOperationIdentity(storage,'transfer'),id);
 assert.throws(()=>acknowledgeProtectedReference(storage,{...id,payloadHash:'b'.repeat(64)}));
 const receipt={contract:'fin-e3-operation-v1',request_id:id.requestId,kind:'transfer',debit:'d',credit:'c',replayed:false};
 const executed={...status,request_id:id.requestId,state:'executed',completed_at:'2026-12-02T22:00:00Z',receipt};
 assert.throws(()=>releaseExecutedReference(storage,'transfer',executed,now,false));
 assert.throws(()=>releaseExecutedReference(storage,'transfer',{...executed,payload_hash:'b'.repeat(64)},now,true));
 releaseExecutedReference(storage,'transfer',executed,now,true);assert.equal(readProtectedReference(storage,'transfer'),null);
});
test('storage failure is closed before request dispatch',()=>{
 const unavailable={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
 assert.throws(()=>reserveProtectedReference(unavailable,'invoice','11111111-1111-4111-8111-111111111111'));
 const corrupt={...unavailable,getItem:()=>'{invalid'};
 assert.throws(()=>readProtectedReference(corrupt,'invoice'));
});

test('lost request acknowledgement recovery preserves same ID and never accepts wrong hash or state',()=>{
 const m=new Map<string,string>();const storage={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};
 const id={...identity,requestId:'11111111-1111-4111-8111-111111111111'};
 reserveProtectedReference(storage,'transfer',id.requestId);
 const raw={...status,request_id:id.requestId};
 assert.throws(()=>recoverReferenceFromStatus(storage,'transfer',{...raw,request_id:'other'},now));
 assert.throws(()=>recoverReferenceFromStatus(storage,'transfer',{...raw,state:'unknown'},now));
 assert.deepEqual(recoverReferenceFromStatus(storage,'transfer',raw,now),id);
 assert.throws(()=>recoverReferenceFromStatus(storage,'transfer',{...raw,payload_hash:'b'.repeat(64)},now));
 assert.equal(operationStatusView({...raw,state:'approved',approved_until:'2026-12-03T00:00:00Z'},id,now,true).canExecute,false);
});

test('administrative closure releases only matching never-approved server resolution, not expiration',()=>{
 const m=new Map<string,string>();const storage={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};
 const id={...identity,requestId:'11111111-1111-4111-8111-111111111111'};
 reserveProtectedReference(storage,'transfer',id.requestId);acknowledgeProtectedReference(storage,id);
 const raw={...status,request_id:id.requestId,state:'closed',closed_at:'2026-12-02T22:00:00Z'};
 assert.equal(operationStatusView(raw,id,now).state,'closed');
 assert.equal(operationStatusView(raw,id,now).canExecute,false);
 for(const invalid of [{...raw,state:'expired'},{...raw,closed_at:null},{...raw,closed_at:'2026-12-03T00:00:00Z'},{...raw,approved_until:'2026-12-03T00:00:00Z'},{...raw,payload_hash:'b'.repeat(64)}])assert.throws(()=>releaseClosedReference(storage,'transfer',invalid,now,true));
 assert.throws(()=>releaseClosedReference(storage,'transfer',raw,now,false));
 releaseClosedReference(storage,'transfer',raw,now,true);assert.equal(readProtectedReference(storage,'transfer'),null);
});

test('owner reviews exact server values and only an unresolved matching request',()=>{
 const owner='11111111-1111-4111-8111-111111111111',sess='22222222-2222-4222-8222-222222222222',source='33333333-3333-4333-8333-333333333333',target='44444444-4444-4444-8444-444444444444';
 const raw={...status,contract:'fin-e3-authenticated-review-v1',actor_id:owner,session_id:sess,closed_at:null,payload:{source_id:source,target_id:target,value:'90071992547409.91',movement_date:'2026-12-02',note:''}};
 const review=readOwnerOperationReview(raw,identity,now);
 assert.equal(review.kind,'transfer');if(review.kind==='transfer')assert.equal(review.value,'90071992547409.91');
 for(const bad of [{...raw,payload_hash:'b'.repeat(64)},{...raw,approved_until:'2026-12-03T00:00:00Z'},{...raw,payload:{...raw.payload,value:12.10}},{...raw,payload:{...raw.payload,value:'90071992547409.92'}},{...raw,payload:{...raw.payload,target_id:source}}])assert.throws(()=>readOwnerOperationReview(bad,identity,now));
 const inv={...identity,kind:'invoice' as const};
 const item={id:owner,value:'20.01',paid:'10.00',due_date:'2026-12-02'};
 const invoice={...raw,kind:'invoice',payload:{source_id:source,card_id:target,movement_date:'2026-12-02',period_start:'2026-12-01',period_end:'2026-12-31',items:[item]}};
 assert.equal(readOwnerOperationReview(invoice,inv,now).kind,'invoice');
 assert.throws(()=>readOwnerOperationReview({...invoice,payload:{...invoice.payload,items:[item,item]}},inv,now));
});

test('server cut mode is authoritative and fails closed on unknown or pause',()=>{
 const missing={code:'PGRST202',message:'Could not find public.fin_gr01_cut_status_v1'};
 assert.equal(readGr01CutMode(null,missing,false),'legacy');
 assert.equal(readGr01CutMode(null,missing,true),'unknown');
 assert.equal(readGr01CutMode(null,{code:'PGRST202',message:'other function'},false),'unknown');
 assert.equal(readGr01CutMode(null,{code:'42501'},false),'unknown');
 for(const mode of ['staged','active','paused'] as const)assert.equal(readGr01CutMode({contract:'fin-gr01-cut-v1',mode},null,false),mode);
 assert.equal(readGr01CutMode({contract:'wrong',mode:'active'},null,false),'unknown');
});
