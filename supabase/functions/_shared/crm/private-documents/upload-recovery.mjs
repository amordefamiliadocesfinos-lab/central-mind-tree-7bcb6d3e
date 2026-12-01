// Shared, server-side implementation extracted from tested P2/P3/pre-P4 candidates.
// Candidate orchestration. Trusted ports only; no browser or live webhook route.
import {readBounded,validateDocument} from './adapters.mjs';
import {digest} from './meta-download.mjs';
export function withDurableUpload(ports,receiptId){
 let reservation=null;
 return {...ports,
  reserve:async(e,s)=>{const r=await ports.reserve(e,s);if(r?.state==='reserved')reservation=r;return r;},
  privateUpload:async(key,bytes,mime,s)=>{
   if(!reservation||key!==reservation.objectKey)throw Error('missing_reservation');
   const sha=await digest(bytes);
   if(!await ports.recordIntent(receiptId,reservation,sha,bytes.length,mime,s))throw Error('intent_conflict');
   await ports.privateUpload(key,bytes,mime,s);
  },
  finish:(e,r,m,s)=>ports.commitIntent(receiptId,r,m.sha256,m.bytes,m.mime,false,s)
 };
}
export async function reconcilePrivateUpload(receiptId,config,ports,outer){
 if((config?.labOnly!==true&&config?.serverCandidate!==true)||config?.enabled!==true)return {state:'disabled'};
 const signal=AbortSignal.any([outer??new AbortController().signal,AbortSignal.timeout(12000)]);
 let bytes,res;
 try{
  if(signal.aborted)return {state:'pending_reconciliation'};
  const i=await ports.recoveryIntent(receiptId,signal);
  if(!i)return {state:'not_recoverable'};
  res=await ports.storageDownload(i.objectKey,signal);
  if(String(res.headers.get('content-type')??'').split(';')[0].trim().toLowerCase()!==i.mime)return {state:'pending_reconciliation'};
  bytes=await readBounded(res,signal,i.bytes);
  validateDocument(bytes,i.mime,{...config,allowImages:true});
  if(bytes.length!==i.bytes||await digest(bytes)!==i.sha256||signal.aborted)return {state:'pending_reconciliation'};
  const result=await ports.commitIntent(receiptId,i,i.sha256,i.bytes,i.mime,true,signal);
  return {state:result==='ready'?'ready':'pending_reconciliation'};
 }catch{return {state:'pending_reconciliation'}}
 finally{bytes?.fill(0);if(res?.body&&!res.body.locked)await res.body.cancel().catch(()=>{});}
}
