import {useEffect,useMemo,useState} from 'react';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import type {ForecastShop} from '@/lib/financial/shopeeReceivablesPanorama';
import type {ShopBankSummary} from '@/lib/financial/shopeeShopBankCredits';
import {readShopeeShopBankCredits} from '@/lib/financial/readShopeeShopBankCredits';

const br=(date:string)=>date.split('-').reverse().join('/');
const money=(cents:number)=>formatCurrency(cents/100);

export function ShopeeShopBankCredits({shops,shopFilter,from,to}:{shops:ForecastShop[];shopFilter:string;from:string;to:string}){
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
   return <div className="rounded border p-2 space-y-2" key={s.id}><div className="rounded bg-emerald-50 p-2"><p className="text-xs font-medium">{s.name}</p><strong className="block text-lg text-emerald-950">{money(group.cents)}</strong><p className="text-xs">{group.credits.length} {group.credits.length===1?'crédito registrado':'créditos registrados'} sem pedido vinculado</p></div>
    {group.review>0&&<p className="text-xs text-amber-700">{group.review} movimento(s) com identidade ou valores a revisar; não somados.</p>}
    {group.credits.length>0?<details><summary className="text-xs font-medium cursor-pointer">Ver créditos e contas bancárias</summary><div className="max-h-48 overflow-auto"><table className="w-full text-xs text-left"><thead><tr><th className="p-1">Data</th><th className="p-1">Conta</th><th className="p-1 text-right">Valor</th></tr></thead><tbody>{group.credits.map(c=><tr className="border-t" key={c.id}><td className="p-1">{br(c.date)}</td><td className="p-1">{c.account}</td><td className="p-1 text-right font-medium">{money(c.cents)}</td></tr>)}</tbody></table></div></details>:<p className="text-xs text-slate-600">Nenhum crédito elegível encontrado neste período; a cobertura do extrato pode estar incompleta.</p>}
   </div>;
  })}</div>}
  <p className="text-xs text-slate-600">O movimento existente é a referência, sem reimportar extrato. Não confirma a composição de um saque específico nem a baixa dos pedidos. Não somar aos saques da carteira ou aos recebíveis, nem deduzir do saldo previsto.</p>
 </div>;
}
