import {SalesCostCoveragePanel} from './SalesCostCoveragePanel';
import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {formatCurrency} from '@/lib/utils';
import {economicDecisionCoverage,type EconomicOrderSource,type PredictionSource} from '@/lib/financial/economicCoverage';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {Link} from 'react-router-dom';
import {Button} from '@/components/ui/button';

const money=(v:number|null)=>v===null?'Não apurado':formatCurrency(v);
type FrozenPrediction=PredictionSource & {commercial_presentation_id:string|null;created_at:string};
const completeAmount=(v:any):number|null=>v?.completeness==='COMPLETE'&&typeof v.amount==='number'&&Number.isFinite(v.amount)?v.amount:null;
export function EconomicCoveragePanel(){
 const [report,setReport]=useState<ReturnType<typeof economicDecisionCoverage>|null>(null);
 const [frozen,setFrozen]=useState<FrozenPrediction[]>([]);
 const [predictionPage,setPredictionPage]=useState(0);
 const [error,setError]=useState(''),[revision,setRevision]=useState(0),[page,setPage]=useState(0),[channel,setChannel]=useState<string|null>(null);
 const [filter,setFilter]=useState<'all'|'reviewed'|'missing'>('all');
 useEffect(()=>{
  const controller=new AbortController();setReport(null);setFrozen([]);setPredictionPage(0);setError('');setPage(0);setChannel(null);
  const db=supabase as any;
  const all=(q:any)=>readFinancialPages<any>((from,to)=>q.order('id').range(from,to).abortSignal(controller.signal),controller.signal);
  Promise.all([
   all(db.from('orders').select('id,order_number,channel,status,deleted_at,total_value:total_value::text',{count:'exact'}).is('deleted_at',null).neq('status','cancelado')),
   all(db.from('economic_prediction_reconciliations').select('id,order_id,prediction_snapshot_id,status,created_at,comparison_snapshot,observed_snapshot',{count:'exact'})),
   all(db.from('economic_prediction_snapshots').select('id,product_id,variant_id,marketplace,channel_account_id,commercial_presentation_id,created_at,effective_at,result_snapshot',{count:'exact'}))
  ]).then(([orders,reviews,predictions])=>{if(!controller.signal.aborted){const next=economicDecisionCoverage(orders as EconomicOrderSource[],reviews,predictions as PredictionSource[]);setReport(next);setFrozen([...(predictions as FrozenPrediction[])].sort((a,b)=>b.created_at.localeCompare(a.created_at)||a.id.localeCompare(b.id)));}}).catch(()=>{if(!controller.signal.aborted)setError('Consulta econômica incompleta ou fontes indisponíveis.');});
  return()=>controller.abort();
 },[revision]);
 const rows=(report?.rows??[]).filter(r=>(channel===null||channel===(r.order.channel||'Sem canal informado'))&&(filter==='all'||(filter==='reviewed'?!!r.review:!r.review))).sort((a,b)=>(a.order.order_number||a.order.id).localeCompare(b.order.order_number||b.order.id));
 const size=20;
 return <section className="rounded border p-3 space-y-3">
 <div className="flex justify-between"><h3 className="font-semibold">Resultado econômico — cobertura e comparação</h3><Button size="sm" variant="outline" onClick={()=>setRevision(r=>r+1)}>Atualizar</Button></div>
 <p className="text-xs text-muted-foreground">Todos os períodos, pedidos visíveis não cancelados/não excluídos. Valor registrado do pedido não é receita líquida, faturamento confirmado ou caixa. Última reconciliação histórica por pedido, não atualização automática dos custos. Não soma custos de grãos diferentes nem usa estimativas como margem realizada.</p>
 {error&&<p role="alert">{error}</p>}{!report&&!error&&<p role="status">Consultando…</p>}
 {report&&<>
 <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{[{label:'Pedidos no recorte',v:report.total.orders},{label:'Valor registrado dos pedidos',v:money(report.total.recordedGross)},{label:'Previsões congeladas',v:report.predictions},{label:'Pedidos reconciliados (com registro)',v:report.total.reviewed},{label:'Pedidos com algum custo observado',v:report.total.withObserved},{label:'Margem de contribuição real',v:'Não apurada'},{label:'Rentabilidade por produto',v:'Não apurada'},{label:'Resultado econômico consolidado',v:'Não apurado'}].map(x=><div key={x.label} className="rounded border p-2"><p className="text-xs">{x.label}</p><strong>{x.v}</strong></div>)}</div>
 <p className="text-xs">Valor disponível em {report.total.withGross}/{report.total.orders} pedidos. {report.excludedReviews} pedidos com revisões fora do recorte. Margem e lucro exigem receita comparável, custos integrais B1–B7, ausência de dupla atribuição; resultado estrutural exige ainda B8/B9 e metodologia aprovada. Mesmo sete blocos comparados não comprovam esses requisitos.</p>
 <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Canal','Pedidos','Valor registrado','Com revisão','Com previsão vinculada','Com observação','7 blocos comparados'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{report.channels.map(g=><tr key={g.channel} className="border-t"><td className="p-1"><button type="button" className="underline" aria-pressed={channel===g.channel} onClick={()=>{setChannel(g.channel);setPage(0);}}>{g.channel}</button></td><td className="p-1">{g.orders}</td><td className="p-1">{money(g.recordedGross)} ({g.withGross}/{g.orders})</td><td className="p-1">{g.reviewed}</td><td className="p-1">{g.withPrediction}</td><td className="p-1">{g.withObserved}</td><td className="p-1">{g.allDirectCompared}</td></tr>)}</tbody></table></div>
 <section className="rounded border p-3 space-y-2"><h4 className="font-medium">Cobertura por bloco — prioridade de evidência</h4><p className="text-xs text-muted-foreground">Ausente não significa custo zero. A comparação validada é do snapshot, não comprova margem integral.</p><div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Bloco','Sem observação','Parcial','Comparação validada'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{report.blockCoverage.map(g=><tr key={g.block} className="border-t"><td className="p-1">{g.block}</td><td className="p-1">{g.missing}</td><td className="p-1">{g.partial}</td><td className="p-1">{g.validated}</td></tr>)}</tbody></table></div></section>
 {!report.predictions&&<p className="text-sm">Nenhuma previsão congelada visível. Utilize o Motor Econômico existente para registrar uma previsão e vinculá-la a uma venda compatível; não foi criada previsão automaticamente.</p>}
 <div className="flex flex-wrap gap-1">{([{id:'all',label:'Todos os pedidos'},{id:'reviewed',label:'Com revisão'},{id:'missing',label:'Sem revisão'}] as const).map(x=><Button key={x.id} size="sm" variant={filter===x.id?'default':'outline'} aria-pressed={filter===x.id} onClick={()=>{setFilter(x.id);setPage(0);}}>{x.label}</Button>)}<Button variant="outline" size="sm" onClick={()=>{setChannel(null);setPage(0);}}>Todos os canais</Button></div>
 <h4 className="font-medium">Pedidos{channel?' · '+channel:''}</h4>
 {!rows.length&&<p>Nenhum pedido visível no filtro.</p>}
 {rows.slice(page*size,(page+1)*size).map(r=><details key={r.order.id} className="rounded border p-2 text-sm"><summary>{r.order.order_number||r.order.id} · {money(r.gross)} · {r.review?r.observedCount+'/7 blocos observados':'Sem revisão'}</summary><p>{r.order.channel||'Sem canal'} · {r.order.status}</p><Link className="underline" to={'/operacoes?tab=orders&orderId='+encodeURIComponent(r.order.id)}>Abrir pedido</Link>
 {r.review&&<><p>Última revisão: {r.review.row.created_at} · {r.review.versions} revisão(ões).</p>{r.prediction?<p>Previsão: {r.prediction.marketplace} · vigência {r.prediction.effective_at} · produto {r.prediction.product_id||'não identificado'} · variante {r.prediction.variant_id||'não identificada'}</p>:<p>Snapshot da previsão indisponível.</p>}
 <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr>{['Bloco','Previsto','Observado','Diferença validada'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{r.comparison.map(x=><tr key={x.block} className="border-t"><td className="p-1">{x.block}</td><td className="p-1">{money(x.predicted)}</td><td className="p-1">{money(x.observed)} {x.status==='partial'?'(parcial)':''}</td><td className="p-1">{money(x.delta)}</td></tr>)}</tbody></table></div>
 <p className="text-xs break-all">Snapshot {r.review.row.prediction_snapshot_id} · revisão {r.review.row.id}</p></>}
 <p className="text-xs">Margem e lucro realizados: não apurados. Não atribuir custos por produto a partir do total do pedido.</p></details>)}
 {rows.length>size&&<div className="flex justify-between items-center"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span>{page+1} / {Math.ceil(rows.length/size)}</span><Button size="sm" variant="outline" disabled={(page+1)*size>=rows.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
 </>}
 {report&&<details className="rounded border p-3 space-y-2">
 <summary className="font-medium cursor-pointer">Previsões congeladas por produto, apresentação e conta ({frozen.length})</summary>
 <p className="text-xs text-muted-foreground">Valores da simulação original, não de vendas realizadas. Previsões incompletas ficam como não apuradas; não somar nem escalar para pedidos.</p>
 {!frozen.length&&<p>Nenhuma previsão congelada visível.</p>}
 {frozen.slice(predictionPage*size,(predictionPage+1)*size).map(p=><details key={p.id} className="rounded border p-2 text-sm">
 <summary>{p.marketplace} · vigência {p.effective_at}</summary>
 <p>Margem de contribuição prevista: {money(completeAmount(p.result_snapshot?.economic?.contribution))}</p>
 <p>Resultado estrutural previsto: {money(completeAmount(p.result_snapshot?.economic?.structural))}</p>
 <p className="text-xs break-all">Produto {p.product_id||'Não informado'} · Variante {p.variant_id||'Não informada'} · Apresentação {p.commercial_presentation_id||'Não informada'} · Conta {p.channel_account_id||'Não informada'} · Snapshot {p.id}</p>
 </details>)}
 {frozen.length>size&&<div className="flex justify-between items-center"><Button size="sm" variant="outline" disabled={!predictionPage} onClick={()=>setPredictionPage(p=>p-1)}>Anterior</Button><span>{predictionPage+1} / {Math.ceil(frozen.length/size)}</span><Button size="sm" variant="outline" disabled={(predictionPage+1)*size>=frozen.length} onClick={()=>setPredictionPage(p=>p+1)}>Próxima</Button></div>}
 </details>}
 <SalesCostCoveragePanel/>
 </section>;
}
