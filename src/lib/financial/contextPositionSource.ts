import { supabase } from '@/integrations/supabase/client';
import { validatePersonalContexts } from './personalContextCatalog';
import { loadContextPosition, type ContextPositionSource } from './contextPosition';
// RLS remains the authorization authority. The personal pilot also verifies model and policy.
export function readSelectedContextPosition(contextId:string,today:string,signal?:AbortSignal,personalOnly=false){
 const db=supabase as any;
 const applySignal=(query:any)=>signal?query.abortSignal(signal):query;
 const source:ContextPositionSource={
  authorize:async id=>{
   let q=db.from('financial_contexts').select('id').eq('id',id).eq('active',true);
   if(personalOnly)q=q.eq('model','personal').eq('policy','standard');
   const {data,error}=await applySignal(q.maybeSingle());
   if(error)throw Error('Não foi possível confirmar o contexto financeiro.');
   return data?.id===id;
  },
  accounts:(id,from,to)=>applySignal(db.from('financial_accounts').select('id,context_id,name,type,current_balance:current_balance::text,is_active',{count:'exact'}).eq('context_id',id).order('id').range(from,to)),
  entries:(id,from,to)=>applySignal(db.from('financial_entries').select('id,context_id,type,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text,due_date,account_id,lifecycle_status',{count:'exact'}).eq('context_id',id).eq('lifecycle_status','active').order('id').range(from,to)),
 };
 return loadContextPosition(contextId,source,today,signal);
}

export async function readPersonalContexts(signal:AbortSignal){
 const db=supabase as any;
 const {data,error,count}=await db.from('financial_contexts').select('id,name,model,policy,active',{count:'exact'}).eq('model','personal').eq('policy','standard').eq('active',true).order('id').abortSignal(signal);
 if(error||signal.aborted)throw Error('Não foi possível confirmar os contextos pessoais.');
 return validatePersonalContexts(data,count);
}
