import {selectEscrowObservation,marginTargetDistanceCents,type EscrowForecastRecord} from './shopeeEscrowForecast.ts';
import type {ForecastRow} from './shopeeReceivablesPanorama';
import type {RefEstimate} from '../economic-engine/shopeeOrderEconomicReference';
type Costs=Pick<RefEstimate,'b1Known'|'b1Complete'|'b2b3'>;
export type PriorityState='negative'|'below'|'at_or_above'|'zero_net'|'unavailable';
export type MarginPriority={row:ForecastRow;state:PriorityState;netCents:number|null;costCents:number|null;balanceCents:number|null;marginPct:number|null;gapCents:number|null;complete:boolean;missing:string[];presentation:{id:string;name:string;productId:string}|null};
const known=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
export function buildMarginPriority(rows:ForecastRow[],records:Record<string,EscrowForecastRecord>,refs:Record<string,Costs>){
 const active=rows.filter(r=>r.open>0);
 if(new Set(active.map(r=>r.orderId)).size!==active.length)throw Error('Pedido duplicado na prioridade de margem.');
 return active.map((row):MarginPriority=>{
  const ref=refs[row.orderId],o=selectEscrowObservation(row.orderId,records);
  const values=[ref?.b1Known,ref?.b2b3?.b2.known,ref?.b2b3?.b3.known],missing=values.flatMap((v,i)=>known(v)?[]:['B'+(i+1)]);
  if(!o)missing.unshift('Escrow');
  // Round the combined reference cost once; preserve sub-cent native amounts before summing.
  const totalCost=values.every(known)?Math.round(values.reduce((sum,v)=>sum+v!,0)*100):null;
  const costCents=totalCost!==null&&Number.isSafeInteger(totalCost)?totalCost:null;
  const netCents=o?.platformEscrowCents??null,balanceCents=netCents!==null&&costCents!==null?netCents-costCents:null;
  const validBalance=balanceCents!==null&&Number.isSafeInteger(balanceCents)?balanceCents:null;
  const marginPct=netCents!==null&&netCents>0&&validBalance!==null?validBalance/netCents*100:null;
  const gapCents=marginTargetDistanceCents(netCents,validBalance);
  const state=netCents===0?'zero_net':marginPct===null||gapCents===null?'unavailable':validBalance!<0?'negative':gapCents>0?'below':'at_or_above';
  const complete=!!(ref?.b1Complete&&ref.b2b3?.b2.complete&&ref.b2b3.b3.complete&&costCents!==null);
  return {row,state,netCents,costCents,balanceCents:validBalance,marginPct,gapCents,complete,missing,presentation:ref?.b2b3?.singlePresentation??null};
 });
}
export function summarizeMarginPriority(rows:MarginPriority[]){
 const sum=(nums:number[])=>{const result=nums.reduce((a,b)=>a+b,0);if(!Number.isSafeInteger(result))throw Error('Total fora da precisão suportada.');return result;};
 // A zero net is a separate exception, not a percentage. Weighted comparisons
 // include only positive escrow and known portions of the three blocks.
 const comparable=rows.filter(r=>r.marginPct!==null&&r.gapCents!==null);
 const net=sum(comparable.map(r=>r.netCents!)),balance=sum(comparable.map(r=>r.balanceCents!));
 const group={orders:rows.length,comparable:comparable.length,complete:comparable.filter(r=>r.complete).length,negative:rows.filter(r=>r.state==='negative').length,below:rows.filter(r=>r.state==='below').length,atOrAbove:rows.filter(r=>r.state==='at_or_above').length,zero:rows.filter(r=>r.state==='zero_net').length,missing:rows.filter(r=>r.state==='unavailable').length,net:comparable.length?net:null,balance:comparable.length?balance:null,marginPct:net>0?balance/net*100:null,gap:comparable.length?sum(comparable.map(r=>r.gapCents??0)):null};
 return group;
}
export function groupMarginPriority(rows:MarginPriority[]){
 const shops=new Map<string,MarginPriority[]>(),presentations=new Map<string,MarginPriority[]>();
 for(const r of rows){
  const shop=r.row.shopId;
  shops.set(shop,[...(shops.get(shop)??[]),r]);
  if(r.presentation){const key=JSON.stringify([shop,r.presentation.id]);presentations.set(key,[...(presentations.get(key)??[]),r]);}
 }
 const rank=(a:{gap:number|null;name:string},b:{gap:number|null;name:string})=>(b.gap??-1)-(a.gap??-1)||a.name.localeCompare(b.name);
 return {shops:[...shops].map(([id,list])=>({id,name:list[0].row.shopName,...summarizeMarginPriority(list)})).sort(rank),
  presentations:[...presentations].map(([key,list])=>({key,shopId:list[0].row.shopId,shopName:list[0].row.shopName,presentationId:list[0].presentation!.id,name:list[0].presentation!.name,...summarizeMarginPriority(list)})).sort(rank),
  unattributed:rows.filter(r=>!r.presentation).length};
}
