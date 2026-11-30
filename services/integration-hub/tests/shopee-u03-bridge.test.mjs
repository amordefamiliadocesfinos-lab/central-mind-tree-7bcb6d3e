import test from 'node:test';
import assert from 'node:assert/strict';
import {createD11BridgeAdapters} from '../src/shopee-d11-bridge-adapter.mjs';
import {createD11Refresh} from '../src/shopee-d11-refresh.mjs';
import {executeU03Action,validateU03Payload} from '../../../supabase/functions/integration-core-bridge/u03-engine-bridge.mjs';
const account='d26c7a30-aa4a-4441-8012-600d70453689',lease='11111111-2222-4333-8444-555555555555',attempt='99999999-9999-4999-8999-999999999999';
const scope={accountId:account,leaseId:lease,revision:1};
const wire={channel_account_id:account,lease_id:lease,revision:1};
const pin={...wire,shop_id:1357031949,partner_id:2047685,engine_generation:0};
const read={status:'engine_scope',account_id:account,lease_id:lease,revision:1,mode:'d11',shop_id:1357031949,partner_id:2047685,generation:0};
const effect={effect:'ship',shopId:1357031949,orderSn:'U03SYNTHETIC1',packageNumber:'PKG1',requestHash:'a'.repeat(64),observationId:attempt};
test('U03 bridge rejects unknown fields, default off, exact RPC mapping, and sanitizes outputs',async()=>{
 const calls=[];const core={rpc:async(name,args)=>{calls.push({name,args});return {data:{status:'claimed',fresh:true,attempt_id:attempt,private_data:'never return'}};}};
 const p={action:'shopee.u03.effect.claim',...pin,effect:'ship',order_sn:effect.orderSn,package_number:'PKG1',request_hash:effect.requestHash,observation_id:attempt};
 assert.equal(validateU03Payload({...p,actor:attempt}),false);
 assert.equal((await executeU03Action(core,p)).status,503);
 assert.equal((await executeU03Action(core,p,{enabled:true})).status,503);
 assert.equal(calls.length,0);
 const r=await executeU03Action(core,p,{enabled:true,effectEnabled:true});
 assert.deepEqual(r,{status:200,body:{status:'claimed',fresh:true,attempt_id:attempt}});
 assert.equal(calls[0].name,'claim_shopee_engine_effect');
 assert.equal(calls[0].args.p_generation,0);
 assert.equal(calls[0].args.p_account,account);
});
test('D11 existing ship and label adapter uses authoritative generation and never falls back',async()=>{
 const calls=[];const a=createD11BridgeAdapters({enabled:true,getEnv:()=> 'true',call:async q=>{
 calls.push(q);return q.action==='shopee.u03.scope.read'?{ok:true,payload:read}:{ok:false};
 }});
 assert.equal(await a.claimEffect({...scope,...effect}),null);
 assert.deepEqual(calls.map(x=>x.action),['shopee.u03.scope.read','shopee.u03.effect.claim']);
 assert.equal(calls[1].data.engine_generation,0);
});
test('U03 existing OAuth executor reserves before transport, persists exact receipt, no blind update',async()=>{
 const t=Date.parse('2026-11-30T18:00:00Z'),before='2026-11-30T14:00:00Z',events=[];
 const data={shop_id:1357031949,partner_id:2047685,access_token_expires_at:new Date(t-1000).toISOString(),refresh_token_expires_at:new Date(t+86400000).toISOString(),last_refreshed_at:before};
 const receipt={accountId:account,attemptId:attempt};
 const refresh=createD11Refresh({enabled:true,now:()=>t,getEnv:()=> 'true',
 adapters:{readDiscoveryScope:async()=>({status:'discovery_scope',...wire,shop_id:1357031949,partner_id:2047685}),readRefreshScope:async()=>({status:'refresh_scope',...scope,shopId:1357031949,partnerId:2047685,expiresAt:new Date(t+60000).toISOString()})},
 readConnection:async()=>({ok:true,payload:data}),persistRefresh:async()=>{throw Error('blind update forbidden');},
 u03:{readScope:async()=>({...scope,shopId:1357031949,partnerId:2047685,generation:0,mode:'d11'}),claimRefresh:async(s,b)=>{assert.equal(b,before);events.push('claim');return receipt;},persistRefresh:async(r,p)=>{assert.equal(r,receipt);events.push('persist');return {ok:true};},markRefreshUncertain:async()=>events.push('uncertain')},
 refreshAccessToken:async p=>p.fetchImpl('https://partner.shopeemobile.com/api/v2/auth/access_token/get',{}),
 fetchImpl:async()=>{events.push('post');return {};},
 makeRefresh:opts=>async()=>{
 await opts.refreshAccessToken({shopId:1357031949,partnerId:2047685});
 await opts.persistRefresh({channel_account_id:account});
 return {ok:true,code:'oauth_refreshed',after:{shop_id:1357031949,partner_id:2047685,access_token_expires_at:new Date(t+3600000).toISOString()}};
 }});
 assert.equal((await refresh({...scope,deadline:t+48000})).code,'d11_oauth_refreshed');
 assert.deepEqual(events,['claim','post','persist']);
});
