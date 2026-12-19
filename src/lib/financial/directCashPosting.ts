import { scopeBusinessQuery, businessFinancialRow } from './businessContext';
import {supabase} from '@/integrations/supabase/client';
import type {Database} from '@/integrations/supabase/types';
import {executeDirectCash} from './directCashPostingCore';

type EntryInsert=Database['public']['Tables']['financial_entries']['Insert'];
// Existing financial tables and RLS; no new writer or database transaction.
// context_id is filled by businessFinancialRow before the insert; callers never supply it.
export function postDirectCash(payload:Omit<EntryInsert,'context_id'>,date:string){
 return executeDirectCash(payload,date,{
  create:entry=>supabase.from('financial_entries').insert(businessFinancialRow(entry)).select('id').single(),
  move:movement=>supabase.from('financial_movements').insert(businessFinancialRow(movement)).select('id,entry_id,account_id,value,movement_date').single(),
  finish:(id,day)=>scopeBusinessQuery(supabase.from('financial_entries').update({payment_date:day})).eq('id',id).select('id,value,value_paid,payment_date,account_id,channel_account_id,is_conciliated').single(),
 });
}
