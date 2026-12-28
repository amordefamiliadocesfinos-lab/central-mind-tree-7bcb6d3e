// Observed platform forecast is distinct from receivable balance and bank cash.
import type {ShopeeEscrowScreenObservation} from './shopeeEscrowScreen';
export type EscrowForecastRecord={status:'observed';observation:ShopeeEscrowScreenObservation}|{status:'unavailable'};
export type EscrowForecastRow={orderId:string;open:number;registered:number};
export const ESCROW_BATCH_LIMIT=50;
const cents=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function selectEscrowObservation(orderId:string,records:Record<string,EscrowForecastRecord>){
 const r=records[orderId];
 if(r?.status!=='observed'||r.observation.status!=='escrow_observed_not_settled'||r.observation.orderId!==orderId||
  !cents(r.observation.platformEscrowCents)||!cents(r.observation.commercialGrossCents)||!Number.isFinite(Date.parse(r.observation.observedAt)))return null;
 return r.observation;
}
export function summarizeEscrowForecast(rows:EscrowForecastRow[],records:Record<string,EscrowForecastRecord>,knownB1:Record<string,number|null>={}){
 const active=rows.filter(r=>r.open>0);
 if(new Set(active.map(r=>r.orderId)).size!==active.length)throw Error('Pedido duplicado na previsão.');
 let observed=0,official=0,registered=0,different=0,partialBalance=0,costCovered=0,unavailable=0,notConsulted=0;
 for(const r of active){
  const o=selectEscrowObservation(r.orderId,records);
  if(!o){if(records[r.orderId]?.status==='unavailable')unavailable++;else notConsulted++;continue;}
  observed++;official+=o.platformEscrowCents;registered+=o.commercialGrossCents;if(o.platformEscrowCents!==o.commercialGrossCents)different++;
  const b1=knownB1[r.orderId];if(typeof b1==='number'&&Number.isFinite(b1)&&b1>=0){partialBalance+=o.platformEscrowCents-Math.round(b1*100);costCovered++;}
 }
 if(![official,registered,partialBalance].every(Number.isSafeInteger))throw Error('Total fora da precisão suportada.');
 return {total:active.length,observed,unavailable,notConsulted,official:observed?official:null,registered:observed?registered:null,difference:observed?official-registered:null,different,partialBalance:costCovered?partialBalance:null,costCovered};
}
/** A bounded, read-only observation batch; callers explicitly choose order IDs.
 * Retain per-order failures and never turn them into zero or confirmed payout. */
export async function readEscrowForecastBatch(orderIds:string[],read:(id:string,signal:AbortSignal)=>Promise<ShopeeEscrowScreenObservation|null>,
 signal:AbortSignal,onResult:(id:string,record:EscrowForecastRecord)=>void){
 const ids=Array.from(new Set(orderIds)).slice(0,ESCROW_BATCH_LIMIT);
 for(let i=0;i<ids.length;i+=3){
  if(signal.aborted)return;
  await Promise.all(ids.slice(i,i+3).map(async id=>{
   let r:EscrowForecastRecord={status:'unavailable'};
   try{const o=await read(id,AbortSignal.any([signal,AbortSignal.timeout(15000)]));if(o?.orderId===id&&o.status==='escrow_observed_not_settled'&&cents(o.platformEscrowCents)&&cents(o.commercialGrossCents)&&Number.isFinite(Date.parse(o.observedAt)))r={status:'observed',observation:o};}
   catch{/* individual provider unavailable */}
   if(!signal.aborted)onResult(id,r);
  }));
 }
}

export const MANAGEMENT_TARGET_PCT=30;
export type EscrowMarginSignal={state:'below_target'|'at_or_above_partial'|'zero_net'|'unavailable';netCents:number|null;balanceCents:number|null;marginPct:number|null};
// Screening signal only: official escrow less known reference B1, before other costs.
export function escrowMarginSignal(orderId:string,records:Record<string,EscrowForecastRecord>,b1:number|null|undefined):EscrowMarginSignal{
 const o=selectEscrowObservation(orderId,records);
 if(!o)return {state:'unavailable',netCents:null,balanceCents:null,marginPct:null};
 const net=o.platformEscrowCents;
 const known=typeof b1==='number'&&Number.isFinite(b1)&&b1>=0&&Number.isSafeInteger(Math.round(b1*100));
 const balance=known?net-Math.round(b1!*100):null;
 if(net===0)return {state:'zero_net',netCents:net,balanceCents:balance,marginPct:null};
 if(balance===null)return {state:'unavailable',netCents:net,balanceCents:null,marginPct:null};
 const ratio=balance/net;
 return {state:ratio<MANAGEMENT_TARGET_PCT/100?'below_target':'at_or_above_partial',netCents:net,balanceCents:balance,marginPct:ratio*100};
}

// Distance to the target in cents, only for comparable B1 references.
// A screening amount, not a loss, price change, or fully realized margin.
export function escrowMarginGapCents(signal:EscrowMarginSignal,b1Complete:boolean):number|null{
 if(!b1Complete)return null;
 return marginTargetDistanceCents(signal.netCents,signal.balanceCents);
}
export function marginTargetDistanceCents(netCents:number|null,balanceCents:number|null):number|null{
 if(netCents===null||netCents<=0||!Number.isSafeInteger(netCents)||balanceCents===null||!Number.isSafeInteger(balanceCents))return null;
 // Split quotient and remainder to avoid an unsafe scaled integer.
 const target=Math.floor(netCents/100)*MANAGEMENT_TARGET_PCT+Math.ceil((netCents%100)*MANAGEMENT_TARGET_PCT/100);
 const result=Math.max(0,target-balanceCents);
 return Number.isSafeInteger(result)?result:null;
}

// Never starve a failed or later order behind the first 50.
// Unconsulted first, then failed, then oldest-attempted observations.
export function planEscrowBatch(orderIds:string[],records:Record<string,EscrowForecastRecord>,attempts:Record<string,number>={}){
 const ids=[...new Set(orderIds)];
 const pending=ids.filter(id=>!records[id]);
 const failed=ids.filter(id=>records[id]?.status==='unavailable');
 const pool=pending.length?pending:failed.length?failed:ids;
 const mode=pending.length?'pending':failed.length?'retry':'refresh';
 return {mode,ids:pool.sort((a,b)=>(attempts[a]??0)-(attempts[b]??0)).slice(0,ESCROW_BATCH_LIMIT)};
}
