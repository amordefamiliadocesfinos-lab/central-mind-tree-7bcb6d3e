import test from 'node:test';
import assert from 'node:assert/strict';
import {createD11BridgeAdapters} from '../src/shopee-d11-bridge-adapter.mjs';
const scope={accountId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',leaseId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',revision:1,orderSn:'D11SYNTHETIC1',remainingMs:3000};
const rid='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
test('conditional finish uses existing route and exact scope with bounded timeout',async()=>{
 const calls=[];
 const a=createD11BridgeAdapters({enabled:true,getEnv:()=>undefined,call:async p=>{
  calls.push(p);return {ok:true,status:200,requestId:rid,payload:{status:'finished',request_id:rid}};}});
 assert.deepEqual(await a.tryFinishAvailable(scope),{status:'finished'});
 assert.deepEqual(calls,[{action:'shopee.d11.preflight.finish',data:{channel_account_id:scope.accountId,lease_id:scope.leaseId,revision:1,candidate_order_sn:scope.orderSn,code:'d11_label_available'},timeoutMs:3000}]);
});
test('only exact request-bound refusal permits existing path; timeout, mismatch and unexpected refusal stay uncertain',async()=>{
 const bound={ok:false,status:409,requestId:rid,payload:{status:'blocked',code:'d11_preflight_finish_refused',request_id:rid}};
 for(const [response,expected] of [[bound,'refused'],[{...bound,payload:{...bound.payload,request_id:'other'}},'unconfirmed'],[{...bound,payload:{...bound.payload,code:'other'}},'unconfirmed'],[{ok:false,status:503,requestId:rid,payload:null},'unconfirmed'],[{ok:true,status:200,requestId:rid,payload:{status:'finished',request_id:'other'}},'unconfirmed']]){
  const a=createD11BridgeAdapters({enabled:true,getEnv:()=>undefined,call:async()=>response});
  assert.deepEqual(await a.tryFinishAvailable(scope),{status:expected});
 }
 const a=createD11BridgeAdapters({enabled:true,getEnv:()=>undefined,call:async()=>{throw Error('timeout');}});
 assert.deepEqual(await a.tryFinishAvailable(scope),{status:'unconfirmed'});
});
test('disabled and exhausted scope make no conditional write',async()=>{
 for(const [enabled,remainingMs] of [[false,3000],[true,0]]){
  const a=createD11BridgeAdapters({enabled,getEnv:()=>undefined,call:async()=>{assert.fail('unexpected transport');}});
  assert.deepEqual(await a.tryFinishAvailable({...scope,remainingMs}),{status:'not_attempted'});
 }
});
