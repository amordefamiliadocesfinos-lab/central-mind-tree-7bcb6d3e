import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {BUSINESS_FINANCIAL_CONTEXT_ID,scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {
  DISPATCH_CATEGORY_NAME, attributedDispatchPaid, dispatchPeriodPaid, financialMonth,
  type DispatchAllocation, type DispatchAttribution, type DispatchEntry, type DispatchMovement,
} from '@/lib/economic-engine/b4Dispatch';

const db=supabase as any;
const entryFields='id,order_id,value:value::text,value_paid:value_paid::text';
const linkFields='id,financial_entry_id,order_id,allocated_value:allocated_value::text';
const attributionFields='id,financial_entry_id';
const movementFields='id,entry_id,value:value::text,movement_date';

export async function readDispatchCategoryIds(signal?:AbortSignal) {
  const categories=await readFinancialPages<{id:string}>((from,to)=>scopeBusinessQuery(
    db.from('financial_categories').select('id',{count:'exact'}))
    .eq('type','pagar').ilike('name',DISPATCH_CATEGORY_NAME).order('id').range(from,to),signal);
  return categories.map(c=>c.id);
}

// Shared by the order detail and management view; the month is a cash
// reference, never an allocation to an order.
export async function readDispatchMovements(categoryIds:string[], period:{start:string;end:string}, signal?:AbortSignal) {
  return readFinancialPages<DispatchMovement>((from,to)=>scopeBusinessQuery(db.from('financial_movements')
    .select(movementFields+',expense:financial_entries!financial_movements_entry_id_fkey!inner(id)',{count:'exact'}))
    .eq('expense.context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
    .eq('expense.type','pagar').eq('expense.lifecycle_status','active').in('expense.category_id',categoryIds)
    .is('expense.purchase_order_id',null).is('expense.external_freight_purchase_order_id',null)
    .gte('movement_date',period.start).lt('movement_date',period.end).order('id').range(from,to),signal);
}

export async function readDispatchPeriodCost(date:string,signal?:AbortSignal) {
  const period=financialMonth(date);
  if(!period) throw Error('Mês inválido');
  const categoryIds=await readDispatchCategoryIds(signal);
  const movements=categoryIds.length?await readDispatchMovements(categoryIds,period,signal):[];
  return {configured:categoryIds.length>0,period,periodPaid:dispatchPeriodPaid(movements,period),movementCount:movements.length};
}

export async function readOrderDispatchCost(orderId:string, date:string|null, signal?:AbortSignal) {
  const period=financialMonth(date);
  const categoryIds=await readDispatchCategoryIds(signal);
  if (!categoryIds.length) return {configured:false,period,periodPaid:null,...attributedDispatchPaid(orderId,[],[],[],[])};

  const applicable=(q:any)=>scopeBusinessQuery(q).eq('type','pagar').eq('lifecycle_status','active')
    .in('category_id',categoryIds).is('purchase_order_id',null).is('external_freight_purchase_order_id',null);
  const [direct, ownedLinks, periodMovements]=await Promise.all([
    readFinancialPages<DispatchEntry>((from,to)=>applicable(db.from('financial_entries').select(entryFields,{count:'exact'}))
      .eq('order_id',orderId).order('id').range(from,to),signal),
    readFinancialPages<DispatchAllocation>((from,to)=>db.from('financial_order_links').select(linkFields,{count:'exact'})
      .eq('order_id',orderId).order('id').range(from,to),signal),
    period?readDispatchMovements(categoryIds,period,signal):Promise.resolve([]),
  ]);

  const entries=new Map(direct.map(e=>[e.id,e]));
  const linkedIds=[...new Set(ownedLinks.map(l=>l.financial_entry_id))].filter(id=>!entries.has(id));
  for(let i=0;i<linkedIds.length;i+=50){
    const chunk=linkedIds.slice(i,i+50);
    for(const entry of await readFinancialPages<DispatchEntry>((from,to)=>applicable(db.from('financial_entries').select(entryFields,{count:'exact'}))
      .in('id',chunk).order('id').range(from,to),signal)) entries.set(entry.id,entry);
  }
  const ids=[...entries.keys()], movements:DispatchMovement[]=[], links:DispatchAllocation[]=[], attributions:DispatchAttribution[]=[];
  for(let i=0;i<ids.length;i+=50){
    const chunk=ids.slice(i,i+50);
    const [m,l,a]=await Promise.all([
      readFinancialPages<DispatchMovement>((from,to)=>scopeBusinessQuery(db.from('financial_movements').select(movementFields,{count:'exact'}))
        .in('entry_id',chunk).order('id').range(from,to),signal),
      readFinancialPages<DispatchAllocation>((from,to)=>db.from('financial_order_links').select(linkFields,{count:'exact'})
        .in('financial_entry_id',chunk).order('id').range(from,to),signal),
      readFinancialPages<DispatchAttribution>((from,to)=>db.from('economic_financial_attributions').select(attributionFields,{count:'exact'})
        .in('financial_entry_id',chunk).order('id').range(from,to),signal),
    ]);
    movements.push(...m);links.push(...l);attributions.push(...a);
  }
  if (ownedLinks.some(l=>entries.has(l.financial_entry_id)&&
      !links.some(a=>a.id===l.id&&a.order_id===orderId&&String(a.allocated_value)===String(l.allocated_value)))) {
    throw Error('Os vínculos financeiros mudaram durante a leitura. Consulte novamente.');
  }
  return {configured:true,period,periodPaid:period?dispatchPeriodPaid(periodMovements,period):null,
    ...attributedDispatchPaid(orderId,[...entries.values()],movements,links,attributions)};
}

export function useOrderDispatchCost(orderId:string,date:string|null,destination:string|null) {
  return useQuery({queryKey:['order-dispatch-b4',orderId,date,destination],
    queryFn:({signal})=>readOrderDispatchCost(orderId,date,signal), refetchOnWindowFocus:true});
}
