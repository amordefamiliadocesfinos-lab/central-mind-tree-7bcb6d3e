import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {useAuth} from '@/contexts/AuthContext';
import {supabase} from '@/integrations/supabase/client';
import {BUSINESS_FINANCIAL_CONTEXT_ID,scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {ORDER_LOGISTICS_EXPENSE_MARKER} from '@/lib/financial/orderLogisticsExpense';
import {reviewCommercialLosses,summarizeOperationalLosses,summarizeB7Attributions,type LossOrder,type LossReceipt,type LossFreight,type LossOperationalIncident} from '@/lib/financial/lossEvidence';
import type {CostAttribution} from '@/lib/financial/commercialEvidence';
import {formatCurrency} from '@/lib/utils';
import {Button} from '@/components/ui/button';

const db=supabase as any;
const money=(c:number|null)=>c===null?'Não apurado':formatCurrency(c/100);
export async function readLossEconomicEvidence(signal?:AbortSignal){
 const all=<T extends {id:string}>(q:()=>any)=>readFinancialPages<T>((from,to)=>q().order('id').range(from,to).abortSignal(signal),signal);
 const byIds=async<T extends {id:string}>(ids:string[],q:(chunk:string[])=>any)=>{const rows:T[]=[];for(let i=0;i<ids.length;i+=50)rows.push(...await all<T>(()=>q(ids.slice(i,i+50))));return rows;};
 const selectReceipt='id,order_id,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text,lifecycle_status,cancelled_reason,cancelled_at';
 const [candidates,attributions]=await Promise.all([
  all<LossReceipt>(()=>scopeBusinessQuery(db.from('financial_entries').select(selectReceipt,{count:'exact'})).eq('type','receber').eq('lifecycle_status','cancelled').ilike('cancelled_reason','%avaria%')),
  all<CostAttribution>(()=>db.from('economic_financial_attributions').select('id,order_id,block,subcategory,effect,allocated_value:allocated_value::text,financial_entry_id,incident_id,financial_entry:financial_entries!inner(value:value::text,type,lifecycle_status,notes,context_id),incident:operational_incidents(id,source_type,source_id)',{count:'exact'}).eq('financial_entry.context_id',BUSINESS_FINANCIAL_CONTEXT_ID))
 ]);
 const ids=[...new Set(candidates.flatMap(r=>r.order_id?[r.order_id]:[]))];
 type OrderRow={id:string;internal_order_number:string|null;order_number:string|null;channel:string|null;payment_status:string|null;status:string|null;deleted_at:string|null;total_value:unknown};
 const [orders,linked,receipts,freight]=await Promise.all([
  byIds<OrderRow>(ids,c=>db.from('orders').select('id,internal_order_number,order_number,channel,payment_status,status,deleted_at,total_value:total_value::text',{count:'exact'}).in('id',c)),
  byIds<{id:string;order_id:string}>(ids,c=>db.from('financial_order_links').select('id,order_id',{count:'exact'}).in('order_id',c)),
  byIds<LossReceipt>(ids,c=>scopeBusinessQuery(db.from('financial_entries').select(selectReceipt,{count:'exact'})).eq('type','receber').in('order_id',c)),
  byIds<LossFreight>(ids,c=>scopeBusinessQuery(db.from('financial_entries').select('id,order_id,value:value::text,value_paid:value_paid::text',{count:'exact'})).eq('type','pagar').eq('lifecycle_status','active').in('order_id',c).ilike('notes','%'+ORDER_LOGISTICS_EXPENSE_MARKER+'%'))
 ]);
 // The initial candidate read and sibling receipt read are separate requests.
 // Refuse an inconsistent snapshot rather than silently losing a candidate.
 const byId=new Map(receipts.map(r=>[r.id,r]));
 if(candidates.some(c=>c.order_id&&(!byId.has(c.id)||Object.keys(c).some(k=>byId.get(c.id)![k as keyof LossReceipt]!==c[k as keyof LossReceipt]))))throw Error('A origem financeira mudou durante a consulta. Atualize.');
 const completeReceipts=[...receipts,...candidates.filter(c=>!c.order_id)];
 const movements=await byIds<{id:string;entry_id:string}>(completeReceipts.map(r=>r.id),c=>scopeBusinessQuery(db.from('financial_movements').select('id,entry_id',{count:'exact'})).in('entry_id',c));
 const rows:LossOrder[]=orders.map(o=>({id:o.id,reference:o.internal_order_number??o.order_number??o.id,channel:o.channel,paymentStatus:o.payment_status,status:o.status,deletedAt:o.deleted_at,totalValue:o.total_value}));
 const logisticsIds=[...new Set([...freight.map(f=>f.id),...attributions.filter(a=>a.financial_entry?.notes?.toLowerCase().includes(ORDER_LOGISTICS_EXPENSE_MARKER.toLowerCase())).map(a=>a.financial_entry_id)])];
 return {losses:reviewCommercialLosses(rows,completeReceipts,new Set(linked.map(l=>l.order_id)),new Set(movements.map(m=>m.entry_id)),freight),
  financial:summarizeB7Attributions(attributions,logisticsIds)};
}
export function LossEconomicEvidencePanel({incidents}:{incidents:LossOperationalIncident[]|undefined}){
 const {appUser}=useAuth(),manager=appUser?.role?.trim().toLocaleUpperCase('pt-BR')==='ADMINISTRADOR';
 const query=useQuery({queryKey:['b7-loss-evidence'],queryFn:({signal})=>readLossEconomicEvidence(signal),enabled:manager,staleTime:60000});
 const [filter,setFilter]=useState<'all'|'confirmed'|'review'>('all'),[page,setPage]=useState(0);
 useEffect(()=>{setPage(0);},[filter]);
 if(!manager)return null;
 const summary=incidents?summarizeOperationalLosses(incidents):null,losses=query.data?.losses,financial=query.data?.financial;
 const rows=(losses?.rows??[]).filter(r=>filter==='all'||(filter==='confirmed'?r.confirmedValue!==null:r.confirmedValue===null));
 return <section className="rounded border p-3 space-y-3 text-sm" aria-label="Perdas e ocorrências B7">
  <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">B7 · Perdas, avarias e recuperações</h3><Button size="sm" variant="outline" onClick={()=>query.refetch()} disabled={query.isFetching}>Atualizar</Button></div>
  <p className="text-xs text-muted-foreground">Visão de todos os períodos, fontes canônicas de Operações e Financeiro. Separa falta operacional, recebível dispensado por avaria e atribuição econômica. Não cria ocorrência, devolução, baixa de estoque, pagamento ou margem realizada.</p>
  {summary&&<div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
   <div className="rounded border p-2">Faltas operacionais em aberto<strong className="block">{summary.shortagesOpen}</strong></div>
   <div className="rounded border p-2">Faltas resolvidas<strong className="block">{summary.shortagesResolved}</strong></div>
   <div className="rounded border p-2">Ocorrências de avaria/perda registradas<strong className="block">{summary.damageOrLossNotices}</strong><span className="text-xs">Não comprovam baixa física</span></div>
   <div className="rounded border p-2">Demais ocorrências a classificar<strong className="block">{summary.other}</strong></div>
  </div>}
  {query.isFetching?<p role="status">Consultando encerramentos, vínculos e atribuições…</p>:query.isError?<p role="alert" className="text-destructive">Consulta financeira incompleta. Atualize antes de interpretar os valores.</p>:losses&&financial?<>
   <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
    <div className="rounded border p-2">Recebíveis dispensados por avaria<strong className="block">{money(losses.waivedReceivables)}</strong><span className="text-xs">{losses.confirmed} confirmado(s) · {losses.pending} a revisar</span></div>
    <div className="rounded border p-2">Custos adicionais atribuídos B7<strong className="block">{money(financial.cost)}</strong></div>
    <div className="rounded border p-2">Recuperações atribuídas B7<strong className="block">{money(financial.recovery)}</strong></div>
    <div className="rounded border p-2">Benefícios atribuídos B7<strong className="block">{money(financial.benefit)}</strong></div>
   </div>
   <p className="text-xs">Recebível encerrado é valor que não será cobrado, não custo da mercadoria perdida nem dinheiro recebido. O frete já registrado permanece no B4. Custo físico exige evidência própria; não somar preço da venda ao prejuízo como se fosse custo. A ausência de atribuição ou recuperação não comprova zero.</p>
   <details open className="rounded border p-2 space-y-2"><summary className="cursor-pointer font-medium">Perdas comerciais por avaria ({losses.rows.length})</summary>
    <div className="flex flex-wrap gap-1">{(['all','confirmed','review'] as const).map((s,i)=><Button key={s} size="sm" variant={s===filter?'default':'outline'} onClick={()=>setFilter(s)}>{['Todas','Confirmadas','A revisar'][i]}</Button>)}</div>
    {!rows.length&&<p>Sem registro nesta seleção.</p>}
    {rows.slice(page*20,(page+1)*20).map(r=><div key={r.key} className="border-t py-2 space-y-1">
      <strong>{r.orderId?<Link className="underline" to={'/operacoes?tab=orders&orderId='+encodeURIComponent(r.orderId)}>{r.order?.reference??'Pedido a revisar'}</Link>:'Sem pedido identificado'} · {r.order?.channel??'Canal não apurado'}</strong>
      <p>{r.reason?'A revisar: '+r.reason:'Encerramento sem cobrança confirmado nas fontes financeiras.'}</p>
      <p>Recebível dispensado: {money(r.confirmedValue)}{r.reason&&' · candidato '+money(r.candidateValue)}.</p>
      <p>Frete B4 vinculado: {money(r.freightValue)} · baixa registrada {money(r.freightPaid)}. Não somado ao B7.</p>
      <p className="text-xs">Custo físico da mercadoria: não apurado nesta leitura. Atribuições compatíveis, caso existam, são apresentadas separadamente.</p>
      {r.candidates.map(c=><p className="text-xs break-all text-muted-foreground" key={c.id}>{c.cancelled_reason} · {c.cancelled_at?new Date(c.cancelled_at).toLocaleDateString('pt-BR'):'Sem data'} · recebível {c.id}</p>)}
    </div>)}
    {rows.length>20&&<div className="flex gap-2"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(x=>x-1)}>Anterior</Button><span>{page+1}/{Math.ceil(rows.length/20)}</span><Button size="sm" variant="outline" disabled={(page+1)*20>=rows.length} onClick={()=>setPage(x=>x+1)}>Próxima</Button></div>}
   </details>
   <p className="text-xs">{financial.eligible} atribuição(ões) B7 compatíveis com a conferência existente · {financial.pending} a revisar. Não comprova pagamento, recuperação efetiva ou integralidade. <Link className="underline" to="/financeiro?custos=1&area=commercial">Conferir vínculos B6/B7 nas fontes de vendas.</Link></p>
  </>:null}
 </section>;
}
