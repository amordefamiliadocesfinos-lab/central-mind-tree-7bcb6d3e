// Shared, server-side implementation extracted from tested P2/P3/pre-P4 candidates.
// Pre-P4 candidate only, matches the hard-off client contract. No deployment.
import {privateRead,readBounded} from './adapters.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const deny=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
export async function privateReviewCandidate(request,config,ports){
 if((config?.labOnly!==true&&config?.serverCandidate!==true)||config?.enabled!==true||request.method!=='POST')return deny();
 const signal=AbortSignal.any([request.signal,AbortSignal.timeout(15000)]);
 try{
  const token=request.headers.get('authorization');
  if(!token?.startsWith('Bearer ')||token.length>8192)return deny();
  const bytes=await readBounded(new Response(request.body),signal,1024);
  const b=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));bytes.fill(0);
  if(b?.action==='contact_access_status'||b?.action==='revoke_contact_access'){
   const revoke=b.action==='revoke_contact_access';
   const keys=revoke?'action,confirmed,contact_id,conversation_id':'action,contact_id,conversation_id';
   if(config.serverCandidate!==true||typeof config.operationalInstance!=='string'||!/^[0-9]{1,64}$/.test(config.operationalInstance)||Object.keys(b).sort().join(',')!==keys||(revoke&&b.confirmed!==true)||!uuid(b.contact_id)||!uuid(b.conversation_id))return deny();
   const actor=await ports.authenticate(token,signal);
   if(signal.aborted||!actor||!uuid(actor.userId)||!uuid(actor.sessionId))return deny();
   const state=await ports.rpc('crm_private_document_manage_contact_access',{p_actor:actor.userId,p_session:actor.sessionId,p_instance:config.operationalInstance,p_contact:b.contact_id,p_conversation:b.conversation_id,p_action:revoke?'revoke':'status'},signal);
   if(signal.aborted||!state||!['not_linked','protected','blocked'].includes(state.binding)||!['active','none','revoked','expired_or_partial'].includes(state.access))return deny();
   return Response.json({binding:state.binding,access:state.access,valid_until:typeof state.valid_until==='string'?state.valid_until:null,suggested_sender:typeof state.suggested_sender==='string'&&/^55[0-9]{10,11}$/.test(state.suggested_sender)?state.suggested_sender:null,can_revoke:state.can_revoke===true},{headers:{'Cache-Control':'no-store'}});
  }
  if(b?.action==='activate_contact'){
   if(config.serverCandidate!==true||typeof config.operationalInstance!=='string'||!/^[0-9]{1,64}$/.test(config.operationalInstance)||Object.keys(b).sort().join(',')!=='action,confirmed,contact_id,conversation_id,sender_id'||b.confirmed!==true||!uuid(b.contact_id)||!uuid(b.conversation_id)||typeof b.sender_id!=='string'||!/^55[0-9]{10,11}$/.test(b.sender_id))return deny();
   const actor=await ports.authenticate(token,signal);if(signal.aborted||!actor||!uuid(actor.userId)||!uuid(actor.sessionId))return deny();
   const ok=await ports.rpc('crm_private_document_activate_contact',{p_actor:actor.userId,p_session:actor.sessionId,p_instance:config.operationalInstance,p_sender:b.sender_id,p_contact:b.contact_id,p_conversation:b.conversation_id},signal);
   return ok===true&&!signal.aborted?new Response(null,{status:204,headers:{'Cache-Control':'no-store'}}):deny();
  }
  if(!b||!['resolve','authorize','read'].includes(b.action)||b.purpose!=='ocr'||![b.contact_id,b.conversation_id,b.message_id].every(uuid))return deny();
  const keys=b.action==='resolve'?'action,contact_id,conversation_id,message_id,purpose':'action,asset_id,contact_id,conversation_id,message_id,purpose';
  if(Object.keys(b).sort().join(',')!==keys||(b.action!=='resolve'&&!uuid(b.asset_id)))return deny();
  // Request-local aggregates; successful read or authorization only. No identifiers, values, logs or extra queries.
  const times={};const original=ports;
  const measure=(key,fn)=>async(...args)=>{const start=performance.now();try{return await fn(...args)}finally{times[key]=(times[key]??0)+performance.now()-start}};
  if(b.action==='read'||b.action==='authorize')ports={...original,authenticate:measure('crm_auth',(...args)=>original.authenticate(...args)),rpc:measure('crm_scope',(...args)=>original.rpc(...args)),resolve:measure('crm_asset',(...args)=>original.resolve(...args)),storageDownload:measure('crm_storage',(...args)=>original.storageDownload(...args))};
  const actor=await ports.authenticate(token,signal);if(!actor||!uuid(actor.userId)||!uuid(actor.sessionId))return deny();
  const scope=(a,s)=>ports.rpc('crm_pre_p4_lab_resolve_scope',{p_actor:a.userId,p_session:a.sessionId,p_contact:b.contact_id,p_conversation:b.conversation_id,p_message:b.message_id,p_asset:b.asset_id??null},s);
  const asset=await scope(actor,signal);
  if(signal.aborted||!uuid(asset)||(b.action!=='resolve'&&asset!==b.asset_id))return deny();
  if(b.action==='resolve')return Response.json({asset_id:asset},{headers:{'Cache-Control':'no-store'}});
  const timingHeader=()=>Object.entries(times).map(([k,v])=>k+';dur='+Math.min(15000,v).toFixed(2)).join(', ');
  if(b.action==='authorize')return new Response(null,{status:204,headers:{'Cache-Control':'no-store','Server-Timing':timingHeader()}});
  const response=await privateRead(new Request('http://127.0.0.1/lab',{method:'POST',headers:{authorization:token},body:JSON.stringify({asset_id:asset,purpose:'ocr'}),signal}),config,{...ports,resolve:async(a,id,purpose,s)=>id===asset&&purpose==='ocr'&&await scope(a,s)===id?ports.resolve(a,id,purpose,s):null});
  if(response.status===200&&!signal.aborted)response.headers.set('Server-Timing',timingHeader());
  return response;
 }catch{return deny()}
}
