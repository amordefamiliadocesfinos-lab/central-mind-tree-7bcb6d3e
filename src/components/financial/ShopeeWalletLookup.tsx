import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {supabase} from '@/integrations/supabase/client';
import {SHOPEE_ESCROW_GATEWAY} from '@/lib/financial/shopeeEscrowScreen';
import {shopeeReportDay} from '@/lib/financial/shopeeIncomeReport';
import {formatCurrency} from '@/lib/utils';

export type WalletEvent={transactionId:string|null;kind:string;transactionType:string;status:string;createdAt:string;orderSn:string|null;withdrawalId:string|null;amountCents:number;balanceCents:number|null;walletType?:string|null};
export type Withdrawal={withdrawalId:string;status:string;createdAt:string|null;completedAt:string|null;amountCents:number|null;bankDestinationVerified:false;membershipVerified:false};
export type WalletObservation={status:'wallet_observed_readonly';channelAccountId:string;from:string;to:string;observedAt:string;transactions:WalletEvent[];withdrawals:Withdrawal[];eligibleForBankWrite:false};
export type SelectedWalletWithdrawal={code:string;created:string;completed:string;amount:string;observation:WalletObservation;withdrawal:Withdrawal};
export const dateParts=(v:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v));
const timestamp=(v:string)=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}).format(new Date(v));
const goodDate=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const goodCents=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v);
const goodId=(v:unknown)=>typeof v==='string'&&/^\d{1,40}$/.test(v);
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
   const url=new URL('/finance/shopee/wallet',SHOPEE_ESCROW_GATEWAY);
   url.search=new URLSearchParams({channel_account_id:shop,date_from:a,date_to:b}).toString();
   const response=await fetch(url,{method:'GET',headers:{Authorization:'Bearer '+data.session.access_token},cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal});
   if(!response.ok)throw Error('Consulta da carteira indisponível nesta loja.');
   const r=await response.json() as WalletObservation;
   if(r?.status!=='wallet_observed_readonly'||r.channelAccountId!==shop||r.from!==a||r.to!==b||r.eligibleForBankWrite!==false||!goodDate(r.observedAt)||
     !Array.isArray(r.transactions)||!Array.isArray(r.withdrawals)||
     !r.transactions.every(t=>goodDate(t.createdAt)&&goodCents(t.amountCents)&&(t.balanceCents===null||goodCents(t.balanceCents)))||
     !r.withdrawals.every(w=>goodId(w.withdrawalId)&&(w.createdAt===null||goodDate(w.createdAt))&&(w.completedAt===null||goodDate(w.completedAt))&&(w.amountCents===null||goodCents(w.amountCents))&&w.bankDestinationVerified===false&&w.membershipVerified===false))throw Error('A Shopee não apresentou evidência completa para o período.');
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
