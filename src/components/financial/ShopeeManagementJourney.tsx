import {useEffect,useMemo,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowRight,CalendarClock,Landmark,Wallet,FileCheck2,AlertTriangle} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import type {ForecastReceipt,ForecastRow} from '@/lib/financial/shopeeReceivablesPanorama';
import {buildManagementJourney,summarizeJourney,type JourneyLink,type JourneyMovement,type ShopWalletResult,type JourneyRow} from '@/lib/financial/shopeeManagementJourney';
import {fetchWalletObservation,walletReadMessage} from '@/lib/financial/shopeeWalletScreen';
import {COST_MANAGEMENT_PATH} from '@/lib/financial/costManagementNavigation';
import {formatCurrency} from '@/lib/utils';
import {ShopeeEscrowAccountingDetail} from './ShopeeEscrowAccountingDetail';
import {ShopeeEscrowEvidencePanel} from './ShopeeEscrowEvidencePanel';
import {readShopeeOrderEconomicReferences} from '@/lib/financial/readShopeeOrderEconomicReferences';
import type {RefEstimate} from '@/lib/economic-engine/shopeeOrderEconomicReference';
import {fetchShopeeEscrowForScreen,type ShopeeEscrowScreenObservation} from '@/lib/financial/shopeeEscrowScreen';
import {summarizeEscrowForecast,selectEscrowObservation,readEscrowForecastBatch,ESCROW_BATCH_LIMIT,planEscrowBatch,escrowMarginSignal,MANAGEMENT_TARGET_PCT,type EscrowForecastRecord} from '@/lib/financial/shopeeEscrowForecast';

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
type Filter='all'|'economic'|'overdue'|'review'|'payout'|'bank'|'open'|'cost'|'basis'|'tariff'|'marginBelow'|'marginPartial'|'marginZero'|'marginMissing';
const refMoney=(v:number|null|undefined)=>v==null?'Não apurado':formatCurrency(v);
const baseMismatch=(r:RefEstimate|undefined)=>!!r&&r.commercialGross!==null&&r.gross!==null&&Math.round(r.commercialGross*100)!==Math.round(r.gross*100);

