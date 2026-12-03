// G6.4: optional wake of private dispatcher, never a commercial task.
// Dedicated queue and invoker; no order payload, no new signing secret.
export const WAKE_PARENT='projects/painel-central-integration-hub/locations/southamerica-east1/queues/shopee-push-wake-v1';
export const WAKE_ORIGIN='https://integration-hub-shopee-dispatch-huccq7ukba-rj.a.run.app';
const INVOKER='shopee-push-wake-invoker@painel-central-integration-hub.iam.gserviceaccount.com';
const META='http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';
const API='https://cloudtasks.googleapis.com/v2/';
const hex=k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k);
async function readSmall(r,limit,signal){
 const reader=r.body?.getReader();if(!reader)throw Error('wake_response_missing');
 const chunks=[];let size=0;
 try{for(;;){if(signal.aborted)throw Error('wake_timeout');const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw Error('wake_response_large');chunks.push(Buffer.from(value));}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }finally{try{await reader.cancel();}catch{}reader.releaseLock();}
}
export function makePushWakeSender({fetchImpl=fetch}={}){
 return async(eventKey,{signal}={})=>{
  if(!hex(eventKey)||!signal||signal.aborted)return 'refused';
  try{
   const meta=await fetchImpl(META,{headers:{'Metadata-Flavor':'Google'},redirect:'error',signal});
   if(!meta.ok||meta.headers.get('metadata-flavor')!=='Google'){await meta.body?.cancel();return 'uncertain';}
   const t=await readSmall(meta,8192,signal);
   if(signal.aborted||t.token_type!=='Bearer'||typeof t.access_token!=='string'||!/^[A-Za-z0-9._~+\\/-]+=*$/.test(t.access_token)||t.access_token.length>8192)return 'uncertain';
   const name=WAKE_PARENT+'/tasks/sho-wake-v1-'+eventKey;
   const task={name,dispatchDeadline:'60s',httpRequest:{httpMethod:'POST',url:WAKE_ORIGIN+'/internal/shopee/push/dispatch',headers:{'Content-Type':'application/json'},body:'e30=',oidcToken:{serviceAccountEmail:INVOKER,audience:WAKE_ORIGIN}}};
   const r=await fetchImpl(API+WAKE_PARENT+'/tasks',{method:'POST',redirect:'error',signal,headers:{authorization:'Bearer '+t.access_token,'content-type':'application/json'},body:JSON.stringify({responseView:'BASIC',task})});
   if(r.status!==200){await r.body?.cancel();return 'uncertain';}
   const result=await readSmall(r,16384,signal);
   return !signal.aborted&&result.name===name?'accepted':'uncertain';
  }catch{return 'uncertain';}
 };
}
