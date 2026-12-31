import {useEffect,useMemo,useState} from 'react';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import {CHANNELS,CHANNEL_LABEL,summarizeChannelRows,isReviewInPeriod,isReviewOutsidePeriod,type Channel,type ChannelRow} from '@/lib/financial/multichannelReceivables';
import {readMultichannelReceivables} from '@/lib/financial/readMultichannelReceivables';
import {readMultichannelB1,type B1Reference} from '@/lib/financial/readMultichannelB1';
import {CommercialMarginDecisionQueue} from './CommercialMarginDecisionQueue';
import {ShopeeReceivablesPanorama} from './ShopeeReceivablesPanorama';
import {salesChannelFamily} from '@/lib/salesChannels';
import {channelTitles as FAMILY_LABEL, type ChannelSelection as Selection} from '@/lib/financial/businessWorkspace';
import {Upload} from 'lucide-react';
import {readOrderAdditionalEconomicReferences} from '@/lib/financial/readShopeeAdditionalEconomicReferences';
import type {AdditionalCosts} from '@/lib/financial/shopeeExtendedMargin';
import {summarizeCoverage} from '@/lib/financial/orderChannelCoverage';
import {multichannelMargin,BLOCKS,type SharedShopeeEvidence} from '@/lib/financial/multichannelMargin';

const todayBR=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const offset=(date:string,n:number)=>new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const br=(d:string|null)=>d?d.split('-').reverse().join('/'):'—';
const money=(c:number|null|undefined)=>c==null?'Não evidenciado':formatCurrency(c/100);
const stateLabel:Record<ChannelRow['state'],string>={open:'Em aberto',forecast:'Previsto pelo relatório',received:'Recebido registrado',conciliated:'Conciliado',review:'Revisar',historic:'Histórico preservado'};

interface ChannelProps {
 selection: Selection;
 onSelect: (selection:Selection)=>void;
 onRefresh?: ()=>void;
 onOpenAccounts: ()=>void;
 onImport: (mode:'statement'|'collection')=>void;
 importRevision: number;
 simulationPath: string;
}

export function ChannelReceivablesSection({selection,onSelect,onRefresh,onOpenAccounts,onImport,importRevision,simulationPath}: ChannelProps){
 const [shopeeEvidence,setShopeeEvidence]=useState<SharedShopeeEvidence>({});
 // Retain session evidence for comparison, but a direct link to a different
 // channel must not initiate any Shopee wallet requests.
 const [visitedShopee,setVisitedShopee]=useState(selection==='shopee');
 useEffect(()=>{if(selection==='shopee')setVisitedShopee(true);},[selection]);
 return <section className="min-w-0 space-y-4" aria-label="Recebíveis por canal">
  <div className="flex flex-wrap items-center justify-between gap-3">
    <h2 className="text-base font-semibold tracking-tight sm:text-lg">Recebíveis por canal</h2>
    <select className="h-10 max-w-full rounded-lg border bg-card px-2 text-sm sm:hidden" value={selection}
      aria-label="Selecionar canal" onChange={e=>onSelect(e.target.value as Selection)}>
      {(Object.keys(FAMILY_LABEL) as Selection[]).map(k=><option key={k} value={k}>{FAMILY_LABEL[k]}</option>)}
    </select>
    <div role="group" aria-label="Selecionar canal" className="hidden flex-wrap gap-1 rounded-xl border bg-card p-1 sm:flex">
      {(Object.keys(FAMILY_LABEL) as Selection[]).map(k=>
        <Button key={k} size="sm" variant="ghost" className="h-auto min-h-9 px-2 text-xs aria-pressed:bg-blue-700 aria-pressed:text-white sm:px-3 sm:text-sm"
          aria-pressed={selection===k} onClick={()=>{if(selection!==k)onSelect(k);}}>{FAMILY_LABEL[k]}</Button>)}
    </div>
  </div>
  {(visitedShopee||selection==='shopee')&&<div hidden={selection!=='shopee'}>
    <ShopeeReceivablesPanorama onEconomicEvidence={setShopeeEvidence} onRefresh={onRefresh}
      onOpenAccounts={onOpenAccounts} onImport={()=>onImport('statement')} importRevision={importRevision}
      simulationPath={simulationPath}/>
  </div>}
  {selection==='mercado_livre'&&<div className="flex flex-wrap items-center gap-2">
    <Button onClick={()=>onImport('collection')}><Upload size={16}/>Vendas e créditos do Mercado Pago</Button>
    <Button variant="outline" onClick={()=>onImport('statement')}>Importar extrato bancário</Button>
  </div>}
  {selection!=='shopee'&&<div className="min-w-0 rounded-xl bg-card"><MultichannelReceivables key={importRevision} selection={selection} shopeeEvidence={shopeeEvidence} simulationPath={simulationPath}/></div>}
 </section>;
}

