// U03.3: authenticated HMAC dispatcher extension. Default off, no browser route.
// RPCs are intentionally unavailable until the corresponding Core contract is
// deployed. Missing RPC or ambiguous result NEVER falls back to a legacy writer.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const pos=v=>Number.isSafeInteger(v)&&v>0;
const gen=v=>Number.isSafeInteger(v)&&v>=0&&v<2147483647;
const iso=v=>typeof v==='string'&&v.length<=40&&/^\d{4}-\d{2}-\d{2}T/.test(v)&&Number.isFinite(Date.parse(v));
const str=(v,re)=>typeof v==='string'&&re.test(v);
const cipher=v=>typeof v==='string'&&v.length>0&&v.length<=4096;
const exact=(p,k)=>p!==null&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===k.length&&k.every(x=>Object.hasOwn(p,x));
export const U03_ACTIONS=Object.freeze(['shopee.u03.scope.read','shopee.u03.effect.claim','shopee.u03.refresh.claim','shopee.u03.refresh.persist','shopee.u03.refresh.uncertain']);
const base=['action','channel_account_id','lease_id','revision'];
const pin=[...base,'shop_id','partner_id','engine_generation'];
export function validateU03Payload(p){
 if(!p||!U03_ACTIONS.includes(p.action)||!id(p.channel_account_id))return false;
 if(p.action===U03_ACTIONS[3])return exact(p,['action','channel_account_id','attempt_id','access_token_ciphertext','refresh_token_ciphertext','access_token_expires_at','refresh_token_expires_at','last_refreshed_at'])
 &&id(p.attempt_id)&&cipher(p.access_token_ciphertext)&&cipher(p.refresh_token_ciphertext)&&iso(p.access_token_expires_at)&&iso(p.refresh_token_expires_at)&&iso(p.last_refreshed_at);
 if(p.action===U03_ACTIONS[4])return exact(p,['action','channel_account_id','attempt_id'])&&id(p.attempt_id);
 if(!id(p.lease_id)||!pos(p.revision))return false;
 if(p.action===U03_ACTIONS[0])return exact(p,base);
 if(!pos(p.shop_id)||p.partner_id!==2047685||!gen(p.engine_generation))return false;
 if(p.action===U03_ACTIONS[2])return exact(p,[...pin,'before_refreshed_at'])&&iso(p.before_refreshed_at);
 return exact(p,[...pin,'effect','observation_id','order_sn','package_number','request_hash'])
 &&['ship','label'].includes(p.effect)&&id(p.observation_id)&&str(p.order_sn,/^[A-Za-z0-9]{8,100}$/)
 &&str(p.package_number,/^[A-Za-z0-9_-]{1,100}$/)&&str(p.request_hash,/^[0-9a-f]{64}$/);
}
const unavailable=()=>({status:503,body:{error:'u03_engine_unavailable'}});
const blocked=()=>({status:409,body:{status:'blocked',code:'u03_engine_refused'}});
export async function executeU03Action(core,p,{enabled=false,effectEnabled=false,refreshEnabled=false}={}){
 if(!validateU03Payload(p))return {status:400,body:{error:'invalid_request'}};
 if(enabled!==true)return unavailable();
 const a=p.action;
 // Persistence and resolution remain allowed after stopping NEW refreshes.
 if(a===U03_ACTIONS[1]&&effectEnabled!==true||a===U03_ACTIONS[2]&&refreshEnabled!==true)return unavailable();
 try{
  const scope={p_account:p.channel_account_id,p_lease:p.lease_id,p_revision:p.revision};
  const full={...scope,p_shop:p.shop_id,p_partner:p.partner_id,p_generation:p.engine_generation};
  let name,args;
  if(a===U03_ACTIONS[0]){name='read_shopee_engine_lease';args=scope;}
  if(a===U03_ACTIONS[1]){name='claim_shopee_engine_effect';args={...full,p_action:p.effect,p_order:p.order_sn,p_package:p.package_number,p_hash:p.request_hash,p_observation:p.observation_id};}
  if(a===U03_ACTIONS[2]){name='claim_shopee_engine_refresh';args={...full,p_before:p.before_refreshed_at};}
  if(a===U03_ACTIONS[3]){name='persist_shopee_engine_refresh';args={p_account:p.channel_account_id,p_attempt:p.attempt_id,p_access_ciphertext:p.access_token_ciphertext,p_refresh_ciphertext:p.refresh_token_ciphertext,p_access_expires:p.access_token_expires_at,p_refresh_expires:p.refresh_token_expires_at,p_refreshed:p.last_refreshed_at};}
  if(a===U03_ACTIONS[4]){name='mark_shopee_engine_refresh_uncertain';args={p_account:p.channel_account_id,p_attempt:p.attempt_id};}
  const r=await core.rpc(name,args);
  if(r.error)return unavailable();
  const v=r.data;
  if(a===U03_ACTIONS[0]){
   if(v?.account_id!==p.channel_account_id||v.lease_id!==p.lease_id||v.revision!==p.revision||v.mode!=='d11'||!pos(v.shop_id)||v.partner_id!==2047685||!gen(v.generation))return blocked();
   return {status:200,body:{status:'engine_scope',account_id:v.account_id,lease_id:v.lease_id,revision:v.revision,mode:v.mode,shop_id:v.shop_id,partner_id:v.partner_id,generation:v.generation}};
  }
  if(a===U03_ACTIONS[3])return v?.status==='persisted'?{status:200,body:{status:'persisted'}}:blocked();
  if(a===U03_ACTIONS[4])return v===true?{status:200,body:{status:'uncertain'}}:blocked();
  return v?.status==='claimed'&&v.fresh===true&&id(v.attempt_id)?{status:200,body:{status:'claimed',fresh:true,attempt_id:v.attempt_id}}:blocked();
 }catch{return unavailable();}
}
