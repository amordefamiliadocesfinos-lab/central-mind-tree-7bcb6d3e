// G3.3 shared protocol; no generic RPC forwarding.
import {Buffer} from 'node:buffer';
import {createHash,createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
const actions=Object.freeze({dispatch:Object.freeze({claim:[],finish:['key','generation','outcome']}),worker:Object.freeze({claim:['key'],event:['key'],admission:['key'],finish:['key','generation','code'],receipt:['key']})});
const outcomes=new Set(['accepted','retry','review']);
const codes=new Set(['shadow_would_request_core_selection','shadow_not_admitted','shadow_busy','shadow_policy_unconfirmed','shadow_scope_mismatch','shadow_scope_changed','shadow_event_refused']);
const key=k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k);
const uuid=k=>typeof k==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(k);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export const strongSecret=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
export function validCall(role,action,args){
 if(!Object.hasOwn(actions,role)||!Object.hasOwn(actions[role],action)||!exact(args,actions[role][action]))return false;
 return (!Object.hasOwn(args,'key')||key(args.key))&&(!Object.hasOwn(args,'generation')||(Number.isSafeInteger(args.generation)&&args.generation>0))&&
 (!Object.hasOwn(args,'outcome')||outcomes.has(args.outcome))&&(!Object.hasOwn(args,'code')||codes.has(args.code));
}
const mac=(secret,role,ts,id,body)=>createHmac('sha256',secret).update(['push-runtime-v1',role,ts,id,createHash('sha256').update(body).digest('hex')].join('\n')).digest('hex');
export function signRuntimeCall({role,secret,action,args,now=Date.now(),id=randomUUID()}){
 if(!strongSecret(secret)||!validCall(role,action,args)||!uuid(id))throw Error('invalid_runtime_call');
 const ts=String(Math.floor(now/1000)),body=Buffer.from(JSON.stringify({action,args}));
 return {body,headers:{'content-type':'application/json','x-push-role':role,'x-push-timestamp':ts,'x-push-request-id':id,'x-push-signature':mac(secret,role,ts,id,body)}};
}
/** @typedef {{role:'dispatch'|'worker',id:string,timestamp:number,action:string,args:unknown}} RuntimeCall */
/** @typedef {{enabled?:Partial<Record<'dispatch'|'worker',boolean>>,secrets?:Partial<Record<'dispatch'|'worker',string|undefined>>,execute?:(call:RuntimeCall)=>Promise<unknown>,now?:()=>number}} RuntimeGatewayOptions */
/** @typedef {{body?:Buffer,role?:string|null,timestamp?:string|null,id?:string|null,signature?:string|null}} RuntimeRequest */
/** @param {RuntimeGatewayOptions} [options] */
export function makeRuntimeGateway({enabled={},secrets={},execute,now=Date.now}={}){
 /** @param {RuntimeRequest} [request] */
 return async function handle({body,role,timestamp,id,signature}={}){
  const response=(status,value={})=>({status,body:value});
  if((role!=='dispatch'&&role!=='worker')||enabled[role]!==true||!strongSecret(secrets[role])||
    secrets.dispatch===secrets.worker||typeof execute!=='function')return response(503);
  if(!Buffer.isBuffer(body)||body.length>2048||!uuid(id)||!key(signature)||typeof timestamp!=='string'||!/^[1-9][0-9]{0,11}$/.test(timestamp)||Math.abs(Math.floor(now()/1000)-Number(timestamp))>60)return response(401);
  if(!timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(mac(secrets[role],role,timestamp,id,body),'hex')))return response(401);
  let p;try{p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));}catch{return response(400);}
  if(!exact(p,['action','args'])||!validCall(role,p.action,p.args))return response(400);
  try{const result=await execute({role,id,timestamp:Number(timestamp),action:p.action,args:p.args});
   if(result===undefined)return response(503);
   return response(200,{requestId:id,result});
  }catch{return response(503);}
 };
}
export async function readBounded(stream,max,signal){
 if(!stream)throw Error('missing_body');const reader=stream.getReader();const chunks=[];let size=0;
 const cancel=()=>{void reader.cancel().catch(()=>{});};signal?.addEventListener('abort',cancel,{once:true});
 try{if(signal?.aborted)throw Error('timeout');for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)throw Error('oversize');chunks.push(Buffer.from(value));}if(signal?.aborted)throw Error('timeout');return Buffer.concat(chunks,size);}
 finally{signal?.removeEventListener('abort',cancel);try{await reader.cancel();}catch{}reader.releaseLock();}
}
