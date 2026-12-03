import {createPrivateDocumentPorts} from './server-ports.mjs';
import {receiveProtectedAttachment} from './inbound-gateway.mjs';
import {privateReviewCandidate} from './review-gateway.mjs';
import {stagePrivatePrelink,recoverSignedPrivateReplay} from './prelink-recovery.mjs';
import {withDurableUpload} from './upload-recovery.mjs';
// Owner-authorized real use: #1037/7324409851; configured contact only.
// Set server flag false to suspend without clearing protected associations.
export const CRM_PRIVATE_DOCUMENTS_SERVER_ENABLED=true;
export const CRM_PRIVATE_DOCUMENTS_PILOT_INSTANCE='150996208104539';
const config=Object.freeze({serverCandidate:true,enabled:CRM_PRIVATE_DOCUMENTS_SERVER_ENABLED,allowImages:true,operationalInstance:CRM_PRIVATE_DOCUMENTS_PILOT_INSTANCE});
export function isPrivateInboundProtectedScope(event,pilotInstance=CRM_PRIVATE_DOCUMENTS_PILOT_INSTANCE){
 // A selected pilot remains protected when processing is suspended.
 return typeof pilotInstance==='string'&&/^[0-9]{1,64}$/.test(pilotInstance)&&event?.providerInstanceRef===pilotInstance&&event?.accepted===true&&event.providerName==='meta_cloud_api'&&event.eventType==='message'&&event.direction==='inbound'&&event.source==='provider'&&['document','image'].includes(event.messageType);
}
// The instance is an envelope, not authorization to divert every contact.
// Only an existing association (including revoked) stays in the private path.
// On lookup failure keep the selected instance fail-closed, never fallback.
export async function resolvePrivateInboundProtectedScope(event,lookup,pilotInstance=CRM_PRIVATE_DOCUMENTS_PILOT_INSTANCE){
 if(!isPrivateInboundProtectedScope(event,pilotInstance))return false;
 if(typeof event.contactPhoneRaw!=='string'||! /^[0-9]{6,20}$/.test(event.contactPhoneRaw))return true;
 try{return (await lookup(event.providerInstanceRef,event.contactPhoneRaw))!==false}catch{return true}
}
export function isPrivateInboundCandidate(event,enabled=CRM_PRIVATE_DOCUMENTS_SERVER_ENABLED,pilotInstance=CRM_PRIVATE_DOCUMENTS_PILOT_INSTANCE){
 return enabled===true&&isPrivateInboundProtectedScope(event,pilotInstance);
}
function serverOptions(env,includeMeta){
 return {...config,projectUrl:env('SUPABASE_URL'),serviceKey:env('SUPABASE_SERVICE_ROLE_KEY'),publicKey:env('SUPABASE_ANON_KEY'),...(includeMeta?{meta:{phoneNumberId:env('META_WHATSAPP_PHONE_NUMBER_ID'),graphVersion:env('META_GRAPH_API_VERSION'),accessToken:env('META_WHATSAPP_ACCESS_TOKEN')}}:{})};
}
export async function stageOfficialPrivatePrelink(event,context,env,signal){
 if(!CRM_PRIVATE_DOCUMENTS_SERVER_ENABLED||!isPrivateInboundCandidate(event))return false;
 if(env('META_WHATSAPP_PHONE_NUMBER_ID')!==CRM_PRIVATE_DOCUMENTS_PILOT_INSTANCE)return false;
 try{return await stagePrivatePrelink(event,context,config,createPrivateDocumentPorts(serverOptions(env,false)),signal)}catch{return false}
}
export async function recoverOfficialPrivateReplay(event,env,signal){
 if(!CRM_PRIVATE_DOCUMENTS_SERVER_ENABLED)return {state:'disabled'};
 if(!isPrivateInboundCandidate(event))return {state:'ignored'};
 try{return await recoverSignedPrivateReplay(event,config,createPrivateDocumentPorts(serverOptions(env,true)),signal)}catch{return {state:'pending_reconciliation'}}
}
export async function receiveOfficialPrivateDocument(event,context,env,signal){
 if(!CRM_PRIVATE_DOCUMENTS_SERVER_ENABLED)return {state:'disabled'};
 if(!isPrivateInboundCandidate(event))return {state:'ignored'};
 try{
  const ports=createPrivateDocumentPorts(serverOptions(env,true));
  return await receiveProtectedAttachment(event,context,config,withDurableUpload(ports,context.receiptId),signal);
 }catch{return {state:'pending_reconciliation'}}
}
const denied=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function serveOfficialPrivateReview(request,env){
 if(!CRM_PRIVATE_DOCUMENTS_SERVER_ENABLED)return denied();
 // Exact origin only; not an authorization boundary. Auth + session + grants apply.
 const origin=request.headers.get('origin'),allowed=env('CRM_PRIVATE_DOCUMENTS_APP_ORIGIN')||'https://central-mind-tree.lovable.app';
 if(origin&&(!allowed||origin!==allowed))return denied();
 const cors=origin?{'Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Expose-Headers':'Server-Timing'}:{};
 if(request.method==='OPTIONS')return origin?new Response(null,{status:204,headers:{...cors,'Cache-Control':'no-store'}}):denied();
 try{
  const ports=createPrivateDocumentPorts(serverOptions(env,false));
  const response=await privateReviewCandidate(request,config,ports);
  for(const [k,v] of Object.entries(cors))response.headers.set(k,v);
  return response;
 }catch{return denied()}
}
