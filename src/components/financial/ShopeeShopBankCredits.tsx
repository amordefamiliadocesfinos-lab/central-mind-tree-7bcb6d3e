import {useEffect,useMemo,useState} from 'react';
import {Button} from '@/components/ui/button';
import {toast} from 'sonner';
import {readPayoutAllocations,ownerCanConfirmPayout,readAutoPayoutStatus,type AutoPayoutStatus,type AllocationGroup} from '@/lib/financial/readShopeePayoutAllocations';
import {shopReceiptMode} from '@/lib/financial/shopeeReceiptDestination';
import {formatCurrency} from '@/lib/utils';
import type {ForecastShop} from '@/lib/financial/shopeeReceivablesPanorama';
import type {ShopBankSummary} from '@/lib/financial/shopeeShopBankCredits';
import {summarizeWalletWithdrawals,type ShopWalletResult,type JourneyRow} from '@/lib/financial/shopeeManagementJourney';
import {observedWalletBalance,summarizeDueJourney,summarizeBankJourney} from '@/lib/financial/shopeeConsolidatedJourney';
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
const shown=(cents:number|null|undefined)=>cents==null?'Não evidenciado':money(cents);
const stamped=(at:string)=>new Date(at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});

export function ShopeeShopBankCredits({shops,shopFilter,from,to,wallets,walletBusy,onFinancialChange,journeys,escrowRecords,journeyBusy}:{shops:ForecastShop[];shopFilter:string;from:string;to:string;wallets:Record<string,ShopWalletResult>;walletBusy:boolean;onFinancialChange:()=>void;journeys:JourneyRow[];escrowRecords:Record<string,EscrowForecastRecord>;journeyBusy:boolean}){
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
 const [autoStatus,setAutoStatus]=useState<AutoPayoutStatus[]|null|undefined>(undefined);
 const [applied,setApplied]=useState<AllocationGroup[]|null>(null),[canConfirm,setCanConfirm]=useState(false),[writing,setWriting]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();setApplied(null);setCanConfirm(false);setAutoStatus(undefined);
  readAutoPayoutStatus(visible.map(s=>s.id),controller.signal).then(v=>{if(!controller.signal.aborted)setAutoStatus(v);},()=>{if(!controller.signal.aborted)setAutoStatus(null);});
  readPayoutAllocations(visible.map(s=>s.id),from,to,null,controller.signal).then(g=>{if(!controller.signal.aborted)setApplied(g);},()=>{if(!controller.signal.aborted)setApplied(null);});
  ownerCanConfirmPayout(controller.signal).then(v=>{if(!controller.signal.aborted)setCanConfirm(v);},()=>{});
  return()=>controller.abort();
 },[visible,from,to,revision]);
 const byShop=useMemo(()=>Object.fromEntries(visible.map(s=>{
  const group=result?.[s.id],w=wallets[s.id];
  const known=(applied??[]).filter(g=>g.shopId===s.id),used=new Set(known.map(g=>g.sourceMovementId)),payouts=new Set(known.map(g=>g.payout));
  const r=group&&w?.status==='available'?buildShopPayoutRateio(w.observation,s.id,group.credits.filter(c=>!used.has(c.id)),from,to):null;
  return [s.id,r?.filter(x=>!payouts.has(x.code))??null];
 })),[visible,result,wallets,from,to,applied]);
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
 async function confirmGroup(shopId:string,payout:string){
  if(!canConfirm||applied===null||writing||!statuses)return;
  const row=byShop[shopId]?.find(r=>r.code===payout&&r.readyForReview),g=previewExistingPayoutClosure(shopId,byShop[shopId]??[],statuses,official).find(r=>r.payout===payout);
  const w=wallets[shopId];if(!row?.credit||!g||g.proposed<=0||w?.status!=='available')return;
  const items=g.items.filter(i=>i.state==='consistent'),forecast=items.reduce((n,i)=>n+i.forecast,0);
  if(!window.confirm('Confirmar a correção da previsão de '+money(forecast)+' para '+money(g.proposed)+' e a baixa pelo crédito de '+money(g.creditCents)+' já registrado? Diferença preservada na auditoria: '+money(forecast-g.proposed)+'. Saldo sem rateio: '+money(g.remaining)+'. Nenhuma nova entrada de caixa.'))return;
  setWriting(true);
  try{
   const {data,error}=await (supabase as any).rpc('fin_rc01_confirm_existing_payout_candidate',{
    p_shop:shopId,p_source:row.credit.id,p_payout:row.code,p_created:row.created,p_completed:row.completed,
    p_composition:row.proposal.orders.map(o=>({order_sn:o.orderSn,net_cents:o.amountCents})),
    p_items:items.map(i=>{const rec=official[i.orderId];return {entry_id:i.receiptId,order_sn:i.orderSn,forecast_cents:i.forecast,net_cents:i.net,escrow_cents:i.escrow,gross_basis_cents:i.grossBasis,escrow_observed_at:rec?.status==='observed'?rec.observation.observedAt:null};}),
    p_evidence:{method:'owner_confirmed_live_wallet_escrow',walletObservedAt:w.observation.observedAt,accounting:items.map(i=>{const rec=official[i.orderId];return {orderSn:i.orderSn,values:rec?.status==='observed'?rec.observation.accountingObservationsCents??{}:{}};})}
   });
   if(error||!data?.group_id||Math.round(Number(data.allocated)*100)!==g.proposed||Math.round(Number(data.residual)*100)!==g.remaining)throw Error(error?.message??'Retorno da baixa incompatível');
   toast.success('Baixa registrada. Nenhuma nova entrada de caixa.');setRevision(v=>v+1);onFinancialChange();
  }catch(e){toast.error('Baixa não confirmada: '+(e instanceof Error?e.message:'consulte novamente.'));}
  finally{setWriting(false);}
 }
 async function reverseGroup(group:AllocationGroup){
  if(!canConfirm||applied===null||writing||!window.confirm('Reverter o rateio de '+money(group.allocatedCents)+' e restaurar a previsão e todo o crédito de '+money(group.creditCents)+'? Nenhuma alteração no saldo bancário.'))return;
  setWriting(true);
  try{const {data,error}=await (supabase as any).rpc('fin_rc01_reverse_existing_payout_candidate',{p_group:group.groupId});if(error||!data?.group_id)throw Error(error?.message??'Reversão não confirmada');toast.success('Rateio revertido; crédito original restaurado.');setRevision(v=>v+1);onFinancialChange();}
  catch(e){toast.error('Reversão não confirmada: '+(e instanceof Error?e.message:'consulte novamente.'));}finally{setWriting(false);}
 }
 if(!visible.length)return null;
 return <div className="rounded-lg border border-emerald-200 bg-white p-3 space-y-2">

  <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-3" aria-label="Jornada consolidada por loja">
   <div><h5 className="text-base font-semibold text-indigo-950">Jornada consolidada por loja</h5><p className="text-xs text-slate-600">Do valor previsto à liquidação. A previsão usa o horizonte de vencimentos selecionado; a carteira e os créditos bancários usam {br(from)} a {br(to)}. Os valores não são etapas somáveis.</p></div>
   <div className="grid gap-3 lg:grid-cols-2">{visible.map(s=>{
    const due=summarizeDueJourney(journeys.filter(r=>r.shopId===s.id),escrowRecords);
    const w=wallets[s.id],observation=w?.status==='available'?w.observation:null;
    const withdraw=observation?summarizeWalletWithdrawals(observation,s.id,from,to):null;
    const balance=observation?observedWalletBalance(observation,s.id,from,to):null;
    const bank=summarizeBankJourney(result?.[s.id],applied,s.id,from,to);
    const walletMissing=walletBusy?'Consultando…':'Não evidenciado';
    const metrics=(items:{label:string;value:string;detail:string;tone?:string}[])=> <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">{items.map(m=><div key={m.label} className={'rounded border p-2 min-w-0 '+(m.tone??'bg-white')}><p className="text-xs text-slate-600">{m.label}</p><strong className="block text-base break-words">{m.value}</strong><p className="text-[11px] text-slate-600">{m.detail}</p></div>)}</div>;
    return <details className="rounded-lg border bg-white p-3 space-y-3" key={s.id}>
     <summary className="cursor-pointer text-sm font-semibold">{s.name}
       <span className="ml-2 text-xs font-normal">Crédito sem rateio · {bank?money(bank.residual):busy?'Consultando…':'Não evidenciado'}</span>
     </summary>
     <div><p className="text-xs font-semibold text-indigo-900 mb-1.5">Pedidos do horizonte selecionado</p>{metrics([
      {label:'A receber · cadastrado',value:money(due.open),detail:due.openCount+' pedidos em aberto',tone:'bg-blue-50'},
      {label:'Líquido previsto · escrow',value:shown(due.liquid),detail:due.liquidCovered+'/'+due.openCount+' pedidos · cobertura real',tone:'bg-indigo-50'},
      {label:'Líquido conciliado por pedido',value:journeyBusy?'Consultando…':shown(due.reconciled.cents),detail:due.reconciled.count+' pedidos com baixa e crédito compatíveis',tone:'bg-emerald-50'}
     ])}</div>
     <div><p className="text-xs font-semibold text-violet-900 mb-1.5">Saques observados na carteira · janela de 15 dias</p>{metrics([
      {label:'Movimento líquido dos pedidos na carteira',value:shown(due.released.cents),detail:due.released.count+' pedidos do horizonte · renda menos débitos observados'},
      {label:'Último saldo informado',value:balance?.balance?money(balance.balance.cents):walletMissing,detail:balance?.balance?stamped(balance.balance.at)+' · '+balance.balance.walletType:balance?.reason??'Carteira indisponível',tone:'bg-violet-50'},
      {label:'Saque solicitado',value:withdraw?money(withdraw.createdCents):walletMissing,detail:withdraw?withdraw.created+' sem conclusão observada':'Sem consulta confirmada'},
      {label:'Saque concluído na carteira',value:withdraw?money(withdraw.completedCents):walletMissing,detail:withdraw?withdraw.completed+' saques · não prova banco':'Sem consulta confirmada',tone:'bg-violet-50'},
      {label:'Eventos de saque a revisar',value:withdraw?String(withdraw.review):walletMissing,detail:withdraw?withdraw.cancelled+' cancelados · excluídos dos valores':'Cobertura indisponível'}
     ])}<p className="mt-1 text-[11px] text-slate-600">O último saldo informado não certifica disponibilidade para saque hoje. Uma janela sem eventos não significa saldo zero.</p></div>
     <div><p className="text-xs font-semibold text-emerald-900 mb-1.5">Banco · créditos de repasse identificados no período</p>{metrics([
      {label:'Créditos registrados',value:bank?money(bank.registered):busy?'Consultando…':'Não evidenciado',detail:bank?bank.credits+' créditos existentes':'Banco ou controle de rateios indisponível',tone:'bg-emerald-50'},
      {label:'Rateado e documentado',value:bank?money(bank.reconciled):'Não evidenciado',detail:bank?bank.orders+' pedidos documentados':'Sem informação completa de rateio'},
      {label:'Crédito sem rateio',value:bank?money(bank.residual):'Não evidenciado',detail:'Crédito existente, sem gerar novo caixa',tone:'bg-amber-50'}
     ])}</div>
     <div className="rounded bg-amber-50 p-2 text-xs text-amber-950"><strong>Atenção:</strong> {due.liquidMissing} sem líquido consultado · {due.liquidPartial} com baixa parcial · {due.review} pedidos a revisar{bank?' · '+bank.review+' registros bancários/grupos a revisar':''}. Sem registro ou cobertura não significa inexistência do recebimento.</div>
    </details>;
   })}</div>
  </div>
  <section className="rounded border p-3 space-y-2" aria-label="Destinos de recebimento e automação">
   <h5 className="font-semibold text-sm">Destinos de recebimento e automação</h5>
   <p className="text-xs text-muted-foreground">Automação usa apenas crédito empresarial existente e elegível. O saque oficial é uma etapa distinta da baixa bancária.</p>
   <div className="grid gap-2 sm:grid-cols-2">{visible.map(s=>{
    const mode=shopReceiptMode(s.receipt_destination,autoStatus,s.id),cfg=mode.config;
    const checked=cfg?.lastCheckedAt&&Number.isFinite(Date.parse(cfg.lastCheckedAt))?stamped(cfg.lastCheckedAt):null;
    const statuses={ok:'Execução normal',idle:'Sem repasse elegível na última execução',requires_review:'Revisões encontradas',unavailable:'Consulta indisponível'};
    return <div key={s.id} className="rounded border bg-muted/20 p-2 text-xs space-y-1"><strong className="block">{s.name}</strong>
    {mode.mode==='external'?<><p className="font-semibold text-amber-800">Destino particular confirmado · conta de trânsito</p><p>Confirmado em {br(mode.personal!.confirmed_on)}. A conta de trânsito não é banco empresarial. Conferir comprovante e destinação antes de registrar a baixa ou contrapartida; não atribuir automaticamente adiantamento salarial.</p>{autoStatus==null&&<p className="text-muted-foreground">Status da automação não confirmado nesta consulta.</p>}</>:
     mode.mode==='conflict'?<p className="font-semibold text-amber-900">Destino externo e automação bancária em conflito: revisar configuração.</p>:
     mode.mode==='automatic'?<><p className="font-semibold text-emerald-800">Automação ativa · banco mapeado</p><p>{cfg?.status?statuses[cfg.status]??'Estado a conferir':'Aguardando primeira execução'}</p>{checked&&<p>Última execução: {checked}</p>}</>:
     mode.mode==='disabled'?<p>Automação pausada para esta loja.</p>:mode.mode==='loading'?<p>Consultando estado da automação…</p>:mode.mode==='unavailable'?<p>Estado da automação indisponível; não significa que está desligada.</p>:<p>Sem banco confirmado para automação.</p>}
    </div>;
   })}</div>
  </section>
  <div className="flex flex-wrap items-start justify-between gap-2"><div><h5 className="font-semibold text-sm">Créditos bancários registrados · situação do rateio</h5><p className="text-xs text-slate-600">Entradas de extrato já registradas nas contas bancárias das lojas, de {br(from)} a {br(to)} pela data do crédito. Independentes do recorte de vencimento dos pedidos.</p></div><Button size="sm" variant="outline" disabled={busy} onClick={()=>setRevision(r=>r+1)}>{busy?'Consultando banco…':'Atualizar créditos'}</Button></div>
  {!result?<p role="status" className="text-xs text-muted-foreground">{busy?'Consultando movimentos existentes…':'Fonte bancária indisponível; não significa ausência de recebimento.'}</p>:<div className="grid gap-2 sm:grid-cols-2">{visible.map(s=>{
   const group=result[s.id];if(!group)return null;
   const confirmed=(applied??[]).filter(g=>g.shopId===s.id);
   const bankSummary=summarizeBankJourney(group,applied,s.id,from,to);
   const rateio=byShop[s.id];
   const candidates=rateio?.filter(r=>r.readyForReview)??[];
   const totals=statuses?summarizePayoutOrders(s.id,candidates.flatMap(r=>r.proposal.orders),statuses):null;
   const closing=statuses?previewExistingPayoutClosure(s.id,rateio??[],statuses,official):[];
   return <div className="rounded border p-2 space-y-2" key={s.id}><div className="rounded bg-emerald-50 p-2"><p className="text-xs font-medium">{s.name}</p><strong className="block text-lg text-emerald-950">{shown(bankSummary?.registered)}</strong><p className="text-xs">{bankSummary?bankSummary.credits+' créditos registrados · '+money(bankSummary.residual)+' sem baixa por pedido · '+money(bankSummary.reconciled)+' rateados':'Aguardando leitura do controle de rateios'}</p></div>
    {group.review>0&&<p className="text-xs text-amber-700">{group.review} movimento(s) com identidade ou valores a revisar; não somados.</p>}
    {group.credits.length>0?<details><summary className="text-xs font-medium cursor-pointer">Ver créditos e contas bancárias</summary><div className="max-h-48 overflow-auto"><table className="w-full text-xs text-left"><thead><tr><th className="p-1">Data</th><th className="p-1">Conta</th><th className="p-1 text-right">Valor</th></tr></thead><tbody>{group.credits.map(c=><tr className="border-t" key={c.id}><td className="p-1">{br(c.date)}</td><td className="p-1">{c.account}</td><td className="p-1 text-right font-medium">{money(c.cents)}</td></tr>)}</tbody></table></div></details>:<p className="text-xs text-slate-600">Nenhum crédito elegível encontrado neste período; a cobertura do extrato pode estar incompleta.</p>}
    {confirmed.length>0&&<div className="rounded border border-emerald-200 bg-emerald-50 p-2 space-y-1"><strong className="text-xs">Rateios efetivados · crédito original preservado no controle</strong>{confirmed.map(g=><div className="rounded bg-white p-2 text-xs" key={g.groupId}><p><strong>Saque {g.payout}</strong> · {br(g.bankDate)} · {g.account}</p><p>Crédito original: {money(g.creditCents)} · Baixado: {money(g.allocatedCents)} · Sem baixa: {money(g.residualCents)}</p><p>{g.state==='documented'?'Baixa documentada pelo grupo de rateio':'Grupo a revisar; não considerar comprovado'}</p>{g.orders.map(o=><p key={o.orderId}>{o.orderSn} · previsão original {money(o.forecastCents)} · baixa {money(o.netCents)}</p>)}{canConfirm&&g.state==='documented'&&<Button size="sm" variant="outline" disabled={writing} onClick={()=>void reverseGroup(g)}>Reverter rateio</Button>}</div>)}</div>}
    <div className="rounded border border-violet-200 bg-violet-50 p-2 space-y-1">
     <strong className="text-xs">Rateio proposto automaticamente por saque</strong>
     {rateio===null?<p className="text-xs">{walletBusy?'Consultando carteira…':'Carteira sem leitura disponível nesta janela.'}</p>:<>
      <p className="text-xs">{candidates.length} de {rateio.length} saques concluídos com composição integral candidata e crédito localizado · {money(candidates.reduce((n,r)=>n+r.cents,0))} para conferência.</p>
      {candidates.length>0&&(totals?<div className="rounded border border-violet-100 bg-white p-2 space-y-1"><strong className="text-xs">Destino do rateio · situação real dos pedidos</strong><div className="grid grid-cols-2 gap-1 text-xs">{([['open','Saldo igual ao líquido'],['open_difference','Em aberto · diferença'],['no_receivable','Pedidos sem recebível'],['not_found','Pedidos não localizados'],['closed','Recebíveis sem saldo'],['review','Vínculo ou divergência a revisar']] as const).map(([key,label])=><div key={key} className={'rounded p-1 '+(key==='open'?'bg-emerald-50':'bg-muted/50')}><p>{label}</p><strong>{money(totals[key].cents)}</strong> · {totals[key].count}</div>)}</div><p className="text-xs text-slate-600">Valores líquidos atribuídos aos pedidos, não baixas. Sem recriar recebíveis históricos.</p></div>:<p className="text-xs text-slate-600">{ordersBusy?'Consultando pedidos e recebíveis fora do recorte…':'Situação dos pedidos indisponível; não considerar sem vínculo.'}</p>)}
      {closing.length>0&&<div className="rounded border border-indigo-200 bg-white p-2 space-y-2"><div className="flex items-start justify-between gap-1"><div><strong className="text-xs text-indigo-950">Preparação da baixa · crédito existente</strong><p className="text-xs text-slate-600">Somente recebíveis atuais; saldo histórico preservado.</p></div><Button size="sm" variant="outline" disabled={closureBusy} onClick={()=>setClosureRevision(n=>n+1)}>{closureBusy?'Consultando…':'Atualizar escrow'}</Button></div>{closing.map(g=><div key={g.payout} className="rounded bg-indigo-50 p-2 space-y-1 text-xs"><p><strong>Saque {g.payout}</strong> · {g.bankAccount} · {br(g.bankDate)}</p><div className="grid grid-cols-2 gap-1"><div>Crédito registrado<strong className="block">{money(g.creditCents)}</strong></div><div>Líquido da proposta<strong className="block">{money(g.proposed)}</strong></div><div>Crédito a preservar sem baixa<strong className="block">{money(g.remaining)}</strong></div><div>Nova entrada de caixa<strong className="block">{money(0)}</strong></div></div>{g.items.map(o=>{const read=official[o.orderId];const accounting=read?.status==='observed'?read.observation.accountingObservationsCents:undefined;return <div key={o.receiptId} className="rounded border bg-white p-2 space-y-1"><strong>{o.internalNumber??o.orderSn}</strong><p>{o.orderSn}</p><div className="grid grid-cols-2 gap-1"><div>Saldo previsto<strong className="block">{money(o.forecast)}</strong></div><div>Líquido atribuído<strong className="block">{money(o.net)}</strong></div><div>Escrow oficial<strong className="block">{o.escrow===null?'—':money(o.escrow)}</strong></div><div>Diferença de previsão<strong className="block">{money(o.difference)}</strong></div></div><p className={o.state==='consistent'?'text-emerald-800':'text-amber-800'}>{o.reason}</p>{accounting&&<details><summary className="cursor-pointer font-medium">Valores oficiais da composição</summary>{ESCROW_ACCOUNTING_LABELS.filter(f=>accounting[f.key]!==undefined).map(f=><div className="flex justify-between gap-2 border-t py-1" key={f.key}><span>{f.label}</span><span>{money(accounting[f.key]!)}</span></div>)}<p className="text-slate-600">Campos alternativos não devem ser somados; diferença não é automaticamente tarifa.</p></details>}</div>;})}{canConfirm&&applied!==null&&g.proposed>0&&<Button size="sm" disabled={writing||closureBusy} onClick={()=>void confirmGroup(s.id,g.payout)}>{writing?'Processando…':'Confirmar baixa usando crédito existente'}</Button>}</div>)}<p className="text-xs text-slate-600">Proposta de alocação. A efetivação depende da confirmação do proprietário.</p></div>}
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
