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
// One bounded serial batch. Existing Core fairness/leases and task identity stay authoritative.
// Per dispatch attempt: claim + enqueue + lookup + finish, each capped at 4s.
export async function runBoundedDispatchBatch({dispatch,maxClaims=1,clock=()=>performance.now(),paceIdle=false,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 if(typeof dispatch!=='function'||!Number.isSafeInteger(maxClaims)||maxClaims<1||maxClaims>32)throw Error('invalid_dispatch_batch');
 // A claim can be temporarily idle because SQL paces each account by 1s.
 // Retry once per idle streak only after progress, never after uncertainty.
 const paced=paceIdle===true&&maxClaims>1;
 const maxAttempts=paced?maxClaims*2:maxClaims;
 const start=clock();let attempted=0,dispatched=0,waited=false;
 while(attempted<maxAttempts&&dispatched<maxClaims){
  // Reserve the complete worst-case attempt plus margin; no new claim near deadline.
  if(clock()-start>=28000)return {status:204,result:'budget_reached',attempted,dispatched};
  const r=await dispatch();attempted++;
  if(r?.result==='dispatched'){dispatched++;waited=false;continue;}
  if(r?.result==='idle'){
   if(paced&&dispatched>0&&!waited&&attempted<maxAttempts&&clock()-start+1000<28000){
    waited=true;await sleep(1000);continue;
   }
   return {status:204,result:'idle',attempted,dispatched};
  }
  return {status:503,result:'dispatch_unconfirmed',attempted,dispatched};
 }
 return {status:204,result:'limit_reached',attempted,dispatched};
}

export function makePrivatePushRuntime({role,enabled=false,secret,queueConfig,fetchImpl=fetch,getAccessToken=metadataToken,observe=()=>{},now=Date.now,maxClaims=1,wakeConfig=null}={}){
 const path=role==='dispatch'?'/internal/shopee/push/dispatch':role==='worker'?'/internal/shopee/push/shadow':null;
 if(!path)throw Error('invalid_runtime_role');
 const report=(operation,result,started)=>{
  try{const elapsed=now()-started;observe({event:'shopee_push_runtime',role,operation,result,elapsedMs:Number.isFinite(elapsed)?Math.max(0,Math.round(elapsed)):null});}catch{}
 };
 let execute;
 if(enabled===true){
  const rpc=makeRuntimeClient({role,secret,fetchImpl});
  if(role==='dispatch'){
   if(!Number.isSafeInteger(maxClaims)||maxClaims<1||maxClaims>32)throw Error('invalid_dispatch_batch');
   const adapter=makeCloudTasksPushAdapter({...queueConfig,enabled:true,getAccessToken,fetchImpl,timeoutMs:4000});
   const dispatch=makePushDispatcher({enabled:true,...adapter,claim:()=>rpc('claim'),finish:(key,generation,outcome)=>rpc('finish',{key,generation,outcome})});
   execute=async()=>{const started=now();const r=await runBoundedDispatchBatch({dispatch:async()=>{const t=now();const outcome=await dispatch();report('dispatch',outcome.result,t);return outcome;},maxClaims,paceIdle:maxClaims>1});report('dispatch_batch',r.result,started);return r.status;};
  }else{
   const shadow=makeD11PushShadow({enabled:true,readEvent:key=>rpc('event',{key}),readAdmission:key=>rpc('admission',{key})});
   const worker=makePushShadowWorker({enabled:true,claim:key=>rpc('claim',{key}),assess:shadow,finish:(key,generation,code)=>rpc('finish',{key,generation,code})});
   const deliver=makePushTaskDelivery({enabled:true,worker,readReceipt:key=>rpc('receipt',{key})});
   const wake=wakeConfig?makeCloudTasksPushAdapter({...wakeConfig,enabled:true,d11Wake:true,getAccessToken,fetchImpl,timeoutMs:4000}):null;
   execute=async value=>{
    const started=now(),status=await deliver(value);
    report('shadow',status===204?'acknowledged':status===400?'invalid_task':'retry_required',started);
    if(status!==204||!wake)return status;
    // Independent deterministic task, no commercial executor in the Shadow worker.
    try{
     const accepted=await wake.enqueue(value)??await wake.lookup(value.taskId);
     if(accepted?.eventKey===value.eventKey){report('d11_wake','accepted',started);return 204;}
     const receipt=await rpc('receipt',{key:value.eventKey});
     if(receipt?.eventKey===value.eventKey&&['done','ignored','fallback'].includes(receipt.d11Phase)){report('d11_wake','reconciled',started);return 204;}
    }catch{}
    report('d11_wake','retry_required',started);return 503;
   };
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
