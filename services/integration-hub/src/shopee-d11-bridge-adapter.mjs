// Internal client adapter; never invoked by a live route in this candidate.
import {callCoreBridgeAction} from './core-bridge.mjs';
import {createU03EngineAdapter} from './shopee-u03-engine-adapter.mjs';
import {createD11OfficialObservation} from './shopee-d11-official-observation.mjs';
const scopeData=s=>({channel_account_id:s.accountId,lease_id:s.leaseId,revision:s.revision});
export function createD11BridgeAdapters({call=callCoreBridgeAction,enabled=false,
 getEnv=k=>process.env[k],u03=createU03EngineAdapter({enabled:enabled===true&&getEnv('SHOPEE_U03_HUB_ENABLED')==='true',call})}={}){
 const universal=enabled===true&&getEnv('SHOPEE_U03_HUB_ENABLED')==='true';
 async function invoke(action,data,timeoutMs=5000){
  if(enabled!==true)return null;
  const r=await call({action,data,timeoutMs});
  return r?.ok===true?r.payload:null;
 }
 // A scope revalidation must not consume the final confirmation reserve.
 function scopedTimeout(p){
  if(p.remainingMs===undefined)return 5000;
  return Number.isFinite(p.remainingMs)&&p.remainingMs>=1?Math.min(5000,Math.floor(p.remainingMs)):null;
 }
 return {
  selectAccount:()=>invoke('shopee.d11.account.select',{}),
  readRefreshScope:p=>invoke('shopee.d11.refresh.scope',scopeData(p)),
  readDiscoveryScope:p=>invoke('shopee.d11.discovery.scope',scopeData(p)),
  finishDiscovery:(p,listHash,detailHashes)=>invoke('shopee.d11.discovery.finish',{...scopeData(p),list_hash:listHash,detail_hashes:detailHashes}),
  acquirePreflight:accountId=>invoke('shopee.d11.preflight.acquire',{channel_account_id:accountId}),
  finishPreflight:(p,code)=>invoke('shopee.d11.preflight.finish',{...scopeData(p),candidate_order_sn:p.orderSn,code}),
  // Existing Core conditional completion: only exact PDF metadata and a fresh
  // current lease/observation can close the integration queue. No Shopee POST.
  // A bound 409 is a definitive refusal, not permission to claim an effect.
  async tryFinishAvailable(p){
   const timeoutMs=scopedTimeout(p);
   if(enabled!==true||timeoutMs===null)return {status:'not_attempted'};
   try{
    const r=await call({action:'shopee.d11.preflight.finish',
     data:{...scopeData(p),candidate_order_sn:p.orderSn,code:'d11_label_available'},timeoutMs});
    const bound=typeof r?.requestId==='string'&&r.requestId.length>0&&r.payload?.request_id===r.requestId;
    if(bound&&r.ok===true&&r.status===200&&r.payload.status==='finished')return {status:'finished'};
    if(bound&&r.ok===false&&r.status===409&&r.payload.status==='blocked'&&r.payload.code==='d11_preflight_finish_refused')return {status:'refused'};
    return {status:'unconfirmed'};
   }catch{return {status:'unconfirmed'};}
  },
  readScope:s=>scopedTimeout(s)===null?null:invoke('shopee.d11.scope.read',scopeData(s),scopedTimeout(s)),
  recordObservation:p=>invoke('shopee.d11.observation.record',{
   channel_account_id:p.p_account,lease_id:p.p_lease,revision:p.p_revision,
   shop_id:p.p_shop,order_sn:p.p_order,payload_hash:p.p_hash,payload:p.p_payload,
   official_request_id:p.p_request,request_started_at:p.p_started,response_received_at:p.p_received}),
  readIntake:p=>{
   if(p.remainingMs!==undefined&&!Number.isFinite(p.remainingMs))return null;
   const timeoutMs=p.remainingMs===undefined?5000:Math.min(15000,Math.floor(p.remainingMs));
   if(!Number.isFinite(timeoutMs)||timeoutMs<1)return null;
   return invoke('shopee.d11.intake.read',{...scopeData(p),observation_id:p.observationId},timeoutMs);
  },
  commitIntake:(p,projection)=>invoke('shopee.d11.intake.commit',{...scopeData(p),observation_id:p.observationId,projection}),
  readReconciliation:p=>invoke('shopee.d11.reconcile.read',{...scopeData(p),observation_id:p.observationId}),
  verifyReconciliation:(p,projection)=>{
   if(p.remainingMs!==undefined&&!Number.isFinite(p.remainingMs))return null;
   const timeoutMs=p.remainingMs===undefined?5000:Math.min(12000,Math.floor(p.remainingMs));
   if(!Number.isFinite(timeoutMs)||timeoutMs<1)return null;
   return invoke('shopee.d11.reconcile.verify',{...scopeData(p),observation_id:p.observationId,projection},timeoutMs);
  },
  readEffectScope:p=>scopedTimeout(p)===null?null:invoke('shopee.d11.effect.scope',{...scopeData(p),observation_id:p.observationId,effect:p.effect},scopedTimeout(p)),
  resolveEffect:p=>invoke('shopee.d11.effect.resolve',{...scopeData(p),observation_id:p.observationId,effect:p.effect,
   attempt_id:p.attemptId,request_hash:p.requestHash,outcome:p.outcome}),
  claimEffect:async p=>{
   if(universal){
    const s=await u03.readScope(p);
    if(!s||s.shopId!==p.shopId)return null;
    return u03.claimEffect(s,p);
   }
   return invoke('shopee.d11.effect.claim',{
    ...scopeData(p),shop_id:p.shopId,order_sn:p.orderSn,package_number:p.packageNumber,
    request_hash:p.requestHash,observation_id:p.observationId,effect:p.effect});
  }
 };
}
// The explicit flag controls the candidate client as well as the server gate.
// Caller still needs a Core-selected scope, not arbitrary request identity.
export function createD11BridgeObservation({enabled=false,call,...options}={}){
 const adapters=createD11BridgeAdapters({enabled,call});
 return createD11OfficialObservation({...options,...adapters});
}
