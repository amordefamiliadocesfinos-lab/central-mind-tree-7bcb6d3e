// Dedicated private execution composition. Cloud Run IAM is the authentication boundary.
// Never deploy with allUsers, allAuthenticatedUsers or invoker check disabled.
import {signRuntimeCall,readBounded,strongSecret} from '../../../supabase/functions/shopee-push-runtime/protocol.mjs';
import {makeCloudTasksPushAdapter,makePushTaskDelivery} from './shopee-push-cloud-tasks-candidate.mjs';
import {makePushDispatcher} from './shopee-push-dispatch-candidate.mjs';
import {makePushShadowWorker} from './shopee-push-shadow-worker-candidate.mjs';
import {makeD11PushShadow} from './shopee-push-d11-shadow-candidate.mjs';
const gateway='https://xkskyutmtlhivvpfxkjg.supabase.co/functions/v1/shopee-push-runtime';
export function makeRuntimeClient({role,secret,fetchImpl=fetch}={}){
 if(!['dispatch','worker'].includes(role)||!strongSecret(secret))throw Error('invalid_runtime_config');
 return async(action,args={})=>{
  const req=signRuntimeCall({role,secret,action,args});
  const signal=AbortSignal.timeout(4000);
  try{
   const r=await fetchImpl(gateway,{method:'POST',redirect:'error',signal,...req});
   if(r.status!==200){await r.body?.cancel();throw Error();}
   const receipt=JSON.parse((await readBounded(r.body,8192,signal)).toString('utf8'));
   if(receipt?.requestId!==req.headers['x-push-request-id']||!Object.hasOwn(receipt,'result'))throw Error();
   return receipt.result;
  }catch{throw Error('runtime_core_unconfirmed');}
 };
}
export async function metadataToken({signal}={}){
 const r=await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',{headers:{'Metadata-Flavor':'Google'},redirect:'error',signal});
 if(!r.ok||r.headers.get('metadata-flavor')!=='Google'){await r.body?.cancel();throw Error('metadata_unconfirmed');}
 const data=JSON.parse((await readBounded(r.body,8192,signal)).toString('utf8'));
 if(typeof data.access_token!=='string'||data.token_type!=='Bearer')throw Error('metadata_unconfirmed');
 return data.access_token;
}
export function makePrivatePushRuntime({role,enabled=false,secret,queueConfig,fetchImpl=fetch,getAccessToken=metadataToken,observe=()=>{},now=Date.now}={}){
 const path=role==='dispatch'?'/internal/shopee/push/dispatch':role==='worker'?'/internal/shopee/push/shadow':null;
 if(!path)throw Error('invalid_runtime_role');
 const report=(operation,result,started)=>{
  try{const elapsed=now()-started;observe({event:'shopee_push_runtime',role,operation,result,elapsedMs:Number.isFinite(elapsed)?Math.max(0,Math.round(elapsed)):null});}catch{}
 };
 let execute;
 if(enabled===true){
  const rpc=makeRuntimeClient({role,secret,fetchImpl});
  if(role==='dispatch'){
   const adapter=makeCloudTasksPushAdapter({...queueConfig,enabled:true,getAccessToken,fetchImpl});
   const dispatch=makePushDispatcher({enabled:true,...adapter,claim:()=>rpc('claim'),finish:(key,generation,outcome)=>rpc('finish',{key,generation,outcome})});
   execute=async()=>{const started=now();const r=await dispatch();report('dispatch',r.result,started);return ['dispatched','idle'].includes(r.result)?204:503;};
  }else{
   const shadow=makeD11PushShadow({enabled:true,readEvent:key=>rpc('event',{key}),readAdmission:key=>rpc('admission',{key})});
   const worker=makePushShadowWorker({enabled:true,claim:key=>rpc('claim',{key}),assess:shadow,finish:(key,generation,code)=>rpc('finish',{key,generation,code})});
   const deliver=makePushTaskDelivery({enabled:true,worker,readReceipt:key=>rpc('receipt',{key})});
   execute=async value=>{const started=now();const status=await deliver(value);report('shadow',status===204?'acknowledged':status===400?'invalid_task':'retry_required',started);return status;};
  }
 }
 let busy=false;
 return async({method,url,body,headers={}})=>{
  if(method==='GET'&&url==='/health')return 204;
  if(url!==path)return 404;
  if(method!=='POST')return 405;
  if(!execute||busy)return 503;
  if(headers['content-type']!=='application/json'||!Buffer.isBuffer(body)||body.length>1024)return 400;
  let value;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));}catch{return 400;}
  if(role==='dispatch'&&(!value||Array.isArray(value)||typeof value!=='object'||Object.keys(value).length!==0))return 400;
  busy=true;try{return await execute(value);}catch{return 503;}finally{busy=false;}
 };
}
