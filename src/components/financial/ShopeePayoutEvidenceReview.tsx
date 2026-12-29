import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Checkbox} from '@/components/ui/checkbox';
import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {moneyCents} from '@/lib/financial/manualMoney';
import {parseShopeeIncomeRows,shopeeIncomeForDay,shopeeReportDay,type ShopeeIncomeReport} from '@/lib/financial/shopeeIncomeReport';
import {walletIncomeForWithdrawal,proposeWalletComposition,type WalletCompositionProposal} from '@/lib/financial/shopeeWalletIncome';
import {formatCurrency} from '@/lib/utils';
import {ShopeeWalletLookup,type SelectedWalletWithdrawal} from './ShopeeWalletLookup';
import {supplementRegisteredBankReview,type RegisteredCredit} from '@/lib/financial/shopeeRegisteredBankCandidate';
import {reviewShopeePayoutBankCandidates,reviewShopeeWalletPayoutComposition} from '../../../services/integration-hub/src/shopee-financial-evidence-bridge.mjs';

type Movement={id:string;entry_id:string;account_id:string;value:string;movement_date:string;import_hash:string|null;
 import_source:string|null;import_external_id:string|null;imported_at:string|null;
 entry:{type:string;lifecycle_status:string;description:string;channel_account_id:string|null;order_id:string|null;value:string;value_paid:string}|null};
