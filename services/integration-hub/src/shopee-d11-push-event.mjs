// A2: persisted event -> official read -> same D11 round, on independent leases.
// Notification never authorizes a commercial effect or changes polling cursors.
import {callCoreBridgeAction,readLiveShopeeOauthConnection,upsertLiveShopeeOrderSnapshot,sha256Hex} from './core-bridge.mjs';
import {getOrderDetail} from './connectors/shopee-protocol.mjs';
import {decryptShopeeToken} from './shopee-token-crypto.mjs';
import {prepareD11Observation} from './shopee-d11-official-observation.mjs';
import {createD11BridgeAdapters} from './shopee-d11-bridge-adapter.mjs';
import {createD11RecurringRound,d11CycleAdmitted} from './shopee-d11-recurring-round.mjs';
const key=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const terminal=new Set(['done','ignored','fallback']);
const valid=s=>id(s?.channel_account_id)&&id(s.lease_id)&&Number.isSafeInteger(s.revision)&&s.revision>0
 &&s.partner_id===2047685&&Number.isSafeInteger(s.shop_id)&&s.shop_id>0&&Number.isSafeInteger(s.history_cutoff)
 &&/^[A-Za-z0-9]{8,100}$/.test(s.order_sn??'')&&Number.isSafeInteger(s.event_update_time)
 &&Number.isFinite(Date.parse(s.lease_started_at))&&Number.isFinite(Date.parse(s.expires_at));
