// G6.5.4 isolated candidate. One optional read inside an existing D11 lease.
// No runtime registration, lease acquisition, refresh, Raw/order writer or effect.
import {comparePushHintDetail} from './shopee-push-selection-hint-candidate.mjs';
import {getOrderDetail,parseShopeeError} from './connectors/shopee-protocol.mjs';
import {readLiveShopeeOauthConnection} from './core-bridge.mjs';
import {decryptShopeeToken} from './shopee-token-crypto.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST=/^[A-Za-z0-9_.:-]{1,160}$/;
const fields=['eventKey','accountId','shopId','partnerId','orderSn','status','updateTime'];
const result=code=>({code,shadow:true,ordersWritten:0,effects:0,pollingRequired:true});
export function makeDirectedReadCandidate({enabled=false,reserve,readScope,finish,now=Date.now,
 readConnection=readLiveShopeeOauthConnection,decryptToken=decryptShopeeToken,getEnv=k=>process.env[k],
 fetchImpl=globalThis.fetch}={}){
 return async ({hint,leaseId,deadline}={})=>{
  if(enabled!==true||[reserve,readScope,finish].some(f=>typeof f!=='function'))return result('directed_disabled');
  if(comparePushHintDetail(hint,null).code==='hint_invalid'||!UUID.test(leaseId??'')||
    !Number.isSafeInteger(hint.generation)||hint.generation<0||!Number.isSafeInteger(hint.policyRevision)||hint.policyRevision<1||
    !Number.isFinite(deadline)||deadline<=now()+6000)return result('directed_invalid_scope');
  const args={eventKey:hint.eventKey,leaseId,policyRevision:hint.policyRevision,generation:hint.generation};
  const valid=s=>s?.leaseId===leaseId&&s.policyRevision===hint.policyRevision&&s.generation===hint.generation&&
   fields.every(k=>s.event?.[k]===hint[k])&&s.event?.dispatchState==='dispatched'&&s.event?.code===3&&s.event?.schemaVersion===1&&
   Number.isFinite(Date.parse(s.leaseStartedAt))&&Date.parse(s.leaseStartedAt)<=now()&&
   Date.parse(s.expiresAt)>now()+1000&&deadline>now()+1000;
  let reserved=false;
  try{
   const s=await reserve(args);
   if(!valid(s))return result('directed_not_reserved');
   reserved=true;
   const same=async()=>{const v=await readScope(args);return valid(v)&&v.leaseStartedAt===s.leaseStartedAt&&v.expiresAt===s.expiresAt;};
   const record=async code=>{
    if(!await same())return result('directed_scope_changed');
    return result(await finish({...args,code})===true?code:'directed_receipt_unconfirmed');
   };
   if(!await same())return result('directed_scope_changed');
   const c=await readConnection({channel_account_id:hint.accountId},{timeoutMs:Math.max(1,Math.min(5000,deadline-now()))});
   if(c?.ok!==true||Number(c.payload?.shop_id)!==hint.shopId||Number(c.payload?.partner_id)!==hint.partnerId||
    !(Date.parse(c.payload?.access_token_expires_at)>now()+60000))return await record('read_unconfirmed');
   const partnerKey=getEnv('SHOPEE_LIVE_PARTNER_KEY'),cryptoKey=getEnv('SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY');
   if(!partnerKey||!cryptoKey)return await record('read_unconfirmed');
   const accessToken=await decryptToken(c.payload.access_token_ciphertext,cryptoKey);
   if(!accessToken||!await same())return result('directed_scope_changed');
   const budget=Math.min(5000,deadline-now()-1000,Date.parse(s.expiresAt)-now()-1000);
   if(budget<=0)return await record('read_unconfirmed');
   const signal=AbortSignal.timeout(budget);
   let d;
   try{
    d=await getOrderDetail({apiBaseUrl:'https://partner.shopeemobile.com',orderDetailPath:'/api/v2/order/get_order_detail',
     partnerId:hint.partnerId,shopId:hint.shopId,partnerKey,accessToken,orderSnList:[hint.orderSn],
     fetchImpl:async(url,init)=>{
      if(signal.aborted||url.origin!=='https://partner.shopeemobile.com'||url.pathname!=='/api/v2/order/get_order_detail'||!await same()||signal.aborted)throw Error('scope_changed');
      return fetchImpl(url,{...init,method:'GET',redirect:'error',signal});
     }});
   }catch{return await record('read_unconfirmed');}
   if(signal.aborted)return await record('read_unconfirmed');
   const rows=d?.payload?.response?.order_list;
   if(d?.response?.ok!==true||parseShopeeError(d?.payload)||typeof d?.payload?.request_id!=='string'||!REQUEST.test(d.payload.request_id)||!Array.isArray(rows)||rows.length!==1)return await record('detail_unconfirmed');
   const o=rows[0];
   const c2=comparePushHintDetail(hint,{accountId:hint.accountId,shopId:hint.shopId,partnerId:hint.partnerId,orderSn:o?.order_sn,status:o?.order_status,updateTime:o?.update_time});
   return await record(c2.code==='hint_invalid'?'detail_unconfirmed':c2.code);
  }catch{return result(reserved?'directed_receipt_unconfirmed':'directed_reservation_unconfirmed');}
 };
}
