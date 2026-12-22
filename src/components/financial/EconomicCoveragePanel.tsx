import {PreparationMetricsPanel} from '@/components/operations/PreparationMetricsPanel';
import {useAuth} from '@/contexts/AuthContext';
import {Input} from '@/components/ui/input';
import {useEffect,useMemo,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {formatCurrency} from '@/lib/utils';
import {economicDecisionCoverage,type EconomicOrderSource,type PredictionSource} from '@/lib/financial/economicCoverage';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {Link} from 'react-router-dom';
import {Button} from '@/components/ui/button';

const money=(v:number|null)=>v===null?'Não apurado':formatCurrency(v);
type ScopedOrder=EconomicOrderSource & {order_date:string;internal_order_number:string|null};
type FrozenPrediction=PredictionSource & {commercial_presentation_id:string|null;created_at:string};
const completeAmount=(v:any):number|null=>v?.completeness==='COMPLETE'&&typeof v.amount==='number'&&Number.isFinite(v.amount)?v.amount:null;
export function EconomicCoveragePanel(){
 const {appUser}=useAuth();
 const [sources,setSources]=useState<{orders:ScopedOrder[];reviews:Parameters<typeof economicDecisionCoverage>[1];predictions:FrozenPrediction[]}|null>(null);
 const [products,setProducts]=useState<{id:string;name:string}[]>([]);
 const [draft,setDraft]=useState({start:'',end:'',product:''});
 const [scope,setScope]=useState(draft);
 const [scopeError,setScopeError]=useState('');
 const [search,setSearch]=useState('');
 const [metrics,setMetrics]=useState(false);
 const [frozen,setFrozen]=useState<FrozenPrediction[]>([]);
 const [predictionPage,setPredictionPage]=useState(0);
 const [error,setError]=useState(''),[revision,setRevision]=useState(0),[page,setPage]=useState(0),[channel,setChannel]=useState<string|null>(null);
 const [filter,setFilter]=useState<'all'|'reviewed'|'missing'>('all');
 useEffect(()=>{
  const controller=new AbortController();setSources(null);setFrozen([]);setMetrics(false);setPredictionPage(0);setError('');setPage(0);setChannel(null);
  const db=supabase as any;
  const all=(q:any)=>readFinancialPages<any>((from,to)=>q.order('id').range(from,to).abortSignal(controller.signal),controller.signal);
  let orderQuery=db.from('orders').select('id,order_number,internal_order_number,order_date,channel,status,deleted_at,total_value:total_value::text',{count:'exact'}).is('deleted_at',null).neq('status','cancelado');
  if(scope.start)orderQuery=orderQuery.gte('order_date',scope.start);
  if(scope.end)orderQuery=orderQuery.lte('order_date',scope.end);
  Promise.all([
   all(orderQuery),
   all(db.from('economic_prediction_reconciliations').select('id,order_id,prediction_snapshot_id,status,created_at,comparison_snapshot,observed_snapshot',{count:'exact'})),
   all(db.from('economic_prediction_snapshots').select('id,product_id,variant_id,marketplace,channel_account_id,commercial_presentation_id,created_at,effective_at,result_snapshot',{count:'exact'})),
   all(db.from('products').select('id,name',{count:'exact'})),
   scope.product?all(db.from('order_items').select('id,order_id',{count:'exact'}).eq('product_id',scope.product)):Promise.resolve(null)
  ]).then(([orders,reviews,predictions,productRows,items])=>{if(!controller.signal.aborted){
    const ids=items===null?null:new Set(items.map(r=>r.order_id));
    const selected=(orders as ScopedOrder[]).filter(o=>ids===null||ids.has(o.id));
    // Validate once before exposing source data.
    economicDecisionCoverage(selected,reviews,predictions);
    setProducts(productRows.sort((a,b)=>String(a.name??'').localeCompare(String(b.name??''),'pt-BR')));
    setSources({orders:selected,reviews,predictions});
    setFrozen([...(predictions as FrozenPrediction[])].sort((a,b)=>b.created_at.localeCompare(a.created_at)||a.id.localeCompare(b.id)));
  }}).catch(()=>{if(!controller.signal.aborted)setError('Consulta econômica incompleta ou fontes indisponíveis.');});
  return()=>controller.abort();
 },[revision,scope]);
 const allChannelsReport=useMemo(()=>sources?economicDecisionCoverage(sources.orders,sources.reviews,sources.predictions):null,[sources]);
 const report=useMemo(()=>sources&&channel!==null?economicDecisionCoverage(sources.orders.filter(o=>(o.channel||'Sem canal informado')===channel),sources.reviews,sources.predictions):allChannelsReport,[sources,channel,allChannelsReport]);
 const rows=(report?.rows??[]).filter(r=>(!search.trim()||[r.order.order_number,(r.order as ScopedOrder).internal_order_number,r.order.id].some(v=>v?.toLowerCase().includes(search.trim().toLowerCase())))&&(channel===null||channel===(r.order.channel||'Sem canal informado'))&&(filter==='all'||(filter==='reviewed'?!!r.review:!r.review))).sort((a,b)=>(a.order.order_number||a.order.id).localeCompare(b.order.order_number||b.order.id));
 const size=20;
 return <section className="rounded border p-3 space-y-3">
 <div className="flex justify-between"><h3 className="font-semibold">Resultado econômico — cobertura e comparação</h3><Button size="sm" variant="outline" onClick={()=>setRevision(r=>r+1)}>Atualizar</Button></div>
 <p className="text-xs text-muted-foreground">Pedidos visíveis não cancelados/não excluídos. Os totais seguem o período de entrada do pedido e o produto selecionado; selecione o canal para refinar os totais; a busca por número refina somente a lista. Um produto filtra pedidos que o contêm, sem apropriar o valor integral ao produto. Valor registrado do pedido não é receita líquida, faturamento confirmado ou caixa. Última reconciliação histórica por pedido, não atualização automática dos custos. Não soma custos de grãos diferentes nem usa estimativas como margem realizada.</p>
 <form className="grid gap-2 sm:grid-cols-4 items-end" onSubmit={e=>{e.preventDefault();if(draft.start&&draft.end&&draft.start>draft.end){setScopeError('Período inválido.');return;}setScopeError('');setScope({...draft});}}>
 <label className="text-xs">Pedido de<Input type="date" value={draft.start} onChange={e=>setDraft(d=>({...d,start:e.target.value}))}/></label>
 <label className="text-xs">Pedido até<Input type="date" value={draft.end} onChange={e=>setDraft(d=>({...d,end:e.target.value}))}/></label>
 <label className="text-xs">Produto no pedido<select className="block w-full h-10 rounded-md border bg-background px-2 text-sm" value={draft.product} onChange={e=>setDraft(d=>({...d,product:e.target.value}))}><option value="">Todos os produtos</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
 <div className="flex gap-1"><Button type="submit" size="sm">Aplicar</Button><Button type="button" size="sm" variant="outline" onClick={()=>{const all={start:'',end:'',product:''};setScopeError('');setDraft(all);setScope(all);}}>Limpar</Button></div>
 </form>
 {scopeError&&<p role="alert" className="text-sm text-destructive">{scopeError}</p>}
 <p className="text-xs">Recorte aplicado: {scope.start||'Início do histórico'} até {scope.end||'Hoje e pedidos futuros registrados'}{scope.product?' · '+(products.find(p=>p.id===scope.product)?.name??'Produto selecionado'):' · todos os produtos'}.</p>
 {error&&<p role="alert">{error}</p>}{!report&&!error&&<p role="status">Consultando…</p>}
 {report&&<>
 <div className="flex flex-wrap items-center gap-2 text-sm"><strong>Canal: {channel??'Todos'}</strong>{channel!==null&&<Button variant="outline" size="sm" onClick={()=>{setChannel(null);setPage(0);}}>Limpar canal</Button>}</div>
 <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{[{label:'Pedidos no recorte',v:report.total.orders},{label:'Valor registrado dos pedidos',v:money(report.total.recordedGross)},{label:'Previsões congeladas (histórico)',v:report.predictions},{label:'Pedidos com revisão registrada',v:report.total.reviewed},{label:'Pedidos com algum custo observado',v:report.total.withObserved},{label:'Margem de contribuição real',v:'Não apurada'},{label:'Rentabilidade por produto',v:'Não apurada'},{label:'Resultado econômico consolidado',v:'Não apurado'}].map(x=><div key={x.label} className="rounded border p-2"><p className="text-xs">{x.label}</p><strong>{x.v}</strong></div>)}</div>
 <p className="text-xs">Valor disponível em {report.total.withGross}/{report.total.orders} pedidos. {report.excludedReviews} pedidos com revisões fora do recorte. Margem e lucro exigem receita comparável, custos integrais B1–B7, ausência de dupla atribuição; resultado estrutural exige ainda B8/B9 e metodologia aprovada. Mesmo sete blocos comparados não comprovam esses requisitos.</p>
 <p className="text-xs">Comparação entre todos os canais no período/produto aplicados. Selecione uma linha para filtrar o painel.</p>
 <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Canal','Pedidos','Valor registrado','Com revisão','Com previsão vinculada','Com observação','7 blocos comparados'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{allChannelsReport?.channels.map(g=><tr key={g.channel} className="border-t"><td className="p-1"><button type="button" className="underline" aria-pressed={channel===g.channel} onClick={()=>{setChannel(g.channel);setPage(0);}}>{g.channel}</button></td><td className="p-1">{g.orders}</td><td className="p-1">{money(g.recordedGross)} ({g.withGross}/{g.orders})</td><td className="p-1">{g.reviewed}</td><td className="p-1">{g.withPrediction}</td><td className="p-1">{g.withObserved}</td><td className="p-1">{g.allDirectCompared}</td></tr>)}</tbody></table></div>
 <section className="rounded border p-3 space-y-2"><h4 className="font-medium">Cobertura por bloco — prioridade de evidência</h4><p className="text-xs text-muted-foreground">Ausente não significa custo zero. A comparação validada é do snapshot, não comprova margem integral.</p><div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Bloco','Sem observação','Parcial','Comparação validada'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{report.blockCoverage.map(g=><tr key={g.block} className="border-t"><td className="p-1">{g.block}</td><td className="p-1">{g.missing}</td><td className="p-1">{g.partial}</td><td className="p-1">{g.validated}</td></tr>)}</tbody></table></div></section>
 {!report.predictions&&<p className="text-sm">Nenhuma previsão congelada visível. Utilize o Motor Econômico existente para registrar uma previsão e vinculá-la a uma venda compatível; não foi criada previsão automaticamente.</p>}
 <div className="flex flex-wrap gap-1">{([{id:'all',label:'Todos os pedidos'},{id:'reviewed',label:'Com revisão'},{id:'missing',label:'Sem revisão'}] as const).map(x=><Button key={x.id} size="sm" variant={filter===x.id?'default':'outline'} aria-pressed={filter===x.id} onClick={()=>{setFilter(x.id);setPage(0);}}>{x.label}</Button>)}<Button variant="outline" size="sm" onClick={()=>{setChannel(null);setPage(0);}}>Todos os canais</Button></div>
 <h4 className="font-medium">Pedidos{channel?' · '+channel:''}</h4>
 <Input aria-label="Buscar pedido" placeholder="Número do pedido" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/>
 {appUser?.role?.trim().toLocaleUpperCase('pt-BR')==='ADMINISTRADOR'&&<div className="space-y-2"><Button variant="outline" size="sm" onClick={()=>setMetrics(v=>!v)}>{metrics?'Recolher':'Consultar'} métricas observadas B2/B3</Button>{metrics&&<PreparationMetricsPanel orders={rows.map(r=>({id:r.order.id,channel:r.order.channel||'Não informado'}))} scopeLabel="Pedidos da lista filtrada no painel de custos; não é um censo da empresa."/>}</div>}
 {!rows.length&&<p>Nenhum pedido visível no filtro.</p>}
 {rows.slice(page*size,(page+1)*size).map(r=><details key={r.order.id} className="rounded border p-2 text-sm"><summary>{(r.order as ScopedOrder).internal_order_number||r.order.order_number||r.order.id} · {money(r.gross)} · {r.review?r.observedCount+'/7 blocos observados':'Sem revisão'}</summary><p>{r.order.channel||'Sem canal'} · {r.order.status}</p><Link className="underline" to={'/operacoes?tab=orders&orderId='+encodeURIComponent(r.order.id)}>Abrir pedido</Link>
 {r.review&&<><p>Última revisão: {r.review.row.created_at} · {r.review.versions} revisão(ões).</p>{r.prediction?<p>Previsão: {r.prediction.marketplace} · vigência {r.prediction.effective_at} · produto {r.prediction.product_id||'não identificado'} · variante {r.prediction.variant_id||'não identificada'}</p>:<p>Snapshot da previsão indisponível.</p>}
 <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr>{['Bloco','Previsto','Observado','Diferença validada'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{r.comparison.map(x=><tr key={x.block} className="border-t"><td className="p-1">{x.block}</td><td className="p-1">{money(x.predicted)}</td><td className="p-1">{money(x.observed)} {x.status==='partial'?'(parcial)':''}</td><td className="p-1">{money(x.delta)}</td></tr>)}</tbody></table></div>
 <p className="text-xs break-all">Snapshot {r.review.row.prediction_snapshot_id} · revisão {r.review.row.id}</p></>}
 <p className="text-xs">Margem e lucro realizados: não apurados. Não atribuir custos por produto a partir do total do pedido.</p></details>)}
 {rows.length>size&&<div className="flex justify-between items-center"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span>{page+1} / {Math.ceil(rows.length/size)}</span><Button size="sm" variant="outline" disabled={(page+1)*size>=rows.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
 </>}
 {report&&<details className="rounded border p-3 space-y-2">
 <summary className="font-medium cursor-pointer">Previsões congeladas por produto, apresentação e conta — todos os períodos ({frozen.length})</summary>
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
 </section>;
}
