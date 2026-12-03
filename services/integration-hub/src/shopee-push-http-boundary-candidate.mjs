// E2.2 transport candidate; never registered in production server.
import { performance } from 'node:perf_hooks';
const reply=status=>({status,body:''});
export function makePushHttpBoundary({enabled=false,receive,path,maxBytes=65536,budgetMs=2200}={}){
 const valid=typeof receive==='function'&&typeof path==='string'&&/^\/[A-Za-z0-9/_-]+$/.test(path)&&
 Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=1048576&&Number.isSafeInteger(budgetMs)&&budgetMs>0&&budgetMs<=2500;
 return async function handle(req){
  if(enabled!==true||!valid)return reply(503);
  if(req?.url!==path)return reply(404);
  if(req.method!=='POST')return reply(405);
  const headers=req.rawHeaders;
  if(!Array.isArray(headers)||headers.length%2!==0||headers.some(h=>typeof h!=='string'))return reply(400);
  const read=name=>{const a=[];for(let i=0;i<headers.length;i+=2)if(headers[i].toLowerCase()===name)a.push(headers[i+1]);return a;};
  const auth=read('authorization'),length=read('content-length'),encoding=read('content-encoding'),transfer=read('transfer-encoding');
  if(auth.length!==1||!/^[0-9a-fA-F]{64}$/.test(auth[0]))return reply(401);
  if(length.length>1||encoding.length>1||transfer.length>1||(length.length&&transfer.length))return reply(400);
  if(encoding.length&&encoding[0].toLowerCase()!=='identity')return reply(415);
  if(length.length&&!/^\d+$/.test(length[0]))return reply(400);
  if(length.length&&Number(length[0])>maxBytes)return reply(413);
  const start=performance.now();
  let timer,expired=false;
  const expiry=new Promise(resolve=>{timer=setTimeout(()=>{expired=true;resolve(reply(503));},budgetMs);});
  const work=async()=>{
   const chunks=[];let size=0;
   try{
    for await(const chunk of req){
     if(expired)return reply(503);
     if(!Buffer.isBuffer(chunk))return reply(400);
     size+=chunk.length;if(size>maxBytes)return reply(413);
     chunks.push(chunk);
    }
    if(length.length&&Number(length[0])!==size)return reply(400);
    if(expired||performance.now()-start>=budgetMs)return reply(503);
    const result=await receive({method:'POST',authorization:auth[0],rawBody:Buffer.concat(chunks,size),remainingHttpMs:()=>budgetMs-(performance.now()-start)});
    if(expired||performance.now()-start>=budgetMs)return reply(503);
    return result?.status===204&&result.body===''?reply(204):
      reply([400,401,405,413,422,503].includes(result?.status)?result.status:503);
   }catch{return reply(503);}
  };
  try{return await Promise.race([work(),expiry]);}finally{clearTimeout(timer);}
 };
}
