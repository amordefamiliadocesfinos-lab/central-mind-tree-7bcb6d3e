import {useEffect,useMemo,useState} from 'react';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import {CHANNELS,CHANNEL_LABEL,summarizeChannelRows,type Channel,type ChannelRow} from '@/lib/financial/multichannelReceivables';
import {readMultichannelReceivables} from '@/lib/financial/readMultichannelReceivables';
import {readMultichannelB1,type B1Reference} from '@/lib/financial/readMultichannelB1';
import {ShopeeReceivablesPanorama} from './ShopeeReceivablesPanorama';

type Selection='all'|Channel;
const todayBR=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const offset=(date:string,n:number)=>new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const br=(d:string|null)=>d?d.split('-').reverse().join('/'):'—';
const money=(c:number|null|undefined)=>c==null?'Não evidenciado':formatCurrency(c/100);
const stateLabel:Record<ChannelRow['state'],string>={open:'Em aberto',forecast:'Previsto pelo relatório',received:'Recebido registrado',conciliated:'Conciliado',review:'Revisar',historic:'Histórico preservado'};

export function ChannelReceivablesSection(){
 const [selection,setSelection]=useState<Selection>('shopee');
 return <section className="rounded-xl border bg-card p-3 space-y-3" aria-label="Recebíveis por canal">
  <div><h3 className="font-semibold text-lg">Recebíveis por canal</h3><p className="text-xs text-muted-foreground">Jornada e comparação gerencial no Financeiro existente. Selecione o canal; sem novo lançamento ou painel paralelo.</p></div>
  <div className="flex flex-wrap gap-2">{(['shopee','mercado_livre','whatsapp','direto','ecommerce','marketplace','all'] as const).map(k=><Button key={k} size="sm" variant={selection===k?'default':'outline'} onClick={()=>setSelection(k)}>{k==='all'?'Comparar canais':CHANNEL_LABEL[k]}</Button>)}</div>
  <div className={selection==='shopee'?'':'hidden'}><ShopeeReceivablesPanorama/></div>
  {selection!=='shopee'&&<MultichannelReceivables selection={selection}/>}
 </section>;
}

