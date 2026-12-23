import {useEffect,useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowRight,CalendarClock,BarChart3,Landmark,Wallet,FileCheck2,AlertTriangle} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import type {ForecastReceipt,ForecastRow} from '@/lib/financial/shopeeReceivablesPanorama';
import {buildManagementJourney,summarizeJourney,type JourneyLink,type JourneyMovement,type ShopWalletResult,type JourneyRow} from '@/lib/financial/shopeeManagementJourney';
import {fetchWalletObservation} from '@/lib/financial/shopeeWalletScreen';
import {COST_MANAGEMENT_PATH} from '@/lib/financial/costManagementNavigation';
import {formatCurrency} from '@/lib/utils';
import {ShopeeEscrowEvidencePanel} from './ShopeeEscrowEvidencePanel';

const money=(cents:number|null)=>cents===null?'Não evidenciado':formatCurrency(cents/100);
const day=(v:string|null)=>!v?'—':v.includes('T')?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(v)):v.split('-').reverse().join('/');
const walletLabel=(r:JourneyRow)=>r.walletState==='observed'?'Renda observada':r.walletState==='no_observation'?'Não observada na janela':r.walletState==='review'?'Renda a revisar':'Fonte indisponível';
const payoutLabel=(r:JourneyRow)=>r.payoutState==='linked'?'Repasse registrado':r.payoutState==='review'?'Repasse a revisar':r.payoutState==='unavailable'?'Fonte indisponível':'Sem vínculo de repasse';
const bankLabel=(r:JourneyRow)=>r.bankState==='documented'?'Crédito documentado no recebível':r.bankState==='review'?'Crédito a revisar':r.bankState==='unavailable'?'Fonte indisponível':'Sem crédito documental direto';
const actionLabels:Record<JourneyRow['action'],{label:string;detail:string;tone:string}>={
 review:{label:'Revisar divergência',detail:'Identidade, valores ou evidência exigem conferência.',tone:'bg-amber-100 text-amber-900'},
 overdue:{label:'Recebível vencido',detail:'O prazo previsto passou; verificar situação na Shopee e extrato.',tone:'bg-red-100 text-red-900'},
 economic:{label:'Completar previsão econômica',detail:'Vincular a simulação B1–B9 à venda para analisar a margem.',tone:'bg-indigo-100 text-indigo-900'},
 payout:{label:'Identificar vínculo de repasse',detail:'Há renda observada; o repasse deste pedido ainda não está vinculado.',tone:'bg-sky-100 text-sky-900'},
 bank:{label:'Conferir crédito no banco',detail:'Repasse registrado sem crédito documental direto vinculado.',tone:'bg-cyan-100 text-cyan-900'},
 monitor:{label:'Acompanhar jornada',detail:'Aguardar ou consultar a próxima evidência; não presumir ausência.',tone:'bg-muted text-foreground'},
 closed:{label:'Jornada documentada',detail:'Repasse e crédito compatíveis com a baixa registrada; confira o contexto econômico.',tone:'bg-emerald-100 text-emerald-900'}
};
type Filter='all'|'economic'|'overdue'|'review'|'payout'|'bank'|'open';

