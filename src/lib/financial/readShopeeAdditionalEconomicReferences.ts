// FIN-RC01-E1. Consume existing whole-cohort economic readers, then select
// exact order identities. No new driver, snapshot, cost configuration or write.
import {supabase} from '@/integrations/supabase/client';
import {BUSINESS_FINANCIAL_CONTEXT_ID,scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {readDispatchCategoryIds} from '@/hooks/useOrderDispatchCost';
import {readDispatchHybrid} from '@/hooks/useDispatchHybrid';
import {readStructuralMonthly} from '@/hooks/useStructuralMonthly';
import {readCapitalMonthly} from '@/hooks/useCapitalMonthly';
import {allocateCapital} from '@/lib/economic-engine/b9Monthly';
import {logisticsEvidence,reviewCostAttributions,attributedOrderCost,type CostAttribution} from '@/lib/financial/commercialEvidence';
import {ORDER_LOGISTICS_EXPENSE_MARKER} from '@/lib/financial/orderLogisticsExpense';
import {storedMoneyCents as moneyCents} from '@/lib/financial/manualMoney';
import {emptyAdditional,pendingCost,exactDispatchReference,type AdditionalCosts} from './shopeeExtendedMargin';
import type {ForecastReceipt} from './shopeeReceivablesPanorama';

const monthOf=(v:unknown)=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])-\d{2}/.test(v)?v.slice(0,7):null;
const localMonth=(v:string)=>Number.isFinite(Date.parse(v))?new Date(v).toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7):null;
const unique=(values:(string|null|undefined)[])=>[...new Set(values.filter((v):v is string=>!!v))];
const knownCents=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const moneyReference=(v:number)=>Number.isFinite(v)&&v>=0&&knownCents(Math.round(v*100))?Math.round(v*100):null;
const safeAdd=(values:number[])=>values.length&&knownCents(values.reduce((n,v)=>n+v,0))?values.reduce((n,v)=>n+v,0):null;
type Order={id:string;order_date:string;channel:string;channel_account_id:string|null;operational_status:string;deleted_at:string|null};
type DirectExpense={id:string;order_id:string;value:string|number;value_paid:string|number;category_id:string|null;notes:string|null;purchase_order_id:string|null;external_freight_purchase_order_id:string|null;platform_id:string|null;channel_account_id:string|null;import_source:string|null};
type Attribution=CostAttribution&{financial_entry:(NonNullable<CostAttribution['financial_entry']>&{context_id:string;category_id:string|null;platform_id:string|null;channel_account_id:string|null;import_source:string|null})|null};
const isMarker=(notes:string|null|undefined)=>!!notes?.toLowerCase().includes(ORDER_LOGISTICS_EXPENSE_MARKER.toLowerCase());
const db=supabase as any;

