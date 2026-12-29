import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery} from './businessContext';
import {readFinancialPages} from './readFinancialPages';
import {classifyPayoutOrders,payoutOrderKey,type PayoutOrderKey,type PayoutCoreOrder,type PayoutCoreReceipt,type PayoutExistingLink} from './shopeePayoutOrderStatus';

// Exact identity reads, in bounded chunks. No due-date restriction or extra
// Hub calls; use the existing RLS and business financial context.
export async function readShopeePayoutOrderStatus(keys:PayoutOrderKey[],signal:AbortSignal){
 const db=supabase as any;
 const all=<T extends {id:string}>(query:any)=>readFinancialPages<T>((a,b)=>query.order('id').range(a,b).abortSignal(signal),signal);
 const chunks=(ids:string[])=>Array.from({length:Math.ceil(ids.length/75)},(_,i)=>ids.slice(i*75,i*75+75));
 const uniqueKeys=[...new Map(keys.map(k=>[payoutOrderKey(k.shopId,k.orderSn),k])).values()];
 const orders:PayoutCoreOrder[]=[];
 for(const shop of new Set(uniqueKeys.map(k=>k.shopId))){
  for(const sns of chunks(uniqueKeys.filter(k=>k.shopId===shop).map(k=>k.orderSn))){
   orders.push(...await all<PayoutCoreOrder>(db.from('orders').select('id,order_number,internal_order_number,channel,channel_account_id,status,operational_status,deleted_at',{count:'exact'}).eq('channel','shopee').eq('channel_account_id',shop).in('order_number',sns)));
  }
 }
 const receipts:PayoutCoreReceipt[]=[],links:PayoutExistingLink[]=[],settlements:PayoutExistingLink[]=[];
 for(const ids of chunks([...new Set(orders.map(o=>o.id))])){
  const [r,l,s]=await Promise.all([
   all<PayoutCoreReceipt>(scopeBusinessQuery(db.from('financial_entries').select('id,order_id,channel_account_id,sales_channel,lifecycle_status,import_source,is_conciliated,due_date,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text',{count:'exact'})).eq('type','receber').in('order_id',ids)),
   all<PayoutExistingLink>(db.from('financial_order_links').select('id,order_id',{count:'exact'}).in('order_id',ids)),
   all<PayoutExistingLink>(db.from('marketplace_settlement_orders').select('id,order_id',{count:'exact'}).in('order_id',ids))
  ]);
  receipts.push(...r);links.push(...l);settlements.push(...s);
 }
 return classifyPayoutOrders(uniqueKeys,orders,receipts,links,settlements);
}
