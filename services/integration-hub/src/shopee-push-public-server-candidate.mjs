// Dedicated public receiver entrypoint. Never import the private Hub application.
import {createServer} from 'node:http';
import {makeLivePushPublicHandler} from './shopee-push-live-public-candidate.mjs';
import {makePushCoreHttpsSender} from './shopee-push-core-https-candidate.mjs';
const port=Number(process.env.PORT??8080);
if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error('invalid_port');
const handle=makeLivePushPublicHandler({
 enabled:process.env.SHOPEE_PUSH_LIVE_SHADOW_ENABLED==='true',
 callbackUrl:process.env.SHOPEE_PUSH_CALLBACK_URL,
 partnerId:Number(process.env.SHOPEE_PUSH_PARTNER_ID),
 partnerKey:process.env.SHOPEE_PUSH_PARTNER_KEY,
 persistenceSecret:process.env.SHOPEE_PUSH_PERSISTENCE_SECRET,
 send:makePushCoreHttpsSender({endpoint:process.env.SHOPEE_PUSH_CORE_URL}),
});
const server=createServer({requestTimeout:5000,headersTimeout:4000,maxHeaderSize:8192},async(req,res)=>{
 try{
  const r=await handle(req);
  res.writeHead(r.status,{'cache-control':'no-store','connection':'close'});
  res.end(r.body);
 }catch{if(!res.headersSent)res.writeHead(503,{'connection':'close'});res.end();}
});
server.keepAliveTimeout=1000;
server.listen(port,'0.0.0.0',()=>console.log('push_receiver_listening'));
