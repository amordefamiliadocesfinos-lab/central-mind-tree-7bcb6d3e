import {Buffer} from 'node:buffer';
import {makeScopedPushPersistence} from './handler.mjs';

const CORE='https://xkskyutmtlhivvpfxkjg.supabase.co';
const rpc=CORE+'/rest/v1/rpc/accept_shopee_push_shadow_event';
const enabled=Deno.env.get('SHOPEE_PUSH_CORE_ENABLED')==='true';
const secret=Deno.env.get('SHOPEE_PUSH_PERSISTENCE_SECRET');
const serviceRole=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const configured=Deno.env.get('SUPABASE_URL')===CORE;
const handle=makeScopedPushPersistence({enabled:enabled&&configured&&!!serviceRole,secret,partnerId:2047685,commit:async(e)=>{
 const r=await fetch(rpc,{method:'POST',redirect:'error',signal:AbortSignal.timeout(1400),headers:{
  'content-type':'application/json','apikey':serviceRole!,'authorization':'Bearer '+serviceRole
 },body:JSON.stringify({p_key:e.eventKey,p_partner:e.partnerId,p_shop:e.shopId,p_order:e.orderSn,p_status:e.status,p_update:e.updateTime,p_delivery:e.deliveryTime})});
 if(!r.ok){await r.body?.cancel();throw Error('push_core_commit_failed');}
 return await r.json();
}});
const reply=(status:number,body:unknown={})=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
Deno.serve(async req=>{
 if(req.method!=='POST')return reply(405);
 if(!enabled||!configured||!secret||!serviceRole)return reply(503);
 if(req.headers.get('content-type')!=='application/json'||!req.body)return reply(400);
 const length=req.headers.get('content-length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>4096))return reply(413);
 const reader=req.body.getReader();
 let size=0;const chunks:Uint8Array[]=[];
 const timer=setTimeout(()=>{void reader.cancel().catch(()=>{});},500);
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096)return reply(413);chunks.push(value);}
  if(length!==null&&Number(length)!==size)return reply(400);
  const data=new Uint8Array(size);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
  const result=await handle({body:Buffer.from(data),timestamp:req.headers.get('x-push-timestamp'),id:req.headers.get('x-push-request-id'),mac:req.headers.get('x-push-signature')});
  return reply(result.status,result.body);
 }catch{return reply(503);}
 finally{clearTimeout(timer);try{await reader.cancel();}catch{}reader.releaseLock();}
});