type Result={bank:any;wallet:any;movements:Movement[];orders:{orderSn:string;releaseDay:string;amountCents:number}[];totalCents:number;known:string[];source:'wallet'|'report';afterCreationCount:number;proposal:WalletCompositionProposal|null;destinationVerified:boolean};
export function ShopeePayoutEvidenceReview({shop,account,receivableOrderNumbers}:{shop:string;account:string;receivableOrderNumbers:string[]}){
 const [report,setReport]=useState<ShopeeIncomeReport|null>(null),[code,setCode]=useState(''),[created,setCreated]=useState(''),[completed,setCompleted]=useState(''),[amount,setAmount]=useState(''),[posting,setPosting]=useState('');
 const [live,setLive]=useState<SelectedWalletWithdrawal|null>(null),[bankEnding,setBankEnding]=useState('');
 const [verified,setVerified]=useState(false),[walletConfirmed,setWalletConfirmed]=useState(false);
 const [result,setResult]=useState<Result|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const request=useRef<AbortController|null>(null),fileEpoch=useRef(0);
 useEffect(()=>{request.current?.abort();fileEpoch.current++;setLive(null);setReport(null);setCode('');setCreated('');setCompleted('');setAmount('');setPosting('');setBankEnding('');setVerified(false);setWalletConfirmed(false);setLoading(false);setResult(null);setError('');return()=>{request.current?.abort();fileEpoch.current++;};},[shop,account]);
 const invalidate=()=>{setResult(null);setError('');};
 const loadFile=async(file?:File)=>{
  const epoch=++fileEpoch.current;invalidate();setReport(null);setLive(null);setVerified(false);setWalletConfirmed(false);
  if(!file)return;
  if(file.size>10*1024*1024||!file.name.toLowerCase().endsWith('.xlsx')){setError('Selecione o Excel .xlsx oficial (até 10 MB).');return;}
  setLoading(true);
  try{
   const XLSX=await import('xlsx');
   const book=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});
   if(!book.Sheets.Summary||!book.Sheets.Renda)throw Error('As abas Summary e Renda são obrigatórias.');
   const summary=XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.Summary,{header:1,defval:null,raw:true});
   const rows=XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.Renda,{header:1,defval:null,raw:true});
   const parsed=parseShopeeIncomeRows(summary,rows);
   if(fileEpoch.current===epoch)setReport(parsed);
  }catch(e){if(fileEpoch.current===epoch)setError(e instanceof Error?e.message:'Não foi possível ler o relatório.');}
  finally{if(fileEpoch.current===epoch)setLoading(false);}
 };
 const inspect=async()=>{
  if(loading||(!report&&!live)||!shop||!account||(!live&&!verified))return;
  invalidate();const cents=moneyCents(amount),start=shopeeReportDay(created),end=shopeeReportDay(completed),bankDay=posting?shopeeReportDay(posting):null;
  if(!/^\d{8,40}$/.test(code.trim())||!cents||!start||!end||start>end||(posting&&!bankDay)){setError('Informe código, valor e datas válidas do saque concluído.');return;}
  const min=bankDay&&bankDay<start?bankDay:start,max=bankDay&&bankDay>end?bankDay:end;
  if((Date.parse(max)-Date.parse(min))/86400000>31){setError('Consulte um intervalo de até 31 dias.');return;}
  request.current?.abort();const controller=new AbortController();request.current=controller;setLoading(true);
  try{
   const day=live?walletIncomeForWithdrawal(live,shop):{...shopeeIncomeForDay(report!,start),afterCreationCount:0};
   if(live&&(live.code!==code.trim()||live.created!==start||live.completed!==end||moneyCents(live.amount)!==cents))throw Error('Os dados do saque não correspondem à carteira consultada.');
   const ending=live?bankEnding:report!.bankEnding;
   const bankAccount=await scopeBusinessQuery(supabase.from('financial_accounts').select('id,name,account_number')).eq('id',account).eq('is_active',true).eq('type','banco').abortSignal(controller.signal).maybeSingle();
   if(bankAccount.error||!bankAccount.data)throw Error('Conta bancária selecionada indisponível.');
   // The wallet and existing credit can be reviewed without supplying the
   // destination digits again. Confirmation remains optional and never inferred.
   const destinationVerified=verified&&/^\d{4}$/.test(ending)&&String(bankAccount.data.account_number??'').replace(/\D/g,'').slice(-4)===ending;
   if(verified&&!destinationVerified)throw Error('O final da conta do comprovante ou relatório não corresponde à conta selecionada no Painel.');
   const movements=await readFinancialPages<Movement>(async(from,to)=>{
    const r=await scopeBusinessQuery(supabase.from('financial_movements').select('id,entry_id,account_id,value:value::text,movement_date,import_hash,import_source,import_external_id,imported_at,entry:financial_entries!financial_movements_entry_id_fkey!inner(type,lifecycle_status,description,channel_account_id,order_id,value:value::text,value_paid:value_paid::text)',{count:'exact'}))
     .eq('account_id',account).eq('entry.type','receber').gte('movement_date',min).lte('movement_date',max).order('id').range(from,to).abortSignal(controller.signal);
    return {...r,data:r.data as unknown as Movement[]|null};
   },controller.signal);
   const proposal=live?proposeWalletComposition(live,shop):null;
   const orderNumbers=Array.from(new Set([...day.orders,...(proposal?.orders??[])].map(o=>o.orderSn)));
   const known:string[]=[];
   for(let i=0;i<orderNumbers.length;i+=75){
    const r=await supabase.from('orders').select('order_number').eq('channel_account_id',shop).eq('channel','shopee').is('deleted_at',null).in('order_number',orderNumbers.slice(i,i+75)).abortSignal(controller.signal);
    if(r.error)throw Error('Não foi possível verificar os pedidos do Painel.');
    known.push(...(r.data??[]).map(o=>o.order_number));
   }
   const payout={channelAccountId:shop,payoutId:code.trim(),officialSource:live?(destinationVerified?'hub_wallet_operator_checked_destination':'hub_wallet_observed'):'operator_checked_maree_withdrawal',financialAccountId:account,netAmountCents:cents,withdrawalStatus:'completed',withdrawalCreatedOn:start,withdrawalCompletedOn:end};
   const registered=movements.filter(m=>m.import_hash===null&&m.import_source==='extrato_arquivo'&&m.import_external_id&&m.entry?.channel_account_id===shop&&moneyCents(m.value)===cents);
   // Verify the registered external identity against the account, not only this date window.
   // If the lookup is unavailable, retain the old canonical review without promoting a credit.
   const externalCounts=new Map<string,number>();
   try{
    const ids=[...new Set(registered.map(m=>m.import_external_id!))];
    for(let i=0;i<ids.length;i+=75){
     const matches=await readFinancialPages<{id:string;import_external_id:string}>(async(a,b)=>{
      const r=await scopeBusinessQuery(supabase.from('financial_movements').select('id,import_external_id',{count:'exact'})).eq('account_id',account).in('import_external_id',ids.slice(i,i+75)).order('id').range(a,b).abortSignal(controller.signal);
      return {...r,data:r.data as unknown as {id:string;import_external_id:string}[]|null};
     },controller.signal);
     for(const m of matches)externalCounts.set(m.import_external_id,(externalCounts.get(m.import_external_id)??0)+1);
    }
   }catch{externalCounts.clear();controller.signal.throwIfAborted();}
   const normalized:RegisteredCredit[]=movements.map(m=>({
    id:m.id,entryId:m.entry_id,accountId:m.account_id,amountCents:moneyCents(m.value),movementDate:m.movement_date,entryType:m.entry?.type,entryLifecycleStatus:m.entry?.lifecycle_status,entryChannelAccountId:m.entry?.channel_account_id,entryOrderId:m.entry?.order_id,entryValueCents:moneyCents(m.entry?.value??''),entryPaidCents:moneyCents(m.entry?.value_paid??''),importSource:m.import_source,importHash:m.import_hash,importExternalId:m.import_external_id,importedAt:m.imported_at,externalIdentityCount:m.import_external_id?externalCounts.get(m.import_external_id):undefined
   }));
   const canonical=reviewShopeePayoutBankCandidates({payout,expectedChannelAccountId:shop,movements:normalized});
   const bank=supplementRegisteredBankReview(payout,normalized,shop,canonical);
   const wallet=live?{status:'unverified_wallet_composition',eligibleForBankWrite:false}:reviewShopeeWalletPayoutComposition({payout,expectedChannelAccountId:shop,walletEvidence:{
    channelAccountId:shop,officialSource:'operator_checked_maree_wallet',day:start,completeDay:walletConfirmed,
    transactions:[...day.orders.map(o=>({kind:'order_income',orderSn:o.orderSn,amountCents:o.amountCents,status:'completed',day:start})),{kind:'withdrawal',payoutId:code.trim(),amountCents:-cents,balanceAfterCents:0,status:'completed',day:start}]
   }});
   if(!controller.signal.aborted)setResult({bank,wallet,movements:movements.filter(m=>moneyCents(m.value)===cents),orders:day.orders,totalCents:day.totalCents,known,source:live?'wallet':'report',afterCreationCount:day.afterCreationCount,proposal,destinationVerified});
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Falha na conferência.');}
  finally{if(!controller.signal.aborted)setLoading(false);}
 };
 const edit=(setter:(v:string)=>void,value:string)=>{invalidate();setVerified(false);setWalletConfirmed(false);setter(value);};
 const bankLabel=(s:string)=>s==='registered_credit_candidate'?'Crédito já registrado — candidato para vincular aos pedidos, sem reimportar extrato':s==='candidate_requires_uniqueness_review'?'Crédito importado candidato (a conferir identidade)':
  s==='ambiguous_candidates'?'Mais de um crédito candidato: não atribuir automaticamente':
  s==='duplicate_candidate_input'?'Identidade bancária duplicada: revisar':'Nenhum crédito importado candidato com identidade suficiente neste intervalo; cobertura do extrato não confirmada';
 return <details className="rounded border p-3 space-y-3"><summary className="cursor-pointer font-semibold">Conferir saque oficial Shopee</summary>
 <p className="text-sm text-muted-foreground">Cruze a carteira oficial via Hub com os créditos que já existem na conta do Painel, sem reimportar o extrato. A consulta identifica candidatos e a composição por pedido; não cria lançamento, baixa nem repasse.</p>
 {(!shop||!account)&&<p className="text-sm">Selecione a loja e a conta bancária acima para começar.</p>}
 <ShopeeWalletLookup key={`${shop}:${account}`} shop={shop} onClearWithdrawal={()=>{if(live){request.current?.abort();setLoading(false);invalidate();setLive(null);setVerified(false);setBankEnding('');setCode('');setCreated('');setCompleted('');setAmount('');setPosting('');}}} onUseWithdrawal={v=>{request.current?.abort();fileEpoch.current++;setLoading(false);invalidate();setReport(null);setLive(v);setBankEnding('');setVerified(false);setWalletConfirmed(false);setCode(v.code);setCreated(v.created);setCompleted(v.completed);setAmount(v.amount);setPosting('');}}/>
 <div className="space-y-2">
 <Label htmlFor="shopee-income-file">Excel de rendimentos lançados (opcional, alternativa à carteira)</Label>
 {live&&<p className="text-sm">Fonte selecionada: carteira oficial via Hub. Não é necessário importar Excel.</p>}
 <Input key={`${shop}:${account}:${live?`live-${live.code}`:"report"}`} id="shopee-income-file" type="file" accept=".xlsx" disabled={loading||!shop||!account} onChange={e=>void loadFile(e.target.files?.[0])}/>
 {report&&<p className="text-xs">Vendedor: {report.seller} · {report.bankName} final {report.bankEnding} · {report.from} a {report.to} · {report.orders.length} pedidos.</p>}
 </div>
 <div className="grid gap-2 sm:grid-cols-2">
 <div><Label>Código de saque oficial</Label><Input inputMode="numeric" value={code} disabled={loading||!!live} onChange={e=>edit(setCode,e.target.value)}/></div>
 <div><Label>Valor líquido do saque (R$)</Label><Input type="number" min="0.01" step="0.01" value={amount} disabled={loading||!!live} onChange={e=>edit(setAmount,e.target.value)}/></div>
 <div><Label>Criação do saque</Label><Input type="date" value={created} disabled={loading||!!live} onChange={e=>edit(setCreated,e.target.value)}/></div>
 <div><Label>Conclusão do saque</Label><Input type="date" value={completed} disabled={loading||!!live} onChange={e=>edit(setCompleted,e.target.value)}/></div>
 <div><Label>Data bancária alternativa (se fora do intervalo)</Label><Input type="date" value={posting} disabled={loading} onChange={e=>edit(setPosting,e.target.value)}/></div>
 </div>
 {live&&<div><Label>Final da conta no comprovante oficial (4 dígitos, opcional para consulta)</Label><Input inputMode="numeric" maxLength={4} value={bankEnding} disabled={loading} onChange={e=>edit(setBankEnding,e.target.value.replace(/\D/g,''))}/></div>}
 <label className="flex gap-2 text-sm"><Checkbox checked={verified} disabled={loading||(!report&&!live)||!shop||!account||(!!live&&!/^\d{4}$/.test(bankEnding))} onCheckedChange={v=>{invalidate();setVerified(v===true);setWalletConfirmed(false);}}/>{live?'Confirmação opcional para consulta: conferi no comprovante oficial o destino do saque.':'Conferi que o relatório e o saque concluído pertencem à loja e à conta bancária selecionadas.'}</label>
 {!live&&<label className="flex gap-2 text-sm"><Checkbox checked={walletConfirmed} disabled={loading||!verified} onCheckedChange={v=>{invalidate();setWalletConfirmed(v===true);}}/>No histórico completo da carteira da data de criação, vi apenas as rendas destes pedidos e este único saque concluído, com saldo após saque de R$ 0,00.</label>}
 <Button type="button" disabled={loading||(!live&&!verified)||(!report&&!live)||!shop||!account||!code||!amount||!created||!completed} onClick={()=>void inspect()}>{loading?'Conferindo...':'Consultar saque e crédito existente'}</Button>
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 {result&&<div className="rounded border p-3 space-y-2 text-sm" role="status">
 <p><strong>{result.source==='wallet'?'Renda positiva de pedidos observada na data (carteira)':'Renda liberada na data'}:</strong> {formatCurrency(result.totalCents/100)} · {result.orders.length} pedidos.</p>
 {result.source==='wallet'&&<p>Eventos de renda não comprovam vínculo com o saque. {result.afterCreationCount>0&&`${result.afterCreationCount} evento(s) de renda ocorreram após a criação do saque.`}</p>}
 {result.proposal&&<div className="rounded border p-2 space-y-1"><p><strong>Composição por sequência de saldos:</strong> {result.proposal.status==='balance_chain_candidate'?'Candidata à conferência':'Exceção para revisão'}</p><p>{result.proposal.reason}</p>{result.proposal.orders.length>0&&<><p><strong>Pedidos candidatos anteriores ao saque:</strong> {result.proposal.orders.length} · total {formatCurrency(result.proposal.orders.reduce((n,o)=>n+o.amountCents,0)/100)} · {result.proposal.orders.filter(o=>receivableOrderNumbers.includes(o.orderSn)).length} com recebível em aberto nesta seleção.</p>{result.proposal.orders.map(o=><p key={o.orderSn}>{o.orderSn} · {o.releaseDay} · {formatCurrency(o.amountCents/100)} · {receivableOrderNumbers.includes(o.orderSn)?'recebível em aberto':'sem recebível em aberto nesta seleção'}</p>)}</>}</div>}
 <p><strong>Carteira:</strong> {result.proposal?.status==='balance_chain_candidate'?'Composição líquida compatível pela sequência de saldos; vínculo definitivo ainda não registrado.':result.wallet.status==='candidate_requires_membership_review'?'Composição compatível, sujeita à revisão do vínculo.':'Composição ainda não demonstrada; confira saldo, ajustes e saques adicionais.'}</p>
 <p><strong>Banco:</strong> {bankLabel(result.bank.status)}. {result.movements.some(m=>m.entry?.channel_account_id&&m.entry.channel_account_id!==shop)&&'Créditos de outra loja foram excluídos dos candidatos.'}</p>
 {result.bank.status==='registered_credit_candidate'&&<p className="rounded border border-emerald-200 bg-emerald-50 text-emerald-950 p-2">O recebimento pago e sem pedido vinculado já existe nesta loja e conta, com identificador externo único no cadastro. Não é necessário importar novamente. Falta confirmar os pedidos do saque e o vínculo antes de qualquer baixa.</p>}
 {result.source==='wallet'&&!result.destinationVerified&&<p className="text-xs text-muted-foreground">Destino selecionado no cadastro; comprovante oficial ainda não confirmado. A consulta é apenas para identificar candidatos.</p>}
 {result.bank.bankPostingOn&&<p>Postagem: {result.bank.bankPostingOn} · {result.bank.bankDateRelation==='within_withdrawal_window'?'dentro do intervalo criação/conclusão':'fora do intervalo; conferir comprovante'}.</p>}
 {result.movements.map(m=><p className="border-t pt-1" key={m.id}>{m.movement_date} · {formatCurrency(Number(m.value))} · {m.entry?.description||'Origem não identificada'}{m.entry?.channel_account_id&&m.entry.channel_account_id!==shop?' · outra loja vinculada: excluído dos candidatos':''}{result.bank.movementId===m.id?' · candidato localizado':''}</p>)}
 <p><strong>Pedidos da renda na data encontrados no Painel:</strong> {result.orders.filter(o=>result.known.includes(o.orderSn)).length} de {result.orders.length}.</p>
 <div className="max-h-48 overflow-y-auto">{result.orders.map(o=><p key={o.orderSn}>{o.orderSn} · {formatCurrency(o.amountCents/100)} · {receivableOrderNumbers.includes(o.orderSn)?'recebível em aberto':result.known.includes(o.orderSn)?'sem recebível em aberto nesta seleção':'pedido não localizado'}</p>)}</div>
 <p className="text-xs text-muted-foreground">O rateio proposto é consultivo; nenhuma baixa ou conciliação foi registrada. Coincidência não prova vínculo por referência. Pedidos históricos não são recriados.</p>
 </div>}
 </details>;
}