function MultichannelReceivables({selection,shopeeEvidence,simulationPath}:{selection:Exclude<Selection,'shopee'>;shopeeEvidence:SharedShopeeEvidence;simulationPath:string}){
 const [source,setSource]=useState<Awaited<ReturnType<typeof readMultichannelReceivables>>|null>(null),[revision,setRevision]=useState(0),[error,setError]=useState('');
 const [horizon,setHorizon]=useState(30),[past,setPast]=useState(15),[shop,setShop]=useState(''),[bank,setBank]=useState(''),[mode,setMode]=useState<'open'|'received'|'review'|'reviewOutside'|'historic'>('open'),[search,setSearch]=useState(''),[page,setPage]=useState(0);
 const [refs,setRefs]=useState<Record<string,B1Reference>>({}),[refBusy,setRefBusy]=useState(false),[refError,setRefError]=useState(false);
 const [extra,setExtra]=useState<Record<string,AdditionalCosts>>({}),[extraBusy,setExtraBusy]=useState(false),[extraError,setExtraError]=useState(false),[origin,setOrigin]=useState<Channel|''>('');
 const today=todayBR(),until=offset(today,horizon),from=offset(today,1-past);
 useEffect(()=>{const controller=new AbortController();setSource(null);setError('');
  readMultichannelReceivables(today,controller.signal).then(r=>{if(!controller.signal.aborted)setSource(r);},()=>{if(!controller.signal.aborted)setError('Não foi possível completar a leitura de recebíveis e identidades. Nenhum total foi presumido.');});
  return()=>controller.abort();
 },[today,revision]);
 useEffect(()=>{setShop('');setBank('');setPage(0);setSearch('');setMode('open');setOrigin('');},[selection]);
 useEffect(()=>{setPage(0);},[shop,bank,horizon,past,mode,search,origin]);
 const selectionRows=useMemo(()=>source?.rows.filter(r=>(selection==='all'||salesChannelFamily(r.channel)===selection)&&(!origin||r.channel===origin)).map(r=>{const e=shopeeEvidence[r.orderId];return r.channel==='shopee'&&e?.shopId===r.shopId&&r.open===r.registered&&r.paid===0?{...r,netForecast:e.escrowCents}:r;})??[],[source,selection,origin,shopeeEvidence]);
 const shopOptions=useMemo(()=>{const m=new Map(selectionRows.filter(r=>r.shopId).map(r=>[r.shopId!,r.shopName]));if(selection==='mercado_livre')for(const s of source?.shops??[])if(s.is_active&&s.platform_id===source?.canonicalPlatforms.mercado_livre)m.set(s.id,s.name);return [...m.entries()].sort((a,b)=>a[1].localeCompare(b[1]));},[selectionRows,selection,source]);
 const scoped=useMemo(()=>selectionRows.filter(r=>!shop||r.shopId===shop),[selectionRows,shop]);
 const bankOptions=useMemo(()=>[...new Map(scoped.flatMap(r=>r.movements.filter(m=>m.date>=from&&m.date<=today).map(m=>[m.accountId,m.accountName] as const))).entries()].sort((a,b)=>a[1].localeCompare(b[1])),[scoped,from,today]);
 const selectedBank=bankOptions.some(([id])=>id===bank)?bank:'';
 const report=summarizeChannelRows(scoped,today,until,from,selectedBank);
 const coverage=source?.coverage?.filter(r=>(selection==='all'||r.family===selection)&&(!origin||r.origin===origin)&&(!shop||r.shopId===shop))??[];
 const coverageSummary=summarizeCoverage(coverage);
 const coverageGroups=[...new Map(coverage.map(r=>[r.origin+'|'+(r.shopId??''),{origin:r.origin,originLabel:r.originLabel,shopId:r.shopId,shopName:r.shopName}])).entries()].map(([key,g])=>({key,...g,summary:summarizeCoverage(coverage.filter(r=>r.origin===g.origin&&r.shopId===g.shopId))}));
 const missingML=scoped.filter(r=>r.channel==='mercado_livre'&&r.open>0&&r.forecastDate<=until&&r.netForecast===null&&r.state!=='review'&&r.state!=='historic');
 const isOpen=(r:ChannelRow)=>r.state!=='historic'&&r.open>0&&r.forecastDate<=until;
 const inPeriod=(r:ChannelRow)=>r.movements.some(m=>m.date>=from&&m.date<=today&&(!selectedBank||m.accountId===selectedBank));
 const isReview=(r:ChannelRow)=>isReviewInPeriod(r,today,until,from);
 const orderCounts=useMemo(()=>{const out=new Map<string,number>();for(const r of scoped)out.set(r.orderId,(out.get(r.orderId)??0)+1);return out;},[scoped]);
 const costIds=[...new Set(scoped.filter(r=>r.channel!=='shopee'&&r.state!=='review'&&r.state!=='historic'&&orderCounts.get(r.orderId)===1&&(isOpen(r)||inPeriod(r))).map(r=>r.orderId))].sort().join(',');
 useEffect(()=>{const controller=new AbortController();setRefs({});setRefError(false);setRefBusy(!!costIds);
  if(costIds)readMultichannelB1(costIds.split(','),controller.signal).then(v=>{if(!controller.signal.aborted)setRefs(v);},()=>{if(!controller.signal.aborted)setRefError(true);}).finally(()=>{if(!controller.signal.aborted)setRefBusy(false);});
  return()=>controller.abort();
 },[costIds,revision]);
 const identityKey=JSON.stringify(scoped.filter(r=>r.channel!=='shopee'&&r.state!=='review'&&r.state!=='historic'&&orderCounts.get(r.orderId)===1&&(isOpen(r)||inPeriod(r))).map(r=>({orderId:r.orderId,channel:r.channel,shopId:r.shopId})).sort((a,b)=>a.orderId.localeCompare(b.orderId)));
 useEffect(()=>{const controller=new AbortController();setExtra({});setExtraError(false);const identities=JSON.parse(identityKey);setExtraBusy(identities.length>0);if(identities.length)readOrderAdditionalEconomicReferences(identities,today,controller.signal).then(v=>{if(!controller.signal.aborted)setExtra(v);},()=>{if(!controller.signal.aborted)setExtraError(true);}).finally(()=>{if(!controller.signal.aborted)setExtraBusy(false);});return()=>controller.abort();},[identityKey,today,revision]);
 const comparable=(r:ChannelRow)=>{
  if(r.state==='review'||r.state==='historic'||orderCounts.get(r.orderId)!==1)return null;
  if(r.reconciled!==null&&inPeriod(r)&&r.movements.every(m=>m.date>=from&&m.date<=today&&(!selectedBank||m.accountId===selectedBank)))return {base:r.reconciled,label:'Crédito conciliado'};
  if(isOpen(r)&&r.open===r.registered&&r.paid===0&&r.channel==='mercado_livre'&&r.netForecast!==null&&r.netForecast===r.open)return {base:r.netForecast,label:'Líquido do relatório MP'};
  if(isOpen(r)&&r.open===r.registered&&r.paid===0&&r.channel==='shopee'&&r.netForecast!==null)return {base:r.netForecast,label:'Líquido oficial Shopee'};
  if(isOpen(r)&&r.open===r.registered&&r.paid===0&&['direto','whatsapp'].includes(r.channel)&&r.gross===r.registered)return {base:r.open,label:'Principal cadastrado'};
  return null;
 };
 const costs=(r:ChannelRow)=>{const shared=shopeeEvidence[r.orderId],same=shared?.shopId===r.shopId;return {ref:r.channel==='shopee'?(same?shared?.reference:undefined):refs[r.orderId],extra:r.channel==='shopee'?(same?shared?.extra:undefined):extra[r.orderId]};};
 const margins=scoped.flatMap(r=>{const basis=comparable(r),source=costs(r);if(!basis)return [];const margin=multichannelMargin(r,basis,source.ref,source.extra);return [{r,basis,margin,ref:source.ref}];});
 const marginGroups=[...new Map(margins.map(x=>[x.r.channel+'|'+x.basis.label,{channel:x.r.channel,basis:x.basis.label}])).values()].map(g=>{
  const all=margins.filter(m=>m.r.channel===g.channel&&m.basis.label===g.basis),values=all.filter(m=>m.margin.subtotal!==null&&m.basis.base>0),base=values.reduce((n,x)=>n+x.basis.base,0),cost=values.reduce((n,x)=>n+x.margin.subtotal!,0),cap=values.filter(m=>m.margin.capital!==null);return {...g,base,cost,balance:base-cost,count:values.length,total:all.length,negative:values.filter(x=>x.margin.balance!<0).length,capital:cap.length?cap.reduce((n,x)=>n+x.margin.capital!,0):null,coverage:BLOCKS.map(block=>({block,known:all.filter(m=>{const l=m.margin.lines.find(x=>x.block===block);return l?.cents!==null&&l?.cents!==undefined||l?.nature==='embedded';}).length,complete:all.filter(m=>m.margin.lines.some(x=>x.block===block&&x.complete)).length}))};
 });
 const decisionInputs=scoped.filter(r=>r.state!=='review'&&r.state!=='historic'&&orderCounts.get(r.orderId)===1&&(isOpen(r)||inPeriod(r))).map(row=>{const basis=comparable(row),src=costs(row);return {row,basis,ref:src.ref,margin:multichannelMargin(row,basis,src.ref,src.extra)};});
 const filtered=scoped.filter(r=>(mode==='open'?isOpen(r):mode==='received'?r.state!=='historic'&&inPeriod(r):mode==='review'?isReview(r):mode==='reviewOutside'?isReviewOutsidePeriod(r,from):r.state==='historic')&&(!search||[r.orderNumber,r.operation??'',r.shopName].some(x=>x.toLowerCase().includes(search.toLowerCase())))).sort((a,b)=>mode==='received'?(b.creditDate??'').localeCompare(a.creditDate??''):a.forecastDate.localeCompare(b.forecastDate));
 const pages=Math.max(1,Math.ceil(filtered.length/15)),activePage=Math.min(page,pages-1);
 const grouped=selection==='all'?(['shopee','mercado_livre','direct','others'] as const).map(k=>({id:k,name:FAMILY_LABEL[k],rows:scoped.filter(r=>salesChannelFamily(r.channel)===k)})):
  selection==='mercado_livre'?[...new Map([...shopOptions.filter(([id])=>!shop||id===shop),...scoped.map(r=>[r.shopId??'',r.shopName] as [string,string])]).entries()].map(([id,name])=>({id,name,rows:scoped.filter(r=>(r.shopId??'')===id)})):
  CHANNELS.filter(k=>salesChannelFamily(k)===selection&&(!origin||origin===k)).map(k=>({id:k,name:CHANNEL_LABEL[k],rows:scoped.filter(r=>r.channel===k)}));
 const dates=[...new Set(scoped.filter(isOpen).map(r=>r.forecastDate))].sort();
 const timing=scoped.filter(r=>r.timingDays!==null&&r.channel==='mercado_livre'&&r.reconciled!==null&&r.creditDate&&r.creditDate>=from&&r.creditDate<=today&&inPeriod(r));
 const exceptions=source?.exceptions.filter(e=>(selection==='all'||salesChannelFamily(e.channel)===selection)&&(!origin||origin===e.channel)&&(!shop||shop===e.shopId))??[];
 const details=(r:ChannelRow)=>{
  const b=comparable(r),src=costs(r),m=multichannelMargin(r,b,src.ref,src.extra);
  return <><p>{money(m.subtotal)} · custos conhecidos</p>{b&&m.balance!==null&&<p className={m.balance<0?'text-red-700 font-medium':'text-slate-600'}>Saldo parcial {money(m.balance)} · {b.label}</p>}
   {src.ref?.b2b3?.singlePresentation&&<p className="text-[11px]">{src.ref.presentationProductName??''} · {src.ref.b2b3.singlePresentation.name}</p>}
   <details><summary className="cursor-pointer text-xs font-medium">Composição B1–B9</summary>{m.lines.map(l=><div key={l.block} className="border-t py-1"><strong>{l.block} · {l.nature==='embedded'?'No líquido':money(l.cents)}</strong><p>{l.label}{l.complete?' · referência completa':''}</p></div>)}</details>
   <p className="text-[11px] text-muted-foreground">{refBusy||extraBusy?'Consultando…':!b?'Base não comparável':m.subtotal===null?'Custo não apurado':'Saldo parcial; não é lucro final'}</p></>;
 };
 if(!source)return <section className="rounded-lg border p-4"><h4 className="font-semibold">Jornada gerencial · {selection==='all'?'comparação multicanais':FAMILY_LABEL[selection]}</h4><p role={error?'alert':'status'} className="text-sm">{error||'Consultando registros existentes…'}</p>{error&&<Button size="sm" variant="outline" onClick={()=>setRevision(v=>v+1)}>Tentar novamente</Button>}</section>;
 return <section className="rounded-xl border p-3 space-y-4">
  <div className="flex items-start justify-between gap-2"><div><h4 className="font-semibold text-lg">{selection==='all'?'Comparativo de recebíveis por canal':'Jornada financeira · '+FAMILY_LABEL[selection]}</h4><p className="text-xs text-muted-foreground">Pedidos com recebíveis ativos e vínculo direto. Previsão e crédito usam períodos diferentes; histórico administrativo não é caixa. Valores em centavos exatos.</p></div><Button size="sm" variant="outline" onClick={()=>setRevision(v=>v+1)}>Atualizar</Button></div>
  <div className="flex flex-wrap gap-2 items-end">
   {(selection==='direct'||selection==='others')&&<label className="text-xs">Origem comercial<select className="block h-9 rounded border bg-background px-2" value={origin} onChange={e=>setOrigin(e.target.value as Channel|'')}><option value="">Todas as origens</option>{CHANNELS.filter(k=>salesChannelFamily(k)===selection).map(k=><option key={k} value={k}>{CHANNEL_LABEL[k]}</option>)}</select></label>}
   <label className="text-xs">Horizonte a receber<select className="block h-9 rounded border bg-background px-2" value={horizon} onChange={e=>setHorizon(Number(e.target.value))}>{[7,14,30,60,90].map(n=><option key={n} value={n}>{n} dias</option>)}</select></label>
   <label className="text-xs">Créditos registrados<select className="block h-9 rounded border bg-background px-2" value={past} onChange={e=>setPast(Number(e.target.value))}>{[7,15,30,60,90].map(n=><option key={n} value={n}>Últimos {n} dias</option>)}</select></label>
   <label className="text-xs">Loja<select className="block h-9 rounded border bg-background px-2" value={shop} onChange={e=>{setShop(e.target.value);setBank('');}}><option value="">Todas</option>{shopOptions.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
   <label className="text-xs">Banco/caixa · somente créditos<select className="block h-9 rounded border bg-background px-2" value={selectedBank} onChange={e=>setBank(e.target.value)}><option value="">Todos</option>{bankOptions.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
  </div>
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{[
   ['A receber · cadastrado',money(report.open),report.openOrders+' pedidos até '+br(until),'bg-blue-50'],
   ['Líquido previsto identificado',money(report.net),report.covered+' recebíveis com escrow ou relatório MP','bg-indigo-50'],
   ['Recebido registrado',money(report.received),report.receivedOrders+' pedidos · '+br(from)+' a '+br(today),'bg-emerald-50'],
   ['Conciliado no período',money(report.reconciled),'Extrato '+money(report.statement)+' · compensado '+money(report.compensated),'bg-emerald-50']
  ].map(([label,value,detail,tone])=><div key={label} className={'rounded-lg border p-3 '+tone}><p className="text-xs text-slate-600">{label}</p><strong className="block text-lg">{value}</strong><p className="text-xs">{detail}</p></div>)}</div>
  <p className="text-xs text-muted-foreground">Dados Mercado Livre/Mercado Pago: relatório e movimentos já registrados, não consulta em tempo real à carteira ou ao banco. Crédito compensado não significa nova entrada. Registros em revisão ficam fora dos totais de crédito. Escrow Shopee usa as mesmas observações da sessão. Consulte valores oficiais na aba Shopee para preencher a comparação; não há consulta duplicada. Ausência de fonte não é saldo zero.</p>
  <div className="overflow-x-auto rounded border"><table className="w-full text-sm text-left"><thead className="bg-muted/50"><tr>{[selection==='all'?'Canal':'Loja/canal','Em aberto','Vencidos','Líquido observado','Recebido','Conciliado','Revisão'].map(x=><th className="p-2 text-xs" key={x}>{x}</th>)}</tr></thead><tbody>{grouped.map(g=>{const s=summarizeChannelRows(g.rows,today,until,from,selectedBank);return <tr key={g.id} className="border-t"><td className="p-2 font-medium">{g.name}</td><td className="p-2">{money(s.open)}<p className="text-xs text-muted-foreground">{s.openOrders} pedidos</p></td><td className="p-2">{money(s.overdue)}</td><td className="p-2">{money(s.net)}</td><td className="p-2">{money(s.received)}</td><td className="p-2">{money(s.reconciled)}</td><td className="p-2">{s.review}</td></tr>;})}</tbody></table></div>
  <section className="rounded border bg-muted/10 p-3 space-y-2" aria-label="Cobertura das novas vendas">
   <h5 className="font-semibold">Cobertura das novas vendas</h5><p className="text-xs text-muted-foreground">Pedidos registrados no Painel de {br(source.coverageStart)} a {br(today)} (até 30 dias; início em 20/12, primeiro dia completo após a transição). Cancelados e devolvidos excluídos. Cobertura identifica vínculo, não valor a receber nem crédito no banco.</p>
   {source.coverage===null?<p className="text-sm text-amber-800">Cobertura indisponível; os recebíveis acima permanecem separados.</p>:<>
    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">{[['Pedidos novos',coverageSummary.total],['Na jornada',coverageSummary.covered],['Revisar vínculo',coverageSummary.review],['Registro preservado',coverageSummary.preserved],['Sem vínculo',coverageSummary.missing]].map(([label,n])=><div className="rounded border bg-background p-2" key={label}><strong className="block text-base">{n}</strong>{label}</div>)}</div>
    <details className="text-xs"><summary className="cursor-pointer font-medium">Ver cobertura por origem e loja</summary>
      {coverageGroups.length?<div className="overflow-x-auto"><table className="w-full text-left"><thead><tr>{['Origem / loja','Pedidos','Na jornada','Revisar','Preservado','Sem vínculo'].map(x=><th key={x} className="p-1">{x}</th>)}</tr></thead><tbody>{coverageGroups.map(g=><tr key={g.key} className="border-t"><td className="p-1">{g.originLabel}{g.shopId?' · '+g.shopName:''}</td><td className="p-1">{g.summary.total}</td><td className="p-1">{g.summary.covered}</td><td className="p-1">{g.summary.review}</td><td className="p-1">{g.summary.preserved}</td><td className="p-1">{g.summary.missing}</td></tr>)}</tbody></table></div>:<p>Sem pedidos novos nessa seleção. Não significa ausência de vendas históricas.</p>}
    </details>
    {coverage.some(r=>r.state!=='covered')&&<details className="text-xs rounded border border-amber-200 bg-amber-50 p-2"><summary className="font-medium cursor-pointer">Pedidos novos fora da jornada · {coverage.length-coverageSummary.covered}</summary><div className="max-h-48 overflow-auto">{coverage.filter(r=>r.state!=='covered').map(r=><p className="border-t py-1" key={r.orderId}><strong>{r.number}</strong> · {r.originLabel} · {br(r.date)} · {r.reason}</p>)}</div><p>Nenhum item desta lista é gerado automaticamente como dívida.</p></details>}
   </>}
  </section>
  {dates.length>0&&<div className="rounded border p-3 space-y-1"><h5 className="font-medium">Calendário de recebimentos previstos</h5><div className="max-h-48 overflow-auto"><table className="w-full text-xs text-left"><thead><tr><th className="p-1">Data</th><th className="p-1">Pedidos</th><th className="p-1">Saldo cadastrado</th><th className="p-1">Líquido observado</th></tr></thead><tbody>{dates.map(d=>{const s=summarizeChannelRows(scoped.filter(r=>r.forecastDate===d),today,until,from,selectedBank);return <tr key={d} className="border-t"><td className="p-1">{br(d)}{d<today?' · vencido':''}</td><td className="p-1">{s.openOrders}</td><td className="p-1">{money(s.open)}</td><td className="p-1">{money(s.net)}</td></tr>;})}</tbody></table></div></div>}
  {(selection==='all'||selection==='mercado_livre')&&<div className="rounded border p-3 space-y-1"><h5 className="font-medium">Mercado Livre · prazo previsto × crédito</h5><div className="grid grid-cols-3 gap-2 text-sm"><div><strong>{timing.filter(r=>r.timingDays!<0).length}</strong> antes</div><div><strong>{timing.filter(r=>r.timingDays===0).length}</strong> na data</div><div><strong>{timing.filter(r=>r.timingDays!>0).length}</strong> depois</div></div><p className="text-xs text-muted-foreground">Usa a previsão preservada do relatório e a data do crédito conciliado, não a data de cadastro retificada.</p></div>}
  {(selection==='all'||selection==='mercado_livre')&&missingML.length>0&&<div className="rounded border border-amber-200 bg-amber-50 p-2 text-xs space-y-1"><h5 className="font-semibold">Mercado Livre · previsão líquida ainda não identificada</h5><p>{missingML.length} recebíveis cadastrados · {money(missingML.reduce((n,r)=>n+r.open,0))} em aberto. Não representa líquido oficial nem falha de crédito.</p>{missingML.map(r=><p key={r.id}>{r.orderNumber} · {r.shopName} · {br(r.forecastDate)} · {money(r.open)}</p>)}</div>}
  <details className="rounded border bg-muted/20 p-2 text-xs"><summary className="font-semibold cursor-pointer">Identidade canônica dos canais</summary><p className="mt-1">Origem do pedido = canal comercial. Loja = conta canônica vinculada à plataforma pelo ID; nomes e formatos de anúncio não identificam uma loja. WhatsApp e direto pertencem a Vendas diretas, mas a origem fica preservada. E-commerce e marketplace não especificado ficam em Outros canais até existir origem comercial própria. Atacado é segmento de cliente; entrega, retirada e expedição são logística, não novos canais financeiros. O recebível deve refletir a origem e a conta do pedido; divergências históricas permanecem visíveis e não geram correções por suposição.</p></details>
  <details className="rounded-xl border p-3 space-y-2"><summary className="cursor-pointer text-sm font-semibold">Comparação econômica · B1–B9</summary><div className="space-y-2"><p className="text-xs text-muted-foreground">Mesmos motores e fontes econômicas. Agrupado por canal e base comprovada, sem somar receitas previstas e recebidas. B5 do marketplace já refletido no líquido; B9 capital separado. Ausência de custo não é zero nem lucro final. Não ratear custo entre parcelas.</p>
  {(refBusy||extraBusy)&&<p className="text-sm">Consultando referências econômicas disponíveis…</p>}{(refError||extraError)&&<p className="text-sm text-amber-800">Uma fonte de custos não respondeu; os valores conhecidos permanecem disponíveis.</p>}
  {marginGroups.length?<div className="grid gap-2 lg:grid-cols-2">{marginGroups.map(g=><div className="rounded border bg-indigo-50 p-3 space-y-1" key={g.channel+g.basis}><strong>{CHANNEL_LABEL[g.channel]} · {g.basis}</strong><p className="text-xs">Base dos {g.count} pedidos comparáveis {g.count?money(g.base):'Não apurada'} · custos conhecidos {g.count?money(g.cost):'Não apurados'}</p><p className={g.balance<0?'font-semibold text-red-700':'font-semibold'}>{g.count?'Saldo parcial '+money(g.balance)+' · '+(g.balance/g.base*100).toFixed(1)+'%':'Saldo parcial não apurado'}</p><p className="text-xs">{g.count}/{g.total} pedidos com custos conhecidos · {g.negative} com saldo negativo conhecido · B9 separado {money(g.capital)}</p><div className="grid grid-cols-3 sm:grid-cols-5 gap-1">{g.coverage.map(b=><div key={b.block} className="rounded border bg-white p-1.5 text-xs"><strong>{b.block}</strong><p>{b.known}/{g.total} {b.block==='B5'?'no líquido':'conhecidos'}</p>{b.complete>0&&<p>{b.complete} completos</p>}</div>)}</div></div>)}</div>:<p className="text-sm text-muted-foreground">Sem base comparável; consultar valores oficiais Shopee quando necessário.</p>}
   <CommercialMarginDecisionQueue inputs={decisionInputs} simulationPath={simulationPath} onInspect={r=>{setMode(isOpen(r)?'open':'received');setSearch(r.orderNumber);setPage(0);document.getElementById('fin-rc01-pedidos')?.scrollIntoView({block:'start'});}}/></div>
  </details>
  <div className="rounded border border-amber-200 bg-amber-50 p-2 text-xs space-y-1"><p><strong>Revisão gerencial:</strong> {report.review} pedidos a revisar no recorte · {report.reviewOutside} baixas antigas a revisar fora do recorte · {report.historic} quitações históricas administrativas preservadas. {source.allocationAvailable?'':'Controle de rateio Shopee indisponível. '}</p>
   {report.reviewOutside>0&&<p>Baixas antigas sem comprovação compatível permanecem na fila "Revisão anterior", sem virar dívida ou crédito comprovado.</p>}
   <details><summary className="cursor-pointer font-semibold">Incompatibilidades nos registros · {exceptions.length}</summary><p className="py-1">{exceptions.filter(e=>e.kind==='precision').length} centavos incompatíveis · {exceptions.filter(e=>e.kind==='identity').length} divergências de identidade · {exceptions.filter(e=>e.kind!=='precision'&&e.kind!=='identity').length} outros vínculos/saldos. Fora dos totais; não foram alterados.</p>
    <div className="max-h-56 overflow-auto"><table className="w-full text-left"><thead><tr><th className="p-1">Pedido / origem</th><th className="p-1">Baixa cadastrada</th><th className="p-1">Motivo</th></tr></thead><tbody>{exceptions.map((e,i)=><tr key={e.entryId+'-'+i} className="border-t"><td className="p-1">{e.orderNumber} · {CHANNEL_LABEL[e.channel]}</td><td className="p-1">{br(e.recordedPaymentDate)}</td><td className="p-1">{e.reason}</td></tr>)}</tbody></table></div></details><p>Nenhuma duplicação ou baixa foi criada.</p></div>
  <div id="fin-rc01-pedidos" className="space-y-2"><div className="flex flex-wrap gap-2 items-center">{([['open','Em aberto'],['received','Créditos registrados'],['review','Revisar'],['reviewOutside','Revisão anterior'],['historic','Histórico preservado']] as const).map(([k,label])=><Button key={k} variant={mode===k?'default':'outline'} size="sm" onClick={()=>setMode(k)}>{label}</Button>)}<input className="rounded border bg-background px-2 py-1 text-sm" placeholder="Buscar pedido, operação ou loja" value={search} onChange={e=>setSearch(e.target.value)}/></div>
  <div className="overflow-x-auto rounded border"><table className="w-full text-left text-xs"><thead className="bg-muted/50"><tr>{['Pedido / loja','Vencimento / saldo','Líquido / fonte','Crédito / conta','B1–B9 / saldo parcial','Situação'].map(x=><th className="p-2" key={x}>{x}</th>)}</tr></thead><tbody>{filtered.slice(activePage*15,activePage*15+15).map(r=><tr key={r.id} className="border-t align-top"><td className="p-2"><strong>{r.orderNumber}</strong><p>{r.shopName}</p><p className="text-muted-foreground">{CHANNEL_LABEL[r.channel]}</p></td><td className="p-2"><strong>{br(r.forecastDate)}</strong><p>{money(r.open)} em aberto</p><p>{money(r.registered)} principal</p>{r.forecastDate!==r.dueDate&&<p>Data cadastrada {br(r.dueDate)}</p>}</td><td className="p-2">{r.channel==='mercado_livre'?<><strong>{money(r.netForecast)}</strong><p>Bruto {money(r.gross)}</p><p className="break-all">{r.operation?'Op. '+r.operation:'Operação não evidenciada'}</p></>:r.channel==='shopee'?<><strong>{money(r.netForecast)}</strong><p>Escrow da sessão</p></>:'Não aplicável'}</td><td className="p-2"><strong>{money(r.received)}</strong><p>{br(r.creditDate)}</p>{[...new Set(r.movements.map(m=>m.accountName))].join(', ')}{r.creditKind==='compensated'&&<p>Compensação registrada</p>}{r.reconciled!==null&&<p>{money(r.reconciled)} conciliado</p>}{r.channel==='mercado_livre'&&r.netForecast!==null&&r.reconciled!==null&&<p>Diferença do relatório: {money(r.reconciled-r.netForecast)}</p>}</td><td className="p-2">{details(r)}</td><td className="p-2"><strong className={r.state==='review'?'text-amber-800':r.state==='conciliated'?'text-emerald-800':''}>{stateLabel[r.state]}</strong><p>{r.reason}</p>{r.state==='review'&&r.reviewDate&&<p>Data registrada para revisão: {br(r.reviewDate)} (não comprova crédito)</p>}{r.timingDays!==null&&r.channel==='mercado_livre'&&<p>{Math.abs(r.timingDays)} dias {r.timingDays<0?'antes':r.timingDays>0?'depois':'na data'}</p>}</td></tr>)}</tbody></table>{!filtered.length&&<p className="p-3 text-sm text-muted-foreground">Nenhum pedido com registro elegível nesta seleção.</p>}</div>
  <div className="flex justify-between items-center text-xs"><span>{filtered.length} registros · página {activePage+1}/{pages}</span><div className="flex gap-1"><Button size="sm" variant="outline" disabled={!activePage} onClick={()=>setPage(activePage-1)}>Anterior</Button><Button size="sm" variant="outline" disabled={activePage+1>=pages} onClick={()=>setPage(activePage+1)}>Próxima</Button></div></div></div>
 </section>;
}
