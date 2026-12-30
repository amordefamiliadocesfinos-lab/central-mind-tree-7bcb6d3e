import {moneyCents,allocateMonthlyStructure,type RevenueOrder} from './b8Monthly.ts';
import {calculateB9CapitalCost} from './b9.ts';
export type CapitalSummary={stockPurchase:unknown;stockEstimate:unknown;productionPositions?:number;productionPartialLaborPositions?:number;stockProductionEstimate?:unknown;stockPositions:number;stockRegistered:number;sealedPositions:number;purchasePositions:number;estimatePositions:number;missingPositions:number;receivables:unknown;receivableCount:number;suppliers:unknown;supplierCount:number;receivableReview:number;supplierReview:number;receivableReviewValue:unknown;supplierReviewValue:unknown};
export type CapitalDay={date:string;observedAt:string;summary:CapitalSummary};
export type CapitalPolicy={driver:'commercial_revenue';monthlyRatePercent:number|null;operatingReserve:number|null};
const dateMs=(s:string)=>{const n=Date.parse(s+'T00:00:00Z');return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s?n:NaN;};
const count=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0;
const signedRound=(a:bigint,b:bigint)=>{const n=a<0n?-a:a;const result=(n+b/2n)/b*(a<0n?-1n:1n);if(result>BigInt(Number.MAX_SAFE_INTEGER)||result<BigInt(Number.MIN_SAFE_INTEGER))throw Error('Capital fora do intervalo seguro.');return Number(result);};
export function normalizeCapitalPolicy(p:unknown):CapitalPolicy|null{
 if(!p||typeof p!=='object')return null;const d=p as CapitalPolicy;
 if(d.driver!=='commercial_revenue'||(d.monthlyRatePercent!==null&&(!Number.isFinite(d.monthlyRatePercent)||d.monthlyRatePercent<0||d.monthlyRatePercent>100||!/^\d+(?:\.\d{1,4})?$/.test(String(d.monthlyRatePercent))))||(d.operatingReserve!==null&&(moneyCents(d.operatingReserve)===null||d.operatingReserve>1e9)))return null;
 return d;
}
export function capitalPosition(s:CapitalSummary,reserveCents=0){
 const purchase=moneyCents(s.stockPurchase),estimate=moneyCents(s.stockEstimate),receivables=moneyCents(s.receivables),suppliers=moneyCents(s.suppliers);
 const productionEstimate=s.stockProductionEstimate===undefined?0:moneyCents(s.stockProductionEstimate);
 if(!count(s.productionPartialLaborPositions??0)||(s.productionPartialLaborPositions??0)>(s.productionPositions??0)||!count(s.productionPositions??0)||(s.productionPositions??0)>s.estimatePositions||productionEstimate===null||estimate===null||productionEstimate>estimate)throw Error('Referência de fabricação inválida.');
 const moneyInputs=[purchase,estimate,receivables,suppliers,moneyCents(s.receivableReviewValue),moneyCents(s.supplierReviewValue)];
 const counts=[s.stockPositions,s.stockRegistered,s.sealedPositions,s.purchasePositions,s.estimatePositions,s.missingPositions,s.receivableCount,s.supplierCount,s.receivableReview,s.supplierReview];
 if(moneyInputs.some(x=>x===null)||counts.some(x=>!count(x))||s.stockPositions!==s.purchasePositions+s.estimatePositions+s.missingPositions||s.sealedPositions>s.stockPositions||!count(reserveCents))throw Error('Posição de capital inválida.');
 const stock=purchase!+estimate!,net=stock+receivables!-suppliers!+reserveCents;
 if(!Number.isSafeInteger(stock)||!Number.isSafeInteger(net))throw Error('Valor fora do limite seguro.');
 return {purchase:purchase!,estimate:estimate!,stock,receivables:receivables!,suppliers:suppliers!,reserve:reserveCents,net,complete:(s.stockRegistered>0||s.stockPositions>0)&&s.missingPositions===0&&(s.productionPartialLaborPositions??0)===0&&s.receivableReview===0&&s.supplierReview===0};
}
export function monthlyCapital(days:CapitalDay[],policy:CapitalPolicy|null,period:{start:string;end:string},today:string){
 const start=dateMs(period.start),end=dateMs(period.end),now=dateMs(today),len=(end-start)/86400000;
 if(!Number.isInteger(len)||len<28||len>31||!Number.isFinite(now)||start>now)throw Error('Competência inválida.');
 if(policy&&!normalizeCapitalPolicy(policy))throw Error('Política de capital inválida.');
 const reserve=policy?.operatingReserve===null||policy?.operatingReserve===undefined?0:moneyCents(policy.operatingReserve)!;
 if(new Set(days.map(d=>d.date)).size!==days.length)throw Error('Dia de capital duplicado.');
 const rows=days.map(d=>{const date=dateMs(d.date);if(!Number.isFinite(date)||date<start||date>=end||date>now||!Number.isFinite(Date.parse(d.observedAt)))throw Error('Posição fora da competência.');return {...d,position:capitalPosition(d.summary,reserve)};}).sort((a,b)=>a.date.localeCompare(b.date));
 const elapsed=Math.min(len,Math.floor((now-start)/86400000)+1),completeDays=rows.filter(r=>r.position.complete).length;
 const average=rows.length?signedRound(rows.reduce((a,b)=>a+BigInt(b.position.net),0n),BigInt(rows.length)):null;
 const complete=now>=end&&rows.length===len&&completeDays===len;
 const rate=policy?.monthlyRatePercent;
 const amount=average!==null&&rate!==null&&rate!==undefined?calculateB9CapitalCost({capitalBaseValue:Math.max(0,average)/100,monthlyRatePct:rate}):null;
 const indicative=amount!==null&&Number.isSafeInteger(Math.round(amount*100))?Math.round((amount+Number.EPSILON)*100):null;
 return {rows,latest:rows.at(-1)??null,elapsed,daysInMonth:len,observedDays:rows.length,completeDays,average,complete,indicative,monthlyCost:complete?indicative:null};
}
export function allocateCapital(cost:number|null,orders:RevenueOrder[]){return allocateMonthlyStructure(cost,orders);}
