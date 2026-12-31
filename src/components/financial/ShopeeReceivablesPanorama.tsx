import {useEffect,useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {Button} from '@/components/ui/button';
import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {shopeeReceivablesPanorama,type ForecastReceipt,type EconomicReview,type ForecastPrediction,type ForecastShop} from '@/lib/financial/shopeeReceivablesPanorama';
import {Calculator,RefreshCw,Upload,ClipboardCheck,Landmark} from 'lucide-react';
import {MarketplaceSettlementDialog} from './MarketplaceSettlementDialog';
import {ShopeeReceiptAssistDialog} from './ShopeeReceiptAssistDialog';
import {formatCurrency} from '@/lib/utils';
import type {SharedShopeeEvidence} from '@/lib/financial/multichannelMargin';
import {ShopeeManagementJourney} from './ShopeeManagementJourney';

const todayInBrazil=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const afterDays=(date:string,days:number)=>new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
const br=(date:string)=>date.split('-').reverse().join('/');
const money=(cents:number)=>formatCurrency(cents/100);
type Source={receipts:ForecastReceipt[];shops:ForecastShop[];reviews:EconomicReview[];predictions:ForecastPrediction[];checked:string;today:string;economicAvailable:boolean};

const views = {overview:'Panorama', orders:'Pedidos', bank:'Repasses e banco', margin:'Rentabilidade'} as const;
export type ShopeeView = keyof typeof views;
interface Props {
 onEconomicEvidence: (e:SharedShopeeEvidence)=>void;
 onRefresh?: ()=>void;
 onOpenAccounts: ()=>void;
 onImport: ()=>void;
 importRevision: number;
 simulationPath: string;
}
type ReceiptInput={shop:string;date:string;amount:string};
export function ShopeeReceivablesPanorama({onEconomicEvidence,onRefresh,onOpenAccounts,onImport,importRevision,simulationPath}:Props){
 const [view,setView]=useState<ShopeeView>('overview');
 const [settlement,setSettlement]=useState<string|null>(null);
 const [receipt,setReceipt]=useState<ReceiptInput|null>(null);
 const [source,setSource]=useState<Source|null>(null),[error,setError]=useState(''),[revision,setRevision]=useState(0),[days,setDays]=useState(30),[shop,setShop]=useState(''),[date,setDate]=useState('');
 useEffect(()=>{
  const controller=new AbortController();setSource(null);setError('');setDate('');
  const q=supabase as any,today=todayInBrazil(),end=afterDays(today,days);
  const all=(query:any)=>readFinancialPages<any>((from,to)=>query.order('id').range(from,to).abortSignal(controller.signal),controller.signal);
  (async()=>{
   const [receipts,shops]=await Promise.all([
    all(scopeBusinessQuery(q.from('financial_entries').select('id,order_id,channel_account_id,due_date,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text,order:orders!financial_entries_order_id_fkey!inner(id,order_number,channel,channel_account_id,status,operational_status,deleted_at)',{count:'exact'}))
     .eq('type','receber').eq('lifecycle_status','active').eq('import_source','fin_rc01_c_shopee_new_order').lte('due_date',end)),
    all(q.from('channel_accounts').select('id,name,receipt_destination:metadata->fin_rc01_receipt_destination_v1,platform:digital_platforms!inner(name)',{count:'exact'}).eq('is_active',true).ilike('platform.name','%shopee%'))
   ]);
   const orderIds=Array.from(new Set<string>(receipts.map(r=>r.order_id).filter(Boolean)));
   let reviews:EconomicReview[]=[],predictions:ForecastPrediction[]=[],economicAvailable=true;
   try{
    for(let i=0;i<orderIds.length;i+=75)reviews.push(...await all(q.from('economic_prediction_reconciliations').select('id,order_id,prediction_snapshot_id,created_at',{count:'exact'}).in('order_id',orderIds.slice(i,i+75))));
    const predictionIds=Array.from(new Set(reviews.map(r=>r.prediction_snapshot_id).filter(Boolean)));
    for(let i=0;i<predictionIds.length;i+=75)predictions.push(...await all(q.from('economic_prediction_snapshots').select('id,channel_account_id,marketplace',{count:'exact'}).in('id',predictionIds.slice(i,i+75))));
   }catch{economicAvailable=false;reviews=[];predictions=[];}
   if(!controller.signal.aborted){shopeeReceivablesPanorama(receipts,shops,reviews,predictions,today,end);setShop(id=>shops.some(s=>s.id===id)?id:"");setSource({receipts,shops,reviews,predictions,economicAvailable,checked:new Date().toLocaleString('pt-BR'),today});}
  })().catch(()=>{if(!controller.signal.aborted)setError('Não foi possível consultar todas as fontes do panorama. Nenhum total foi presumido.');});
  return()=>controller.abort();
 },[revision,days,importRevision]);
 const report=useMemo(()=>source?shopeeReceivablesPanorama(source.receipts,source.shops,source.reviews,source.predictions,source.today,afterDays(source.today,days),shop||undefined):null,[source,days,shop]);
 const maxDay=Math.max(1,...(report?.byDate.map(x=>x.open)??[])),maxShop=Math.max(1,...(report?.byShop.map(x=>x.open)??[]));
 const changed=()=>{setRevision(v=>v+1);onRefresh?.();};
 const selectedShop=source?.shops.find(s=>s.id===shop);
 const showOrders=(due:string)=>{setDate(due);setView('orders');};
 return <section className="min-w-0 space-y-4 rounded-2xl border bg-card p-3 sm:p-5" aria-label="Panorama dos recebíveis Shopee">
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h3 className="hidden text-xl font-semibold sm:block">Shopee</h3>
      <p className="text-xs text-muted-foreground">Previsão por vencimento · período próprio do canal</p>
    </div>
    <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 text-xs font-medium">Loja
        <select className="mt-1 block h-10 max-w-full rounded-lg border bg-background px-2 text-sm" value={shop}
          onChange={e=>{setShop(e.target.value);setDate('');}}>
          <option value="">Todas as lojas</option>
          {source?.shops.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium">Horizonte
        <select className="mt-1 block h-10 rounded-lg border bg-background px-2 text-sm" value={days} onChange={e=>{setSource(null);setDays(Number(e.target.value));}}>
          {[7,14,30,60,90].map(d=><option value={d} key={d}>{d} dias</option>)}
        </select>
      </label>
      <Button variant="outline" size="icon" aria-label="Atualizar recebíveis Shopee" onClick={()=>setRevision(v=>v+1)}><RefreshCw size={16}/></Button>
    </div>
  </div>
  <div role="group" aria-label="Áreas da Shopee" className="grid grid-cols-2 gap-1 border-b sm:flex sm:flex-wrap">
    {(Object.keys(views) as ShopeeView[]).map(k=><button key={k} type="button" aria-pressed={view===k}
      className="border-b-2 border-transparent px-1 py-3 text-xs font-medium text-muted-foreground hover:bg-muted aria-pressed:border-blue-600 aria-pressed:text-blue-700 dark:aria-pressed:text-blue-300 sm:px-4 sm:text-sm"
      onClick={()=>setView(k)}>{views[k]}</button>)}
  </div>
  {view==='bank'&&<div className="space-y-2">
    <div className="grid gap-2 sm:flex sm:flex-wrap">
      <Button className="bg-blue-700 text-white hover:bg-blue-800" onClick={()=>setSettlement(selectedShop?.id??'')}><ClipboardCheck size={16}/>Preparar repasse</Button>
      <Button variant="outline" onClick={()=>setReceipt({shop:selectedShop?.id??'',date:'',amount:''})}><Landmark size={16}/>Conferir recebimento</Button>
      <Button variant="outline" onClick={onImport}><Upload size={16}/>Importar extrato</Button>
    </div>
    <p className="text-xs text-muted-foreground">Confira a carteira e os créditos dos últimos 15 dias antes de registrar um recebimento. O saque por si só não confirma crédito no banco.</p>
  </div>}
  {view==='margin'&&<Button asChild variant="outline"><Link to={simulationPath}><Calculator size={16}/>Simular preço na Shopee</Link></Button>}
  {settlement!==null&&<MarketplaceSettlementDialog open initialShop={settlement} onOpenChange={open=>{if(!open)setSettlement(null);}}
    onOpenAccounts={()=>{setSettlement(null);onOpenAccounts();}} onInspectReceipt={initial=>{setSettlement(null);setReceipt(initial);}}/>}
  {receipt&&<ShopeeReceiptAssistDialog open initial={receipt} onOpenChange={open=>{if(!open)setReceipt(null);}} onChanged={changed}/>}
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  {!report&&!error&&<p role="status" className="text-sm">Consultando recebíveis e cobertura econômica…</p>}
  {report&&source&&<>
   {report.exceptions>0&&<p role="status" className="text-sm text-amber-700">{report.exceptions} recebíveis com dados incompatíveis ficaram fora dos totais.</p>}
   {view==='overview'&&<p className="text-xs text-muted-foreground">
     Inclui vencidos e previsões até {br(afterDays(source.today,days))}.
     <strong className="ml-1">{report.overdue.count} vencidos · {money(report.overdue.open)}</strong>
   </p>}
   {view==='margin'&&<div className="grid gap-2 sm:grid-cols-2">
     <div className="rounded-xl border p-3 text-sm">Pedidos com previsão econômica
       <strong className="ml-2">{source.economicAvailable?report.total.linked+'/'+report.total.count:'Indisponível'}</strong>
     </div>
     <div className="rounded-xl border p-3 text-sm">Saldo sem previsão econômica
       <strong className="ml-2">{source.economicAvailable?money(report.pendingEconomic.open):'Indisponível'}</strong>
     </div>
   </div>}
   {view==='orders'&&date&&<div className="flex items-center gap-2"><span className="text-xs">Data da lista: {br(date)}</span><Button variant="outline" size="sm" onClick={()=>{setDate('');}}>Todas as datas</Button></div>}
   <ShopeeManagementJourney view={view} onBank={()=>setView('bank')} onOrders={()=>showOrders('')} receipts={source.receipts} rows={report.journeyRows} today={source.today} dateFilter={date} economicAvailable={source.economicAvailable} shops={source.shops} shopFilter={shop} onFinancialChange={changed} onEconomicEvidence={onEconomicEvidence}/>
   {view==='overview'&&<>
   <div className="grid min-w-0 gap-5 lg:grid-cols-2">
    <div className="overflow-x-auto"><h4 className="font-medium text-sm">Por loja</h4><table className="w-full text-left text-sm"><thead><tr>{['Loja','Pedidos','Saldo previsto','Previsão vinculada'].map(h=><th className="px-1 py-2" key={h}>{h}</th>)}</tr></thead><tbody>{report.byShop.map(x=><tr key={x.id} className="border-t"><td className="px-1 py-2"><button className="font-medium text-blue-700 underline-offset-2 hover:underline" onClick={()=>{setShop(x.id);setDate('');}}>{x.name}</button></td><td className="px-1 py-2">{x.count}{x.count===0&&<p className="text-xs text-muted-foreground">Sem recebíveis em aberto deste fluxo no recorte</p>}</td><td className="px-1 py-2 min-w-24"><strong>{money(x.open)}</strong><div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-blue-500" style={{width:((x.open/maxShop)*100)+"%"}}/></div></td><td className="px-1 py-2">{source.economicAvailable?x.linked+'/'+x.count:'Indisponível'}</td></tr>)}</tbody></table></div>
    <div className="overflow-x-auto"><h4 className="font-medium text-sm">Por data de recebimento prevista</h4><div className="max-h-56 overflow-auto"><table className="w-full text-left text-sm"><thead><tr>{['Vencimento','Pedidos','Em aberto'].map(h=><th className="px-1 py-2" key={h}>{h}</th>)}</tr></thead><tbody>{report.byDate.map(x=><tr key={x.date} className="border-t"><td className="px-1 py-2"><button className="font-medium text-blue-700 underline-offset-2 hover:underline" aria-label={'Abrir pedidos de '+br(x.date)} onClick={()=>showOrders(x.date)}>{br(x.date)}</button>{x.date<source.today?' · vencido':''}</td><td className="px-1 py-2">{x.count}</td><td className="px-1 py-2 min-w-28"><strong>{money(x.open)}</strong><div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-emerald-500" style={{width:((x.open/maxDay)*100)+"%"}}/></div></td></tr>)}</tbody></table></div></div>
   </div>
   </>}
   <p className="text-xs text-muted-foreground">Recebíveis consultados em {source.checked}.</p>
  </>}
 </section>;
}
