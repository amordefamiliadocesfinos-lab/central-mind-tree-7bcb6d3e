// FIN-RC01-D: management forecast, no new financial or economic calculation.
import {storedMoneyCents as moneyCents} from './manualMoney.ts';
export type ForecastReceipt={id:string;order_id:string|null;channel_account_id:string|null;due_date:string;value:string|number;value_paid:string|number;value_supplier_credit:string|number|null;value_historical_settlement:string|number|null;order:{id:string;order_number:string|null;channel:string;channel_account_id:string|null;status:string;operational_status:string|null;deleted_at:string|null}|null};
export type EconomicReview={id:string;order_id:string|null;prediction_snapshot_id:string;created_at:string};
export type ForecastPrediction={id:string;channel_account_id:string|null;marketplace:string};
export type ForecastShop={id:string;name:string;receipt_destination?:unknown};
export type ForecastRow={id:string;orderId:string;orderSn:string;shopId:string;shopName:string;dueDate:string;registered:number;open:number;paid:number;predictionLinked:boolean};
const dayValid=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T00:00:00Z'))&&new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date;
export function shopeeReceivablesPanorama(receipts:ForecastReceipt[],shops:ForecastShop[],reviews:EconomicReview[],predictions:ForecastPrediction[],today:string,until:string,shopFilter?:string){
 if(!dayValid(today)||!dayValid(until)||until<today)throw Error('Período inválido.');
 const names=new Map(shops.map(s=>[s.id,s.name])),ids=new Set<string>(),orders=new Set<string>();
 const byOrder=new Map<string,EconomicReview>();
 const predictionById=new Map(predictions.map(p=>[p.id,p]));
 for(const r of reviews){
  if(!r.order_id)continue;
  const old=byOrder.get(r.order_id);
  if(!old||r.created_at>old.created_at||(r.created_at===old.created_at&&r.id>old.id))byOrder.set(r.order_id,r);
 }
 const journeyRows:ForecastRow[]=[];let exceptions=0;
 const uniqueOrderCounts=new Map<string,number>();
 for(const r of receipts)if(r.order_id)uniqueOrderCounts.set(r.order_id,(uniqueOrderCounts.get(r.order_id)??0)+1);
 for(const r of receipts){
  if(shopFilter&&r.channel_account_id!==shopFilter)continue;
  if(ids.has(r.id))throw Error('Recebível duplicado na consulta.');ids.add(r.id);
  const o=r.order;
  const vals=[r.value,r.value_paid,r.value_supplier_credit??0,r.value_historical_settlement??0].map(moneyCents);
  if(!o||o.id!==r.order_id||o.channel!=='shopee'||!r.channel_account_id||o.channel_account_id!==r.channel_account_id||o.deleted_at||
   ['cancelado','cancelled','devolvido','refunded'].includes(o.status)||o.operational_status==='cancelled'||
   (uniqueOrderCounts.get(o.id)??0)!==1||orders.has(o.id)||!dayValid(r.due_date)||vals.some(v=>v===null)){exceptions++;continue;}
  const [registered,paid,credit,historical]=vals as number[];
  const open=registered-paid-credit-historical;if(!Number.isSafeInteger(open)||open<0||registered<=0){exceptions++;continue;}
  orders.add(o.id);if(r.due_date>until)continue;
  const rev=byOrder.get(o.id),p=rev?predictionById.get(rev.prediction_snapshot_id):undefined;
  journeyRows.push({id:r.id,orderId:o.id,orderSn:o.order_number||o.id,shopId:r.channel_account_id,shopName:names.get(r.channel_account_id)||'Loja não identificada',dueDate:r.due_date,registered,open,paid,
   predictionLinked:!!p&&p.channel_account_id===r.channel_account_id&&p.marketplace.toLowerCase()==='shopee'});
 }
 journeyRows.sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.orderSn.localeCompare(b.orderSn));
 const rows=journeyRows.filter(r=>r.open>0);
 const safeSum=(group:ForecastRow[])=>{const sum=group.reduce((s,r)=>s+r.open,0);if(!Number.isSafeInteger(sum))throw Error('Total fora da precisão suportada.');return sum;};
 const sumGroup=(g:ForecastRow[])=>({count:g.length,open:safeSum(g),linked:g.filter(r=>r.predictionLinked).length});
 const shopIds=new Map(shops.map(s=>[s.id,s.name]));for(const row of rows)if(!shopIds.has(row.shopId))shopIds.set(row.shopId,row.shopName);
 const byShop=[...shopIds].filter(([id])=>!shopFilter||id===shopFilter).map(([id,name])=>({id,name,...sumGroup(rows.filter(r=>r.shopId===id))}));
 const dates=Array.from(new Set(rows.map(r=>r.dueDate)));
 return {rows,journeyRows,exceptions,byShop,byDate:dates.map(date=>({date,...sumGroup(rows.filter(r=>r.dueDate===date))})),total:sumGroup(rows),overdue:sumGroup(rows.filter(r=>r.dueDate<today)),pendingEconomic:sumGroup(rows.filter(r=>!r.predictionLinked))};
}

