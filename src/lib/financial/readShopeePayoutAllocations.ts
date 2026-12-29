// Sanitized persisted allocation readback; financial writes are explicit owner actions only.
import {supabase} from '@/integrations/supabase/client';
export type AllocationPart={orderId:string;receiptId:string;orderSn:string;forecastCents:number;netCents:number;movementId:string};
export type AllocationGroup={groupId:string;shopId:string;payout:string;sourceMovementId:string;bankDate:string;account:string;creditCents:number;residualCents:number;allocatedCents:number;state:'documented'|'review';method?:'automatic'|'owner';orders:AllocationPart[]};
const text=(x:unknown):x is string=>typeof x==='string'&&x.length>0;
const cents=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const date=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x));
function isAllocationGroup(v:unknown):v is AllocationGroup{
 if(!v||typeof v!=='object')return false;const g=v as AllocationGroup;
 if(!text(g.groupId)||!text(g.shopId)||!text(g.payout)||!text(g.sourceMovementId)||!date(g.bankDate)||!text(g.account)||
 !cents(g.creditCents)||!cents(g.residualCents)||!cents(g.allocatedCents)||g.creditCents!==g.residualCents+g.allocatedCents||
 !['documented','review'].includes(g.state)||!Array.isArray(g.orders)||!g.orders.length)return false;
 return g.orders.every(o=>text(o.orderId)&&text(o.receiptId)&&text(o.orderSn)&&text(o.movementId)&&cents(o.forecastCents)&&cents(o.netCents)&&o.netCents>0&&o.netCents<=o.forecastCents)&&
 new Set(g.orders.map(o=>o.orderId)).size===g.orders.length&&g.orders.reduce((n,o)=>n+o.netCents,0)===g.allocatedCents;
}
export async function readPayoutAllocations(shopIds:string[],from:string|null,to:string|null,orderIds:string[]|null,signal:AbortSignal){
 if(!shopIds.length||orderIds?.length===0)return [];
 const db=supabase as any;
 const orderChunks=orderIds?Array.from({length:Math.ceil(orderIds.length/500)},(_,i)=>orderIds.slice(i*500,i*500+500)):[null];
 const all=new Map<string,AllocationGroup>();
 for(const ids of orderChunks){
  const {data,error}=await db.rpc('fin_rc01_payout_readback_v1',{p_shop_ids:shopIds,p_from:from,p_to:to,p_order_ids:ids}).abortSignal(signal);
  if(error||signal.aborted||!Array.isArray(data)||!data.every(isAllocationGroup))throw Error('Leitura das baixas rateadas indisponível.');
  for(const g of data){const old=all.get(g.groupId);if(old&&JSON.stringify(old)!==JSON.stringify(g))throw Error('Alocação alterada durante consulta.');all.set(g.groupId,g);}
 }
 return [...all.values()];
}
export async function ownerCanConfirmPayout(signal:AbortSignal){
 const {data,error}=await (supabase as any).rpc('fin_rc01_owner_can_confirm_v1').abortSignal(signal);
 return !error&&data===true;
}


export type AutoPayoutStatus={shopId:string;enabled:boolean;lastCheckedAt:string|null;status:'ok'|'idle'|'requires_review'|'unavailable'|null;summary:{applied?:number;review?:number}|null};
export async function readAutoPayoutStatus(shopIds:string[],signal:AbortSignal):Promise<AutoPayoutStatus[]|null>{
 const {data,error}=await (supabase as any).rpc('fin_rc01_auto_status_v1',{p_shop_ids:shopIds}).abortSignal(signal);
 if(error||signal.aborted||!Array.isArray(data)||!data.every((r:any)=>text(r.shopId)&&typeof r.enabled==='boolean'))return null;
 return data;
}
