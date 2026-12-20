import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readDispatchCategoryIds} from './useOrderDispatchCost';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {ORDER_LOGISTICS_EXPENSE_MARKER} from '@/lib/financial/orderLogisticsExpense';
import {orderLogisticsEvidence,type LogisticsEntry,type LogisticsMovement} from '@/lib/financial/orderLogisticsEvidence';
const db=supabase as any;
export async function readOrderLogisticsEvidence(orderId:string,signal?:AbortSignal){
 const dispatchCategories=await readDispatchCategoryIds(signal);
 const entries=await readFinancialPages<LogisticsEntry>((from,to)=>{
  let query=scopeBusinessQuery(db.from('financial_entries').select('id,order_id,value,value_paid,is_conciliated,payment_date,created_at',{count:'exact'})).eq('type','pagar').eq('lifecycle_status','active').eq('order_id',orderId).ilike('notes','%'+ORDER_LOGISTICS_EXPENSE_MARKER+'%');
  if(dispatchCategories.length) query=query.or('category_id.is.null,category_id.not.in.('+dispatchCategories.join(',')+')');
  return query.order('id').range(from,to);
 },signal);
 const movements:LogisticsMovement[]=[],shared:string[]=[];
 for(const e of entries){
  const [m,l,a]=await Promise.all([
   readFinancialPages<LogisticsMovement>((from,to)=>scopeBusinessQuery(db.from('financial_movements').select('id,entry_id,value',{count:'exact'})).eq('entry_id',e.id).order('id').range(from,to),signal),
   readFinancialPages<any>((from,to)=>db.from('financial_order_links').select('id,financial_entry_id',{count:'exact'}).eq('financial_entry_id',e.id).order('id').range(from,to),signal),
   readFinancialPages<any>((from,to)=>db.from('economic_financial_attributions').select('id,financial_entry_id',{count:'exact'}).eq('financial_entry_id',e.id).order('id').range(from,to),signal)
  ]);
  movements.push(...m);if(l.length||a.length)shared.push(e.id);
 }
 return {entries,evidence:orderLogisticsEvidence(orderId,entries,movements,shared)};
}
export function useOrderLogisticsEvidence(orderId:string){
 const [state,setState]=useState<{key:string;data:Awaited<ReturnType<typeof readOrderLogisticsEvidence>>;error:string|null}>({key:'',data:null,error:null});
 useEffect(()=>{const controller=new AbortController();readOrderLogisticsEvidence(orderId,controller.signal).then(data=>{if(!controller.signal.aborted)setState({key:orderId,data,error:null});}).catch(e=>{if(!controller.signal.aborted)setState({key:orderId,data:null,error:e?.message??'Consulta incompleta'});});return()=>controller.abort();},[orderId]);
 return {loading:state.key!==orderId,data:state.key===orderId?state.data:null,error:state.key===orderId?state.error:null};
}
