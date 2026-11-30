import {supabase} from '@/integrations/supabase/client';
import type {Database} from '@/integrations/supabase/types';
import {moneyCents} from './manualMoney';

type EntryInsert=Database['public']['Tables']['financial_entries']['Insert'];
// Same legacy posting mechanism used by Caixas/Bancos. This is not a database
// transaction: a partial write must be inspected, never silently retried.
export async function postDirectCash(payload:EntryInsert,date:string){
 const {data:entry,error:entryError}=await supabase.from('financial_entries').insert({...payload,payment_date:null}).select('id').single();
 if(entryError||!entry)throw Error('Criação da obrigação não confirmada.'+(payload.id?' Referência: '+payload.id:''));
 const {data:movement,error:movError}=await supabase.from('financial_movements').insert({entry_id:entry.id,account_id:payload.account_id,value:payload.value,movement_date:date,notes:payload.notes}).select('id,entry_id,account_id,value,movement_date').single();
 if(movError||!movement||movement.entry_id!==entry.id||movement.account_id!==payload.account_id||moneyCents(movement.value)!==moneyCents(payload.value)||movement.movement_date!==date)throw Error('Obrigação registrada; movimento não confirmado. Referência: '+entry.id);
 const {data:paid,error:paidError}=await supabase.from('financial_entries').update({payment_date:date}).eq('id',entry.id).select('id,value,value_paid,payment_date,account_id,channel_account_id,is_conciliated').single();
 if(paidError||!paid||moneyCents(paid.value)!==moneyCents(payload.value)||moneyCents(paid.value_paid)!==moneyCents(payload.value)||paid.payment_date!==date||paid.account_id!==payload.account_id||(payload.channel_account_id&&paid.channel_account_id!==payload.channel_account_id)||paid.is_conciliated!==false)throw Error('Movimento registrado, mas quitação não confirmada. Referência: '+entry.id);
 return {entryId:entry.id,movementId:movement.id};
}
