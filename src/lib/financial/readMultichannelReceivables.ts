import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery,BUSINESS_FINANCIAL_CONTEXT_ID} from './businessContext';
import {readFinancialPages} from './readFinancialPages';
import {buildChannelReceivables,CHANNELS,type ChannelReceipt,type ChannelShop,type ChannelMove,type MovementIdentity} from './multichannelReceivables';
import {buildOrderCoverage,coverageStart,inCoverage,type CoverageOrder,type OtherReceipt} from './orderChannelCoverage';
import {readPayoutAllocations} from './readShopeePayoutAllocations';

export async function readMultichannelReceivables(today:string,signal:AbortSignal){
 const db=supabase as any;
 const all=<T extends {id:string}>(q:any)=>readFinancialPages<T>((a,b)=>q.order('id').range(a,b).abortSignal(signal),signal);
 const byIds=async<T extends {id:string}>(ids:string[],q:(ids:string[])=>any)=>{
  const rows:T[]=[];for(let i=0;i<ids.length;i+=75){signal.throwIfAborted();rows.push(...await all<T>(q(ids.slice(i,i+75))));}return rows;
 };
 const unique=(ids:(string|null|undefined)[])=>[...new Set(ids.filter((id):id is string=>!!id))];
 const [receipts,shops]=await Promise.all([
  all<ChannelReceipt>(scopeBusinessQuery(db.from('financial_entries').select('id,order_id,parent_entry_id,channel_account_id,platform_id,sales_channel,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text,due_date,payment_date,is_conciliated,import_source,import_external_id,order:orders!financial_entries_order_id_fkey!inner(id,channel,channel_account_id,internal_order_number,order_number,status,operational_status,deleted_at,total_value:total_value::text,ml:marketplace_metadata->fin_op_marketplace_v1)',{count:'exact'})).eq('type','receber').eq('lifecycle_status','active').in('order.channel',CHANNELS).is('order.deleted_at',null)),
  all<ChannelShop>(db.from('channel_accounts').select('id,name,is_active,platform_id,platform:digital_platforms!inner(id,name,group_type)',{count:'exact'}))
 ]);
 // Direct/order identity is canonical; historical, cancelled and unrelated rows never become new cash.
 const ids=receipts.map(r=>r.id);
 const [moves,links]=await Promise.all([
  byIds<ChannelMove>(ids,chunk=>scopeBusinessQuery(db.from('financial_movements').select('id,entry_id,account_id,movement_date,value:value::text,import_source,import_hash,import_external_id,account:financial_accounts!financial_movements_account_id_fkey!inner(name,type)',{count:'exact'})).eq('account.context_id',BUSINESS_FINANCIAL_CONTEXT_ID).in('entry_id',chunk)),
  byIds<{id:string;financial_entry_id:string}>(ids,chunk=>db.from('financial_order_links').select('id,financial_entry_id',{count:'exact'}).in('financial_entry_id',chunk))
 ]);
 // Verify identity across the whole account, including entries outside the selected orders.
 const identities:MovementIdentity[]=moves.map(({id,account_id,import_external_id,import_hash})=>({id,account_id,import_external_id,import_hash}));
 for(const account of unique(moves.map(m=>m.account_id))){
  const same=moves.filter(m=>m.account_id===account);
  for(const field of ['import_hash','import_external_id'] as const){
   const values=unique(same.map(m=>m[field]));
   identities.push(...await byIds<MovementIdentity>(values,chunk=>scopeBusinessQuery(db.from('financial_movements').select('id,account_id,import_external_id,import_hash',{count:'exact'})).eq('account_id',account).in(field,chunk)));
  }
 }
 const shopee=receipts.filter(r=>r.order?.channel==='shopee'&&r.import_source==='fin_rc01_c_shopee_new_order');
 const allocations=new Map<string,{movementId:string;cents:number;bankDate:string;shopId:string}>();const ambiguous=new Set<string>();
 let allocationAvailable=true;
 try{
  const groups=await readPayoutAllocations(unique(shopee.map(r=>r.channel_account_id)),null,null,unique(shopee.map(r=>r.order_id)),signal);
  for(const g of groups.filter(x=>x.state==='documented'))for(const o of g.orders){
   if(allocations.has(o.receiptId)||ambiguous.has(o.receiptId)){allocations.delete(o.receiptId);ambiguous.add(o.receiptId);continue;}
   allocations.set(o.receiptId,{movementId:o.movementId,cents:o.netCents,bankDate:g.bankDate,shopId:g.shopId});
  }
 }catch{signal.throwIfAborted();allocationAvailable=false;}
 const projection=buildChannelReceivables(receipts,shops,moves,identities,new Set(links.map(l=>l.financial_entry_id)),allocations,today);
 // Coverage is an independent read: failure must not erase the existing financial dashboard.
 const start=coverageStart(today);
 let coverage:ReturnType<typeof buildOrderCoverage>|null=null;
 try{
  const orders=await all<CoverageOrder>(db.from('orders').select('id,channel,channel_account_id,internal_order_number,order_number,created_at,status,operational_status,deleted_at',{count:'exact'}).gte('created_at',start+'T00:00:00-03:00').is('deleted_at',null));
  const directIds=new Set(receipts.map(e=>e.order_id));
  const missing=orders.filter(o=>inCoverage(o,start,today)&&!directIds.has(o.id)).map(o=>o.id);
  const [others,otherLinks]=await Promise.all([
   byIds<OtherReceipt>(missing,chunk=>scopeBusinessQuery(db.from('financial_entries').select('id,order_id,lifecycle_status',{count:'exact'})).eq('type','receber').in('order_id',chunk)),
   byIds<{id:string;order_id:string}>(missing,chunk=>db.from('financial_order_links').select('id,order_id',{count:'exact'}).in('order_id',chunk))
  ]);
  coverage=buildOrderCoverage(orders,receipts,projection.rows,others,new Set(otherLinks.map(x=>x.order_id)),shops,start,today);
 }catch{signal.throwIfAborted();}
 return {...projection,shops,allocationAvailable,coverage,coverageStart:start};
}
