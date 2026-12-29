// FIN-RC01-E1: projection of existing economic references onto an evidenced
// net revenue. No cost model, database write, pricing change or bank posting.
import {selectEscrowObservation,marginTargetDistanceCents,type EscrowForecastRecord} from './shopeeEscrowForecast.ts';
import type {JourneyRow} from './shopeeManagementJourney';
import type {RefEstimate} from '../economic-engine/shopeeOrderEconomicReference';
import type {MarginPriority} from './shopeeMarginPriority';

export type AdditionalBlock='B4'|'B6'|'B7'|'B8'|'B9';
export type AdditionalCost={cents:number|null;nature:'reference'|'registered'|'pending';label:string};
export type AdditionalCosts=Record<AdditionalBlock,AdditionalCost>;
export type MarginBasis='forecast'|'received';
export type EconomicLine={block:string;cents:number|null;label:string;nature:'reference'|'registered'|'pending'|'embedded'};
export type ExtendedMarginPriority=MarginPriority&{lines:EconomicLine[];capitalCents:number|null;additionalCount:number;knownSubtotalCents:number|null;knownBalanceCents:number|null;knownGapCents:number|null;basis:MarginBasis;baseComplete:boolean;productName?:string|null};
export const pendingCost=(label:string):AdditionalCost=>({cents:null,nature:'pending',label});
export const emptyAdditional=():AdditionalCosts=>({
 B4:pendingCost('Deslocamento/frete sem atribuição apurada'),
 B6:pendingCost('Atribuições financeiras externas não comprovadas'),
 B7:pendingCost('Ocorrências com custo financeiro não comprovado'),
 B8:pendingCost('Estrutura mensal não apurada para este pedido'),
 B9:pendingCost('Capital mensal não apurado')
});
const isCents=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const known=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const toCents=(v:unknown)=>known(v)&&Number.isSafeInteger(Math.round(v*100))?Math.round(v*100):null;
export function expandMarginPriority(rows:JourneyRow[],records:Record<string,EscrowForecastRecord>,refs:Record<string,RefEstimate>,additional:Record<string,AdditionalCosts>,basis:MarginBasis):ExtendedMarginPriority[]{
 const cohort=basis==='forecast'?rows.filter(r=>r.open>0):rows.filter(r=>r.open===0&&r.bankState==='documented'&&r.action==='closed'&&r.payoutState==='linked'&&r.bankAmount===r.payoutAmount&&r.bankAmount===r.paid&&isCents(r.bankAmount)&&r.paid>0);
 if(new Set(cohort.map(r=>r.orderId)).size!==cohort.length)throw Error('Pedido duplicado na rentabilidade.');
 return cohort.map(row=>{
  const ref=refs[row.orderId],extra=additional[row.orderId]??emptyAdditional();
  const observed=selectEscrowObservation(row.orderId,records);
  // Full order escrow cannot be used as the remaining net of a partially paid order.
  const netCents=basis==='received'?row.bankAmount:row.paid===0&&row.open===row.registered?observed?.platformEscrowCents??null:null;
  const values=[ref?.b1Known,ref?.b2b3?.b2.known,ref?.b2b3?.b3.known];
  const names=['Aquisição/produção · referência atual','Apresentação · referência','Preparação · referência'];
  const completeBlocks=[ref?.b1Complete,ref?.b2b3?.b2.complete,ref?.b2b3?.b3.complete];
  const base: EconomicLine[]=values.map((v,i)=>({block:'B'+(i+1),cents:toCents(v),label:names[i]+(known(v)?(completeBlocks[i]?' · referência completa':' · referência parcial'):' · pendente'),nature:known(v)?'reference':'pending'}));
  const extras=(['B4','B6','B7','B8','B9'] as const).map(block=>({block,cents:isCents(extra[block].cents)?extra[block].cents:null,label:extra[block].label,nature:extra[block].nature}));
  const lines=[...base,extras[0],{block:'B5',cents:null,label:netCents===null?'Líquido oficial/conciliado ausente':'Já incorporado ao líquido; não descontar novamente',nature:netCents===null?'pending' as const:'embedded' as const},...extras.slice(1)];
  const included=extras.filter(e=>e.block!=='B9'&&e.cents!==null);
  // B9 is opportunity cost, not another financial expense: keep separate
  // until the official B6/B9 methodology establishes a nonoverlapping basis.
  const baseCost=values.every(known)?Math.round(values.reduce((n,v)=>n+v!,0)*100):null;
  const total=baseCost===null?null:baseCost+included.reduce((n,e)=>n+e.cents!,0);
  // This is deliberately NOT the comparable B1–B3+ margin. Show the
  // evidenced subtotal even if one base block is missing, so the manager
  // can see a known-cost excess without claiming final profit.
  const portions=values.filter(known);
  const knownRaw=portions.length||included.length?Math.round(portions.reduce((n,v)=>n+v,0)*100)+included.reduce((n,e)=>n+e.cents!,0):null;
  const knownSubtotalCents=knownRaw!==null&&isCents(knownRaw)?knownRaw:null;
  const knownBalance=netCents!==null&&knownSubtotalCents!==null?netCents-knownSubtotalCents:null;
  const knownBalanceCents=knownBalance!==null&&Number.isSafeInteger(knownBalance)?knownBalance:null;
  const knownGapCents=marginTargetDistanceCents(netCents,knownBalanceCents);

  const costCents=total!==null&&isCents(total)?total:null;
  const balance=netCents!==null&&costCents!==null?netCents-costCents:null;
  const balanceCents=balance!==null&&Number.isSafeInteger(balance)?balance:null;
  const marginPct=netCents!==null&&netCents>0&&balanceCents!==null?balanceCents/netCents*100:null;
  const gapCents=marginTargetDistanceCents(netCents,balanceCents);
  const missing=lines.filter(l=>l.nature==='pending').map(l=>l.block);
  if(netCents===null)missing.unshift(basis==='received'?'Crédito conciliado':'Escrow integral');
  const state=netCents===0?'zero_net':marginPct===null||gapCents===null?'unavailable':balanceCents!<0?'negative':gapCents>0?'below':'at_or_above';
  const baseComplete=!!(ref?.b1Complete&&ref.b2b3?.b2.complete&&ref.b2b3.b3.complete&&baseCost!==null);
  // All B1–3 still refer to current reference costs, not actual lot costs.
  // The extended ranking never claims final realised profit.
  return {row,state,netCents,costCents,balanceCents,marginPct,gapCents,complete:false,missing,presentation:ref?.b2b3?.singlePresentation??null,productName:ref?.presentationProductName??null,lines,capitalCents:isCents(extra.B9.cents)?extra.B9.cents:null,additionalCount:included.length,knownSubtotalCents,knownBalanceCents,knownGapCents,basis,baseComplete};
 });
}