export function ShopeeManagementJourney({receipts,rows,today,dateFilter,economicAvailable}:{receipts:ForecastReceipt[];rows:ForecastRow[];today:string;dateFilter:string;economicAvailable:boolean}){
 const [wallets,setWallets]=useState<Record<string,ShopWalletResult>>({}),[links,setLinks]=useState<JourneyLink[]|null>(null),[movements,setMovements]=useState<JourneyMovement[]|null>(null),[loading,setLoading]=useState(true),[walletBusy,setWalletBusy]=useState(true);
 const [filter,setFilter]=useState<Filter>('all'),[page,setPage]=useState(0),[selectedId,setSelectedId]=useState<string|null>(null),[search,setSearch]=useState('');
 const from=new Date(Date.parse(today+'T00:00:00Z')-14*86400000).toISOString().slice(0,10);
 const shopIds=useMemo(()=>Array.from(new Set(receipts.map(r=>r.channel_account_id).filter((v):v is string=>!!v))).sort(),[receipts]);
 useEffect(()=>{
  const controller=new AbortController(),db=supabase as any;
  setWallets({});setLinks(null);setMovements(null);setLoading(true);setWalletBusy(true);setPage(0);setSelectedId(null);
  const orderIds=Array.from(new Set(receipts.map(r=>r.order_id).filter((v):v is string=>!!v))),entryIds=Array.from(new Set(receipts.map(r=>r.id)));
  const all=(query:any)=>readFinancialPages<any>((a,b)=>query.order('id').range(a,b).abortSignal(controller.signal),controller.signal);
  const loadLinks=async()=>{try{const result:JourneyLink[]=[];for(let i=0;i<orderIds.length;i+=75)result.push(...await all(db.from('marketplace_settlement_orders').select('id,order_id,net_value:net_value::text,settlement:marketplace_settlements!marketplace_settlement_orders_settlement_id_fkey(id,channel_account_id,marketplace,status,settlement_date,net_value:net_value::text)',{count:'exact'}).in('order_id',orderIds.slice(i,i+75))));if(!controller.signal.aborted)setLinks(result);}catch{if(!controller.signal.aborted)setLinks(null);}};
  const loadBank=async()=>{try{const result:JourneyMovement[]=[];for(let i=0;i<entryIds.length;i+=75)result.push(...await all(scopeBusinessQuery(db.from('financial_movements').select('id,entry_id,account_id,value:value::text,movement_date,import_hash,import_source,imported_at,account:financial_accounts!financial_movements_account_id_fkey(type)',{count:'exact'})).in('entry_id',entryIds.slice(i,i+75))));if(!controller.signal.aborted)setMovements(result);}catch{if(!controller.signal.aborted)setMovements(null);}};
  Promise.all([loadLinks(),loadBank()]).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  (async()=>{
   const result:Record<string,ShopWalletResult>={};
   try{
    if(import.meta.env.VITE_SHOPEE_FINANCE_EVIDENCE_ENABLED!=='true')throw Error('Wallet disabled');
    const {data,error}=await supabase.auth.getSession();if(error||!data.session?.access_token)throw Error('Session unavailable');
    const jwt=data.session.access_token;
    // One bounded 15-day read per shop, at most two concurrent; no order-by-order scanning.
    for(let i=0;i<shopIds.length;i+=2){
     if(controller.signal.aborted)return;
     await Promise.all(shopIds.slice(i,i+2).map(async id=>{
      try{const observation=await fetchWalletObservation(id,from,today,jwt,AbortSignal.any([controller.signal,AbortSignal.timeout(18000)]));result[id]={status:'available',observation};}
      catch{result[id]={status:'unavailable'};}
     }));
     if(!controller.signal.aborted)setWallets({...result});
    }
   }catch{for(const id of shopIds)result[id]={status:'unavailable'};}
   finally{if(!controller.signal.aborted){setWallets({...result});setWalletBusy(false);}}
  })();
  return()=>controller.abort();
 },[receipts,shopIds,from,today]);
 useEffect(()=>{setPage(0);setSelectedId(null);},[rows,dateFilter]);
 const journeys=useMemo(()=>buildManagementJourney(rows,wallets,links,movements,today,economicAvailable),[rows,wallets,links,movements,today,economicAvailable]);
 const stats=summarizeJourney(journeys);
 const chosen=journeys.find(r=>r.id===selectedId);
 const rowsFiltered=journeys.filter(r=>(!dateFilter||r.dueDate===dateFilter)&&(filter==='all'||(filter==='open'?r.open>0:r.action===filter))&&(!search||[r.orderSn,r.shopName].some(v=>v.toLowerCase().includes(search.toLowerCase()))));
 const pages=Math.max(1,Math.ceil(rowsFiltered.length/10)),effectivePage=Math.min(page,pages-1);
 const visibleShopIds=new Set(journeys.map(r=>r.shopId)),observedShops=[...visibleShopIds].filter(id=>wallets[id]?.status==='available').length;
 const actions=[{key:'economic' as const,label:'Previsão a completar',count:stats.actions.economic},{key:'overdue' as const,label:'Vencidos',count:stats.actions.overdue},{key:'review' as const,label:'Divergências',count:stats.actions.review},{key:'payout' as const,label:'Identificar repasse',count:stats.actions.payout},{key:'bank' as const,label:'Conferir banco',count:stats.actions.bank}];
 const steps=[
  {n:'01',label:'Recebível registrado',value:money(stats.registered),detail:stats.orders+' pedidos · '+money(stats.open)+' em aberto',icon:CalendarClock,tone:'border-blue-200 bg-blue-50 text-blue-950'},
  {n:'02',label:'Renda positiva na carteira',value:stats.wallet.value===null&&walletBusy?'Consultando…':money(stats.wallet.value),detail:stats.wallet.count+' pedidos com eventos · '+observedShops+'/'+visibleShopIds.size+' lojas consultadas',icon:Wallet,tone:'border-violet-200 bg-violet-50 text-violet-950'},
  {n:'03',label:'Repasse registrado no Core',value:loading?'Consultando…':money(stats.payout.value),detail:links===null&&!loading?'Fonte de repasses indisponível':stats.payout.count+' pedidos com vínculo no cadastro',icon:FileCheck2,tone:'border-sky-200 bg-sky-50 text-sky-950'},
  {n:'04',label:'Crédito vinculado ao recebível',value:loading?'Consultando…':money(stats.bank.value),detail:movements===null&&!loading?'Fonte bancária indisponível':stats.bank.count+' pedidos com movimento e identidade de extrato',icon:Landmark,tone:'border-emerald-200 bg-emerald-50 text-emerald-950'}
 ];
 return <section className="space-y-4" aria-label="Jornada financeira e prioridades">
  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 md:p-4 space-y-3 text-slate-900">
   <div className="flex items-start justify-between gap-2"><div><h4 className="font-semibold text-base">Jornada financeira dos pedidos</h4><p className="text-xs text-slate-600">Siga os valores de cada pedido, do previsto ao banco. As etapas são fatos independentes e seus valores não devem ser somados.</p></div><BarChart3 className="w-5 h-5 shrink-0 text-slate-600"/></div>
   <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{steps.map(({icon:Icon,...s})=><div className={'rounded-xl border p-3 space-y-2 '+s.tone} key={s.n}><div className="flex justify-between items-center"><span className="text-[11px] font-semibold tracking-wide">ETAPA {s.n}</span><Icon className="w-5 h-5"/></div><p className="font-medium text-xs">{s.label}</p><strong className="block text-lg leading-tight break-words">{s.value}</strong><p className="text-[11px] opacity-80">{s.detail}</p></div>)}</div>
   <p className="text-xs text-slate-600">Carteira: janela oficial {day(from)} a {day(today)}. Sem observação na janela ou fonte indisponível não significa saldo zero. Repasse cadastrado não prova crédito bancário; a confirmação exige evidência correspondente.</p>
  </div>
  <div className="rounded-xl border p-3 md:p-4 space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="font-semibold">Rentabilidade e decisões do gestor</h4><p className="text-xs text-muted-foreground">Meta gerencial: 30% de margem sobre repasse. Não confundir margem prevista e realizada.</p></div><Button variant="outline" size="sm" asChild><Link to={COST_MANAGEMENT_PATH}>Abrir custos B1–B9 <ArrowRight className="w-4 h-4 ml-1"/></Link></Button></div>
   <div className="grid sm:grid-cols-3 gap-2">
    <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Previsão vinculada</p><strong className="text-xl">{economicAvailable?stats.economicLinked+'/'+stats.orders:'Indisponível'}</strong><p className="text-xs">Pedidos com revisão e snapshot da loja</p></div>
    <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Margem prevista por pedido</p><strong className="text-base">Não apurada</strong><p className="text-xs">Exige composição compatível do pedido</p></div>
    <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Resultado realizado</p><strong className="text-base">Não apurado</strong><p className="text-xs">Líquido e custos comprovados, sem dupla atribuição</p></div>
   </div>
   <div className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-600"/><h5 className="font-medium text-sm">Fila de prioridades (uma ação por pedido)</h5></div>
   <div className="grid gap-2 grid-cols-2 lg:grid-cols-5">{actions.map(a=><button key={a.key} type="button" aria-pressed={filter===a.key} onClick={()=>{setFilter(filter===a.key?'all':a.key);setPage(0);}} className={'text-left rounded-lg border p-2 hover:border-primary transition '+(filter===a.key?'border-primary bg-primary/5':'bg-card')}><span className="text-xs">{a.label}</span><strong className="block text-lg">{a.count}</strong></button>)}</div>
   <p className="text-xs text-muted-foreground">Selecione uma prioridade para revisar a lista. A fila não é classificação de prejuízo quando o custo ainda não foi apurado.</p>
  </div>
  <div className="space-y-2">
   <div className="flex flex-wrap justify-between gap-2 items-center"><h4 className="font-semibold text-sm">Jornada por pedido{dateFilter?' · '+day(dateFilter):''}</h4><div className="flex gap-1"><Button variant={filter==='all'?'default':'outline'} size="sm" onClick={()=>{setFilter('all');setPage(0);}}>Todos</Button><Button variant={filter==='open'?'default':'outline'} size="sm" onClick={()=>{setFilter('open');setPage(0);}}>A receber</Button></div></div>
   <input aria-label="Buscar pedido ou loja" placeholder="Buscar pedido ou loja" className="w-full rounded border bg-background px-3 py-2 text-sm" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/>
   {!rowsFiltered.length?<p className="text-sm text-muted-foreground">Nenhum pedido na seleção.</p>:<div className="overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-muted/50"><tr>{['Pedido / loja','Vencimento / saldo','Carteira','Repasse / banco','Próxima ação'].map(x=><th className="p-2 text-xs font-medium" key={x}>{x}</th>)}</tr></thead><tbody>{rowsFiltered.slice(effectivePage*10,effectivePage*10+10).map(r=><tr className="border-t align-top" key={r.id}><td className="p-2"><button className="font-medium underline decoration-primary/50 text-left" onClick={()=>setSelectedId(r.id)}>{r.orderSn}</button><p className="text-xs text-muted-foreground">{r.shopName}</p></td><td className="p-2"><p className="font-medium">{money(r.open)}</p><p className="text-xs text-muted-foreground">{day(r.dueDate)}</p></td><td className="p-2"><p className="font-medium">{r.walletIncome===null&&walletBusy?'Consultando…':money(r.walletIncome)}</p><p className="text-xs text-muted-foreground">{walletLabel(r)}</p></td><td className="p-2"><p className="text-xs">{payoutLabel(r)}{r.payoutAmount!==null?' · '+money(r.payoutAmount):''}</p><p className="text-xs text-muted-foreground">{bankLabel(r)}{r.bankAmount!==null?' · '+money(r.bankAmount):''}</p></td><td className="p-2"><span className={'inline-block rounded px-2 py-1 text-xs font-medium '+actionLabels[r.action].tone}>{actionLabels[r.action].label}</span><button className="block text-xs underline mt-1" onClick={()=>setSelectedId(r.id)}>Ver detalhes</button></td></tr>)}</tbody></table></div>}
   {pages>1&&<div className="flex justify-between items-center"><Button variant="outline" size="sm" disabled={effectivePage===0} onClick={()=>setPage(effectivePage-1)}>Anterior</Button><span className="text-xs">{effectivePage+1}/{pages} · {rowsFiltered.length} pedidos</span><Button variant="outline" size="sm" disabled={effectivePage+1>=pages} onClick={()=>setPage(effectivePage+1)}>Próxima</Button></div>}
  </div>
  {chosen&&<Dialog open onOpenChange={v=>{if(!v)setSelectedId(null);}}><DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto"><DialogHeader><DialogTitle>Jornada do pedido {chosen.orderSn}</DialogTitle><DialogDescription>{chosen.shopName} · valores registrados e evidências independentes · somente leitura</DialogDescription></DialogHeader>
   <div className="grid gap-2 sm:grid-cols-2"><div className="rounded border p-3"><strong>01 · Recebível previsto</strong><p>{money(chosen.registered)} · saldo {money(chosen.open)}</p><p className="text-xs">Vencimento previsto {day(chosen.dueDate)} · baixa registrada {money(chosen.paid)}</p></div><div className="rounded border p-3"><strong>02 · Carteira Shopee</strong><p>{money(chosen.walletIncome)} · {walletLabel(chosen)}</p>{chosen.walletIncome!==null&&<p className="text-xs">Débitos observados: {money(chosen.walletDebit)} · último evento {day(chosen.walletDate)}</p>}</div><div className="rounded border p-3"><strong>03 · Repasse</strong><p>{payoutLabel(chosen)} · {money(chosen.payoutAmount)}</p><p className="text-xs">{day(chosen.payoutDate)}</p></div><div className="rounded border p-3"><strong>04 · Banco</strong><p>{bankLabel(chosen)} · {money(chosen.bankAmount)}</p><p className="text-xs">{day(chosen.bankDate)}</p></div></div>
   <ShopeeEscrowEvidencePanel key={chosen.orderId} orderId={chosen.orderId}/>
   <div className="rounded border p-3"><strong>Rentabilidade</strong><p>{economicAvailable?(chosen.predictionLinked?'Previsão econômica vinculada; revisar composição do pedido.':'Sem previsão econômica vinculada.'):'Fonte econômica indisponível.'} Margem e lucro ainda não apurados.</p><p className="text-sm mt-1">{actionLabels[chosen.action].detail}</p></div>
   <div className="flex flex-wrap gap-2"><Button asChild variant="outline"><Link to={'/operacoes?tab=orders&orderId='+encodeURIComponent(chosen.orderId)}>Abrir pedido</Link></Button><Button asChild variant="outline"><Link to={COST_MANAGEMENT_PATH}>Analisar custos</Link></Button><Button variant="outline" onClick={()=>setSelectedId(null)}>Fechar</Button></div>
  </DialogContent></Dialog>}
 </section>;
}