export function ShopeeManagementJourney({receipts,rows,today,dateFilter,economicAvailable}:{receipts:ForecastReceipt[];rows:ForecastRow[];today:string;dateFilter:string;economicAvailable:boolean}){
 const [wallets,setWallets]=useState<Record<string,ShopWalletResult>>({}),[links,setLinks]=useState<JourneyLink[]|null>(null),[movements,setMovements]=useState<JourneyMovement[]|null>(null),[loading,setLoading]=useState(true),[walletBusy,setWalletBusy]=useState(true);
 const [refs,setRefs]=useState<Record<string,RefEstimate>|null>(null),[refsBusy,setRefsBusy]=useState(true);
 const [escrowRecords,setEscrowRecords]=useState<Record<string,EscrowForecastRecord>>({}),[escrowBusy,setEscrowBusy]=useState(false),[escrowProgress,setEscrowProgress]=useState({done:0,total:0});const escrowRequest=useRef<AbortController|null>(null),walletRequest=useRef<AbortController|null>(null),escrowAttempts=useRef<Record<string,number>>({});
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
  walletRequest.current?.abort();const walletController=new AbortController();walletRequest.current=walletController;
  void readWallets(shopIds,walletController);
  return()=>{controller.abort();walletRequest.current?.abort();};
 },[receipts,shopIds,from,today]);
 async function readWallets(ids:string[],controller:AbortController){
   const result:Record<string,ShopWalletResult>={};
   try{
    if(import.meta.env.VITE_SHOPEE_FINANCE_EVIDENCE_ENABLED!=='true')throw Error('Wallet disabled');
    const {data,error}=await supabase.auth.getSession();if(error||!data.session?.access_token)throw Error('Session unavailable');
    const jwt=data.session.access_token;
    // One bounded 15-day read per shop, at most two concurrent; no order-by-order scanning.
    for(let i=0;i<ids.length;i+=2){
     if(controller.signal.aborted)return;
     await Promise.all(ids.slice(i,i+2).map(async id=>{
      try{const observation=await fetchWalletObservation(id,from,today,jwt,AbortSignal.any([controller.signal,AbortSignal.timeout(18000)]));result[id]={status:'available',observation};}
      catch(error){result[id]={status:'unavailable',reason:walletReadMessage(error)};}
     }));
     if(!controller.signal.aborted)setWallets(previous=>({...previous,...result}));
    }
   }catch{for(const id of ids)result[id]={status:'unavailable'};}
   finally{if(!controller.signal.aborted){setWallets(previous=>({...previous,...result}));setWalletBusy(false);}}
 }

 useEffect(()=>{const controller=new AbortController();setRefs(null);setRefsBusy(true);readShopeeOrderEconomicReferences(receipts,controller.signal).then(r=>{if(!controller.signal.aborted)setRefs(r);},()=>{if(!controller.signal.aborted)setRefs(null);}).finally(()=>{if(!controller.signal.aborted)setRefsBusy(false);});return()=>controller.abort();},[receipts]);
 useEffect(()=>{setPage(0);setSelectedId(null);},[rows,dateFilter]);
 useEffect(()=>{escrowRequest.current?.abort();setEscrowRecords({});escrowAttempts.current={};setEscrowBusy(false);setEscrowProgress({done:0,total:0});return()=>escrowRequest.current?.abort();},[receipts]);
 const journeys=useMemo(()=>buildManagementJourney(rows,wallets,links,movements,today,economicAvailable),[rows,wallets,links,movements,today,economicAvailable]);
 const stats=summarizeJourney(journeys);
 const estimateRows=journeys.map(r=>refs?.[r.orderId]).filter((x):x is RefEstimate=>!!x),b1Rows=estimateRows.filter(r=>r.b1Known!==null),b5Rows=estimateRows.filter(r=>r.b5Base!==null);
 const sum=(v:(number|null)[])=>v.length?v.reduce<number>((n,x)=>n+(x??0),0):null;
 const riskCount=estimateRows.filter(r=>r.knownBalance!==null&&r.knownBalance<0).length,basisCount=estimateRows.filter(baseMismatch).length,tariffCount=estimateRows.filter(r=>r.tariffRuleStatus!=='valid').length;
 const chosen=journeys.find(r=>r.id===selectedId);
 const chosenRef=chosen&&refs?.[chosen.orderId];
 const escrow=chosen?selectEscrowObservation(chosen.orderId,escrowRecords):null;
 const escrowSummary=summarizeEscrowForecast(journeys,escrowRecords,Object.fromEntries(Object.entries(refs??{}).map(([k,v])=>[k,v.b1Known])));
 const openEscrowOrders=journeys.filter(r=>r.open>0);
 const marginSignals=Object.fromEntries(openEscrowOrders.map(r=>[r.orderId,escrowMarginSignal(r.orderId,escrowRecords,refs?.[r.orderId]?.b1Known)]));
 const marginGroups={
  marginBelow:openEscrowOrders.filter(r=>marginSignals[r.orderId].state==='below_target').length,
  marginPartial:openEscrowOrders.filter(r=>marginSignals[r.orderId].state==='at_or_above_partial').length,
  marginZero:openEscrowOrders.filter(r=>marginSignals[r.orderId].state==='zero_net').length,
  marginMissing:openEscrowOrders.filter(r=>marginSignals[r.orderId].state==='unavailable').length
 };
 const marginLabel=(id:string)=>{const signal=marginSignals[id];return signal?.marginPct==null?(signal?.state==='zero_net'?'Escrow zero · margem não aplicável':'Margem parcial não apurada'):signal.marginPct.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'% parcial · B1 '+(refs?.[id]?.b1Complete?'completo':'incompleto')+(signal.state==='below_target'?' · abaixo da meta':' · ainda não é lucro');};
 const marginTone=(id:string)=>marginSignals[id]?.state==='below_target'||marginSignals[id]?.state==='zero_net'?'text-red-700 font-medium':'text-muted-foreground';
 const escrowPlan=planEscrowBatch(openEscrowOrders.map(r=>r.orderId),escrowRecords,escrowAttempts.current);
 const escrowAfterB1=(id:string)=>{const o=selectEscrowObservation(id,escrowRecords),b1=refs?.[id]?.b1Known;return o&&b1!=null?o.platformEscrowCents/100-b1:null;};
 async function consultEscrowRecorte(){
  if(escrowBusy||import.meta.env.VITE_SHOPEE_FINANCE_EVIDENCE_ENABLED!=='true')return;
  const ids=escrowPlan.ids;
  if(!ids.length)return;
  for(const id of ids)escrowAttempts.current[id]=(escrowAttempts.current[id]??0)+1;
  escrowRequest.current?.abort();const controller=new AbortController();escrowRequest.current=controller;setEscrowBusy(true);setEscrowProgress({done:0,total:ids.length});
  try{const {data,error}=await supabase.auth.getSession();if(error||!data.session?.access_token)throw Error('Sessão indisponível');
   const token=data.session.access_token;
   await readEscrowForecastBatch(ids,(id,signal)=>fetchShopeeEscrowForScreen(id,token,signal),controller.signal,(id,record)=>{setEscrowRecords(old=>({...old,[id]:record}));setEscrowProgress(p=>({...p,done:p.done+1}));});
  }catch{if(!controller.signal.aborted){setEscrowRecords(old=>({...old,...Object.fromEntries(ids.map(id=>[id,{status:'unavailable' as const}]))}));}}
  finally{if(escrowRequest.current===controller)setEscrowBusy(false);}
 }
 function observeSingle(id:string,value:ShopeeEscrowScreenObservation|null){setEscrowRecords(old=>({...old,[id]:value&&value.orderId===id?{status:'observed',observation:value}:{status:'unavailable'}}));}
 const rowsFiltered=journeys.filter(r=>(!dateFilter||r.dueDate===dateFilter)&&(filter==='all'||(filter==='open'?r.open>0:filter==='cost'?(refs?.[r.orderId]?.knownBalance??0)<0:filter==='basis'?baseMismatch(refs?.[r.orderId]):filter==='tariff'?!!refs?.[r.orderId]&&refs[r.orderId].tariffRuleStatus!=='valid':filter==='marginBelow'?marginSignals[r.orderId]?.state==='below_target':filter==='marginPartial'?marginSignals[r.orderId]?.state==='at_or_above_partial':filter==='marginZero'?marginSignals[r.orderId]?.state==='zero_net':filter==='marginMissing'?marginSignals[r.orderId]?.state==='unavailable':r.action===filter))&&(!search||[r.orderSn,r.shopName].some(v=>v.toLowerCase().includes(search.toLowerCase()))));
 if(filter==='marginBelow'||filter==='marginPartial')rowsFiltered.sort((a,b)=>(marginSignals[a.orderId]?.marginPct??Infinity)-(marginSignals[b.orderId]?.marginPct??Infinity));
 const pages=Math.max(1,Math.ceil(rowsFiltered.length/10)),effectivePage=Math.min(page,pages-1);
 const visibleShopIds=new Set(journeys.map(r=>r.shopId)),observedShops=[...visibleShopIds].filter(id=>wallets[id]?.status==='available').length;
 function refreshWallet(){if(walletBusy||!visibleShopIds.size)return;walletRequest.current?.abort();const controller=new AbortController();walletRequest.current=controller;setWalletBusy(true);setWallets(previous=>Object.fromEntries(Object.entries(previous).filter(([id])=>!visibleShopIds.has(id))));void readWallets([...visibleShopIds],controller);}
 const actions=[{key:'economic' as const,label:'Previsão a completar',count:stats.actions.economic},{key:'overdue' as const,label:'Vencidos',count:stats.actions.overdue},{key:'review' as const,label:'Divergências',count:stats.actions.review},{key:'payout' as const,label:'Identificar repasse',count:stats.actions.payout},{key:'bank' as const,label:'Conferir banco',count:stats.actions.bank}];
 const steps=[
  {n:'01',label:'Recebível registrado',value:money(stats.registered),detail:stats.orders+' pedidos · '+money(stats.open)+' em aberto',icon:CalendarClock,tone:'border-blue-200 bg-blue-50 text-blue-950'},
  {n:'02',label:'Renda positiva na carteira',value:stats.wallet.value===null&&walletBusy?'Consultando…':money(stats.wallet.value),detail:stats.wallet.count+' pedidos com eventos · '+observedShops+'/'+visibleShopIds.size+' lojas consultadas',icon:Wallet,tone:'border-violet-200 bg-violet-50 text-violet-950'},
  {n:'03',label:'Repasse registrado no Core',value:loading?'Consultando…':money(stats.payout.value),detail:links===null&&!loading?'Fonte de repasses indisponível':stats.payout.count+' pedidos com vínculo no cadastro',icon:FileCheck2,tone:'border-sky-200 bg-sky-50 text-sky-950'},
  {n:'04',label:'Crédito vinculado ao recebível',value:loading?'Consultando…':money(stats.bank.value),detail:movements===null&&!loading?'Fonte bancária indisponível':stats.bank.count+' pedidos com movimento e identidade de extrato',icon:Landmark,tone:'border-emerald-200 bg-emerald-50 text-emerald-950'}
 ];
 return <section className="space-y-4" aria-label="Jornada financeira e prioridades">
  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 md:p-4 space-y-3 text-slate-900">
   <div className="flex items-start justify-between gap-2"><div><h4 className="font-semibold text-base">Jornada financeira dos pedidos</h4><p className="text-xs text-slate-600">Siga os valores de cada pedido, do previsto ao banco. As etapas são fatos independentes e seus valores não devem ser somados.</p></div><Button variant="outline" size="sm" onClick={refreshWallet} disabled={walletBusy||!visibleShopIds.size||import.meta.env.VITE_SHOPEE_FINANCE_EVIDENCE_ENABLED!=='true'}>{walletBusy?'Consultando carteira…':'Atualizar carteira'}</Button></div>
   <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{steps.map(({icon:Icon,...s})=><div className={'rounded-xl border p-3 space-y-2 '+s.tone} key={s.n}><div className="flex justify-between items-center"><span className="text-[11px] font-semibold tracking-wide">ETAPA {s.n}</span><Icon className="w-5 h-5"/></div><p className="font-medium text-xs">{s.label}</p><strong className="block text-lg leading-tight break-words">{s.value}</strong><p className="text-[11px] opacity-80">{s.detail}</p></div>)}</div>
   <div className="rounded-xl border border-indigo-200 bg-white p-3 space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><div><h5 className="font-semibold text-sm text-indigo-950">Previsão líquida oficial Shopee · escrow</h5><p className="text-xs text-slate-600">Em aberto, no recorte selecionado. Consulta por lote limitada a {ESCROW_BATCH_LIMIT} pedidos; observações desta sessão e não valores recebidos.</p></div><div className="flex gap-2"><Button variant="outline" size="sm" onClick={consultEscrowRecorte} disabled={escrowBusy||!openEscrowOrders.length||import.meta.env.VITE_SHOPEE_FINANCE_EVIDENCE_ENABLED!=='true'}>{escrowBusy?('Consultando '+escrowProgress.done+'/'+escrowProgress.total):escrowPlan.mode==='pending'?'Consultar valores oficiais':escrowPlan.mode==='retry'?'Tentar consultas indisponíveis':'Atualizar valores oficiais'}</Button>{escrowBusy&&<Button variant="ghost" size="sm" onClick={()=>{escrowRequest.current?.abort();setEscrowBusy(false);}}>Parar</Button>}</div></div><div className="grid gap-2 sm:grid-cols-3"><div className="rounded border bg-indigo-50 p-2"><p className="text-xs">Escrow observado</p><strong className="text-lg">{money(escrowSummary.official)}</strong><p className="text-xs">{escrowSummary.observed}/{escrowSummary.total} pedidos</p></div><div className="rounded border p-2"><p className="text-xs">Base registrada dos mesmos pedidos</p><strong>{money(escrowSummary.registered)}</strong><p className="text-xs">Diferença: {money(escrowSummary.difference)}</p></div><div className="rounded border p-2"><p className="text-xs">Escrow menos B1 conhecido</p><strong>{money(escrowSummary.partialBalance)}</strong><p className="text-xs">{escrowSummary.costCovered} pedidos · saldo parcial, não lucro</p></div></div><p className="text-xs text-slate-600">{escrowSummary.different} diferenças nas bases observadas · {escrowSummary.unavailable} fontes indisponíveis · {escrowSummary.notConsulted} pedidos não consultados. Não extrapolar para lojas/pedidos sem evidência, nem tratar estas diferenças como taxa.</p>{escrowSummary.observed>0&&<ShopeeEscrowAccountingDetail observations={openEscrowOrders.flatMap(r=>{const o=selectEscrowObservation(r.orderId,escrowRecords);return o?[o]:[];})} expected={escrowSummary.total}/>}</div>
   {!walletBusy&&[...visibleShopIds].some(id=>wallets[id]?.status==='unavailable')&&<div className="rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900"><strong>Carteira Shopee: consulta não concluída</strong>{[...visibleShopIds].flatMap(id=>{const result=wallets[id];if(result?.status!=='unavailable')return [];return [<p key={id}>{journeys.find(r=>r.shopId===id)?.shopName??'Loja'}: {result.reason??'Fonte indisponível; não significa saldo zero.'}</p>];})}</div>}
   <p className="text-xs text-slate-600">Carteira: janela oficial {day(from)} a {day(today)}. Sem observação na janela ou fonte indisponível não significa saldo zero. Repasse cadastrado não prova crédito bancário; a confirmação exige evidência correspondente.</p>
  </div>
  <div className="rounded-xl border p-3 md:p-4 space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="font-semibold">Rentabilidade e decisões do gestor</h4><p className="text-xs text-muted-foreground">Meta gerencial: 30% de margem sobre repasse. Não confundir margem prevista e realizada.</p></div><Button variant="outline" size="sm" asChild><Link to={COST_MANAGEMENT_PATH}>Abrir custos B1–B9 <ArrowRight className="w-4 h-4 ml-1"/></Link></Button></div>
   <div className="grid sm:grid-cols-3 gap-2">
    <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Previsão vinculada</p><strong className="text-xl">{economicAvailable?stats.economicLinked+'/'+stats.orders:'Indisponível'}</strong><p className="text-xs">Pedidos com revisão e snapshot da loja</p></div>
    <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Custos B1 de referência conhecidos</p><strong className="text-xl">{refsBusy?'Apurando…':refMoney(sum(b1Rows.map(x=>x.b1Known)))}</strong><p className="text-xs">{b1Rows.length}/{stats.orders} com B1 conhecido · {b1Rows.filter(x=>x.b1Complete).length} completos</p></div>
    <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Tarifa-base Shopee simulada</p><strong className="text-xl">{refsBusy?'Apurando…':refMoney(sum(b5Rows.map(x=>x.b5Base)))}</strong><p className="text-xs">{b5Rows.length}/{stats.orders} pedidos com regra-base vigente e base comercial compatível</p></div>
   </div>
   <p className="text-xs text-muted-foreground">A referência econômica é calculada no momento da consulta, usando a composição física do pedido e os motores econômicos vigentes, sem alterar snapshots. O saldo após custos conhecidos não é margem final; B2–B9 e líquido oficial permanecem necessários.</p>
   {!refsBusy&&!refs&&<p role="status" className="text-xs text-amber-700">Fonte de custos indisponível; valores econômicos não presumidos.</p>}
   {escrowSummary.observed>0&&<div className="rounded-lg border border-indigo-200 p-3 space-y-2"><h5 className="font-medium text-sm">Prioridade de margem por pedido</h5><p className="text-xs text-muted-foreground">Escrow oficial menos B1 conhecido, em relação ao escrow. Selecione um grupo para revisar os pedidos. B1 parcial e demais custos pendentes podem reduzir a margem final.</p><div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{([{key:'marginBelow',title:'Abaixo de '+MANAGEMENT_TARGET_PCT+'%',tone:'border-red-200 bg-red-50 text-red-900'},{key:'marginPartial',title:'Parcial ≥ '+MANAGEMENT_TARGET_PCT+'%',tone:'border-slate-200 bg-slate-50 text-slate-900'},{key:'marginZero',title:'Escrow zero',tone:'border-amber-200 bg-amber-50 text-amber-900'},{key:'marginMissing',title:'Não apurado',tone:'border-slate-200 bg-slate-50 text-slate-700'}] as const).map(a=><button key={a.key} type="button" aria-pressed={filter===a.key} onClick={()=>{setFilter(filter===a.key?'all':a.key);setPage(0);}} className={'rounded-lg border p-2 text-left '+a.tone+(filter===a.key?' ring-2 ring-primary':'')}><span className="text-xs">{a.title}</span><strong className="block text-lg">{marginGroups[a.key]}</strong></button>)}</div><p className="text-xs text-muted-foreground">Nos grupos com percentual, a lista começa pelos menores saldos proporcionais. Não se trata de lucro realizado nem recomendação automática de preço.</p></div>}
   <div className="grid sm:grid-cols-2 gap-2">{basisCount>0&&<button className="rounded border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900 text-left" onClick={()=>{setFilter('basis');setPage(0);}}><strong>{basisCount} pedido(s)</strong> · preço da oferta difere do registrado. Conferir descontos/subsídios.</button>}{tariffCount>0&&<button className="rounded border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900 text-left" onClick={()=>{setFilter('tariff');setPage(0);}}><strong>{tariffCount} pedido(s)</strong> · regra de tarifas vencida ou ausente.</button>}</div>
   {riskCount>0&&<button type="button" onClick={()=>{setFilter('cost');setPage(0);}} className="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-900 text-left w-full">{riskCount} pedido(s) com custo de referência conhecido acima da base registrada · revisar prioritariamente</button>}
   <div className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-600"/><h5 className="font-medium text-sm">Fila de prioridades (uma ação por pedido)</h5></div>
   <div className="grid gap-2 grid-cols-2 lg:grid-cols-5">{actions.map(a=><button key={a.key} type="button" aria-pressed={filter===a.key} onClick={()=>{setFilter(filter===a.key?'all':a.key);setPage(0);}} className={'text-left rounded-lg border p-2 hover:border-primary transition '+(filter===a.key?'border-primary bg-primary/5':'bg-card')}><span className="text-xs">{a.label}</span><strong className="block text-lg">{a.count}</strong></button>)}</div>
   <p className="text-xs text-muted-foreground">Selecione uma prioridade para revisar a lista. A fila não é classificação de prejuízo quando o custo ainda não foi apurado.</p>
  </div>
  <div className="space-y-2">
   <div className="flex flex-wrap justify-between gap-2 items-center"><h4 className="font-semibold text-sm">Jornada por pedido{dateFilter?' · '+day(dateFilter):''}</h4><div className="flex gap-1"><Button variant={filter==='all'?'default':'outline'} size="sm" onClick={()=>{setFilter('all');setPage(0);}}>Todos</Button><Button variant={filter==='open'?'default':'outline'} size="sm" onClick={()=>{setFilter('open');setPage(0);}}>A receber</Button></div></div>
   <input aria-label="Buscar pedido ou loja" placeholder="Buscar pedido ou loja" className="w-full rounded border bg-background px-3 py-2 text-sm" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/>
   {!rowsFiltered.length?<p className="text-sm text-muted-foreground">Nenhum pedido na seleção.</p>:<div className="overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-muted/50"><tr>{['Pedido / loja','Vencimento / saldo','Escrow / carteira','B1 / saldo de referência','Repasse / banco','Próxima ação'].map(x=><th className="p-2 text-xs font-medium" key={x}>{x}</th>)}</tr></thead><tbody>{rowsFiltered.slice(effectivePage*10,effectivePage*10+10).map(r=><tr className="border-t align-top" key={r.id}><td className="p-2"><button className="font-medium underline decoration-primary/50 text-left" onClick={()=>setSelectedId(r.id)}>{r.orderSn}</button><p className="text-xs text-muted-foreground">{r.shopName}</p></td><td className="p-2"><p className="font-medium">{money(r.open)}</p><p className="text-xs text-muted-foreground">{day(r.dueDate)}</p></td><td className="p-2"><p className="font-medium">{money(selectEscrowObservation(r.orderId,escrowRecords)?.platformEscrowCents??null)}</p><p className="text-xs text-muted-foreground">{escrowRecords[r.orderId]?.status==='observed'?'Escrow observado':escrowRecords[r.orderId]?.status==='unavailable'?'Escrow indisponível':'Escrow não consultado'}</p><p className="text-xs mt-1">Carteira: {r.walletIncome===null&&walletBusy?'Consultando…':money(r.walletIncome)} · {walletLabel(r)}</p></td><td className="p-2"><p className="font-medium">{refsBusy?'Apurando…':refMoney(refs?.[r.orderId]?.b1Known)}</p>{escrowAfterB1(r.orderId)!==null?<p className={'text-xs '+((escrowAfterB1(r.orderId)??0)<0?'text-red-700 font-medium':'text-emerald-700')}>Escrow menos B1: {refMoney(escrowAfterB1(r.orderId))}</p>:<p className={'text-xs '+((refs?.[r.orderId]?.knownBalance??0)<0?'text-red-700 font-medium':'text-muted-foreground')}>Saldo parcial sobre base: {refMoney(refs?.[r.orderId]?.knownBalance)}</p>}{marginSignals[r.orderId]&&<p className={'text-xs '+marginTone(r.orderId)}>{marginLabel(r.orderId)}</p>}</td><td className="p-2"><p className="text-xs">{payoutLabel(r)}{r.payoutAmount!==null?' · '+money(r.payoutAmount):''}</p><p className="text-xs text-muted-foreground">{bankLabel(r)}{r.bankAmount!==null?' · '+money(r.bankAmount):''}</p></td><td className="p-2"><span className={'inline-block rounded px-2 py-1 text-xs font-medium '+actionLabels[r.action].tone}>{actionLabels[r.action].label}</span><button className="block text-xs underline mt-1" onClick={()=>setSelectedId(r.id)}>Ver detalhes</button></td></tr>)}</tbody></table></div>}
   {pages>1&&<div className="flex justify-between items-center"><Button variant="outline" size="sm" disabled={effectivePage===0} onClick={()=>setPage(effectivePage-1)}>Anterior</Button><span className="text-xs">{effectivePage+1}/{pages} · {rowsFiltered.length} pedidos</span><Button variant="outline" size="sm" disabled={effectivePage+1>=pages} onClick={()=>setPage(effectivePage+1)}>Próxima</Button></div>}
  </div>
  {chosen&&<Dialog open onOpenChange={v=>{if(!v)setSelectedId(null);}}><DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto"><DialogHeader><DialogTitle>Jornada do pedido {chosen.orderSn}</DialogTitle><DialogDescription>{chosen.shopName} · valores registrados e evidências independentes · somente leitura</DialogDescription></DialogHeader>
   <div className="grid gap-2 sm:grid-cols-2"><div className="rounded border p-3"><strong>01 · Recebível previsto</strong><p>{money(chosen.registered)} · saldo {money(chosen.open)}</p><p className="text-xs">Vencimento previsto {day(chosen.dueDate)} · baixa registrada {money(chosen.paid)}</p></div><div className="rounded border p-3"><strong>02 · Carteira Shopee</strong><p>{money(chosen.walletIncome)} · {walletLabel(chosen)}</p>{chosen.walletIncome!==null&&<p className="text-xs">Débitos observados: {money(chosen.walletDebit)} · último evento {day(chosen.walletDate)}</p>}</div><div className="rounded border p-3"><strong>03 · Repasse</strong><p>{payoutLabel(chosen)} · {money(chosen.payoutAmount)}</p><p className="text-xs">{day(chosen.payoutDate)}</p></div><div className="rounded border p-3"><strong>04 · Banco</strong><p>{bankLabel(chosen)} · {money(chosen.bankAmount)}</p><p className="text-xs">{day(chosen.bankDate)}</p></div></div>
   <ShopeeEscrowEvidencePanel key={chosen.orderId} orderId={chosen.orderId} initialObservation={escrow} onObserved={value=>observeSingle(chosen.orderId,value)}/>
   <div className="rounded border p-3 space-y-2"><strong>Referência econômica do pedido</strong>
 {refsBusy&&<p className="text-sm">Consultando composição e custos…</p>}
 {!refsBusy&&!chosenRef&&<p className="text-sm">Referência econômica indisponível.</p>}
 {chosenRef&&<>
 <div className="grid grid-cols-2 gap-2 text-sm"><div className="rounded bg-muted p-2"><p>Valor comercial registrado</p><strong>{refMoney(chosenRef.gross)}</strong></div><div className="rounded bg-muted p-2"><p>B1 conhecido (parcial)</p><strong>{refMoney(chosenRef.b1Known)}</strong></div><div className="rounded bg-muted p-2"><p>Tarifa-base simulada</p><strong>{refMoney(chosenRef.b5Base)}</strong></div><div className="rounded bg-muted p-2"><p>Saldo antes dos custos pendentes</p><strong className={(chosenRef.knownBalance??0)<0?'text-red-700':''}>{refMoney(chosenRef.knownBalance)}</strong></div></div>
 {escrow?.orderId===chosen.orderId&&chosenRef.b1Known!==null&&<p className="rounded bg-emerald-50 text-emerald-950 p-2 text-sm">Escrow observado menos B1 conhecido: <strong>{refMoney(escrow.platformEscrowCents/100-chosenRef.b1Known)}</strong> · saldo parcial antes de outros custos; não é lucro nem recebimento.{marginSignals[chosen.orderId]?' '+marginLabel(chosen.orderId)+'.':''}</p>}
 <p className="text-xs">Preço comercial da oferta: {refMoney(chosenRef.commercialGross)}{baseMismatch(chosenRef)?' · difere do valor registrado; descontos/subsídios a conferir.':''}</p><p className="text-xs">B5: {chosenRef.tariffReason} Regra {chosenRef.tariffRuleStatus==='valid'?'vigente':chosenRef.tariffRuleStatus==='expired'?'fora de vigência':'não encontrada'}.</p><p className="text-xs">{chosenRef.commercialCount} oferta(s) identificada(s) · {chosenRef.knownLines}/{chosenRef.itemCount} linhas com custo conhecido. Blocos pendentes: {chosenRef.pendingBlocks.join(', ')}.</p>
 <details className="rounded border p-2"><summary className="cursor-pointer font-medium text-sm">Composição física e custo por item</summary>{chosenRef.details.map((x,i)=><div key={i} className="border-t mt-1 pt-1 text-xs"><strong>{x.name}</strong> · {x.quantity} {x.unit} · {refMoney(x.known)}{!x.complete?' · parcial':''}{x.reason?' · '+x.reason:''}</div>)}</details>
 </>}
 <p className="text-xs">{economicAvailable?(chosen.predictionLinked?'Previsão congelada vinculada.':'Ainda sem previsão congelada vinculada.'):'Fonte econômica histórica indisponível.'} Margem prevista final e resultado realizado exigem as fontes pendentes.</p>
 <p className="text-sm">{actionLabels[chosen.action].detail}</p></div>
   <div className="flex flex-wrap gap-2"><Button asChild variant="outline"><Link to={'/operacoes?tab=orders&orderId='+encodeURIComponent(chosen.orderId)}>Abrir pedido</Link></Button><Button asChild variant="outline"><Link to={COST_MANAGEMENT_PATH}>Analisar custos</Link></Button><Button variant="outline" onClick={()=>setSelectedId(null)}>Fechar</Button></div>
  </DialogContent></Dialog>}
 </section>;
}
