import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {makeDirectedReadCandidate} from '../src/shopee-push-directed-read-candidate.mjs';
const now=1800000000000,leaseId='00000000-0000-4000-8000-000000000101';
const hint={accountId:'d26c7a30-aa4a-4441-8012-600d70453689',shopId:1357031949,partnerId:2047685,orderSn:'FIXTURE123',status:'TO_CONFIRM_RECEIVE',updateTime:now/1000-10,generation:1,policyRevision:1};
hint.eventKey=createHash('sha256').update(JSON.stringify(['shopee-order-status-v1',hint.partnerId,hint.shopId,hint.orderSn,hint.status,hint.updateTime])).digest('hex');
const scope={event:{...hint,code:3,schemaVersion:1,dispatchState:'dispatched'},leaseId,policyRevision:1,generation:1,leaseStartedAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+60000).toISOString()};
const input={hint,leaseId,deadline:now+20000};
const response=(row={order_sn:hint.orderSn,order_status:hint.status,update_time:hint.updateTime})=>new Response(JSON.stringify({request_id:'fixture',error:'',response:{order_list:[row]}}),{status:200});
function harness(opts={}){
 let calls=0,claims=0,receipts=[];
 const run=makeDirectedReadCandidate({enabled:true,now:()=>now,reserve:async()=>{claims++;return claims===1?scope:null;},readScope:async()=>scope,
  finish:async x=>{receipts.push(x.code);return true;},readConnection:async()=>({ok:true,payload:{shop_id:hint.shopId,partner_id:hint.partnerId,access_token_expires_at:new Date(now+120000).toISOString(),access_token_ciphertext:'fixture'}}),
  decryptToken:async()=> 'fixture-token',getEnv:()=> 'fixture-secret',fetchImpl:async(u,i)=>{calls++;assert.equal(u.origin,'https://partner.shopeemobile.com');assert.equal(u.pathname,'/api/v2/order/get_order_detail');assert.equal(u.searchParams.get('order_sn_list'),hint.orderSn);assert.equal(i.method,'GET');assert.equal(i.redirect,'error');assert.ok(i.signal);return response();},...opts});
 return {run,get calls(){return calls},get claims(){return claims},receipts};
}
function safe(r){assert.equal(r.ordersWritten,0);assert.equal(r.effects,0);assert.equal(r.pollingRequired,true);}
test('G654 default OFF and invalid scope cannot reserve or read',async()=>{const h=harness({enabled:false});safe(await h.run(input));assert.equal(h.claims,0);const h2=harness();assert.equal((await h2.run({...input,leaseId:'bad'})).code,'directed_invalid_scope');assert.equal(h2.calls,0);assert.equal(h2.claims,0);});
test('G654 existing signed reader and single reservation produce exact evidence, replay no call',async()=>{const h=harness();const r=await h.run(input);assert.equal(r.code,'detail_exact_version');safe(r);assert.equal(h.calls,1);assert.deepEqual(h.receipts,['detail_exact_version']);assert.equal((await h.run(input)).code,'directed_not_reserved');assert.equal(h.calls,1);});
test('G654 concurrent duplicate only one transport with atomic reservation adapter',async()=>{const h=harness();const a=await Promise.all([h.run(input),h.run(input)]);assert.deepEqual(a.map(x=>x.code).sort(),['detail_exact_version','directed_not_reserved']);assert.equal(h.calls,1);a.forEach(safe);});
test('G654 invalid or changed lease refuses transport',async()=>{for(const s of [null,{...scope,generation:2},{...scope,leaseId:'wrong'},{...scope,expiresAt:new Date(now+100).toISOString()}]){const h=harness({readScope:async()=>s});assert.equal((await h.run(input)).code,'directed_scope_changed');assert.equal(h.calls,0);}});
test('G654 rejects wrong shop credential without a Shopee request',async()=>{const h=harness({readConnection:async()=>({ok:true,payload:{shop_id:1,partner_id:hint.partnerId}})});assert.equal((await h.run(input)).code,'read_unconfirmed');assert.equal(h.calls,0);});
test('G654 malformed, newer and conflicting official detail remain evidence only',async()=>{for(const [row,code] of [[{order_sn:'OTHER123',order_status:hint.status,update_time:hint.updateTime},'detail_unconfirmed'],[{order_sn:hint.orderSn,order_status:hint.status,update_time:hint.updateTime+1},'detail_newer_same_status'],[{order_sn:hint.orderSn,order_status:'COMPLETED',update_time:hint.updateTime},'detail_same_version_conflict']]){const h=harness({fetchImpl:async()=>response(row)});const r=await h.run(input);assert.equal(r.code,code);safe(r);}});
test('G654 timeout, lost reservation or receipt never grant automatic repeat',async()=>{const h=harness({fetchImpl:async()=>{throw Error('fixture timeout');}});assert.equal((await h.run(input)).code,'read_unconfirmed');assert.equal((await h.run(input)).code,'directed_not_reserved');const h2=harness({reserve:async()=>{throw Error('lost receipt');}});assert.equal((await h2.run(input)).code,'directed_reservation_unconfirmed');assert.equal(h2.calls,0);const h3=harness({finish:async()=>false});assert.equal((await h3.run(input)).code,'directed_receipt_unconfirmed');assert.equal((await h3.run(input)).code,'directed_not_reserved');assert.equal(h3.calls,1);});
