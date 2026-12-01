// Proposed dedicated HTTPS transport. Endpoint not deployed by this module.
export const PUSH_CORE_URL='https://xkskyutmtlhivvpfxkjg.supabase.co/functions/v1/shopee-push-persistence';
export function makePushCoreHttpsSender({endpoint,fetchImpl=fetch}={}){
 return async ({body,timestamp,id,mac},{signal}={})=>{
  if(endpoint!==PUSH_CORE_URL||signal?.aborted)throw Error('push_core_unavailable');
  const r=await fetchImpl(endpoint,{method:'POST',redirect:'error',cache:'no-store',signal,
   headers:{'content-type':'application/json','x-push-timestamp':timestamp,'x-push-request-id':id,'x-push-signature':mac},body});
  if(r.status!==200){await r.body?.cancel();return {status:r.status};}
  if(!r.body)throw Error('push_core_receipt_missing');
  const reader=r.body.getReader();let size=0;const chunks=[];
  try{
   for(;;){const {done,value}=await reader.read();if(done)break;
    size+=value.byteLength;if(size>2048)throw Error('push_core_receipt_oversize');chunks.push(Buffer.from(value));}
   return {status:200,body:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size)))};
  }finally{try{await reader.cancel();}catch{}reader.releaseLock();}
 };
}
