// G3.1: restricted Cloud Tasks REST adapter. No runtime registration, queue creation or commerce.
import {pushTaskIdentity} from './shopee-push-dispatch-candidate.mjs';
const taskPattern=/^sho-push-v1-([0-9a-f]{64})$/;
const segment=/^[a-z][a-z0-9-]{0,62}$/;
const path='/internal/shopee/push/shadow';
const api='https://cloudtasks.googleapis.com/v2/';
const exactTask=t=>t&&typeof t==='object'&&!Array.isArray(t)&&Object.keys(t).length===2&&
 typeof t.eventKey==='string'&&/^[0-9a-f]{64}$/.test(t.eventKey)&&t.taskId===pushTaskIdentity(t.eventKey);
const bodyFor=t=>Buffer.from(JSON.stringify({taskId:t.taskId,eventKey:t.eventKey})).toString('base64');
const reject=()=>{throw Error('push_queue_unconfirmed');};
export function makeCloudTasksPushAdapter({enabled=false,project,region,queue,workerUrl,invokerEmail,
 getAccessToken,fetchImpl=globalThis.fetch,timeoutMs=4000,d11Wake=false}={}){
 if(enabled!==true)return {enqueue:async()=>null,lookup:async()=>null};
 let target;
 try{target=new URL(workerUrl);}catch{throw Error('invalid_push_queue_config');}
 if(![project,region,queue].every(x=>typeof x==='string'&&segment.test(x))||
 target.protocol!=='https:'||!target.hostname.endsWith('.run.app')||target.port||
 target.username||target.password||target.search||target.hash||target.pathname!==(d11Wake?'/internal/shopee/d11/push':path)||target.href!==workerUrl||
 typeof invokerEmail!=='string'||!invokerEmail.endsWith('@'+project+'.iam.gserviceaccount.com')||
 !segment.test(invokerEmail.split('@')[0])||typeof getAccessToken!=='function'||typeof fetchImpl!=='function'||
 !Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>10000)throw Error('invalid_push_queue_config');
 const parent='projects/'+project+'/locations/'+region+'/queues/'+queue;
 const targetId=t=>d11Wake?'sho-d11-v1-'+t.eventKey:t.taskId;
 const fullName=id=>parent+'/tasks/'+id;
 const oidcToken={serviceAccountEmail:invokerEmail,audience:target.origin};
 function verify(r,t){
  const h=r?.httpRequest;
  if(r?.name!==fullName(targetId(t))||!h||h.httpMethod!=='POST'||h.url!==workerUrl||
    (d11Wake?((h.body??'')!==''||Object.entries(h.headers??{}).filter(([k,v])=>k.toLowerCase()==='x-shopee-push-event'&&v===t.eventKey).length!==1):h.body!==bodyFor(t))||h.oidcToken?.serviceAccountEmail!==oidcToken.serviceAccountEmail||
    h.oidcToken?.audience!==oidcToken.audience)return null;
  return {taskId:t.taskId,eventKey:t.eventKey,status:'accepted'};
 }
 async function request(url,method,payload){
  const signal=AbortSignal.timeout(timeoutMs);
  try{
   const token=await getAccessToken({signal});
   if(signal.aborted||typeof token!=='string'||!/^[A-Za-z0-9._~+\/-]+=*$/.test(token)||token.length>8192)return reject();
   const response=await fetchImpl(url,{method,redirect:'error',signal,
    headers:{authorization:'Bearer '+token,...(payload?{'content-type':'application/json'}:{})},
    ...(payload?{body:JSON.stringify(payload)}:{})});
   if(response.status!==200){await response.body?.cancel();return {status:response.status};}
   // Only small, bounded task descriptions are expected. Never log provider bodies or tokens.
   const reader=response.body?.getReader();if(!reader)return reject();
   const parts=[];let size=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
    if(size>16384){await reader.cancel();return reject();}parts.push(Buffer.from(value));}}
   finally{reader.releaseLock();}
   if(signal.aborted)return reject();
   return {status:200,value:JSON.parse(Buffer.concat(parts).toString('utf8'))};
  }catch{return reject();}
 }
 return {
  async enqueue(task){
   if(!exactTask(task))throw Error('invalid_push_task');
   const r=await request(api+parent+'/tasks','POST',{responseView:'FULL',task:{
    name:fullName(targetId(task)),dispatchDeadline:d11Wake?'90s':'20s',
    httpRequest:{httpMethod:'POST',url:workerUrl,...(d11Wake?{headers:{'X-Shopee-Push-Event':task.eventKey}}:{headers:{'Content-Type':'application/json'},body:bodyFor(task)}),oidcToken}
   }});
   // 409 is not a receipt: task may have been deleted but its ID remains reserved.
   if(r.status===409)return null;
   if(r.status!==200)return reject();
   return verify(r.value,task);
  },
  async lookup(taskId){
   const match=typeof taskId==='string'&&taskPattern.exec(taskId);
   if(!match)throw Error('invalid_push_task');
   const r=await request(api+fullName(d11Wake?'sho-d11-v1-'+match[1]:taskId)+'?responseView=FULL','GET');
   if(r.status===404)return null;
   if(r.status!==200)return reject();
   return verify(r.value,{taskId,eventKey:match[1]});
  }
 };
}

// Called ONLY after the private runtime authenticates and parses the task.
// Cloud Tasks treats 2xx as removal; claim null is ambiguous (early delivery,
// live lease, exhausted/review or already completed). Only durable completion ACKs.
export function makePushTaskDelivery({enabled=false,worker,readReceipt}={}){
 return async task=>{
  if(enabled!==true||typeof worker!=='function'||typeof readReceipt!=='function')return 503;
  if(!exactTask(task))return 400;
  try{
   const r=await worker(task);
   if(r?.code==='worker_shadow_recorded'&&r.ordersWritten===0&&r.effects===0)return 204;
   if(r?.code==='worker_not_claimed'||r?.code==='worker_finish_unconfirmed'){
    const receipt=await readReceipt(task.eventKey);
    if(receipt?.eventKey===task.eventKey&&receipt.status==='completed')return 204;
   }
  }catch{}
  return 503;
 };
}
