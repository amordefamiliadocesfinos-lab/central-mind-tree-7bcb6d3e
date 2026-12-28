// FIN-RC01-D: documented local-shop wallet transactions; strictly read-only.
import { signShopRequest } from '../../../supabase/functions/_shared/shopee-protocol.mjs';

export const SHOPEE_WALLET_ENDPOINT='/api/v2/payment/get_wallet_transaction_list';
export const WALLET_UNAVAILABLE_REASONS=Object.freeze(['provider_http','provider_rejected','response_invalid','page_invalid','row_invalid','duplicate_transaction','page_limit']);
const unavailable=reason=>({status:'unavailable',reason});
const HOST='https://partner.shopeemobile.com';
const PAGE_SIZE=100, MAX_PAGES=8, DAY=86400;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_FIELDS=new Set(['withdrawal_id','root_withdrawal_id','transaction_id']);
const ORDER=/^[A-Za-z0-9_-]{6,64}$/;
function validDay(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const d=new Date(value+'T00:00:00Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
export function walletDateRange(from,to){
  if(!validDay(from)||!validDay(to))return null;
  // Brazilian business days, the current pilot is southamerica-east1 / São Paulo (UTC-03).
  const fromTime=Date.parse(from+'T00:00:00-03:00')/1000,toTime=Date.parse(to+'T23:59:59-03:00')/1000;
  if(!Number.isSafeInteger(fromTime)||!Number.isSafeInteger(toTime)||fromTime>toTime||toTime-fromTime>=15*DAY)return null;
  return {fromTime,toTime};
}
const text=(v,max=100)=>typeof v==='string'&&v.length<=max?v:null;
const id=v=>typeof v==='string'&&/^\d{1,40}$/.test(v)&&!/^0+$/.test(v)?v:Number.isSafeInteger(v)&&v>0?String(v):null;
function cents(v){
 if(typeof v!=='number'&&typeof v!=='string')return null;
 if(typeof v==='string'&&!/^-?\d+(?:\.\d+)?$/.test(v))return null;
 const n=Number(v), c=Math.round(n*100);
 return Number.isSafeInteger(c)&&Math.abs(n*100-c)<1e-6?c:null;
}
// Official identifiers may exceed 2^53. Preserve their exact JSON decimal spelling.
export function parseWalletJson(raw){
 return JSON.parse(raw,(key,value,context)=>{
  if(ID_FIELDS.has(key)&&typeof value==='number'){
   if(typeof context?.source==='string'&&/^\d{1,40}$/.test(context.source))return context.source;
   if(Number.isSafeInteger(value))return String(value);
   throw Error('wallet_identifier_precision');
  }
  return value;
 });
}
const codes=new Map([['101','order_income'],['ESCROW_VERIFIED_ADD','order_income'],['102','order_charge'],['ESCROW_VERIFIED_MINUS','order_charge'],
 ['201','withdrawal_created'],['WITHDRAWAL_CREATED','withdrawal_created'],['WITHDRAW_CREATED','withdrawal_created'],['202','withdrawal_completed'],['WITHDRAWAL_COMPLETED','withdrawal_completed'],
 ['203','withdrawal_cancelled'],['WITHDRAWAL_CANCELLED','withdrawal_cancelled']]);
function normalizeTransaction(v,range){
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('wallet_row_invalid');
 const timestamp=v.create_time;
 const code=String(v.transaction_type??'').toUpperCase();
 const status=text(v.status,32);
 if(!Number.isSafeInteger(timestamp)||timestamp<range.fromTime||timestamp>range.toTime||!code||!status)throw Error('wallet_row_invalid');
 const kind=codes.get(code)||'other';
 const transactionId=id(v.transaction_id),withdrawalId=id(v.withdrawal_id),rootWithdrawalId=id(v.root_withdrawal_id);
 const amountCents=cents(v.amount),balanceCents=cents(v.current_balance);
 if(amountCents===null||(kind.startsWith('withdrawal_')&&!withdrawalId)||(kind==='order_income'&&!ORDER.test(v.order_sn??'')))throw Error('wallet_row_invalid');
 // Do not expose buyer names, free text, credentials or raw provider responses.
 return {transactionId,kind,transactionType:code.slice(0,64),status,createdAt:new Date(timestamp*1000).toISOString(),
  orderSn:ORDER.test(v.order_sn??'')?v.order_sn:null,withdrawalId,rootWithdrawalId,amountCents,balanceCents,
  moneyFlow:['MONEY_IN','MONEY_OUT'].includes(v.money_flow)?v.money_flow:null,walletType:text(v.wallet_type,64),transactionFeeCents:cents(v.transaction_fee)};
}
export function groupWalletWithdrawals(transactions){
 const groups=new Map();
 for(const row of transactions){
  if(!row.kind.startsWith('withdrawal_')||!row.withdrawalId)continue;
  const list=groups.get(row.withdrawalId)??[]; list.push(row); groups.set(row.withdrawalId,list);
 }
 return [...groups].map(([withdrawalId,events])=>{
  const created=events.filter(r=>r.kind==='withdrawal_created'),completed=events.filter(r=>r.kind==='withdrawal_completed'),cancelled=events.filter(r=>r.kind==='withdrawal_cancelled');
  const split=events.some(r=>r.rootWithdrawalId&&r.rootWithdrawalId!==withdrawalId);
  const createdEvent=created.length===1?created[0]:null,completedEvent=completed.length===1?completed[0]:null;
  const amountCents=createdEvent?Math.abs(createdEvent.amountCents):null;
  const paired=createdEvent&&completedEvent&&createdEvent.createdAt<=completedEvent.createdAt&&amountCents>0;
  const status=cancelled.length?'cancelled':split||created.length>1||completed.length>1?'needs_review':
   paired&&completedEvent.status==='COMPLETED'?'observed_completed':completed.length?'needs_review':'observed_created';
  return {withdrawalId,status,createdAt:createdEvent?.createdAt??null,completedAt:completedEvent?.createdAt??null,amountCents,rootWithdrawalId:events.find(r=>r.rootWithdrawalId)?.rootWithdrawalId??null,
   // Wallet API does not document bank destination or explicit per-withdrawal order membership.
   bankDestinationVerified:false,membershipVerified:false};
 }).sort((a,b)=>(b.createdAt??b.completedAt??'').localeCompare(a.createdAt??a.completedAt??''));
}
export async function readShopeeWalletEvidence({partnerId,partnerKey,accessToken,shopId,channelAccountId,from,to,signal,fetchImpl=globalThis.fetch}){
 const range=walletDateRange(from,to);
 if(!range||!UUID.test(channelAccountId??'')||!Number.isSafeInteger(partnerId)||partnerId<=0||!Number.isSafeInteger(shopId)||shopId<=0||!partnerKey||!accessToken)throw Error('wallet_request_invalid');
 const transactions=[],seen=new Map(),requestIds=[];
 for(let page=0;page<MAX_PAGES;page++){
  signal?.throwIfAborted();
  const signed=await signShopRequest({partnerId,partnerKey,path:SHOPEE_WALLET_ENDPOINT,accessToken,shopId});
  const url=new URL(SHOPEE_WALLET_ENDPOINT,HOST);
  for(const [key,value] of Object.entries({partner_id:partnerId,shop_id:shopId,timestamp:signed.timestamp,access_token:accessToken,sign:signed.sign,
    page_no:page,page_size:PAGE_SIZE,create_time_from:range.fromTime,create_time_to:range.toTime}))url.searchParams.set(key,String(value));
  const res=await fetchImpl(url,{method:'GET',headers:{Accept:'application/json'},redirect:'error',signal});
  if(!res?.ok)return unavailable('provider_http');
  const raw=await res.text();
  if(raw.length>2000000)return unavailable('response_invalid');
  let payload;try{payload=parseWalletJson(raw);}catch{return unavailable('response_invalid');}
  if(payload?.error)return unavailable('provider_rejected');
  if(!Array.isArray(payload?.response?.transaction_list)||typeof payload.response.more!=='boolean'||payload.response.transaction_list.length>PAGE_SIZE)return unavailable('response_invalid');
  const rows=payload.response.transaction_list;
  if(payload.response.more&&!rows.length)return unavailable('page_invalid');
  for(const row of rows){
   let normalized;try{normalized=normalizeTransaction(row,range);}catch{return unavailable('row_invalid');}
   if(normalized.transactionId){
    // The provider can repeat an identical movement at the page boundary.
    // Compare the complete sanitized financial observation, never just amount.
    const previous=seen.get(normalized.transactionId), fingerprint=JSON.stringify(normalized);
    if(previous!==undefined){
     if(previous!==fingerprint)return unavailable('duplicate_transaction');
     continue; // one identity, one observed event; do not count duplicates.
    }
    seen.set(normalized.transactionId,fingerprint);
   }
   transactions.push(normalized);
  }
  if(text(payload.request_id,120))requestIds.push(payload.request_id);
  if(!payload.response.more){
   const withdrawals=groupWalletWithdrawals(transactions);
   return {status:'wallet_observed_readonly',sourceEndpoint:SHOPEE_WALLET_ENDPOINT,channelAccountId,shopId,from,to,observedAt:new Date().toISOString(),requestIds,transactions,withdrawals,eligibleForBankWrite:false};
  }
 }
 return unavailable('page_limit'); // Never report an incomplete range as complete.
}
