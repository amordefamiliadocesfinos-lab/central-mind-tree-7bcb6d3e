// E2.7 Core endpoint verifier: same persistence protocol as Hub E2.3.
import { Buffer } from 'node:buffer';
import { createHash, createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
const ACTION='shopee.push.order_status.accept';
const fields=['schemaVersion','eventKey','partnerId','shopId','code','orderSn','status','updateTime','deliveryTime'];
const int=n=>Number.isSafeInteger(n)&&n>0;
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const keyFor=e=>createHash('sha256').update(JSON.stringify(['shopee-order-status-v1',e.partnerId,e.shopId,e.orderSn,e.status,e.updateTime])).digest('hex');
function valid(e){
 return e&&typeof e==='object'&&!Array.isArray(e)&&Object.keys(e).length===fields.length&&fields.every(k=>Object.hasOwn(e,k))&&
 e.schemaVersion===1&&e.code===3&&int(e.partnerId)&&int(e.shopId)&&int(e.updateTime)&&int(e.deliveryTime)&&
 typeof e.orderSn==='string'&&/^[A-Za-z0-9]{1,100}$/.test(e.orderSn)&&typeof e.status==='string'&&/^[A-Z][A-Z0-9_]{0,63}$/.test(e.status)&&hex(e.eventKey)&&e.eventKey===keyFor(e);
}
const signature=(secret,timestamp,id,body)=>createHmac('sha256',secret).update('push-persist-v1\n'+timestamp+'\n'+id+'\n'+createHash('sha256').update(body).digest('hex')).digest('hex');
const response=(status,body={})=>({status,body});
/** @typedef {{schemaVersion:number,eventKey:string,partnerId:number,shopId:number,code:number,orderSn:string,status:string,updateTime:number,deliveryTime:number}} PushEvent */
/** @typedef {{status:string,eventKey:string}} CommitReceipt */
/** @param {{enabled?:boolean,secret?:string,partnerId?:number,commit?:(event:Readonly<PushEvent>)=>Promise<CommitReceipt>,now?:()=>number}} [options] */
export function makeScopedPushPersistence({enabled=false,secret,partnerId,commit,now=Date.now}={}){
 /** @param {{body?:Buffer,timestamp?:string|null,id?:string|null,mac?:string|null}} [request] */
 return async ({body,timestamp,id,mac}={})=>{
  if(enabled!==true||typeof secret!=='string'||!secret||!int(partnerId)||typeof commit!=='function')return response(503);
  if(!Buffer.isBuffer(body)||body.length>4096||typeof timestamp!=='string'||!/^[1-9][0-9]{0,11}$/.test(timestamp)||
     typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)||!hex(mac)||
     Math.abs(Math.floor(now()/1000)-Number(timestamp))>300)return response(401);
  if(!timingSafeEqual(Buffer.from(mac,'hex'),Buffer.from(signature(secret,timestamp,id,body),'hex')))return response(401);
  let p;try{p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));}catch{return response(400);}
  if(!p||Object.keys(p).length!==2||p.action!==ACTION||!valid(p.event)||p.event.partnerId!==partnerId)return response(400);
  try{
   // commit adapter MUST resolve only after the transaction is committed.
   const r=await commit(Object.freeze({...p.event}));
   if(!r||r.eventKey!==p.event.eventKey||!['stored','duplicate'].includes(r.status))return response(503);
   return response(200,{status:r.status,eventKey:r.eventKey,requestId:id});
  }catch{return response(503);}
 };
}
