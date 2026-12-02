import {readBounded} from './adapters.mjs';
import {createMetaBoundedDownload} from './meta-download.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const mappings=Object.freeze({crm_pre_p4_lab_resolve_scope:'crm_private_document_resolve_scope'});
export function createPrivateDocumentPorts(config,fetcher=fetch){
 if(config?.enabled!==true||!(config.labOnly===true||config.serverCandidate===true))throw Error('disabled');
 const base=new URL(config.projectUrl);
 const loopback=config.labOnly===true&&base.protocol==='http:'&&base.hostname==='127.0.0.1';
 const hosted=config.serverCandidate===true&&base.protocol==='https:'&&/^[a-z0-9]+\.supabase\.co$/.test(base.hostname)&&!base.port;
 if(!(loopback||hosted)||base.username||base.password||base.pathname!=='/'||base.search||base.hash||!config.serviceKey||!config.publicKey||config.serviceKey===config.publicKey)throw Error('invalid_server_config');
 const request=(path,opts={},userToken)=>fetcher(new URL(path,base),{...opts,redirect:'error',cache:'no-store',headers:{...opts.headers,apikey:userToken?config.publicKey:config.serviceKey,Authorization:'Bearer '+(userToken??config.serviceKey)}});
 const json=async(res,signal)=>{let bytes;try{if(res.status===204)return null;bytes=await readBounded(res,signal,32768);return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}finally{bytes?.fill(0);if(res.body&&!res.body.locked)await res.body.cancel().catch(()=>{})}};
 const rpc=async(name,body,signal)=>{
  const actual=mappings[name]??name;
  if(!/^crm_private_document_(resolve_scope|resolve|bind_inbound|inbound_current|receipt|reserve|record_upload_intent|commit_upload|recovery_intent|reconcile|stage_prelink|recover_prelink|activate_contact|manage_contact_access)$/.test(actual))throw Error('invalid_rpc');
  return json(await request('/rest/v1/rpc/'+actual,{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),signal);
 };
 const keyPath=key=>{if(!uuid(key))throw Error('invalid_object_key');return '/storage/v1/object/crm-documents-private/'+key};
 const current=(id,signal)=>rpc('crm_private_document_inbound_current',{p_receipt:id},signal);
 let providerDownload;
 if(config.meta)providerDownload=createMetaBoundedDownload({...config,...config.meta},config.providerFetch??fetcher);
 return {
  rpc,
  async authenticate(token,signal){
   if(typeof token!=='string'||!token.startsWith('Bearer ')||token.length>8192)return null;
   const jwt=token.slice(7),parts=jwt.split('.');
   if(parts.length!==3)return null;
   try{
    // Auth validates the signature/token before any claim is trusted.
    const response=await request('/auth/v1/user',{signal},jwt);if(!response.ok){await response.body?.cancel();return null}
    const user=await json(response,signal);
    const raw=parts[1].replace(/-/g,'+').replace(/_/g,'/');
    const claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw.padEnd(Math.ceil(raw.length/4)*4,'=')),c=>c.charCodeAt(0))));
    if(!uuid(user?.id)||claims.sub!==user.id||claims.role!=='authenticated'||!uuid(claims.session_id)||claims.is_anonymous===true||user.is_anonymous===true||!Number.isFinite(claims.exp)||claims.exp<=Date.now()/1000)return null;
    return {userId:user.id,sessionId:claims.session_id};
   }catch{return null}
  },
  async resolve(actor,asset,purpose,signal){const a=await rpc('crm_private_document_resolve',{p_actor:actor.userId,p_session:actor.sessionId,p_asset:asset,p_purpose:purpose},signal);return Array.isArray(a)&&a.length===1?a[0]:null},
  storageDownload(key,signal){return request(keyPath(key).replace('/object/','/object/authenticated/'),{signal})},
  stagePrelink(e,c,s){return rpc('crm_private_document_stage_prelink',{p_receipt:c.receiptId,p_instance:e.providerInstanceRef,p_sender:e.contactPhoneRaw,p_external:e.externalMessageId,p_media:e.mediaId,p_message:c.messageId,p_conversation:c.conversationId,p_contact:c.contactId,p_mime:e.mediaMimeType},s)},
  recoverPrelink(e,s){return rpc('crm_private_document_recover_prelink',{p_instance:e.providerInstanceRef,p_sender:e.contactPhoneRaw,p_external:e.externalMessageId,p_media:e.mediaId,p_mime:e.mediaMimeType},s)},
  bindVerifiedInbound(e,c,s){return rpc('crm_private_document_bind_inbound',{p_receipt:c.receiptId,p_provider_receipt:c.providerReceiptId,p_instance:e.providerInstanceRef,p_external:e.externalMessageId,p_media:e.mediaId,p_message:c.messageId,p_conversation:c.conversationId,p_contact:c.contactId,p_mime:e.mediaMimeType},s)},
  async verifiedReceipt(id,s){return await current(id,s)?rpc('crm_private_document_receipt',{p_receipt:id},s):null},
  async reserve(e,s){return await current(e.receiptId,s)?rpc('crm_private_document_reserve',{p_receipt:e.receiptId},s):null},
  async providerDownload(e,s){if(!providerDownload||!await current(e.receiptId,s))throw Error('provider_unavailable');return providerDownload(e,s)},
  async privateUpload(key,bytes,mime,s){const res=await request(keyPath(key),{method:'POST',signal:s,headers:{'Content-Type':mime,'x-upsert':'false'},body:bytes});const ok=res.ok;await res.body?.cancel();if(!ok)throw Error('upload_failed')},
  recordIntent(id,r,sha,n,mime,s){return rpc('crm_private_document_record_upload_intent',{p_receipt:id,p_asset:r.assetId,p_key:r.objectKey,p_sha:sha,p_bytes:n,p_mime:mime},s)},
  recoveryIntent(id,s){return rpc('crm_private_document_recovery_intent',{p_receipt:id},s)},
  commitIntent(id,r,sha,n,mime,recover,s){return rpc('crm_private_document_commit_upload',{p_receipt:id,p_asset:r.assetId,p_key:r.objectKey,p_sha:sha,p_bytes:n,p_mime:mime,p_recovery:recover},s)},
  markForReconciliation(r){return rpc('crm_private_document_reconcile',{p_asset:r.assetId,p_key:r.objectKey},AbortSignal.timeout(5000))}
 };
}
