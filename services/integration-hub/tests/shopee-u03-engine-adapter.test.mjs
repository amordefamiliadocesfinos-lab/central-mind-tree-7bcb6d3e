import test from 'node:test';
import assert from 'node:assert/strict';
import {createU03EngineAdapter,U03_ACTIONS} from '../src/shopee-u03-engine-adapter.mjs';
const s={accountId:'d26c7a30-aa4a-4441-8012-600d70453689',shopId:1357031949,partnerId:2047685,generation:0,
 leaseId:'11111111-2222-4333-8444-555555555555',revision:1,mode:'d11'};
const attempt='99999999-9999-4999-8999-999999999999';
const before='2026-11-30T12:00:00Z';
const p={channel_account_id:s.accountId,access_token_ciphertext:'fixture-access',refresh_token_ciphertext:'fixture-refresh',
 access_token_expires_at:'2026-11-30T20:00:00Z',refresh_token_expires_at:'2026-12-30T16:00:00Z',last_refreshed_at:'2026-11-30T16:00:00Z'};
test('U03 defaults off and refuses missing generation, wrong mode, or partner',async()=>{
 let calls=0;const call=async()=>{calls++;return {ok:true,payload:{status:'claimed',fresh:true,attempt_id:attempt}};};
 assert.equal(await createU03EngineAdapter({call}).claimRefresh(s,before),null);
 const x=createU03EngineAdapter({enabled:true,call});
 for(const bad of [{...s,generation:undefined},{...s,mode:'legacy'},{...s,partnerId:1}])assert.equal(await x.claimRefresh(bad,before),null);
 assert.equal(calls,0);
});
test('U03 refresh receipt is bound to account, spent once, no blind fallback',async()=>{
 const calls=[];const x=createU03EngineAdapter({enabled:true,call:async q=>{calls.push(q);
 return {ok:true,payload:q.action===U03_ACTIONS.claimRefresh?{status:'claimed',fresh:true,attempt_id:attempt}:{status:'persisted'}};}});
 const rec=await x.claimRefresh(s,before);
 assert.deepEqual(rec,{accountId:s.accountId,attemptId:attempt});
 assert.equal(await x.persistRefresh({...rec},p),null);
 assert.equal(await x.persistRefresh(rec,{...p,channel_account_id:'f81cb160-badf-4382-863e-b8fd78bdfe7a'}),null);
 assert.deepEqual(await x.persistRefresh(rec,p),{ok:true});
 assert.equal(await x.persistRefresh(rec,p),null);
 assert.deepEqual(calls.map(q=>q.action),[U03_ACTIONS.claimRefresh,U03_ACTIONS.persistRefresh]);
 assert.equal(calls[0].data.engine_generation,0);
 assert.equal(calls[1].data.attempt_id,attempt);
});
test('U03 transport ambiguity does not replay persistence',async()=>{
 const calls=[];const x=createU03EngineAdapter({enabled:true,call:async q=>{calls.push(q.action);
 if(q.action===U03_ACTIONS.claimRefresh)return {ok:true,payload:{status:'claimed',fresh:true,attempt_id:attempt}};
 if(q.action===U03_ACTIONS.persistRefresh)throw Error('fixture transport failure');
 return {ok:true,payload:{status:'uncertain'}};}});
 const rec=await x.claimRefresh(s,before);
 assert.equal(await x.persistRefresh(rec,p),null);
 assert.equal(await x.persistRefresh(rec,p),null);
 await x.markRefreshUncertain(rec);
 assert.deepEqual(calls,[U03_ACTIONS.claimRefresh,U03_ACTIONS.persistRefresh,U03_ACTIONS.uncertainRefresh]);
});
test('U03 shipping/label requests retain canonical scope and observation',async()=>{
 const calls=[];const x=createU03EngineAdapter({enabled:true,call:async q=>{calls.push(q);return {ok:true,payload:{status:'claimed',fresh:true,attempt_id:attempt}};}});
 for(const effect of ['ship','label'])await x.claimEffect(s,{effect,orderSn:'U03SYNTHETIC1',packageNumber:'PKG1',requestHash:'a'.repeat(64),observationId:attempt});
 assert.equal(calls.length,2);
 assert.ok(calls.every(q=>q.action===U03_ACTIONS.claimEffect&&q.data.engine_generation===0&&q.data.observation_id===attempt&&q.data.channel_account_id===s.accountId));
});