// Same B4 allocations as the existing cross-channel pool. Never recalculate the
// denominator from only the Shopee selection, nor invent a route or assign the
// common month's entire expense to a single order.
export function exactDispatchReference(
 reports:readonly {month:string;report:{month:{rows:readonly {id:string;amountCents:number|null}[]};routeGroups:readonly {routeId:string;pool:{rows:readonly {id:string;amountCents:number|null}[]}}[]}}[],orderId:string
):{cents:number|null;periods:string[]}{
 const months=new Set<string>(),values:number[]=[],periods:string[]=[];
 for(const p of reports){
  if(months.has(p.month))throw Error('Competência B4 repetida.');months.add(p.month);
  const buckets=[p.report.month,...p.report.routeGroups.map(g=>g.pool)];
  if(new Set(p.report.routeGroups.map(g=>g.routeId)).size!==p.report.routeGroups.length)throw Error('Rota B4 repetida.');
  for(const b of buckets){
   const selected=b.rows.filter(r=>r.id===orderId);
   if(selected.length>1)throw Error('Pedido repetido em um pool B4.');
   if(selected.length&&isCents(selected[0].amountCents)){values.push(selected[0].amountCents);if(!periods.includes(p.month))periods.push(p.month);}
  }
 }
 const cents=values.reduce((n,v)=>n+v,0);
 return {cents:values.length&&isCents(cents)?cents:null,periods};
}

/** Evidence totals do not depend on cost coverage; margin comparisons still do. */
export const incompleteCostAlert=(row:ExtendedMarginPriority)=>row.costCents===null&&row.knownBalanceCents!==null&&row.knownBalanceCents<0;
export const incompleteTargetAlert=(row:ExtendedMarginPriority)=>row.costCents===null&&row.knownGapCents!==null&&row.knownGapCents>0;
export function summarizeKnownEvidence(rows:ExtendedMarginPriority[]){
 const sum=(values:number[])=>{const t=values.reduce((n,v)=>n+v,0);if(!Number.isSafeInteger(t))throw Error('Total fora da precisão suportada.');return values.length?t:null;};
 const net=rows.flatMap(r=>r.netCents!==null?[r.netCents]:[]);
 const alerts=rows.filter(incompleteCostAlert),targetAlerts=rows.filter(incompleteTargetAlert);
 return {revenueCents:sum(net),revenueCount:net.length,incompleteAlerts:alerts.length,knownExcess:sum(alerts.map(r=>-r.knownBalanceCents!)),incompleteTargetAlerts:targetAlerts.length,knownTargetGap:sum(targetAlerts.map(r=>r.knownGapCents!))};
}

