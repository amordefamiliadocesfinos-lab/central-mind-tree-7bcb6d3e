import {createServer} from 'node:http';
import {makePrivatePushRuntime} from './shopee-push-private-runtime-candidate.mjs';
const role=process.env.SHOPEE_PUSH_RUNTIME_ROLE;
const enabled=process.env.SHOPEE_PUSH_RUNTIME_ENABLED==='true';
const port=Number(process.env.PORT??8080);
if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error('invalid_port');
const handle=makePrivatePushRuntime({role,enabled,maxClaims:Number(process.env.SHOPEE_PUSH_DISPATCH_MAX_CLAIMS??1),observe:record=>console.log(JSON.stringify(record)),secret:process.env.SHOPEE_PUSH_RUNTIME_SECRET,
 wakeConfig:role==='worker'&&process.env.SHOPEE_D11_PUSH_WAKE_ENABLED==='true'?{
 project:process.env.SHOPEE_PUSH_TASKS_PROJECT,region:process.env.SHOPEE_PUSH_TASKS_REGION,queue:process.env.SHOPEE_PUSH_TASKS_QUEUE,
 workerUrl:process.env.SHOPEE_D11_PUSH_WAKE_URL,invokerEmail:process.env.SHOPEE_D11_PUSH_WAKE_INVOKER}:null,queueConfig:{
 project:process.env.SHOPEE_PUSH_TASKS_PROJECT,region:process.env.SHOPEE_PUSH_TASKS_REGION,queue:process.env.SHOPEE_PUSH_TASKS_QUEUE,
 workerUrl:process.env.SHOPEE_PUSH_WORKER_URL,invokerEmail:process.env.SHOPEE_PUSH_TASKS_INVOKER
}});
createServer({requestTimeout:5000,headersTimeout:4000,maxHeaderSize:8192},async(req,res)=>{
 try{
  let size=0;const chunks=[];for await(const c of req){size+=c.length;if(size>1024){res.writeHead(413,{'connection':'close'});res.end();return;}chunks.push(c);}
  const status=await handle({method:req.method,url:req.url,headers:req.headers,body:Buffer.concat(chunks,size)});
  res.writeHead(status,{'cache-control':'no-store','connection':'close'});res.end();
 }catch{if(!res.headersSent)res.writeHead(503,{'connection':'close'});res.end();}
}).listen(port,'0.0.0.0',()=>console.log('push_private_runtime_listening'));
