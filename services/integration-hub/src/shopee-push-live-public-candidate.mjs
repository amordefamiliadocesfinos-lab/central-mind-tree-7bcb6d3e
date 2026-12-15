// E2.7 Live Shadow receiver candidate: separate public process, no commercial routes.
import {makePushHttpBoundary} from './shopee-push-http-boundary-candidate.mjs';
import {makeOrderStatusReceiver} from './shopee-push-order-status-candidate.mjs';
import {makeScopedPushClient} from './shopee-push-persistence-transport-candidate.mjs';
const path='/callbacks/shopee/order-status';
const reply=status=>({status,body:''});
export function makeLivePushPublicHandler({enabled=false,callbackUrl,partnerId,partnerKey,persistenceSecret,send,verifyProbeUntil,onVerifyProbe,wakeAfterCommit,onWake}={}){
 let valid=false;
 try{const u=new URL(callbackUrl);valid=u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname===path&&partnerId===2047685&&typeof partnerKey==='string'&&partnerKey.length>0&&typeof persistenceSecret==='string'&&persistenceSecret.length>0&&partnerKey!==persistenceSecret&&typeof send==='function';}catch{}
 const admitted=enabled===true&&valid;
 const persist=makeScopedPushClient({enabled:admitted,secret:persistenceSecret,send});
 const receive=makeOrderStatusReceiver({enabled:admitted,callbackUrl,partnerId,partnerKey,persist,verifyProbeUntil,onVerifyProbe,wakeAfterCommit,onWake});
 const boundary=makePushHttpBoundary({enabled:admitted,receive,path});
 return async req=>{
  if(req?.url==='/health'&&req.method==='GET')return reply(204);
  if(req?.url!==path)return reply(404);
  return boundary(req);
 };
}
