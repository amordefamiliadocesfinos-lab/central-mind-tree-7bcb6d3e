import {useEffect,useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {Button} from '@/components/ui/button';
import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {shopeeReceivablesPanorama,type ForecastReceipt,type EconomicReview,type ForecastPrediction,type ForecastShop} from '@/lib/financial/shopeeReceivablesPanorama';
import {COST_MANAGEMENT_PATH} from '@/lib/financial/costManagementNavigation';
import {formatCurrency} from '@/lib/utils';
import type {SharedShopeeEvidence} from '@/lib/financial/multichannelMargin';
import {ShopeeManagementJourney} from './ShopeeManagementJourney';

const todayInBrazil=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const afterDays=(date:string,days:number)=>new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
const br=(date:string)=>date.split('-').reverse().join('/');
const money=(cents:number)=>formatCurrency(cents/100);
type Source={receipts:ForecastReceipt[];shops:ForecastShop[];reviews:EconomicReview[];predictions:ForecastPrediction[];checked:string;today:string;economicAvailable:boolean};

export function ShopeeReceivablesPanorama({onEconomicEvidence}:{onEconomicEvidence?:(e:SharedShopeeEvidence)=>void}={}){
 const [source,setSource]=useState<Source|null>(null),[error,setError]=useState(''),[revision,setRevision]=useState(0),[days,setDays]=useState(30),[shop,setShop]=useState(''),[date,setDate]=useState('');
 useEffect(()=>{
  const controller=new AbortController();setSource(null);setError('');setDate('');
  const q=supabase as any,today=todayInBrazil(),end=afterDays(today,days);
  const all=(query:any)=>readFinancialPages<any>((from,to)=>query.order('id').range(from,to).abortSignal(controller.signal),controller.signal);
  (async()=>{
   const [receipts,shops]=await Promise.all([
    all(scopeBusinessQuery(q.from('financial_entries').select('id,order_id,channel_account_id,due_date,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text,order:orders!financial_entries_order_id_fkey!inner(id,order_number,channel,channel_account_id,status,operational_status,deleted_at)',{count:'exact'}))
     .eq('type','receber').eq('lifecycle_status','active').eq('import_source','fin_rc01_c_shopee_new_order').lte('due_date',end)),
    all(q.from('channel_accounts').select('id,name,platform:digital_platforms!inner(name)',{count:'exact'}).eq('is_active',true).ilike('platform.name','%shopee%'))
   ]);
   const orderIds=Array.from(new Set<string>(receipts.map(r=>r.order_id).filter(Boolean)));
   let reviews:EconomicReview[]=[],predictions:ForecastPrediction[]=[],economicAvailable=true;
   try{
    for(let i=0;i<orderIds.length;i+=75)reviews.push(...await all(q.from('economic_prediction_reconciliations').select('id,order_id,prediction_snapshot_id,created_at',{count:'exact'}).in('order_id',orderIds.slice(i,i+75))));
    const predictionIds=Array.from(new Set(reviews.map(r=>r.prediction_snapshot_id).filter(Boolean)));
    for(let i=0;i<predictionIds.length;i+=75)predictions.push(...await all(q.from('economic_prediction_snapshots').select('id,channel_account_id,marketplace',{count:'exact'}).in('id',predictionIds.slice(i,i+75))));
   }catch{economicAvailable=false;reviews=[];predictions=[];}
   if(!controller.signal.aborted){shopeeReceivablesPanorama(receipts,shops,reviews,predictions,today,end);setSource({receipts,shops,reviews,predictions,economicAvailable,checked:new Date().toLocaleString('pt-BR'),today});}
  })().catch(()=>{if(!controller.signal.aborted)setError('Não foi possível consultar todas as fontes do panorama. Nenhum total foi presumido.');});
  return()=>controller.abort();
 },[revision,days]);
 const report=useMemo(()=>source?shopeeReceivablesPanorama(source.receipts,source.shops,source.reviews,source.predictions,source.today,afterDays(source.today,days),shop||undefined):null,[source,days,shop]);
 const maxDay=Math.max(1,...(report?.byDate.map(x=>x.open)??[])),maxShop=Math.max(1,...(report?.byShop.map(x=>x.open)??[]));
 return <section className="rounded-xl border bg-card p-4 space-y-3" aria-label="Panorama dos recebíveis Shopee">
  <div className="flex flex-wrap gap-2 items-start justify-between"><div><h3 className="font-semibold text-lg">Panorama dos recebíveis Shopee</h3><p className="text-xs text-muted-foreground">Visão do gestor · próximo caixa, jornada financeira e prioridades de rentabilidade · recorte independente do filtro geral.</p></div><Button size="sm" variant="outline" onClick={()=>setRevision(v=>v+1)}>Atualizar</Button></div>
  <div className="flex flex-wrap gap-2 items-end">
   <label className="text-xs">Horizonte de previsão<select className="block h-9 rounded border bg-background px-2 text-sm" value={days} onChange={e=>{setSource(null);setDays(Number(e.target.value));}}>{[7,14,30,60,90].map(d=><option value={d} key={d}>{d} dias</option>)}</select></label>
   <label className="text-xs">Loja<select className="block h-9 rounded border bg-background px-2 text-sm" value={shop} onChange={e=>{setShop(e.target.value);setDate('');}}><option value="">Todas as lojas</option>{source?.shops.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   <Button asChild variant="outline" size="sm"><Link to={COST_MANAGEMENT_PATH}>Gestão de Custos B1–B9</Link></Button>
  </div>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  {!report&&!error&&<p role="status" className="text-sm">Consultando recebíveis e cobertura econômica…</p>}
  {report&&source&&<>
   <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
    {[['Saldo previsto em aberto',money(report.total.open),report.total.count+' pedidos'],['Vencidos',money(report.overdue.open),report.overdue.count+' pedidos'],['Previsão econômica vinculada',source.economicAvailable?report.total.linked+'/'+report.total.count:'Indisponível','pedidos em aberto'],['Sem previsão vinculada',source.economicAvailable?money(report.pendingEconomic.open):'Indisponível',source.economicAvailable?report.pendingEconomic.count+' pedidos a priorizar':'Fonte econômica não consultada']].map(([title,value,detail])=><div className="rounded border p-3" key={title}><p className="text-xs text-muted-foreground">{title}</p><strong className="text-lg">{value}</strong><p className="text-xs">{detail}</p></div>)}
   </div>
   <p className="text-sm text-muted-foreground">Vencidos e até {br(afterDays(source.today,days))}. Saldo registrado, não líquido oficial da Shopee, crédito bancário ou lucro. A previsão econômica vinculada indica a presença de uma revisão com referência da loja, não que a margem esteja certificada.</p>
   {report.exceptions>0&&<p role="status" className="text-sm text-amber-700">{report.exceptions} recebíveis com identidades, datas, estados ou valores incompatíveis não foram somados.</p>}
   <div className="grid lg:grid-cols-2 gap-3">
    <div className="overflow-x-auto"><h4 className="font-medium text-sm">Por loja</h4><table className="w-full text-left text-sm"><thead><tr>{['Loja','Pedidos','Saldo previsto','Previsão vinculada'].map(h=><th className="p-1" key={h}>{h}</th>)}</tr></thead><tbody>{report.byShop.map(x=><tr key={x.id} className="border-t"><td className="p-1"><button className="underline" onClick={()=>{setShop(x.id);setDate('');}}>{x.name}</button></td><td className="p-1">{x.count}{x.count===0&&<p className="text-xs text-muted-foreground">Sem recebíveis em aberto deste fluxo no recorte</p>}</td><td className="p-1 min-w-24"><strong>{money(x.open)}</strong><div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-blue-500" style={{width:((x.open/maxShop)*100)+"%"}}/></div></td><td className="p-1">{source.economicAvailable?x.linked+'/'+x.count:'Indisponível'}</td></tr>)}</tbody></table></div>
    <div className="overflow-x-auto"><h4 className="font-medium text-sm">Por data de recebimento prevista</h4><div className="max-h-56 overflow-auto"><table className="w-full text-left text-sm"><thead><tr>{['Vencimento','Pedidos','Em aberto'].map(h=><th className="p-1" key={h}>{h}</th>)}</tr></thead><tbody>{report.byDate.map(x=><tr key={x.date} className="border-t"><td className="p-1"><button className="underline" aria-pressed={date===x.date} onClick={()=>{setDate(x.date);}}>{br(x.date)}</button>{x.date<source.today?' · vencido':''}</td><td className="p-1">{x.count}</td><td className="p-1 min-w-28"><strong>{money(x.open)}</strong><div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-emerald-500" style={{width:((x.open/maxDay)*100)+"%"}}/></div></td></tr>)}</tbody></table></div></div>
   </div>
   {date&&<div className="flex items-center gap-2"><span className="text-xs">Data da lista: {br(date)}</span><Button variant="outline" size="sm" onClick={()=>{setDate('');}}>Todas as datas</Button></div>}
   <ShopeeManagementJourney receipts={source.receipts} rows={report.journeyRows} today={source.today} dateFilter={date} economicAvailable={source.economicAvailable} shops={source.shops} shopFilter={shop} onFinancialChange={()=>setRevision(v=>v+1)} onEconomicEvidence={onEconomicEvidence}/>
   <p className="text-xs text-muted-foreground">Margem e lucro: não apurados pelo panorama. Custos/receita líquida ausentes permanecem pendentes. Consulta {source.checked}. Nenhuma alteração financeira.</p>
  </>}
 </section>;
}
