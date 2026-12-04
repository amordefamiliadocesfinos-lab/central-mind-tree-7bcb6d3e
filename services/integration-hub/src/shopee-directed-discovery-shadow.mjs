// Optional shadow read only on an existing admitted D11 discovery turn. No lease acquisition.
import {callCoreBridgeAction,readLiveShopeeOauthConnection} from './core-bridge.mjs';
import {makeDirectedReadCandidate} from './shopee-push-directed-read-candidate.mjs';
import {comparePushHintDetail} from './shopee-push-selection-hint-candidate.mjs';
const account='d26c7a30-aa4a-4441-8012-600d70453689',priscila='f81cb160-badf-4382-863e-b8fd78bdfe7a';
const action='shopee.d11.directed.shadow';
export function createDirectedDiscoveryShadow({getEnv=k=>process.env[k],call=callCoreBridgeAction,now=Date.now,
 makeRead=makeDirectedReadCandidate,observe=()=>{}}={}){
 return async({accountId,leaseId,revision,deadline}={})=>{
  if(getEnv('SHOPEE_G655_DIRECTED_SHADOW_ENABLED')!=='true'||!(accountId===account||(accountId===priscila&&getEnv('SHOPEE_G656_PRISCILA_SHADOW_ENABLED')==='true'))||!Number.isFinite(deadline)||deadline-now()<40000)return;
  const end=now()+12000;
  const invoke=async(operation,a={})=>{
   const remaining=end-now();if(remaining<100)return null;
   const data={operation,channel_account_id:accountId,lease_id:leaseId,revision};
   if(operation!=='select'){data.event_key=a.eventKey;data.generation=a.generation;}
   if(operation==='finish')data.code=a.code;
   const r=await call({action,data,timeoutMs:Math.min(1000,remaining)});
   return r?.ok===true?r.payload:null;
  };
  let code='directed_unavailable';
  try{
   const s=(await invoke('select'))?.scope;
   if(!s){code='directed_idle_or_refused';return;}
   const e=s.event;
   const hint={eventKey:e?.eventKey,accountId:e?.accountId,shopId:e?.shopId,partnerId:e?.partnerId,orderSn:e?.orderSn,status:e?.status,updateTime:e?.updateTime,generation:s.generation,policyRevision:s.policyRevision};
   if(e?.accountId!==accountId||s.leaseId!==leaseId||s.policyRevision!==revision||comparePushHintDetail(hint,null).code==='hint_invalid')return;
   const run=makeRead({enabled:true,now,getEnv,reserve:async a=>(await invoke('reserve',a))?.scope,
    readScope:async a=>(await invoke('scope',a))?.scope,
    finish:async a=>(await invoke('finish',a))?.status==='finished',
    readConnection:(data,opts)=>readLiveShopeeOauthConnection(data,{...opts,timeoutMs:Math.min(1000,Math.max(1,end-now()))})});
   const result=await run({hint,leaseId,deadline:end});
   if(result?.shadow===true&&result.ordersWritten===0&&result.effects===0&&result.pollingRequired===true)
    code=['detail_exact_version','detail_older_version','detail_same_version_conflict','detail_newer_same_status','detail_newer_changed_status','detail_unconfirmed','read_unconfirmed','directed_scope_changed','directed_not_reserved','directed_invalid_scope','directed_receipt_unconfirmed','directed_reservation_unconfirmed'].includes(result.code)?result.code:'directed_unavailable';
  }catch{}finally{try{observe({event:'shopee_directed_shadow',code});}catch{}}
 };
}
