import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery} from './businessContext';
import {BUSINESS_FINANCIAL_CONTEXT_ID} from './businessContext';
import {readFinancialPages} from './readFinancialPages';
import {summarizeShopBankCredits,type BankIdentity,type ShopBankMovement} from './shopeeShopBankCredits';

// A separate bank-posting window: do not query by order receipt IDs or due date.
export async function readShopeeShopBankCredits(shopIds:string[],from:string,to:string,signal:AbortSignal){
 const db=supabase as any;
 const all=<T extends {id:string}>(query:any)=>readFinancialPages<T>((a,b)=>query.order('id').range(a,b).abortSignal(signal),signal);
 const unique=(ids:string[])=>[...new Set(ids)];
 const chunks=(ids:string[])=>Array.from({length:Math.ceil(ids.length/75)},(_,i)=>ids.slice(i*75,i*75+75));
 const movements:ShopBankMovement[]=[];
 for(const ids of chunks(unique(shopIds))){
  movements.push(...await all<ShopBankMovement>(scopeBusinessQuery(db.from('financial_movements').select('id,entry_id,account_id,value:value::text,movement_date,import_hash,import_external_id,import_source,imported_at,entry:financial_entries!financial_movements_entry_id_fkey!inner(channel_account_id,type,lifecycle_status,sales_channel,order_id,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text),account:financial_accounts!financial_movements_account_id_fkey!inner(name,type)',{count:'exact'}))
   .eq('entry.context_id',BUSINESS_FINANCIAL_CONTEXT_ID).eq('account.context_id',BUSINESS_FINANCIAL_CONTEXT_ID).in('entry.channel_account_id',ids).eq('entry.sales_channel','shopee')
   .eq('entry.type','receber').eq('entry.lifecycle_status','active').is('entry.order_id',null).eq('account.type','banco')
   .gte('movement_date',from).lte('movement_date',to)));
 }
 const identities:BankIdentity[]=[];
 const identityQuery=()=>scopeBusinessQuery(db.from('financial_movements').select('id,entry_id,account_id,import_hash,import_external_id',{count:'exact'}));
 // Check duplicate movement/entry and persisted bank identity across the account,
// not solely the selected period. No extra external service calls.
 for(const ids of chunks(unique(movements.map(m=>m.entry_id))))identities.push(...await all<BankIdentity>(identityQuery().in('entry_id',ids)));
 for(const account of unique(movements.map(m=>m.account_id))){
  const group=movements.filter(m=>m.account_id===account);
  for(const field of ['import_hash','import_external_id'] as const){
   const values=unique(group.flatMap(m=>m[field]?[m[field]!]:[]));
   for(const ids of chunks(values))identities.push(...await all<BankIdentity>(identityQuery().eq('account_id',account).in(field,ids)));
  }
 }
 return summarizeShopBankCredits(shopIds,movements,identities,from,to);
}