export function createD11PushEvent({getEnv=k=>process.env[k],now=Date.now,call=callCoreBridgeAction,
 readConnection=readLiveShopeeOauthConnection,detailOrders=getOrderDetail,decryptToken=decryptShopeeToken,
 persistSnapshot=upsertLiveShopeeOrderSnapshot,fetchImpl=globalThis.fetch,
 makeRound=createD11RecurringRound,makeAdapters=createD11BridgeAdapters,observe=x=>console.info(JSON.stringify(x))}={}){
 return async function run(eventKey){
  const started=now(),deadline=started+76000;
  const enabled=()=>getEnv('SHOPEE_D11_PUSH_ENABLED')==='true'&&getEnv('SHOPEE_U03_HUB_ENABLED')==='true'
    &&getEnv('SHOPEE_U03_ADMISSION_ENABLED')==='true'&&d11CycleAdmitted(getEnv);
  if(!key(eventKey)||!enabled())return {status:'retry'};
  let lease=null,reading=false;
  const invoke=async(operation,leaseId,hash)=>{
   const left=deadline-now();if(left<500)return null;
   const r=await call({action:'shopee.d11.push.event',data:{event_key:eventKey,operation,...(leaseId?{lease_id:leaseId}:{}),...(hash?{payload_hash:hash}:{})},timeoutMs:Math.min(5000,left)});
   return r?.ok===true?r.payload:null;
  };
  const result=status=>{try{observe({event:'d11_push_event',status,elapsed_ms:Math.max(0,now()-started)});}catch{}return {status};};
  try{
   let s=await invoke('reserve');
   if(terminal.has(s?.status))return result(s.status);
   if(s?.status==='reading'){
    if(!valid(s)||Date.parse(s.expires_at)<=now()+5000)return result('retry');
    lease=s.lease_id;reading=true;
    const readEnd=Math.min(started+30000,Date.parse(s.expires_at)-1000);
    const left=()=>readEnd-now(),timeout=()=>Math.max(1,Math.min(5000,left()));
    const same=async()=>{
     if(!enabled()||left()<1000)return false;
     const v=await invoke('scope',lease);
     return v?.status==='reading'&&valid(v)&&['channel_account_id','lease_id','revision','shop_id','partner_id','history_cutoff','order_sn','event_update_time','event_status','lease_started_at','expires_at'].every(k=>v[k]===s[k]);
    };
    const c=await readConnection({channel_account_id:s.channel_account_id},{timeoutMs:timeout()});
    if(c?.ok!==true||Number(c.payload?.shop_id)!==s.shop_id||Number(c.payload?.partner_id)!==s.partner_id
     ||!(Date.parse(c.payload?.access_token_expires_at)>now()+60000))return result('retry');
    const partnerKey=getEnv('SHOPEE_LIVE_PARTNER_KEY'),cryptoKey=getEnv('SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY');
    if(!partnerKey||!cryptoKey)return result('retry');
    const accessToken=await decryptToken(c.payload.access_token_ciphertext,cryptoKey);
    if(!accessToken||!await same()||left()<3000)return result('retry');
    const detail=await detailOrders({apiBaseUrl:'https://partner.shopeemobile.com',orderDetailPath:'/api/v2/order/get_order_detail',
     partnerId:s.partner_id,shopId:s.shop_id,partnerKey,accessToken,orderSnList:[s.order_sn],
     responseOptionalFields:['item_list','package_list','split_up','total_amount','pay_time','ship_by_date','payment_method','shipping_carrier','message_to_seller'],
     fetchImpl:(url,init)=>{if(url.origin!=='https://partner.shopeemobile.com'||url.pathname!=='/api/v2/order/get_order_detail')throw Error('invalid_origin');
      return fetchImpl(url,{...init,redirect:'error',signal:AbortSignal.timeout(timeout())});}});
    const received=now(),p=prepareD11Observation(detail,{orderSn:s.order_sn,historyCutoff:s.history_cutoff},received);
    if(!p.ok||!await same()||left()<1000)return result('retry');
    const payload={...p.payload,request_id:p.requestId},hash=sha256Hex(JSON.stringify(payload));
    const raw=await persistSnapshot({channel_account_id:s.channel_account_id,external_entity_id:s.order_sn,observed_at:new Date(received).toISOString(),payload,payload_hash:hash},{timeoutMs:timeout()});
    if(raw?.ok!==true||left()<500)return result('retry');
    const finished=await invoke('finish_read',lease,hash);
    if(terminal.has(finished?.status)){reading=false;return result(finished.status);}
    if(finished?.status!=='ready')return result('retry');
    reading=false;lease=null;
    // Do not acquire a commercial candidate when the remaining envelope
    // cannot fit a complete existing round + acquisition/ACK. Retry the task.
    if(!enabled()||deadline-now()<58000)return result('retry');
    s=await invoke('reserve');
   }
   if(terminal.has(s?.status))return result(s.status);
   if(s?.status!=='processing'||!id(s.channel_account_id)||!id(s.lease_id)
    ||!Number.isSafeInteger(s.policy_revision)||s.policy_revision<1||!Number.isSafeInteger(s.work_budget_ms)||s.work_budget_ms<1||s.work_budget_ms>48000
    ||!/^[A-Za-z0-9]{8,100}$/.test(s.candidate_order_sn??'')||!Number.isFinite(Date.parse(s.expires_at)))return result('retry');
   const a=makeAdapters({enabled:true,call,getEnv});let consumed=false;
   const round=makeRound({enabled:true,intakeCommitEnabled:getEnv('SHOPEE_D11_INTAKE_ENABLED')==='true',now,call,getEnv,
    adapters:{...a,acquirePreflight:async accountId=>{
     if(consumed||accountId!==s.channel_account_id||!enabled())return null;consumed=true;return {...s,status:'acquired'};
    }}});
   const out=await round({accountId:s.channel_account_id,discoveryTurn:false,deadline:deadline-5000});
   if(out?.leaseReleased!==true||out?.reconciliationRequired===true)return result('retry');
   const ack=await invoke('ack',s.lease_id);
   return result(terminal.has(ack?.status)?ack.status:'retry');
  }catch{return result('retry');}
  finally{if(reading&&lease){try{await invoke('release_read',lease);}catch{}}}
 };
}
