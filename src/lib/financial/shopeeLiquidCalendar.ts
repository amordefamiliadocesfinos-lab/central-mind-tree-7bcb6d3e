import {selectEscrowObservation,type EscrowForecastRecord} from './shopeeEscrowForecast.ts';
import type {ForecastRow} from './shopeeReceivablesPanorama';

// Each amount is the whole order escrow, not a residual after partial settlement.
// Only entirely open receivables enter the net forecast; others remain visible as review.
export function buildLiquidCalendar(rows:ForecastRow[],records:Record<string,EscrowForecastRecord>){
 const active=rows.filter(r=>r.open>0);
 if(new Set(active.map(r=>r.orderId)).size!==active.length)throw Error('Pedido duplicado no calendário.');
 const group=(list:ForecastRow[])=>{
  let nominal=0,net=0,covered=0,missing=0,review=0;
  for(const r of list){
   nominal+=r.open;
   if(r.open!==r.registered||r.paid!==0){review++;continue;}
   const observation=selectEscrowObservation(r.orderId,records);
   if(!observation){missing++;continue;}
   covered++;net+=observation.platformEscrowCents;
  }
  if(![nominal,net].every(Number.isSafeInteger))throw Error('Total fora da precisão suportada.');
  return {orders:list.length,nominal,net:covered?net:null,covered,missing,review};
 };
 const dates=[...new Set(active.map(r=>r.dueDate))].sort();
 const shops=[...new Map(active.map(r=>[r.shopId,r.shopName])).entries()].sort((a,b)=>a[1].localeCompare(b[1]));
 return {total:group(active),shops:shops.map(([id,name])=>({id,name,...group(active.filter(r=>r.shopId===id))})),
 dates:dates.map(date=>({date,...group(active.filter(r=>r.dueDate===date)),shops:shops.flatMap(([id,name])=>{const selected=active.filter(r=>r.dueDate===date&&r.shopId===id);return selected.length?[{id,name,...group(selected)}]:[];})}))};
}
