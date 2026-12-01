import {SalesCostCoveragePanel} from './SalesCostCoveragePanel';
import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {formatCurrency} from '@/lib/utils';
import {economicCoverage,economicResultReview,reviewBlockDetails,type EconomicReviewOrder,type EconomicReviewPrediction} from '@/lib/financial/economicCoverage';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {Link} from 'react-router-dom';
import {Button} from '@/components/ui/button';
const labels:Record<string,string>={validated:'Validado no registro histórico',partial:'Parcial',inconclusive:'Inconclusivo'};
const money=(v:number|null)=>v===null?'Não apurado':formatCurrency(v);
type ReviewRow=Parameters<typeof economicCoverage>[0][number];
export function EconomicCoveragePanel(){
 const [data,setData]=useState<{rows:ReturnType<typeof economicCoverage>;result:ReturnType<typeof economicResultReview>}|null>(null);
 const [error,setError]=useState(''),[revision,setRevision]=useState(0),[page,setPage]=useState(0),[mode,setMode]=useState<'predictions'|'reviews'>('reviews');
 useEffect(()=>{
  const controller=new AbortController();setData(null);setError('');setPage(0);
  const db=supabase as any;
  const all=<T extends {id:string}>(q:any)=>readFinancialPages<T>((from,to)=>q.order('id').range(from,to).abortSignal(controller.signal),controller.signal);
  Promise.all([
   all<ReviewRow>(db.from('economic_prediction_reconciliations').select('id,order_id,prediction_snapshot_id,status,created_at,comparison_snapshot,observed_snapshot',{count:'exact'})),
   all<EconomicReviewPrediction>(db.from('economic_prediction_snapshots').select('id,marketplace,channel_account_id,product_id,variant_id,commercial_presentation_id,created_at,effective_at,result_snapshot',{count:'exact'})),
   all<EconomicReviewOrder>(db.from('orders').select('id,channel,status,deleted_at,total_value',{count:'exact'}).is('deleted_at',null).neq('status','cancelado'))
  ]).then(([reviews,predictions,orders])=>{if(!controller.signal.aborted)setData({rows:economicCoverage(reviews),result:economicResultReview(orders,predictions,reviews)});}).catch(()=>{if(!controller.signal.aborted)setError('Consulta econômica incompleta ou fontes inacessíveis. Nenhum resultado foi presumido.');});
  return()=>controller.abort();
 },[revision]);
 const sortedPredictions=[...(data?.result.snapshots??[])].sort((a,b)=>b.created_at.localeCompare(a.created_at)||a.id.localeCompare(b.id));
 const sortedReviews=[...(data?.rows??[])].sort((a,b)=>b.row.created_at.localeCompare(a.row.created_at)||a.orderId.localeCompare(b.orderId));
 const size=20,count=mode==='reviews'?sortedReviews.length:sortedPredictions.length;
 return <section className="rounded border p-3 space-y-3">
 <div className="flex justify-between gap-2"><h3 className="font-semibold">Resultado econômico — margem, rentabilidade e evidências</h3><Button size="sm" variant="outline" onClick={()=>setRevision(r=>r+1)}>Atualizar</Button></div>
 <p className="text-xs text-muted-foreground">Todos os períodos, fontes visíveis. Previsões congeladas preservam o escopo original da simulação; não são receitas, custos ou margem de pedidos realizados. Última reconciliação histórica por pedido, sem atualização automática de fatos.</p>
 {error&&<p role="alert">{error}</p>}{!data&&!error&&<p role="status">Consultando…</p>}
 {data&&<>
 <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{[{label:'Pedidos não cancelados',value:data.result.orderCount},{label:'Pedidos com revisão histórica',value:data.result.reviewCount},{label:'Previsões registradas',value:data.result.snapshots.length},{label:'Pedidos sem revisão histórica',value:data.result.orderCount-data.result.reviewCount}].map(x=><div key={x.label} className="rounded border p-2"><p className="text-xs">{x.label}</p><strong>{x.value}</strong></div>)}</div>
 <div className="rounded border p-2 text-sm"><strong>Margem realizada e resultado consolidado: não apurados neste painel</strong><p>Não agrega previsões de ofertas, subtotais incompletos ou pedidos sem custo. Exige receita realizada compatível, cobertura de B1–B7, atribuição dos custos sem duplicidade; resultado estrutural exige também B8/B9 e metodologia aprovada. Histórico não certifica esses requisitos.</p></div>
 <h4 className="font-medium">Cobertura por canal atual do pedido</h4>
 <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Canal','Pedidos','Sem bruto registrado','Com revisão','Com previsão visível','Com bloco observado'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{data.result.channels.map(g=><tr key={g.channel} className="border-t"><td className="p-1">{g.channel}</td>{[g.orders,g.withoutGross,g.withReview,g.withVisiblePrediction,g.withObservedBlocks].map((n,i)=><td key={i} className="p-1">{n}</td>)}</tr>)}</tbody></table></div>
 <p className="text-xs">Revisões históricas de pedidos fora do recorte atual: {data.result.orphanReviews}. Bruto registrado não é receita realizada.</p>
 <div className="flex gap-2">{([{key:'reviews',label:'Comparações por pedido'},{key:'predictions',label:'Previsões por produto/conta'}] as const).map(x=><Button key={x.key} size="sm" variant={mode===x.key?'default':'outline'} aria-pressed={mode===x.key} onClick={()=>{setMode(x.key);setPage(0);}}>{x.label}</Button>)}</div>
 {mode==='reviews'&&<>{!sortedReviews.length&&<p className="text-sm">Nenhuma reconciliação registrada. Utilize o Motor Econômico existente para congelar uma previsão e comparar com pedido compatível; não crie registros fictícios.</p>}
 {sortedReviews.slice(page*size,(page+1)*size).map(r=><details key={r.orderId} className="border rounded p-2 text-sm"><summary>{r.row.observed_snapshot?.order?.orderNumber||r.orderId} · {r.known.length}/7 blocos diretos com valores observados</summary>
 <p>Revisões: {r.versions} · {r.row.created_at}. Sem comprovação de cobertura integral ou margem realizada.</p>
 <div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr>{['Bloco','Previsto registrado','Observado registrado','Diferença validada no histórico','Estado histórico'].map(h=><th className="p-1" key={h}>{h}</th>)}</tr></thead><tbody>{reviewBlockDetails(r.row).map(b=><tr className="border-t" key={b.block}><td className="p-1">{b.block}</td><td>{money(b.predicted)}</td><td>{money(b.observed)}</td><td>{money(b.delta)}</td><td>{labels[b.status]}</td></tr>)}</tbody></table></div>
 <p className="text-xs">Valores nos escopos registrados, diferenças somente quando persistidas como validadas; não recalcula nem homologa registros históricos.</p><Link className="underline" to={'/operacoes?tab=orders&orderId='+encodeURIComponent(r.orderId)}>Abrir pedido</Link><p className="text-xs break-all">Snapshot {r.row.prediction_snapshot_id} · Reconciliação {r.row.id}</p></details>)}</>}
 {mode==='predictions'&&<>{!sortedPredictions.length&&<p className="text-sm">Nenhuma previsão congelada visível.</p>}{sortedPredictions.slice(page*size,(page+1)*size).map(p=><details key={p.id} className="border rounded p-2 text-sm"><summary>{p.marketplace} · {p.effective_at} · {p.completeness}</summary><p>Margem de contribuição prevista (valor): {money(p.contribution)}</p><p>Resultado estrutural previsto: {money(p.structural)}</p><p className="text-xs">Valores originais do snapshot, sem escala para quantidade do pedido. Não representa margem realizada.</p><p className="text-xs break-all">Produto {p.product_id||'Não informado'} · Variante {p.variant_id||'Não informada'} · Apresentação {p.commercial_presentation_id||'Não informada'} · Conta {p.channel_account_id||'Não informada'} · Snapshot {p.id}</p></details>)}</>}
 {count>size&&<div className="flex items-center justify-between"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span>{page+1} / {Math.ceil(count/size)}</span><Button size="sm" variant="outline" disabled={(page+1)*size>=count} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
 </>}
 <SalesCostCoveragePanel/>
 </section>;
}
