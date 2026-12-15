import {Buffer} from 'node:buffer';
import {makeRuntimeGateway,readBounded,strongSecret} from './protocol.mjs';
const core='https://xkskyutmtlhivvpfxkjg.supabase.co';
const roleKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const dispatch=Deno.env.get('SHOPEE_PUSH_DISPATCH_SECRET');
const worker=Deno.env.get('SHOPEE_PUSH_WORKER_SECRET');
const persistence=Deno.env.get('SHOPEE_PUSH_PERSISTENCE_SECRET');
const ready=Deno.env.get('SUPABASE_URL')===core&&!!roleKey&&strongSecret(dispatch)&&strongSecret(worker)&&dispatch!==worker&&dispatch!==persistence&&worker!==persistence;
const enabled={dispatch:ready&&Deno.env.get('SHOPEE_PUSH_DISPATCH_CORE_ENABLED')==='true',worker:ready&&Deno.env.get('SHOPEE_PUSH_WORKER_CORE_ENABLED')==='true'};
const handle=makeRuntimeGateway({enabled,secrets:{dispatch,worker},execute:async(x:{role:string,id:string,timestamp:number,action:string,args:unknown})=>{
 const signal=AbortSignal.timeout(2500);
 const r=await fetch(core+'/rest/v1/rpc/shopee_push_runtime_call',{method:'POST',redirect:'error',signal,headers:{'content-type':'application/json','apikey':roleKey!,'authorization':'Bearer '+roleKey},body:JSON.stringify({p_role:x.role,p_request:x.id,p_timestamp:x.timestamp,p_action:x.action,p_args:x.args})});
 if(!r.ok){await r.body?.cancel();throw Error('runtime_core_unconfirmed');}
 return JSON.parse((await readBounded(r.body,8192,signal)).toString('utf8'));
}});
const reply=(status:number,value:unknown={})=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
Deno.serve(async req=>{
 if(req.method!=='POST')return reply(405);
 if(!enabled.dispatch&&!enabled.worker)return reply(503);
 if(req.headers.get('content-type')!=='application/json')return reply(400);
 try{
 const raw=await readBounded(req.body,2048,AbortSignal.timeout(750));
 const r=await handle({body:Buffer.from(raw),role:req.headers.get('x-push-role'),timestamp:req.headers.get('x-push-timestamp'),id:req.headers.get('x-push-request-id'),signature:req.headers.get('x-push-signature')});
 return reply(r.status,r.body);
 }catch{return reply(503);}
});
