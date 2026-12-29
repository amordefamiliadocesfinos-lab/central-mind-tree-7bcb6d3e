import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {useAuth} from '@/contexts/AuthContext';
import {supabase} from '@/integrations/supabase/client';
import {BUSINESS_FINANCIAL_CONTEXT_ID} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {ORDER_LOGISTICS_EXPENSE_MARKER} from '@/lib/financial/orderLogisticsExpense';
import {summarizeOperationalLosses,summarizeB7Attributions,type LossOperationalIncident} from '@/lib/financial/lossEvidence';
import {readB7CommercialLosses} from '@/lib/financial/readB7LossEvidence';
import type {CostAttribution} from '@/lib/financial/commercialEvidence';
import {formatCurrency} from '@/lib/utils';
import {Button} from '@/components/ui/button';

const db=supabase as any;
const money=(c:number|null)=>c===null?'Não apurado':formatCurrency(c/100);
export async function readLossEconomicEvidence(signal?:AbortSignal){
 const all=<T extends {id:string}>(q:()=>any)=>readFinancialPages<T>((from,to)=>q().order('id').range(from,to).abortSignal(signal),signal);
 const [losses,attributions]=await Promise.all([
  readB7CommercialLosses(signal),
  all<CostAttribution>(()=>db.from('economic_financial_attributions').select('id,order_id,block,subcategory,effect,allocated_value:allocated_value::text,financial_entry_id,incident_id,financial_entry:financial_entries!inner(value:value::text,type,lifecycle_status,notes,context_id),incident:operational_incidents(id,source_type,source_id)',{count:'exact'}).eq('financial_entry.context_id',BUSINESS_FINANCIAL_CONTEXT_ID))
 ]);
 const logisticsIds=[...new Set([...losses.rows.flatMap(r=>r.freightIds),...attributions.filter(a=>a.financial_entry?.notes?.toLowerCase().includes(ORDER_LOGISTICS_EXPENSE_MARKER.toLowerCase())).map(a=>a.financial_entry_id)])];
 return {losses,financial:summarizeB7Attributions(attributions,logisticsIds)};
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