export type EconomicOrderIdentity={orderId:string;channel:string;shopId:string|null};
export async function readShopeeAdditionalEconomicReferences(receipts:ForecastReceipt[],today:string,signal:AbortSignal):Promise<Record<string,AdditionalCosts>>{
 return readOrderAdditionalEconomicReferences(receipts.filter(r=>!!r.order_id&&!!r.channel_account_id).map(r=>({orderId:r.order_id!,channel:'shopee',shopId:r.channel_account_id})),today,signal);
}
export async function readOrderAdditionalEconomicReferences(receipts:EconomicOrderIdentity[],today:string,signal:AbortSignal):Promise<Record<string,AdditionalCosts>>{
 const all=<T extends {id:string},>(q:()=>any)=>readFinancialPages<T>((a,b)=>q().order('id').range(a,b).abortSignal(signal),signal);
 const byIds=async<T extends {id:string},>(ids:string[],q:(chunk:string[])=>any)=>{const rows:T[]=[];for(let i=0;i<ids.length;i+=50){signal.throwIfAborted();rows.push(...await all<T>(()=>q(ids.slice(i,i+50))));}return rows;};
 const wanted=new Map<string,EconomicOrderIdentity>(),ambiguous=new Set<string>();
 for(const r of receipts){if(!r.orderId||!r.channel||(['shopee','mercado_livre'].includes(r.channel)&&!r.shopId))continue;const prior=wanted.get(r.orderId);if(prior&&(prior.channel!==r.channel||prior.shopId!==r.shopId))ambiguous.add(r.orderId);wanted.set(r.orderId,r);}
 for(const id of ambiguous)wanted.delete(id);
 const result:Record<string,AdditionalCosts>=Object.fromEntries([...wanted.keys()].map(id=>[id,emptyAdditional()]));
 if(!wanted.size)return result;
 const orders=(await byIds<Order>([...wanted.keys()],c=>db.from('orders').select('id,order_date,channel,channel_account_id,operational_status,deleted_at',{count:'exact'}).in('id',c))).filter(o=>!o.deleted_at&&o.channel===wanted.get(o.id)?.channel&&o.channel_account_id===wanted.get(o.id)?.shopId);
 const ids=orders.map(o=>o.id);
 const validIds=new Set(ids);
 const finalized=orders.filter(o=>o.operational_status==='finalized');
 const currentMonth=monthOf(today);
 const bound=(months:(string|null)[])=>unique(months).filter(m=>currentMonth!==null&&m<=currentMonth).sort().reverse().slice(0,4);

 // B4: source expenses by economic period and the existing 30/70 policy;
 // never recalculate using only the receipt cohort or the date of payment.
 const b4=async()=>{
  const finalizedIds=finalized.map(o=>o.id);
  const [separations,stops,direct,categoryIds]=await Promise.all([
   byIds<{id:string;order_id:string;finalized_at:string}>(finalizedIds,c=>db.from('order_separation').select('id,order_id,finalized_at',{count:'exact'}).eq('separation_status','finalized').in('order_id',c)),
   byIds<{id:string;order_id:string;delivered_at:string}>(ids,c=>db.from('delivery_stops').select('id,order_id,delivered_at',{count:'exact'}).not('delivered_at','is',null).in('order_id',c)),
   byIds<DirectExpense>(ids,c=>scopeBusinessQuery(db.from('financial_entries').select('id,order_id,value:value::text,value_paid:value_paid::text,category_id,notes,purchase_order_id,external_freight_purchase_order_id,platform_id,channel_account_id,import_source',{count:'exact'})).eq('type','pagar').eq('lifecycle_status','active').in('order_id',c)),
   readDispatchCategoryIds(signal)
  ]);
  const eligibleDirect=direct.filter(e=>validIds.has(e.order_id)&&(isMarker(e.notes)||!!e.category_id&&categoryIds.includes(e.category_id)));
  const directIds=eligibleDirect.map(e=>e.id);
  const [links,attrs,routeLinks]=await Promise.all([
   byIds<{id:string;financial_entry_id:string}>(directIds,c=>db.from('financial_order_links').select('id,financial_entry_id',{count:'exact'}).in('financial_entry_id',c)),
   byIds<{id:string;financial_entry_id:string}>(directIds,c=>db.from('economic_financial_attributions').select('id,financial_entry_id',{count:'exact'}).in('financial_entry_id',c)),
   byIds<{id:string;financial_entry_id:string}>(directIds,c=>db.from('economic_dispatch_route_sources').select('id,financial_entry_id',{count:'exact'}).in('financial_entry_id',c))
  ]);
  const linked=new Set([...links,...attrs,...routeLinks].map(e=>e.financial_entry_id));
  const months=bound([...finalized.map(o=>monthOf(o.order_date)),...separations.map(o=>localMonth(o.finalized_at)),...stops.map(o=>localMonth(o.delivered_at))]);
  const reports: {month:string;report:NonNullable<Awaited<ReturnType<typeof readDispatchHybrid>>['report']>}[]=[];
  let missingMonth=false;
  for(const month of months){signal.throwIfAborted();try{const d=await readDispatchHybrid(month,signal);if(d.report&&d.configured)reports.push({month,report:d.report});else missingMonth=true;}catch{signal.throwIfAborted();missingMonth=true;}}
  for(const o of orders){
   const costs=eligibleDirect.filter(e=>e.order_id===o.id);
   // FIN-F17 is an external logistics obligation, not an official Shopee
   // deduction. Any same entry already linked against a route/other block stays review-only.
   const markerCount=costs.filter(e=>isMarker(e.notes)).length;
   const validDirect=markerCount<=1&&costs.every(e=>!linked.has(e.id)&&!e.purchase_order_id&&!e.external_freight_purchase_order_id&&moneyCents(e.value)!==null&&moneyCents(e.value_paid)!==null&&(o.channel!=='mercado_livre'||e.platform_id===null&&e.channel_account_id===null&&!/marketplace|mercado.?livre|mercado.?pago|repasse/i.test(e.import_source??'')));
   const f=validDirect?logisticsEvidence(costs.map(e=>({...e,value:Number(e.value),value_paid:Number(e.value_paid)}))):null;
   const directCents=f?moneyReference(f.cost):null;
   const dispatch=exactDispatchReference(reports,o.id);
   const values=[directCents,dispatch.cents].filter(knownCents);
   const cents=safeAdd(values);
   if(cents===null){result[o.id].B4=pendingCost(costs.length&&!validDirect?'Obrigações logísticas vinculadas exigem revisão':missingMonth?'Fonte do rateio mensal não disponível':'Sem atribuição de frete/deslocamento disponível para o pedido');continue;}
   result[o.id].B4={cents,nature:dispatch.cents!==null?'reference':'registered',label:[
    directCents!==null?'Frete/deslocamento direto registrado':'Sem custo direto apurado',
    dispatch.cents!==null?'rateio gerencial existente ('+dispatch.periods.join(', ')+')':'sem rateio gerencial disponível',
    (!validDirect||missingMonth)?'outras fontes pendentes':'cobertura parcial'
   ].join(' · ')};
  }
 };

 // B6/B7: take all sibling allocations for each source, not merely the target
 // order. Reuse finance's review and signed-cost resolver. Recoveries or
 // marketplace-related obligations may be in official net already: review only.
 const financial=async()=>{
  const fields='id,order_id,block,subcategory,effect,allocated_value:allocated_value::text,financial_entry_id,incident_id,financial_entry:financial_entries(value:value::text,type,lifecycle_status,notes,context_id,category_id,platform_id,channel_account_id,import_source),incident:operational_incidents(id,source_type,source_id)';
  const target=await byIds<Attribution>(ids,c=>db.from('economic_financial_attributions').select(fields,{count:'exact'}).in('order_id',c));
  if(!target.length)return;
  const siblings=await byIds<Attribution>(unique(target.map(r=>r.financial_entry_id)),c=>db.from('economic_financial_attributions').select(fields,{count:'exact'}).in('financial_entry_id',c));
  if(target.some(r=>!siblings.some(s=>s.id===r.id&&s.order_id===r.order_id&&String(s.allocated_value)===String(r.allocated_value)&&s.effect===r.effect)))throw Error('Atribuições alteradas durante a consulta.');
  const categories=await readDispatchCategoryIds(signal);
  const logisticsIds=unique(siblings.filter(r=>isMarker(r.financial_entry?.notes)||categories.includes(r.financial_entry?.category_id??'')).map(r=>r.financial_entry_id));
  const reviewed=reviewCostAttributions(siblings,logisticsIds);
  for(const o of orders)for(const block of ['B6','B7'] as const){
   const matches=reviewed.filter(r=>r.row.order_id===o.id&&r.row.block===block);
   if(!matches.length)continue;
   // Costs must be the independently recorded outgoing obligation. Do not
   // assume a provider adjustment/recovery is separate from escrow.
   const independent=matches.every(r=>{
    const e=(r.row as Attribution).financial_entry;
    return r.eligible&&r.row.effect==='COST'&&e?.context_id===BUSINESS_FINANCIAL_CONTEXT_ID&&e.platform_id===null&&e.channel_account_id===null&&!/marketplace|shopee|mercado.?livre|mercado.?pago|repasse/i.test(e.import_source??'');
   });
   const value=independent?attributedOrderCost(siblings,logisticsIds,o.id,block):null;
   const cents=value?moneyReference(value.amount):null;
   result[o.id][block]=cents!==null?{cents,nature:'registered',label:'Atribuição de despesa externa registrada · cobertura parcial'}:pendingCost('Atribuição financeira/ocorrência a revisar; possível sobreposição ao líquido');
  }
 };

 // B8/B9: reuse the full commercial-revenue denominator and official policy.
 // An open competence cannot yield a final B9 cost; calling the existing B9
 // reader for the current month would capture a position, so do not call it.
 const structure=async()=>{
  const months=bound(finalized.map(o=>monthOf(o.order_date)));
  for(const month of months){
   signal.throwIfAborted();
   const selected=finalized.filter(o=>monthOf(o.order_date)===month);
   let structural:Awaited<ReturnType<typeof readStructuralMonthly>>;
   try{structural=await readStructuralMonthly(month,signal);}catch{signal.throwIfAborted();for(const o of selected)result[o.id].B8=pendingCost('Fonte estrutural mensal indisponível');continue;}
   for(const o of selected){
    const row=structural.report?.rows.find(r=>r.id===o.id&&r.channel===o.channel);
    if(row&&knownCents(row.amountCents))result[o.id].B8={cents:row.amountCents,nature:'reference',label:'Estrutura mensal por receita comercial · '+month+' · referência gerencial, não custo realizado'};
    else result[o.id].B8=pendingCost('Estrutura mensal ou base de receita não completou o rateio');
    if(month===currentMonth)result[o.id].B9=pendingCost('Competência aberta; capital médio mensal ainda não homologado');
   }
   if(month===currentMonth||!structural.report)continue;
   try{
    const capital=await readCapitalMonthly(month,signal);
    const allocation=capital.report.monthlyCost!==null?allocateCapital(capital.report.monthlyCost,structural.report.rows):null;
    for(const o of selected){
     const row=allocation?.rows.find(r=>r.id===o.id&&r.channel===o.channel);
     result[o.id].B9=row&&knownCents(row.amountCents)?{cents:row.amountCents,nature:'reference',label:'Capital mensal apurado pelo motor · apresentado separado de B6'}:pendingCost('Capital médio, taxa ou base comercial ainda incompletos');
    }
   }catch{signal.throwIfAborted();for(const o of selected)result[o.id].B9=pendingCost('Fonte de capital indisponível');}
  }
 };
 // Isolate supplemental errors: no one missing monthly/financial reader erases B1–B3.
 await Promise.allSettled([
  b4().catch(()=>{signal.throwIfAborted();for(const o of orders)result[o.id].B4=pendingCost('Fonte logística indisponível ou inconsistente');}),
  financial().catch(()=>{signal.throwIfAborted();for(const o of orders){result[o.id].B6=pendingCost('Fonte financeira indisponível ou inconsistente');result[o.id].B7=pendingCost('Fonte de ocorrências indisponível ou inconsistente');}}),
  structure().catch(()=>{signal.throwIfAborted();for(const o of orders){result[o.id].B8=pendingCost('Fonte estrutural indisponível ou inconsistente');result[o.id].B9=pendingCost('Fonte de capital indisponível ou inconsistente');}})
 ]);
 signal.throwIfAborted();
 return result;
}
