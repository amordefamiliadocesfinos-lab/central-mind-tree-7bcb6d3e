// Dedicated public receiver entrypoint. Never import the private Hub application.
import {createServer} from 'node:http';
import {createHmac, timingSafeEqual} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {makeLivePushPublicHandler} from './shopee-push-live-public-candidate.mjs';
import {makePushCoreHttpsSender} from './shopee-push-core-https-candidate.mjs';
import {makePushWakeSender} from './shopee-push-wake-candidate.mjs';
const port=Number(process.env.PORT??8080);
if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error('invalid_port');
const callbackPath='/callbacks/shopee/order-status';
const callbackUrl=process.env.SHOPEE_PUSH_CALLBACK_URL;
const partnerKey=process.env.SHOPEE_PUSH_PARTNER_KEY;
const liveEnabled=process.env.SHOPEE_PUSH_LIVE_SHADOW_ENABLED==='true';
const diagnostic=process.env.SHOPEE_PUSH_VERIFY_DIAGNOSTIC_UNTIL;
const diagnosticUntil=Date.parse(diagnostic);
if(diagnostic && (liveEnabled || !partnerKey || !callbackUrl ||
  !Number.isFinite(diagnosticUntil) || diagnosticUntil > Date.now()+15*60_000)){
 throw Error('invalid_push_verify_diagnostic_configuration');
}

// Save may perform a second technical Verify after Live ingress is ready.
 // Keep this window independent of the earlier diagnostic-only mode.
const liveVerify=process.env.SHOPEE_PUSH_LIVE_VERIFY_UNTIL;
const liveVerifyUntil=liveVerify===undefined?undefined:Date.parse(liveVerify);
if(liveVerify!==undefined && (!liveEnabled || diagnostic ||
  !Number.isFinite(liveVerifyUntil) || liveVerifyUntil > Date.now()+15*60_000)){
 throw Error('invalid_push_live_verify_configuration');
}

// The temporary Verify window accepts only the signed technical probe, never an order event.
async function inspectVerify(req){
 if(req.method!=='POST')return {status:405,body:''};
 if(Date.now()>=diagnosticUntil)return {status:503,body:''};
 const started=performance.now();
 let length=0;
 const chunks=[];
 for await(const chunk of req){
  length+=chunk.length;
  if(length>4096 || performance.now()-started>1500 || Date.now()>=diagnosticUntil){
   return {status:413,body:''};
  }
  chunks.push(chunk);
 }
 const body=Buffer.concat(chunks,length);
 const auth=req.headersDistinct.authorization??[];
 const validFormat=auth.length===1 && /^[0-9a-f]{64}$/i.test(auth[0]);
 const signatureValid=validFormat && timingSafeEqual(
  createHmac('sha256',partnerKey).update(callbackUrl+'|').update(body).digest(),
  Buffer.from(auth[0],'hex'),
 );
 let shape='empty', code=null, hasData=false, hasShopId=false, hasTimestamp=false;
 if(length){
  shape='non_json';
  try{
   const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));
   shape=parsed!==null && typeof parsed==='object' && !Array.isArray(parsed)?'object':'other_json';
   if(shape==='object'){
    if(Number.isInteger(parsed.code) && parsed.code>=0 && parsed.code<=255)code=parsed.code;
    hasData=Object.hasOwn(parsed,'data');
    hasShopId=Object.hasOwn(parsed,'shop_id');
    hasTimestamp=Object.hasOwn(parsed,'timestamp');
   }
  }catch{}
 }
 const headerNames=['authorization','content-type','content-length','transfer-encoding','content-encoding']
  .filter(name=>Object.hasOwn(req.headersDistinct,name));
 console.log(JSON.stringify({event:'shopee_verify_diagnostic',method:'POST',headerNames,
  length,shape,code,hasData,hasShopId,hasTimestamp,signatureValid,
  elapsedMs:Math.round(performance.now()-started)}));
 const verifiedProbe=signatureValid && code===0 && hasData && !hasShopId && !hasTimestamp;
 return {status:verifiedProbe && Date.now()<diagnosticUntil ? 204 : 422,body:''};
}

const wakeEnabled=process.env.SHOPEE_PUSH_WAKE_ENABLED==='true';
const wakeAfterCommit=wakeEnabled ? makePushWakeSender() : undefined;
const handle=makeLivePushPublicHandler({
 enabled:liveEnabled,
 wakeAfterCommit,
 onWake:metadata=>console.log(JSON.stringify(metadata)),
 verifyProbeUntil:liveVerifyUntil,
 onVerifyProbe:metadata=>console.log(JSON.stringify(metadata)),
 callbackUrl:process.env.SHOPEE_PUSH_CALLBACK_URL,
 partnerId:Number(process.env.SHOPEE_PUSH_PARTNER_ID),
 partnerKey:process.env.SHOPEE_PUSH_PARTNER_KEY,
 persistenceSecret:process.env.SHOPEE_PUSH_PERSISTENCE_SECRET,
 send:makePushCoreHttpsSender({endpoint:process.env.SHOPEE_PUSH_CORE_URL}),
});
const server=createServer({requestTimeout:5000,headersTimeout:4000,maxHeaderSize:8192},async(req,res)=>{
 try{
  const r=await (diagnostic && req.url===callbackPath ? inspectVerify(req) : handle(req));
  res.writeHead(r.status,{'cache-control':'no-store','connection':'close'});
  res.end(r.body);
 }catch{if(!res.headersSent)res.writeHead(503,{'connection':'close'});res.end();}
});
server.keepAliveTimeout=1000;
server.listen(port,'0.0.0.0',()=>console.log('push_receiver_listening'));
