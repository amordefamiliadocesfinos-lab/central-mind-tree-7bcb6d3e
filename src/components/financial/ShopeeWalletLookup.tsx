import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {supabase} from '@/integrations/supabase/client';
import {fetchWalletObservation,type WalletObservation,type SelectedWalletWithdrawal} from '@/lib/financial/shopeeWalletScreen';
export type {WalletEvent,Withdrawal,WalletObservation,SelectedWalletWithdrawal} from '@/lib/financial/shopeeWalletScreen';
import {shopeeReportDay} from '@/lib/financial/shopeeIncomeReport';
import {formatCurrency} from '@/lib/utils';

export const dateParts=(v:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v));
const timestamp=(v:string)=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}).format(new Date(v));
const labels:Record<string,string>={order_income:'Renda de pedido',order_charge:'Débito de pedido',withdrawal_created:'Saque criado',withdrawal_completed:'Conclusão do saque',withdrawal_cancelled:'Saque cancelado',
 observed_completed:'Concluído na carteira',observed_created:'Criação observada',needs_review:'Eventos incompletos / revisão',cancelled:'Cancelado'};
export function ShopeeWalletLookup({shop,onUseWithdrawal,onClearWithdrawal}:{shop:string;onUseWithdrawal:(data:SelectedWalletWithdrawal)=>void;onClearWithdrawal:()=>void}){
 const today=dateParts(new Date().toISOString());
 const [from,setFrom]=useState(today),[to,setTo]=useState(today),[result,setResult]=useState<WalletObservation|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const request=useRef<AbortController|null>(null);
 useEffect(()=>()=>request.current?.abort(),[]);
 if(import.meta.env.VITE_SHOPEE_FINANCE_EVIDENCE_ENABLED!=='true')return null;
 const change=(setter:(v:string)=>void,v:string)=>{onClearWithdrawal();setResult(null);setError('');setter(v);};
 async function query(){
  const a=shopeeReportDay(from),b=shopeeReportDay(to);
  if(!shop||!a||!b||a>b||(Date.parse(b)-Date.parse(a))/86400000>=15){setError('Selecione a loja e um período de até 15 dias.');return;}
  onClearWithdrawal();request.current?.abort();const controller=new AbortController();request.current=controller;setResult(null);setError('');setBusy(true);
  const timeout=setTimeout(()=>controller.abort(),18000);
  try{
   const {data,error}=await supabase.auth.getSession();if(error||!data.session?.access_token)throw Error('Sessão indisponível.');
   const r=await fetchWalletObservation(shop,a,b,data.session.access_token,controller.signal);
   if(!controller.signal.aborted)setResult(r);
  }catch(e){if(request.current===controller)setError(controller.signal.aborted?'Consulta expirou. Tente um período menor.':e instanceof Error?e.message:'Consulta indisponível.');}
  finally{clearTimeout(timeout);if(request.current===controller)setBusy(false);}
 }
 return <section className="rounded border p-3 space-y-2">
  <strong>Buscar saques pelo Hub Shopee</strong>
  <p className="text-xs text-muted-foreground">Histórico oficial da carteira da loja selecionada. Não comprova crédito no banco nem vincula pedidos automaticamente.</p>
  <div className="grid gap-2 sm:grid-cols-2">
   <div><Label>De</Label><Input type="date" value={from} disabled={busy} onChange={e=>change(setFrom,e.target.value)}/></div>
   <div><Label>Até</Label><Input type="date" value={to} disabled={busy} onChange={e=>change(setTo,e.target.value)}/></div>
  </div>
  <Button type="button" variant="outline" disabled={busy||!shop} onClick={()=>void query()}>{busy?'Consultando carteira…':'Consultar carteira Shopee'}</Button>
  {error&&<p role="alert" className="text-sm text-destructive">{error} Isso não comprova ausência de saques.</p>}
  {result&&<div role="status" className="space-y-2 text-sm">
   <p>Consulta oficial de {result.from} a {result.to}: {result.transactions.length} eventos · {result.withdrawals.length} códigos de saque.</p>
   {!result.withdrawals.length&&<p>Nenhum evento de saque neste intervalo.</p>}
   {result.withdrawals.map(w=><div key={w.withdrawalId} className="rounded border p-2 space-y-1">
    <strong>Saque {w.withdrawalId}</strong> · {labels[w.status]||w.status} · {w.amountCents===null?'Valor de criação não observado':formatCurrency(w.amountCents/100)}
    {w.createdAt&&<p>Criação: {timestamp(w.createdAt)}</p>}{w.completedAt&&<p>Conclusão: {timestamp(w.completedAt)}</p>}
    {w.status==='observed_completed'&&w.createdAt&&w.completedAt&&w.amountCents!==null&&w.amountCents>0&&
     <Button type="button" variant="outline" size="sm" onClick={()=>onUseWithdrawal({code:w.withdrawalId,created:dateParts(w.createdAt!),completed:dateParts(w.completedAt!),amount:(w.amountCents!/100).toFixed(2),observation:result,withdrawal:w})}>Usar dados do saque</Button>}
   </div>)}
   <details><summary className="cursor-pointer">Eventos da carteira ({result.transactions.length})</summary><div className="max-h-64 overflow-auto">{result.transactions.map((t,i)=><p className="border-t py-1" key={t.transactionId??i}>{timestamp(t.createdAt)} · {labels[t.kind]||t.transactionType} · {formatCurrency(t.amountCents/100)} · {t.orderSn||t.withdrawalId||'Sem referência'} · {t.status}</p>)}</div></details>
   <p className="text-xs text-muted-foreground">A conclusão do saque é um evento separado da dedução na criação. Não somar os dois. Confirme o destino no comprovante e a postagem no banco.</p>
  </div>}
 </section>;
}