function MultichannelReceivables({selection}:{selection:Exclude<Selection,'shopee'>}){
 const [source,setSource]=useState<Awaited<ReturnType<typeof readMultichannelReceivables>>|null>(null),[revision,setRevision]=useState(0),[error,setError]=useState('');
 const [horizon,setHorizon]=useState(30),[past,setPast]=useState(15),[shop,setShop]=useState(''),[bank,setBank]=useState(''),[mode,setMode]=useState<'open'|'received'|'review'|'historic'>('open'),[search,setSearch]=useState(''),[page,setPage]=useState(0);
 const [refs,setRefs]=useState<Record<string,B1Reference>>({}),[refBusy,setRefBusy]=useState(false),[refError,setRefError]=useState(false);
 const today=todayBR(),until=offset(today,horizon),from=offset(today,1-past);
 useEffect(()=>{const controller=new AbortController();setSource(null);setError('');
  readMultichannelReceivables(today,controller.signal).then(r=>{if(!controller.signal.aborted)setSource(r);},()=>{if(!controller.signal.aborted)setError('Não foi possível completar a leitura de recebíveis e identidades. Nenhum total foi presumido.');});
  return()=>controller.abort();
 },[today,revision]);
 useEffect(()=>{setShop('');setBank('');setPage(0);setSearch('');setMode('open');},[selection]);
 useEffect(()=>{setPage(0);},[shop,bank,horizon,past,mode,search]);
 const selectionRows=useMemo(()=>source?.rows.filter(r=>selection==='all'||r.channel===selection)??[],[source,selection]);
 const shopOptions=useMemo(()=>{const m=new Map(selectionRows.filter(r=>r.shopId).map(r=>[r.shopId!,r.shopName]));if(selection==='mercado_livre')for(const s of source?.shops??[])if(s.is_active&&s.platform?.name.toLowerCase().includes('mercado livre'))m.set(s.id,s.name);return [...m.entries()].sort((a,b)=>a[1].localeCompare(b[1]));},[selectionRows,selection,source]);
 const scoped=useMemo(()=>selectionRows.filter(r=>!shop||r.shopId===shop),[selectionRows,shop]);
 const bankOptions=useMemo(()=>[...new Map(scoped.flatMap(r=>r.movements.filter(m=>m.date>=from&&m.date<=today).map(m=>[m.accountId,m.accountName] as const))).entries()].sort((a,b)=>a[1].localeCompare(b[1])),[scoped,from,today]);
 const selectedBank=bankOptions.some(([id])=>id===bank)?bank:'';
 const report=summarizeChannelRows(scoped,today,until,from,selectedBank);
 const isOpen=(r:ChannelRow)=>r.state!=='historic'&&r.open>0&&r.forecastDate<=until;
 const inPeriod=(r:ChannelRow)=>r.movements.some(m=>m.date>=from&&m.date<=today&&(!selectedBank||m.accountId===selectedBank));
 const isReview=(r:ChannelRow)=>r.state==='review'&&(isOpen(r)||!!r.creditDate&&r.creditDate>=from&&r.creditDate<=today||r.paid>0&&!r.creditDate);
 const orderCounts=useMemo(()=>{const out=new Map<string,number>();for(const r of scoped)out.set(r.orderId,(out.get(r.orderId)??0)+1);return out;},[scoped]);
 const costIds=[...new Set(scoped.filter(r=>r.channel!=='shopee'&&r.state!=='review'&&r.state!=='historic'&&orderCounts.get(r.orderId)===1&&(isOpen(r)||inPeriod(r))).map(r=>r.orderId))].sort().join(',');
 useEffect(()=>{const controller=new AbortController();setRefs({});setRefError(false);setRefBusy(!!costIds);
  if(costIds)readMultichannelB1(costIds.split(','),controller.signal).then(v=>{if(!controller.signal.aborted)setRefs(v);},()=>{if(!controller.signal.aborted)setRefError(true);}).finally(()=>{if(!controller.signal.aborted)setRefBusy(false);});
  return()=>controller.abort();
 },[costIds,revision]);
 const comparable=(r:ChannelRow)=>{
  if(r.channel==='shopee'||r.state==='review'||r.state==='historic'||orderCounts.get(r.orderId)!==1)return null;
  if(r.reconciled!==null&&inPeriod(r)&&r.movements.every(m=>m.date>=from&&m.date<=today&&(!selectedBank||m.accountId===selectedBank)))return {base:r.reconciled,label:'Crédito conciliado'};
  if(isOpen(r)&&r.open===r.registered&&r.paid===0&&r.channel==='mercado_livre'&&r.netForecast!==null&&r.netForecast===r.open)return {base:r.netForecast,label:'Líquido do relatório MP'};
  if(isOpen(r)&&r.open===r.registered&&r.paid===0&&['direto','whatsapp'].includes(r.channel)&&r.gross===r.registered)return {base:r.open,label:'Principal cadastrado'};
  return null;
 };
 const margins=scoped.flatMap(r=>{const b=comparable(r),ref=refs[r.orderId];return b&&ref?.cents!=null&&b.base>0?[{r,b,ref,balance:b.base-ref.cents}]:[];});
 const marginGroups=[...new Map(margins.map(x=>[x.r.channel+'|'+x.b.label,{channel:x.r.channel,basis:x.b.label}])).values()].map(g=>{
  const values=margins.filter(m=>m.r.channel===g.channel&&m.b.label===g.basis),base=values.reduce((n,x)=>n+x.b.base,0),cost=values.reduce((n,x)=>n+x.ref.cents!,0);return {...g,base,cost,balance:base-cost,count:values.length,complete:values.filter(x=>x.ref.complete).length};
 });
 const filtered=scoped.filter(r=>(mode==='open'?isOpen(r):mode==='received'?r.state!=='historic'&&inPeriod(r):mode==='review'?isReview(r):r.state==='historic')&&(!search||[r.orderNumber,r.operation??'',r.shopName].some(x=>x.toLowerCase().includes(search.toLowerCase())))).sort((a,b)=>mode==='received'?(b.creditDate??'').localeCompare(a.creditDate??''):a.forecastDate.localeCompare(b.forecastDate));
 const pages=Math.max(1,Math.ceil(filtered.length/15)),activePage=Math.min(page,pages-1);
 const grouped=selection==='all'?CHANNELS.map(c=>({id:c,name:CHANNEL_LABEL[c],rows:scoped.filter(r=>r.channel===c)})):
  selection==='mercado_livre'||selection==='ecommerce'||selection==='marketplace'?[...new Map([...shopOptions.filter(([id])=>!shop||id===shop),...scoped.map(r=>[r.shopId??'',r.shopName] as [string,string])]).entries()].map(([id,name])=>({id,name,rows:scoped.filter(r=>(r.shopId??'')===id)})):[{id:selection,name:CHANNEL_LABEL[selection],rows:scoped}];
 const dates=[...new Set(scoped.filter(isOpen).map(r=>r.forecastDate))].sort();
 const timing=scoped.filter(r=>r.timingDays!==null&&r.channel==='mercado_livre'&&r.reconciled!==null&&r.creditDate&&r.creditDate>=from&&r.creditDate<=today&&inPeriod(r));
 const exceptions=source?.exceptions.filter(e=>selection==='all'||e.channel===selection)??[];
 const details=(r:ChannelRow)=>{
  const b=comparable(r),ref=refs[r.orderId],margin=b&&ref?.cents!=null?b.base-ref.cents:null;
  return <><p>{money(ref?.cents)} {ref?.cents!=null?(ref.complete?'· B1 completo':'· B1 incompleto'):''}</p>{b&&margin!==null&&<p className={margin<0?'text-red-700':'text-slate-600'}>Saldo parcial {money(margin)} · {b.label}</p>}<p className="text-[11px] text-muted-foreground">{r.channel==='shopee'?'Ver visão Shopee':refBusy?'Consultando…':!b?'Base não comparável':!ref?.cents&&ref?.cents!==0?'Custo não apurado':'Antes dos demais custos'}</p></>;
 };
 if(!source)return <section className="rounded-lg border p-4"><h4 className="font-semibold">Jornada gerencial · {selection==='all'?'comparação multicanais':CHANNEL_LABEL[selection]}</h4><p role={error?'alert':'status'} className="text-sm">{error||'Consultando registros existentes…'}</p>{error&&<Button size="sm" variant="outline" onClick={()=>setRevision(v=>v+1)}>Tentar novamente</Button>}</section>;
 return <section className="rounded-xl border p-3 space-y-4">
  <div className="flex items-start justify-between gap-2"><div><h4 className="font-semibold text-lg">{selection==='all'?'Comparativo de recebíveis por canal':'Jornada financeira · '+CHANNEL_LABEL[selection]}</h4><p className="text-xs text-muted-foreground">Pedidos com recebíveis ativos e vínculo direto. Previsão e crédito usam períodos diferentes; histórico administrativo não é caixa. Valores em centavos exatos.</p></div><Button size="sm" variant="outline" onClick={()=>setRevision(v=>v+1)}>Atualizar</Button></div>
  <div className="flex flex-wrap gap-2 items-end">
   <label className="text-xs">Horizonte a receber<select className="block h-9 rounded border bg-background px-2" value={horizon} onChange={e=>setHorizon(Number(e.target.value))}>{[7,14,30,60,90].map(n=><option key={n} value={n}>{n} dias</option>)}</select></label>
   <label className="text-xs">Créditos registrados<select className="block h-9 rounded border bg-background px-2" value={past} onChange={e=>setPast(Number(e.target.value))}>{[7,15,30,60,90].map(n=><option key={n} value={n}>Últimos {n} dias</option>)}</select></label>
   <label className="text-xs">Loja<select className="block h-9 rounded border bg-background px-2" value={shop} onChange={e=>{setShop(e.target.value);setBank('');}}><option value="">Todas</option>{shopOptions.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
   <label className="text-xs">Banco/caixa · somente créditos<select className="block h-9 rounded border bg-background px-2" value={selectedBank} onChange={e=>setBank(e.target.value)}><option value="">Todos</option>{bankOptions.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
  </div>
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{[
   ['A receber · cadastrado',money(report.open),report.openOrders+' pedidos até '+br(until),'bg-blue-50'],
   ['Líquido previsto · relatório MP',money(report.net),report.covered+' recebíveis com fonte oficial reconhecida','bg-indigo-50'],
   ['Recebido registrado',money(report.received),report.receivedOrders+' pedidos · '+br(from)+' a '+br(today),'bg-emerald-50'],
   ['Conciliado no período',money(report.reconciled),'Extrato '+money(report.statement)+' · compensado '+money(report.compensated),'bg-emerald-50']
  ].map(([label,value,detail,tone])=><div key={label} className={'rounded-lg border p-3 '+tone}><p className="text-xs text-slate-600">{label}</p><strong className="block text-lg">{value}</strong><p className="text-xs">{detail}</p></div>)}</div>
  <p className="text-xs text-muted-foreground">Dados Mercado Livre/Mercado Pago: relatório e movimentos já registrados, não consulta em tempo real à carteira ou ao banco. Crédito compensado não significa nova entrada. Registros em revisão ficam fora dos totais de crédito. Para escrow, carteira e saques Shopee use a seleção Shopee. Ausência de fonte não é saldo zero.</p>
  <div className="overflow-x-auto rounded border"><table className="w-full text-sm text-left"><thead className="bg-muted/50"><tr>{[selection==='all'?'Canal':'Loja/canal','Em aberto','Vencidos','Líquido MP','Recebido','Conciliado','Revisão'].map(x=><th className="p-2 text-xs" key={x}>{x}</th>)}</tr></thead><tbody>{grouped.map(g=>{const s=summarizeChannelRows(g.rows,today,until,from,selectedBank);return <tr key={g.id} className="border-t"><td className="p-2 font-medium">{g.name}</td><td className="p-2">{money(s.open)}<p className="text-xs text-muted-foreground">{s.openOrders} pedidos</p></td><td className="p-2">{money(s.overdue)}</td><td className="p-2">{money(s.net)}</td><td className="p-2">{money(s.received)}</td><td className="p-2">{money(s.reconciled)}</td><td className="p-2">{s.review}</td></tr>;})}</tbody></table></div>
  {dates.length>0&&<div className="rounded border p-3 space-y-1"><h5 className="font-medium">Calendário de recebimentos previstos</h5><div className="max-h-48 overflow-auto"><table className="w-full text-xs text-left"><thead><tr><th className="p-1">Data</th><th className="p-1">Pedidos</th><th className="p-1">Saldo cadastrado</th><th className="p-1">Líquido informado MP</th></tr></thead><tbody>{dates.map(d=>{const s=summarizeChannelRows(scoped.filter(r=>r.forecastDate===d),today,until,from,selectedBank);return <tr key={d} className="border-t"><td className="p-1">{br(d)}{d<today?' · vencido':''}</td><td className="p-1">{s.openOrders}</td><td className="p-1">{money(s.open)}</td><td className="p-1">{money(s.net)}</td></tr>;})}</tbody></table></div></div>}
  {(selection==='all'||selection==='mercado_livre')&&<div className="rounded border p-3 space-y-1"><h5 className="font-medium">Mercado Livre · prazo previsto × crédito</h5><div className="grid grid-cols-3 gap-2 text-sm"><div><strong>{timing.filter(r=>r.timingDays!<0).length}</strong> antes</div><div><strong>{timing.filter(r=>r.timingDays===0).length}</strong> na data</div><div><strong>{timing.filter(r=>r.timingDays!>0).length}</strong> depois</div></div><p className="text-xs text-muted-foreground">Usa a previsão preservada do relatório e a data do crédito conciliado, não a data de cadastro retificada.</p></div>}
  <div className="rounded-xl border border-indigo-200 p-3 space-y-2"><h5 className="font-semibold">Comparação econômica · B1 de referência</h5><p className="text-xs text-muted-foreground">Mesmo motor B1, somente quantidade física explícita. Bases diferentes permanecem separadas; saldo conhecido não é lucro final. B2–B9 não presumidos, custos não rateados entre parcelas; Shopee detalhada na própria visão.</p>{refBusy?<p className="text-sm">Consultando custos de referência…</p>:refError?<p className="text-sm text-amber-800">Fonte B1 indisponível; valores financeiros preservados.</p>:marginGroups.length?<div className="grid gap-2 sm:grid-cols-2">{marginGroups.map(g=><div className="rounded border bg-indigo-50 p-2" key={g.channel+g.basis}><strong>{CHANNEL_LABEL[g.channel]} · {g.basis}</strong><p className="text-xs">Base {money(g.base)} · B1 conhecido {money(g.cost)}</p><p className={g.balance<0?'font-semibold text-red-700':'font-semibold'}>Saldo parcial {money(g.balance)} · {(g.balance/g.base*100).toFixed(1)}%</p><p className="text-xs">{g.complete}/{g.count} pedidos com B1 completo · referência de custo atual</p></div>)}</div>:<p className="text-sm text-muted-foreground">Sem base e custo suficientes para comparar.</p>}</div>
  <div className="rounded border border-amber-200 bg-amber-50 p-2 text-xs"><strong>Exceções:</strong> {exceptions.length} identidades, vínculos ou centavos incompatíveis excluídos · {report.review} pedidos a revisar no recorte · {report.historic} recebíveis históricos preservados. {source.allocationAvailable?'':'Controle de rateio Shopee indisponível. '}Nenhuma duplicação ou baixa foi criada.</div>
  <div className="space-y-2"><div className="flex flex-wrap gap-2 items-center">{([['open','Em aberto'],['received','Créditos registrados'],['review','Revisar'],['historic','Histórico preservado']] as const).map(([k,label])=><Button key={k} variant={mode===k?'default':'outline'} size="sm" onClick={()=>setMode(k)}>{label}</Button>)}<input className="rounded border bg-background px-2 py-1 text-sm" placeholder="Buscar pedido, operação ou loja" value={search} onChange={e=>setSearch(e.target.value)}/></div>
  <div className="overflow-x-auto rounded border"><table className="w-full text-left text-xs"><thead className="bg-muted/50"><tr>{['Pedido / loja','Vencimento / saldo','Relatório MP','Crédito / conta','B1 / saldo parcial','Situação'].map(x=><th className="p-2" key={x}>{x}</th>)}</tr></thead><tbody>{filtered.slice(activePage*15,activePage*15+15).map(r=><tr key={r.id} className="border-t align-top"><td className="p-2"><strong>{r.orderNumber}</strong><p>{r.shopName}</p><p className="text-muted-foreground">{CHANNEL_LABEL[r.channel]}</p></td><td className="p-2"><strong>{br(r.forecastDate)}</strong><p>{money(r.open)} em aberto</p><p>{money(r.registered)} principal</p>{r.forecastDate!==r.dueDate&&<p>Data cadastrada {br(r.dueDate)}</p>}</td><td className="p-2">{r.channel==='mercado_livre'?<><strong>{money(r.netForecast)}</strong><p>Bruto {money(r.gross)}</p><p className="break-all">{r.operation?'Op. '+r.operation:'Operação não evidenciada'}</p></>:'Não aplicável'}</td><td className="p-2"><strong>{money(r.received)}</strong><p>{br(r.creditDate)}</p>{[...new Set(r.movements.map(m=>m.accountName))].join(', ')}{r.creditKind==='compensated'&&<p>Compensação registrada</p>}{r.reconciled!==null&&<p>{money(r.reconciled)} conciliado</p>}{r.channel==='mercado_livre'&&r.netForecast!==null&&r.reconciled!==null&&<p>Diferença do relatório: {money(r.reconciled-r.netForecast)}</p>}</td><td className="p-2">{details(r)}</td><td className="p-2"><strong className={r.state==='review'?'text-amber-800':r.state==='conciliated'?'text-emerald-800':''}>{stateLabel[r.state]}</strong><p>{r.reason}</p>{r.timingDays!==null&&r.channel==='mercado_livre'&&<p>{Math.abs(r.timingDays)} dias {r.timingDays<0?'antes':r.timingDays>0?'depois':'na data'}</p>}</td></tr>)}</tbody></table>{!filtered.length&&<p className="p-3 text-sm text-muted-foreground">Nenhum pedido com registro elegível nesta seleção.</p>}</div>
  <div className="flex justify-between items-center text-xs"><span>{filtered.length} registros · página {activePage+1}/{pages}</span><div className="flex gap-1"><Button size="sm" variant="outline" disabled={!activePage} onClick={()=>setPage(activePage-1)}>Anterior</Button><Button size="sm" variant="outline" disabled={activePage+1>=pages} onClick={()=>setPage(activePage+1)}>Próxima</Button></div></div></div>
 </section>;
}
