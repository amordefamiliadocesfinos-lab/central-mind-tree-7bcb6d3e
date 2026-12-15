// G6.5.5 dedicated action in existing authenticated Core bridge. Default OFF.
export const DIRECTED_ACTION='shopee.d11.directed.shadow';
const account='d26c7a30-aa4a-4441-8012-600d70453689',priscila='f81cb160-badf-4382-863e-b8fd78bdfe7a';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const codes=new Set(['detail_exact_version','detail_older_version','detail_same_version_conflict','detail_newer_same_status','detail_newer_changed_status','detail_unconfirmed','read_unconfirmed','scope_changed']);
export function validateDirectedPayload(p){
 if(!p||typeof p!=='object'||Array.isArray(p)||p.action!==DIRECTED_ACTION||![account,priscila].includes(p.channel_account_id)||
 typeof p.lease_id!=='string'||!uuid.test(p.lease_id)||!Number.isSafeInteger(p.revision)||p.revision<1||
 !['select','reserve','scope','finish'].includes(p.operation))return false;
 const keys=['action','channel_account_id','lease_id','revision','operation'];
 if(p.operation!=='select'){
  keys.push('event_key','generation');
  if(typeof p.event_key!=='string'||! /^[a-f0-9]{64}$/.test(p.event_key)||!Number.isSafeInteger(p.generation)||p.generation<0)return false;
 }
 if(p.operation==='finish'){keys.push('code');if(!codes.has(p.code))return false;}
 return Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k));
}
/** @param {any} core @param {any} p @param {{getEnv?:(key:string)=>string|undefined,now?:()=>number}} options */
export async function executeDirectedAction(core,p,{getEnv=(_key)=>undefined,now=Date.now}={}){
 const fail=()=>({status:503,body:{error:'directed_shadow_unavailable'}});
 if(!validateDirectedPayload(p))return {status:400,body:{error:'directed_shadow_invalid'}};
 if(!['SHOPEE_G655_DIRECTED_SHADOW_ENABLED','SHOPEE_D11_BRIDGE_ENABLED','SHOPEE_U03_BRIDGE_ENABLED','SHOPEE_U03_ADMISSION_ENABLED'].every(k=>getEnv(k)==='true'))return fail();
 const isPriscila=p.channel_account_id===priscila;
 if(isPriscila&&getEnv('SHOPEE_G656_PRISCILA_SHADOW_ENABLED')!=='true')return fail();
 const since=getEnv('SHOPEE_G655_PILOT_SINCE'),until=getEnv('SHOPEE_G655_PILOT_UNTIL'),t=now(),a=Date.parse(since??''),b=Date.parse(until??'');
 if(typeof since!=='string'||typeof until!=='string'||!Number.isFinite(a)||!Number.isFinite(b)||a>t||b<=t||b-a>86400000)return fail();
 try{
  const r=await core.rpc(isPriscila?'shopee_g656_priscila_directed':'shopee_g655_directed',{p_operation:p.operation,p_account:p.channel_account_id,p_lease:p.lease_id,p_revision:p.revision,p_since:since,p_until:until,p_key:p.event_key??null,p_generation:p.generation??null,p_code:p.code??null});
  if(r.error||!r.data||!['scope','refused','idle','finished'].includes(r.data.status))return fail();
  if(r.data.status==='scope'){
   const s=r.data.scope;
   if(!s||s.event?.accountId!==p.channel_account_id||s.event?.shopId!==(isPriscila?255964662:1357031949)||s.event?.partnerId!==2047685||s.leaseId!==p.lease_id||s.policyRevision!==p.revision)return fail();
   // Only canonical bounded projection, no tokens or raw official response.
   const e=s.event;
   return {status:200,body:{status:'scope',scope:{event:{eventKey:e.eventKey,accountId:e.accountId,shopId:e.shopId,partnerId:e.partnerId,orderSn:e.orderSn,status:e.status,updateTime:e.updateTime,code:e.code,schemaVersion:e.schemaVersion,dispatchState:e.dispatchState},leaseId:s.leaseId,policyRevision:s.policyRevision,generation:s.generation,leaseStartedAt:s.leaseStartedAt,expiresAt:s.expiresAt}}};
  }
  return {status:200,body:{status:r.data.status}};
 }catch{return fail();}
}
