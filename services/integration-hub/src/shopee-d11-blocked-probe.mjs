// Optional bounded read, after the ordinary page. Never creates a ship or label claim.
import {getOrderDetail} from './connectors/shopee-protocol.mjs';
import {readLiveShopeeOauthConnection,upsertLiveShopeeOrderSnapshot,sha256Hex} from './core-bridge.mjs';
import {decryptShopeeToken} from './shopee-token-crypto.mjs';
import {prepareD11Observation} from './shopee-d11-official-observation.mjs';
export function createD11BlockedProbe({adapters,now=Date.now,getEnv=k=>process.env[k],readConnection=readLiveShopeeOauthConnection,
 decryptToken=decryptShopeeToken,detailOrders=getOrderDetail,persistSnapshot=upsertLiveShopeeOrderSnapshot,fetchImpl=globalThis.fetch}={}){
 return async ({accountId,leaseId,revision,deadline}={})=>{
  if(!Number.isFinite(deadline)||deadline-now()<16000||typeof adapters?.reserveBlocked!=='function')return false;
  const end=now()+12000,args={accountId,leaseId,revision};
  const left=()=>end-now(),timeout=()=>Math.max(1,Math.min(3000,left()));
  try{
   const s=await adapters.reserveBlocked({...args,remainingMs:timeout()});
   if(s?.status!=='reserved'||s.channel_account_id!==accountId||s.lease_id!==leaseId||s.revision!==revision||
      s.partner_id!==2047685||!Number.isSafeInteger(s.shop_id)||s.shop_id<1||!Number.isSafeInteger(s.history_cutoff)||
      !/^[A-Za-z0-9]{8,100}$/.test(s.order_sn??'')||!(Date.parse(s.expires_at)>end)||left()<5000)return false;
   const c=await readConnection({channel_account_id:accountId},{timeoutMs:timeout()});
   if(c?.ok!==true||Number(c.payload?.shop_id)!==s.shop_id||Number(c.payload?.partner_id)!==s.partner_id||
      !(Date.parse(c.payload?.access_token_expires_at)>now()+60000)||left()<4000)return false;
   const partnerKey=getEnv('SHOPEE_LIVE_PARTNER_KEY'),key=getEnv('SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY');
   if(!partnerKey||!key)return false;
   const accessToken=await decryptToken(c.payload.access_token_ciphertext,key);
   if(!accessToken||left()<4000)return false;
   const detail=await detailOrders({apiBaseUrl:'https://partner.shopeemobile.com',orderDetailPath:'/api/v2/order/get_order_detail',
    partnerId:s.partner_id,partnerKey,accessToken,shopId:s.shop_id,orderSnList:[s.order_sn],
    responseOptionalFields:['item_list','package_list','split_up','total_amount','pay_time','ship_by_date','payment_method','shipping_carrier'],
    fetchImpl:(url,init)=>fetchImpl(url,{...init,redirect:'error',signal:AbortSignal.timeout(timeout())})});
   const received=now(),p=prepareD11Observation(detail,{orderSn:s.order_sn,historyCutoff:s.history_cutoff},received);
   if(!p.ok||left()<2000)return false;
   const payload={...p.payload,request_id:p.requestId},hash=sha256Hex(JSON.stringify(payload));
   const raw=await persistSnapshot({channel_account_id:accountId,external_entity_id:s.order_sn,request_id:p.requestId,observed_at:new Date(received).toISOString(),payload,payload_hash:hash},{timeoutMs:timeout()});
   if(raw?.ok!==true||left()<500)return false;
   const done=await adapters.finishBlocked({...args,orderSn:s.order_sn,hash,remainingMs:timeout()});
   return done?.status==='recorded';
  }catch{return false;}
 };
}
