import { supabase } from '@/integrations/supabase/client';
import { loadContextPosition, type ContextPositionSource } from './contextPosition';
// Candidate consumer; not called by the production route before the context schema
// and all financial consumers are migrated. RLS remains the authorization authority.
export function readSelectedContextPosition(contextId:string,today:string,signal?:AbortSignal){
 const db=supabase as any;
 const applySignal=(query:any)=>signal?query.abortSignal(signal):query;
 const source:ContextPositionSource={
  authorize:async id=>{
   const {data,error}=await applySignal(db.from('financial_contexts').select('id').eq('id',id).eq('active',true).maybeSingle());
   if(error)throw Error('Não foi possível confirmar o contexto financeiro.');
   return data?.id===id;
  },
  accounts:(id,from,to)=>applySignal(db.from('financial_accounts').select('id,context_id,name,type,current_balance:current_balance::text,is_active',{count:'exact'}).eq('context_id',id).order('id').range(from,to)),
  entries:(id,from,to)=>applySignal(db.from('financial_entries').select('id,context_id,type,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text,due_date,account_id,lifecycle_status',{count:'exact'}).eq('context_id',id).eq('lifecycle_status','active').order('id').range(from,to)),
 };
 return loadContextPosition(contextId,source,today,signal);
}
