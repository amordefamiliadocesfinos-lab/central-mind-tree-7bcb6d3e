import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {orderChannelEvidence,type ChannelEvidenceOrder,type ChannelSettlement} from '@/lib/financial/orderChannelEvidence';
const db=supabase as any;
export async function readOrderChannelEvidence(orderId:string,signal?:AbortSignal){
 const q=await db.from('orders').select('id,channel,channel_account_id,total_value,discount_amount,shipping_amount,marketplace_metadata').eq('id',orderId).is('deleted_at',null).maybeSingle();
 if(signal?.aborted||q.error||q.data?.id!==orderId)throw Error('Pedido indisponível para conferência econômica.');
 const order=q.data as ChannelEvidenceOrder;
 const links=await readFinancialPages<ChannelSettlement>((from,to)=>db.from('marketplace_settlement_orders')
 .select('id,settlement_id,order_id,gross_value,fee_value,net_value,created_at,settlement:marketplace_settlements(id,marketplace,marketplace_account,channel_account_id,settlement_date,gross_value,fee_value,net_value,status)',{count:'exact'})
 .eq('order_id',orderId).order('id').range(from,to),signal);
 links.sort((a,b)=>String(b.settlement?.settlement_date??b.created_at??'').localeCompare(String(a.settlement?.settlement_date??a.created_at??'')));
 let count:number|null=null;
 if(links.length===1){
  const rows=await readFinancialPages<{id:string;order_id:string}>((from,to)=>db.from('marketplace_settlement_orders').select('id,order_id',{count:'exact'}).eq('settlement_id',links[0].settlement_id).order('id').range(from,to),signal);
  if(!rows.some(row=>row.id===links[0].id&&row.order_id===orderId))throw Error('Vínculo de liquidação alterado durante a leitura.');
  count=rows.length;
 }
 return {order,links,count,evidence:orderChannelEvidence(order,links,count)};
}
export function useOrderChannelEvidence(orderId:string){
 const [state,setState]=useState<{key:string;data:Awaited<ReturnType<typeof readOrderChannelEvidence>>|null;error:string|null}>({key:'',data:null,error:null});
 useEffect(()=>{const controller=new AbortController();readOrderChannelEvidence(orderId,controller.signal).then(data=>{if(!controller.signal.aborted)setState({key:orderId,data,error:null});}).catch(e=>{if(!controller.signal.aborted)setState({key:orderId,data:null,error:e?.message??'Consulta incompleta'});});return()=>controller.abort();},[orderId]);
 return {loading:state.key!==orderId,data:state.key===orderId?state.data:null,error:state.key===orderId?state.error:null};
}
