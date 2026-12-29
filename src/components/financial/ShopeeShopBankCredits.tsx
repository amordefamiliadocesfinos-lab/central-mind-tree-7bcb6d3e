import {useEffect,useMemo,useState} from 'react';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import type {ForecastShop,ForecastRow} from '@/lib/financial/shopeeReceivablesPanorama';
import type {ShopBankSummary} from '@/lib/financial/shopeeShopBankCredits';
import type {ShopWalletResult} from '@/lib/financial/shopeeManagementJourney';
import {buildShopPayoutRateio} from '@/lib/financial/shopeeShopPayoutRateio';
import {readShopeeShopBankCredits} from '@/lib/financial/readShopeeShopBankCredits';

const br=(date:string)=>date.split('-').reverse().join('/');
const money=(cents:number)=>formatCurrency(cents/100);

export function ShopeeShopBankCredits({shops,shopFilter,from,to,wallets,walletBusy,rows}:{shops:ForecastShop[];shopFilter:string;from:string;to:string;wallets:Record<string,ShopWalletResult>;walletBusy:boolean;rows:ForecastRow[]}){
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
 if(!visible.length)return null;
 return <div className="rounded-lg border border-emerald-200 bg-white p-3 space-y-2">
  <div className="flex flex-wrap items-start justify-between gap-2"><div><h5 className="font-semibold text-sm">Créditos bancários registrados · sem rateio por pedido</h5><p className="text-xs text-slate-600">Entradas de extrato já registradas nas contas bancárias das lojas, de {br(from)} a {br(to)} pela data do crédito. Independentes do recorte de vencimento dos pedidos.</p></div><Button size="sm" variant="outline" disabled={busy} onClick={()=>setRevision(r=>r+1)}>{busy?'Consultando banco…':'Atualizar créditos'}</Button></div>
  {!result?<p role="status" className="text-xs text-muted-foreground">{busy?'Consultando movimentos existentes…':'Fonte bancária indisponível; não significa ausência de recebimento.'}</p>:<div className="grid gap-2 sm:grid-cols-2">{visible.map(s=>{
   const group=result[s.id];if(!group)return null;
   const w=wallets[s.id],rateio=w?.status==='available'?buildShopPayoutRateio(w.observation,s.id,group.credits,from,to):null;
   const candidates=rateio?.filter(r=>r.readyForReview)??[];
   const currentOrders=new Map(rows.filter(r=>r.shopId===s.id).map(r=>[r.orderSn,r]));
   return <div className="rounded border p-2 space-y-2" key={s.id}><div className="rounded bg-emerald-50 p-2"><p className="text-xs font-medium">{s.name}</p><strong className="block text-lg text-emerald-950">{money(group.cents)}</strong><p className="text-xs">{group.credits.length} {group.credits.length===1?'crédito registrado':'créditos registrados'} sem pedido vinculado</p></div>
    {group.review>0&&<p className="text-xs text-amber-700">{group.review} movimento(s) com identidade ou valores a revisar; não somados.</p>}
    {group.credits.length>0?<details><summary className="text-xs font-medium cursor-pointer">Ver créditos e contas bancárias</summary><div className="max-h-48 overflow-auto"><table className="w-full text-xs text-left"><thead><tr><th className="p-1">Data</th><th className="p-1">Conta</th><th className="p-1 text-right">Valor</th></tr></thead><tbody>{group.credits.map(c=><tr className="border-t" key={c.id}><td className="p-1">{br(c.date)}</td><td className="p-1">{c.account}</td><td className="p-1 text-right font-medium">{money(c.cents)}</td></tr>)}</tbody></table></div></details>:<p className="text-xs text-slate-600">Nenhum crédito elegível encontrado neste período; a cobertura do extrato pode estar incompleta.</p>}
    <div className="rounded border border-violet-200 bg-violet-50 p-2 space-y-1">
     <strong className="text-xs">Rateio proposto automaticamente por saque</strong>
     {rateio===null?<p className="text-xs">{walletBusy?'Consultando carteira…':'Carteira sem leitura disponível nesta janela.'}</p>:<>
      <p className="text-xs">{candidates.length} de {rateio.length} saques concluídos com composição integral candidata e crédito localizado · {money(candidates.reduce((n,r)=>n+r.cents,0))} para conferência.</p>
      {rateio.length>0&&<details><summary className="text-xs cursor-pointer font-medium">Ver composição, créditos e exceções</summary><div className="max-h-96 overflow-auto space-y-2 mt-1">{rateio.map(r=><div key={r.code} className="rounded border bg-white p-2 space-y-1">
       <p className="text-xs"><strong>Saque {r.code}</strong> · {money(r.cents)} · {br(r.created)}</p>
       <p className="text-xs">{r.bankState==='candidate'?'Crédito candidato: '+r.credit!.account+' · '+br(r.credit!.date):r.bankState==='ambiguous'?'Créditos/saques ambíguos: não vincular':'Crédito não localizado na janela'}</p>
       <p className={'text-xs '+(r.readyForReview?'text-emerald-800':'text-amber-800')}>{r.proposal.status==='balance_chain_candidate'?'Composição candidata: '+r.proposal.orders.length+' pedidos':'Composição a revisar'} · {r.proposal.reason}</p>
       {r.repeated.length>0&&<p className="text-xs text-amber-800">Pedido com renda em mais de um saque; não atribuir automaticamente.</p>}
       {r.proposal.orders.length>0&&<div className="overflow-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-1">Pedido</th><th className="p-1">Líquido carteira</th><th className="p-1">Saldo previsto no recorte</th></tr></thead><tbody>{r.proposal.orders.map(o=>{const recorded=currentOrders.get(o.orderSn);return <tr key={o.orderSn} className="border-t"><td className="p-1">{o.orderSn}{r.repeated.includes(o.orderSn)?' · revisar':''}</td><td className="p-1">{money(o.amountCents)}</td><td className="p-1">{recorded?money(recorded.open):'Fora do recorte / sem vínculo'}</td></tr>;})}</tbody></table></div>}
      </div>)}</div></details>}
      <p className="text-xs text-slate-600">Proposta calculada por saldos, não divisão proporcional. Não autoriza baixa; diferença entre previsão e líquido permanece separada.</p>
     </>}
    </div>
   </div>;
  })}</div>}
  <p className="text-xs text-slate-600">O movimento existente é a referência, sem reimportar extrato. Não confirma a composição de um saque específico nem a baixa dos pedidos. Não somar aos saques da carteira ou aos recebíveis, nem deduzir do saldo previsto.</p>
 </div>;
}
