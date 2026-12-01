import {privateInbound} from './adapters.mjs';
import {withDurableUpload,reconcilePrivateUpload} from './upload-recovery.mjs';
const allowed=config=>(config?.labOnly===true||config?.serverCandidate===true)&&config?.enabled===true;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function exact(e){
 if(e?.providerInstanceObserved!==true||typeof e?.contactPhoneRaw!=='string'||!/^[0-9]{6,20}$/.test(e.contactPhoneRaw))return false;
 return e?.accepted===true&&e.providerName==='meta_cloud_api'&&e.eventType==='message'&&e.direction==='inbound'&&e.source==='provider'&&['document','image'].includes(e.messageType)&&['application/pdf','text/plain','image/png','image/jpeg'].includes(e.mediaMimeType)&&typeof e.providerInstanceRef==='string'&&/^[0-9]{1,64}$/.test(e.providerInstanceRef)&&typeof e.mediaId==='string'&&/^[0-9]{1,64}$/.test(e.mediaId)&&typeof e.externalMessageId==='string'&&e.externalMessageId.length>0&&e.externalMessageId.length<=256&&e.deduplicationKey==='meta_cloud_api:'+e.providerInstanceRef+':message:'+e.externalMessageId;
}
export async function stagePrivatePrelink(e,c,config,ports,outer){
 if(!allowed(config)||!exact(e)||![c?.receiptId,c?.messageId,c?.conversationId,c?.contactId].every(uuid)||c.receiptId!==c.providerReceiptId)return false;
 try{return await ports.stagePrelink(e,c,AbortSignal.any([outer??new AbortController().signal,AbortSignal.timeout(5000)]))===true}catch{return false}
}
export async function recoverSignedPrivateReplay(e,config,ports,outer){
 if(!allowed(config))return {state:'disabled'};
 if(!exact(e))return {state:'ignored'};
 const signal=AbortSignal.any([outer??new AbortController().signal,AbortSignal.timeout(15000)]);
 try{
  const receipt=await ports.recoverPrelink(e,signal);
  if(!uuid(receipt)||signal.aborted)return {state:'pending_reconciliation'};
  const result=await privateInbound(receipt,config,withDurableUpload(ports,receipt),signal);
  if(result.state!=='pending')return result;
  // Existing reservation is not reallocated or redownloaded. Only an already
  // complete, byte-verified manifest can be finalized by this path. No lease transfer.
  const recovered=await reconcilePrivateUpload(receipt,config,ports,signal);
  return recovered.state==='ready'?recovered:{state:'pending_reconciliation'};
 }catch{return {state:'pending_reconciliation'}}
}
