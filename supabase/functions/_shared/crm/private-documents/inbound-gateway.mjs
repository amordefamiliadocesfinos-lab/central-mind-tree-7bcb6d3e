// Shared, server-side implementation extracted from tested P2/P3/pre-P4 candidates.
// Isolated preparation for the existing Meta webhook. Not imported in production.
import {privateInbound} from './adapters.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const id=v=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\u0000-\u001f]/.test(v);
const formats=new Set(['application/pdf','text/plain','image/png','image/jpeg']);
// Admission only after signature verification by existing webhook; this
// function does not authenticate raw HTTP or trust a client-supplied event.
export async function receiveProtectedAttachment(event,context,config,ports,signal){
 if((config?.labOnly!==true&&config?.serverCandidate!==true)||config?.enabled!==true)return {state:'disabled'};
 if(event?.accepted!==true||event.providerName!=='meta_cloud_api'||event.eventType!=='message'||event.direction!=='inbound'||event.source!=='provider'||!['document','image'].includes(event.messageType)||!formats.has(event.mediaMimeType)||![event.providerInstanceRef,event.externalMessageId,event.mediaId].every(id)||event.deduplicationKey!=='meta_cloud_api:'+event.providerInstanceRef+':message:'+event.externalMessageId||![context?.receiptId,context?.providerReceiptId,context?.messageId,context?.conversationId,context?.contactId].every(uuid))return {state:'ignored'};
 try{
  if(signal?.aborted)return {state:'pending_reconciliation'};
  // Must bind existing canonical message; no public upload or new message here.
  if(!await ports.bindVerifiedInbound(event,context,signal))return {state:'pending_reconciliation'};
  return await privateInbound(context.receiptId,{...config,allowImages:true},ports,signal);
 }catch{return {state:'pending_reconciliation'}}
}
