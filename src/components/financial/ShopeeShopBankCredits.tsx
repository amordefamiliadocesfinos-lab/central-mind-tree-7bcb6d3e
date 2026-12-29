import {useEffect,useMemo,useState} from 'react';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import type {ForecastShop} from '@/lib/financial/shopeeReceivablesPanorama';
import type {ShopBankSummary} from '@/lib/financial/shopeeShopBankCredits';
import type {ShopWalletResult} from '@/lib/financial/shopeeManagementJourney';
import {buildShopPayoutRateio} from '@/lib/financial/shopeeShopPayoutRateio';
import {readShopeeShopBankCredits} from '@/lib/financial/readShopeeShopBankCredits';
import {readShopeePayoutOrderStatus} from '@/lib/financial/readShopeePayoutOrderStatus';
import {payoutOrderKey,resolvePayoutOrder,summarizePayoutOrders,type PayoutOrderStatus} from '@/lib/financial/shopeePayoutOrderStatus';
import {closureInputs,previewExistingPayoutClosure} from '@/lib/financial/shopeePayoutClosurePreview';
import {readEscrowForecastBatch,type EscrowForecastRecord} from '@/lib/financial/shopeeEscrowForecast';
import {fetchShopeeEscrowForScreen} from '@/lib/financial/shopeeEscrowScreen';
import {supabase} from '@/integrations/supabase/client';
import {ESCROW_ACCOUNTING_LABELS} from '@/lib/financial/shopeeEscrowAccounting';

const br=(date:string)=>date.split('-').reverse().join('/');
const money=(cents:number)=>formatCurrency(cents/100);

