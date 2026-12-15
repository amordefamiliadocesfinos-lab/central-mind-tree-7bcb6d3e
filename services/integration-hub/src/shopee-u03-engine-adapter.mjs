// U03.3 candidate. Default off. The Core must expose protected facades
// before this can be used; a missing facade must never trigger legacy fallback.
import {callCoreBridgeAction} from './core-bridge.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const pos=v=>Number.isSafeInteger(v)&&v>0;
const gen=v=>Number.isSafeInteger(v)&&v>=0&&v<2147483647;
const str=(v,re)=>typeof v==='string'&&re.test(v);
const iso=v=>typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v));
const pin=s=>id(s?.accountId)&&pos(s.shopId)&&s.partnerId===2047685&&gen(s.generation)&&id(s.leaseId)&&pos(s.revision)&&s.mode==='d11';
const scope=s=>({channel_account_id:s.accountId,shop_id:s.shopId,partner_id:s.partnerId,engine_generation:s.generation,lease_id:s.leaseId,revision:s.revision});
// Local-only sentinel: a remote response cannot manufacture this identity.
export const CLAIM_NOT_DISPATCHED=Symbol('claim_not_dispatched');
export const U03_ACTIONS=Object.freeze({
 readScope:'shopee.u03.scope.read',claimEffect:'shopee.u03.effect.claim',claimRefresh:'shopee.u03.refresh.claim',
 persistRefresh:'shopee.u03.refresh.persist',uncertainRefresh:'shopee.u03.refresh.uncertain'
});
export function createU03EngineAdapter({enabled=false,call=callCoreBridgeAction}={}){
 async function invoke(action,data,remainingMs=5000){
  if(!Number.isFinite(remainingMs)||remainingMs<1)return null;
  if(enabled!==true)return null;
  try{const r=await call({action,data,timeoutMs:Math.min(5000,Math.floor(remainingMs))});return r?.ok===true?r.payload:null;}catch{return null;}
 }
 const receipts=new WeakMap();
 return {
  async readScope(s){
   if(!id(s?.accountId)||!id(s.leaseId)||!pos(s.revision))return null;
   const r=await invoke(U03_ACTIONS.readScope,{channel_account_id:s.accountId,lease_id:s.leaseId,revision:s.revision},s.remainingMs);
   if(r?.status!=='engine_scope'||r.account_id!==s.accountId||r.lease_id!==s.leaseId||r.revision!==s.revision)return null;
   const v={accountId:r.account_id,leaseId:r.lease_id,revision:r.revision,shopId:r.shop_id,partnerId:r.partner_id,generation:r.generation,mode:r.mode};
   return pin(v)?Object.freeze(v):null;
  },
  async claimEffect(s,p){
   if(enabled!==true||!pin(s)||!['ship','label'].includes(p?.effect)||!id(p.observationId)
   ||!str(p.orderSn,/^[A-Za-z0-9]{8,100}$/)||!str(p.packageNumber,/^[A-Za-z0-9_-]{1,100}$/)||!str(p.requestHash,/^[0-9a-f]{64}$/)
   ||(p.remainingMs!==undefined&&(!Number.isFinite(p.remainingMs)||p.remainingMs<1)))return CLAIM_NOT_DISPATCHED;
   return invoke(U03_ACTIONS.claimEffect,{...scope(s),effect:p.effect,observation_id:p.observationId,
    order_sn:p.orderSn,package_number:p.packageNumber,request_hash:p.requestHash},p.remainingMs);
  },
  async claimRefresh(s,before){
   if(!pin(s)||!iso(before))return null;
   const r=await invoke(U03_ACTIONS.claimRefresh,{...scope(s),before_refreshed_at:before});
   if(r?.status!=='claimed'||r.fresh!==true||!id(r.attempt_id))return null;
   // Only the exact object returned for this claim can be used to resolve it.
   const receipt=Object.freeze({accountId:s.accountId,attemptId:r.attempt_id});
   receipts.set(receipt,{accountId:s.accountId,attemptId:r.attempt_id,spent:false});
   return receipt;
  },
  async persistRefresh(receipt,p){
   const q=receipt&&receipts.get(receipt);
   if(!q||q.spent||p?.channel_account_id!==q.accountId
   ||typeof p.access_token_ciphertext!=='string'||!p.access_token_ciphertext
   ||typeof p.refresh_token_ciphertext!=='string'||!p.refresh_token_ciphertext
   ||!iso(p.access_token_expires_at)||!iso(p.refresh_token_expires_at)||!iso(p.last_refreshed_at))return null;
   q.spent=true;
   // No fallback to the blind legacy refresh action, even on timeout.
   const r=await invoke(U03_ACTIONS.persistRefresh,{channel_account_id:q.accountId,attempt_id:q.attemptId,
    access_token_ciphertext:p.access_token_ciphertext,refresh_token_ciphertext:p.refresh_token_ciphertext,
    access_token_expires_at:p.access_token_expires_at,refresh_token_expires_at:p.refresh_token_expires_at,last_refreshed_at:p.last_refreshed_at});
   return r?.status==='persisted'?{ok:true}:null;
  },
  async markRefreshUncertain(receipt){
   const q=receipt&&receipts.get(receipt);
   if(!q)return null;
   q.spent=true;
   // Can mark a lost persistence response; Core only changes a claimed receipt.
   return invoke(U03_ACTIONS.uncertainRefresh,{channel_account_id:q.accountId,attempt_id:q.attemptId});
  }
 };
}