export function ShopeeShopBankCredits({shops,shopFilter,from,to,wallets,walletBusy}:{shops:ForecastShop[];shopFilter:string;from:string;to:string;wallets:Record<string,ShopWalletResult>;walletBusy:boolean}){
 const visible=useMemo(()=>shops.filter(s=>!shopFilter||s.id===shopFilter),[shops,shopFilter]);
 const [result,setResult]=useState<Record<string,ShopBankSummary>|null>(null),[busy,setBusy]=useState(true),[revision,setRevision]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setResult(null);setBusy(true);
  readShopeeShopBankCredits(visible.map(s=>s.id),from,to,controller.signal)
   .then(data=>{if(!controller.signal.aborted)setResult(data);},()=>{if(!controller.signal.aborted)setResult(null);})
   .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
  return()=>controller.abort();
 },[visible,from,to,revision]);
 const byShop=useMemo(()=>Object.fromEntries(visible.map(s=>{
  const group=result?.[s.id],w=wallets[s.id];
  return [s.id,group&&w?.status==='available'?buildShopPayoutRateio(w.observation,s.id,group.credits,from,to):null];
 })),[visible,result,wallets,from,to]);
 const keys=useMemo(()=>[...new Map(visible.flatMap(s=>(byShop[s.id]??[]).flatMap(r=>r.proposal.orders.map(o=>({shopId:s.id,orderSn:o.orderSn})))).map(k=>[payoutOrderKey(k.shopId,k.orderSn),k])).values()],[visible,byShop]);
 const [orderRead,setOrderRead]=useState<{keys:typeof keys;data:Record<string,PayoutOrderStatus>|null}|null>(null);
 const statuses=orderRead?.keys===keys?orderRead.data:null;
 const ordersBusy=keys.length>0&&orderRead?.keys!==keys;
 useEffect(()=>{
  const controller=new AbortController();
  if(!keys.length){setOrderRead({keys,data:{}});return()=>controller.abort();}
  readShopeePayoutOrderStatus(keys,controller.signal).then(data=>{if(!controller.signal.aborted)setOrderRead({keys,data});},()=>{if(!controller.signal.aborted)setOrderRead({keys,data:null});});
  return()=>controller.abort();
 },[keys]);
 // Consult only current open receipts in fully matched payout candidates.
 // Historical orders, orders without bank candidates and the ordinary
 // forecast batch do not generate extra escrow requests here.
 const closingInputs=useMemo(()=>statuses?visible.flatMap(s=>closureInputs(s.id,byShop[s.id]??[],statuses)):[],[visible,byShop,statuses]);
 const activeOrderIds=useMemo(()=>[...new Set(closingInputs.filter(i=>i.receiptSource==='fin_rc01_c_shopee_new_order').map(i=>i.orderId))].sort(),[closingInputs]);
 const activeKey=activeOrderIds.join(',');
 const [closureRead,setClosureRead]=useState<{key:string;records:Record<string,EscrowForecastRecord>}>({key:'',records:{}});
 const [closureRevision,setClosureRevision]=useState(0),[closureBusy,setClosureBusy]=useState(false);
 const official=closureRead.key===activeKey?closureRead.records:{};
 useEffect(()=>{
  const controller=new AbortController(),ids=activeKey?activeKey.split(','):[];
  setClosureRead(previous=>({key:activeKey,records:previous.key===activeKey?previous.records:{}}));setClosureBusy(ids.length>0);
  if(!ids.length)return()=>controller.abort();
  const run=async()=>{
   try{
    if(import.meta.env.VITE_SHOPEE_FINANCE_EVIDENCE_ENABLED!=='true')throw Error('Consulta indisponível');
    const {data,error}=await supabase.auth.getSession();if(error||!data.session?.access_token)throw Error('Sessão indisponível');
    const jwt=data.session.access_token;
    // The existing bounded read has a per-batch limit; do not starve
    // later active candidates if many orders settle on the same day.
    for(let i=0;i<ids.length&&!controller.signal.aborted;i+=50){
     await readEscrowForecastBatch(ids.slice(i,i+50),(id,signal)=>fetchShopeeEscrowForScreen(id,jwt,signal),controller.signal,(id,record)=>{
      if(!controller.signal.aborted)setClosureRead(prev=>({key:activeKey,records:{...(prev.key===activeKey?prev.records:{}),[id]:record}}));
     });
    }
   }catch{if(!controller.signal.aborted)setClosureRead({key:activeKey,records:Object.fromEntries(ids.map(id=>[id,{status:'unavailable'} as const]))});}
   finally{if(!controller.signal.aborted)setClosureBusy(false);}
  };
  void run();return()=>controller.abort();
 },[activeKey,closureRevision]);
 if(!visible.length)return null;
 return <div className="rounded-lg border border-emerald-200 bg-white p-3 space-y-2">
  <div className="flex flex-wrap items-start justify-between gap-2"><div><h5 className="font-semibold text-sm">Créditos bancários registrados · sem rateio por pedido</h5><p className="text-xs text-slate-600">Entradas de extrato já registradas nas contas bancárias das lojas, de {br(from)} a {br(to)} pela data do crédito. Independentes do recorte de vencimento dos pedidos.</p></div><Button size="sm" variant="outline" disabled={busy} onClick={()=>setRevision(r=>r+1)}>{busy?'Consultando banco…':'Atualizar créditos'}</Button></div>
  {!result?<p role="status" className="text-xs text-muted-foreground">{busy?'Consultando movimentos existentes…':'Fonte bancária indisponível; não significa ausência de recebimento.'}</p>:<div className="grid gap-2 sm:grid-cols-2">{visible.map(s=>{
   const group=result[s.id];if(!group)return null;
   const rateio=byShop[s.id];
   const candidates=rateio?.filter(r=>r.readyForReview)??[];
   const totals=statuses?summarizePayoutOrders(s.id,candidates.flatMap(r=>r.proposal.orders),statuses):null;
   const closing=statuses?previewExistingPayoutClosure(s.id,rateio??[],statuses,official):[];
   return <div className="rounded border p-2 space-y-2" key={s.id}><div className="rounded bg-emerald-50 p-2"><p className="text-xs font-medium">{s.name}</p><strong className="block text-lg text-emerald-950">{money(group.cents)}</strong><p className="text-xs">{group.credits.length} {group.credits.length===1?'crédito registrado':'créditos registrados'} sem pedido vinculado</p></div>
    {group.review>0&&<p className="text-xs text-amber-700">{group.review} movimento(s) com identidade ou valores a revisar; não somados.</p>}
    {group.credits.length>0?<details><summary className="text-xs font-medium cursor-pointer">Ver créditos e contas bancárias</summary><div className="max-h-48 overflow-auto"><table className="w-full text-xs text-left"><thead><tr><th className="p-1">Data</th><th className="p-1">Conta</th><th className="p-1 text-right">Valor</th></tr></thead><tbody>{group.credits.map(c=><tr className="border-t" key={c.id}><td className="p-1">{br(c.date)}</td><td className="p-1">{c.account}</td><td className="p-1 text-right font-medium">{money(c.cents)}</td></tr>)}</tbody></table></div></details>:<p className="text-xs text-slate-600">Nenhum crédito elegível encontrado neste período; a cobertura do extrato pode estar incompleta.</p>}
    <div className="rounded border border-violet-200 bg-violet-50 p-2 space-y-1">
     <strong className="text-xs">Rateio proposto automaticamente por saque</strong>
     {rateio===null?<p className="text-xs">{walletBusy?'Consultando carteira…':'Carteira sem leitura disponível nesta janela.'}</p>:<>
      <p className="text-xs">{candidates.length} de {rateio.length} saques concluídos com composição integral candidata e crédito localizado · {money(candidates.reduce((n,r)=>n+r.cents,0))} para conferência.</p>
      {candidates.length>0&&(totals?<div className="rounded border border-violet-100 bg-white p-2 space-y-1"><strong className="text-xs">Destino do rateio · situação real dos pedidos</strong><div className="grid grid-cols-2 gap-1 text-xs">{([['open','Saldo igual ao líquido'],['open_difference','Em aberto · diferença'],['no_receivable','Pedidos sem recebível'],['not_found','Pedidos não localizados'],['closed','Recebíveis sem saldo'],['review','Vínculo ou divergência a revisar']] as const).map(([key,label])=><div key={key} className={'rounded p-1 '+(key==='open'?'bg-emerald-50':'bg-muted/50')}><p>{label}</p><strong>{money(totals[key].cents)}</strong> · {totals[key].count}</div>)}</div><p className="text-xs text-slate-600">Valores líquidos atribuídos aos pedidos, não baixas. Sem recriar recebíveis históricos.</p></div>:<p className="text-xs text-slate-600">{ordersBusy?'Consultando pedidos e recebíveis fora do recorte…':'Situação dos pedidos indisponível; não considerar sem vínculo.'}</p>)}
      {closing.length>0&&<div className="rounded border border-indigo-200 bg-white p-2 space-y-2"><div className="flex items-start justify-between gap-1"><div><strong className="text-xs text-indigo-950">Preparação da baixa · crédito existente</strong><p className="text-xs text-slate-600">Somente recebíveis atuais; saldo histórico preservado.</p></div><Button size="sm" variant="outline" disabled={closureBusy} onClick={()=>setClosureRevision(n=>n+1)}>{closureBusy?'Consultando…':'Atualizar escrow'}</Button></div>{closing.map(g=><div key={g.payout} className="rounded bg-indigo-50 p-2 space-y-1 text-xs"><p><strong>Saque {g.payout}</strong> · {g.bankAccount} · {br(g.bankDate)}</p><div className="grid grid-cols-2 gap-1"><div>Crédito registrado<strong className="block">{money(g.creditCents)}</strong></div><div>Líquido da proposta<strong className="block">{money(g.proposed)}</strong></div><div>Crédito a preservar sem baixa<strong className="block">{money(g.remaining)}</strong></div><div>Nova entrada de caixa<strong className="block">{money(0)}</strong></div></div>{g.items.map(o=>{const read=official[o.orderId];const accounting=read?.status==='observed'?read.observation.accountingObservationsCents:undefined;return <div key={o.receiptId} className="rounded border bg-white p-2 space-y-1"><strong>{o.internalNumber??o.orderSn}</strong><p>{o.orderSn}</p><div className="grid grid-cols-2 gap-1"><div>Saldo previsto<strong className="block">{money(o.forecast)}</strong></div><div>Líquido atribuído<strong className="block">{money(o.net)}</strong></div><div>Escrow oficial<strong className="block">{o.escrow===null?'—':money(o.escrow)}</strong></div><div>Diferença de previsão<strong className="block">{money(o.difference)}</strong></div></div><p className={o.state==='consistent'?'text-emerald-800':'text-amber-800'}>{o.reason}</p>{accounting&&<details><summary className="cursor-pointer font-medium">Valores oficiais da composição</summary>{ESCROW_ACCOUNTING_LABELS.filter(f=>accounting[f.key]!==undefined).map(f=><div className="flex justify-between gap-2 border-t py-1" key={f.key}><span>{f.label}</span><span>{money(accounting[f.key]!)}</span></div>)}<p className="text-slate-600">Campos alternativos não devem ser somados; diferença não é automaticamente tarifa.</p></details>}</div>;})}</div>)}<p className="text-xs text-slate-600">Somente previsão de alocação: nenhuma baixa ou alteração de caixa realizada.</p></div>}
      {rateio.length>0&&<details><summary className="text-xs cursor-pointer font-medium">Ver composição, créditos e exceções</summary><div className="max-h-96 overflow-auto space-y-2 mt-1">{rateio.map(r=><div key={r.code} className="rounded border bg-white p-2 space-y-1">
       <p className="text-xs"><strong>Saque {r.code}</strong> · {money(r.cents)} · {br(r.created)}</p>
       <p className="text-xs">{r.bankState==='candidate'?'Crédito candidato: '+r.credit!.account+' · '+br(r.credit!.date):r.bankState==='ambiguous'?'Créditos/saques ambíguos: não vincular':'Crédito não localizado na janela'}</p>
       <p className={'text-xs '+(r.readyForReview?'text-emerald-800':'text-amber-800')}>{r.proposal.status==='balance_chain_candidate'?'Composição candidata: '+r.proposal.orders.length+' pedidos':'Composição a revisar'} · {r.proposal.reason}</p>
       {r.repeated.length>0&&<p className="text-xs text-amber-800">Pedido com renda em mais de um saque; não atribuir automaticamente.</p>}
       {r.proposal.orders.length>0&&<div className="overflow-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-1">Pedido</th><th className="p-1">Líquido carteira</th><th className="p-1">Situação financeira real</th></tr></thead><tbody>{r.proposal.orders.map(o=>{const recorded=statuses?resolvePayoutOrder(statuses[payoutOrderKey(s.id,o.orderSn)],o.amountCents):null;return <tr key={o.orderSn} className="border-t"><td className="p-1">{o.orderSn}{r.repeated.includes(o.orderSn)?' · revisar':''}{recorded?.internalNumber&&<p className="text-slate-500">{recorded.internalNumber}</p>}</td><td className="p-1">{money(o.amountCents)}</td><td className="p-1">{recorded?.label??(ordersBusy?'Consultando…':'Consulta indisponível')}{recorded?.open!=null&&<p>Saldo: {money(recorded.open)}{recorded.dueDate?' · '+br(recorded.dueDate):''}</p>}</td></tr>;})}</tbody></table></div>}
      </div>)}</div></details>}
      <p className="text-xs text-slate-600">Proposta calculada por saldos, não divisão proporcional. Não autoriza baixa; diferença entre previsão e líquido permanece separada.</p>
     </>}
    </div>
   </div>;
  })}</div>}
  <p className="text-xs text-slate-600">O movimento existente é a referência, sem reimportar extrato. Não confirma a composição de um saque específico nem a baixa dos pedidos. Não somar aos saques da carteira ou aos recebíveis, nem deduzir do saldo previsto.</p>
 </div>;
}
