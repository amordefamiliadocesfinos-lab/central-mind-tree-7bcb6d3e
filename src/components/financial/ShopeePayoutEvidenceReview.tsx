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
import {formatCurrency} from '@/lib/utils';
import {ShopeeWalletLookup} from './ShopeeWalletLookup';
import {reviewShopeePayoutBankCandidates,reviewShopeeWalletPayoutComposition} from '../../../services/integration-hub/src/shopee-financial-evidence-bridge.mjs';

type Movement={id:string;account_id:string;value:string;movement_date:string;import_hash:string|null;
 import_source:string|null;import_external_id:string|null;imported_at:string|null;
 entry:{type:string;lifecycle_status:string;description:string;channel_account_id:string|null}|null};
type Result={bank:any;wallet:any;movements:Movement[];orders:{orderSn:string;releaseDay:string;amountCents:number}[];totalCents:number;known:string[]};
export function ShopeePayoutEvidenceReview({shop,account,receivableOrderNumbers}:{shop:string;account:string;receivableOrderNumbers:string[]}){
 const [report,setReport]=useState<ShopeeIncomeReport|null>(null),[code,setCode]=useState(''),[created,setCreated]=useState(''),[completed,setCompleted]=useState(''),[amount,setAmount]=useState(''),[posting,setPosting]=useState('');
 const [verified,setVerified]=useState(false),[walletConfirmed,setWalletConfirmed]=useState(false);
 const [result,setResult]=useState<Result|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const request=useRef<AbortController|null>(null),fileEpoch=useRef(0);
 useEffect(()=>()=>{request.current?.abort();fileEpoch.current++;},[]);
 const invalidate=()=>{setResult(null);setError('');};
 const loadFile=async(file?:File)=>{
  const epoch=++fileEpoch.current;invalidate();setReport(null);setVerified(false);setWalletConfirmed(false);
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
  if(loading||!report||!shop||!account||!verified)return;
  invalidate();const cents=moneyCents(amount),start=shopeeReportDay(created),end=shopeeReportDay(completed),bankDay=posting?shopeeReportDay(posting):null;
  if(!/^\d{8,40}$/.test(code.trim())||!cents||!start||!end||start>end||(posting&&!bankDay)){setError('Informe código, valor e datas válidas do saque concluído.');return;}
  const min=bankDay&&bankDay<start?bankDay:start,max=bankDay&&bankDay>end?bankDay:end;
  if((Date.parse(max)-Date.parse(min))/86400000>31){setError('Consulte um intervalo de até 31 dias.');return;}
  request.current?.abort();const controller=new AbortController();request.current=controller;setLoading(true);
  try{
   const day=shopeeIncomeForDay(report,start);
   const bankAccount=await scopeBusinessQuery(supabase.from('financial_accounts').select('id,name,account_number')).eq('id',account).eq('is_active',true).eq('type','banco').abortSignal(controller.signal).maybeSingle();
   if(bankAccount.error||!bankAccount.data||String(bankAccount.data.account_number??'').replace(/\D/g,'').slice(-4)!==report.bankEnding)
    throw Error('A conta bancária do relatório não corresponde ao final da conta selecionada no Painel.');
   const movements=await readFinancialPages<Movement>(async(from,to)=>{
    const r=await scopeBusinessQuery(supabase.from('financial_movements').select('id,account_id,value:value::text,movement_date,import_hash,import_source,import_external_id,imported_at,entry:financial_entries!financial_movements_entry_id_fkey!inner(type,lifecycle_status,description,channel_account_id)',{count:'exact'}))
     .eq('account_id',account).eq('entry.type','receber').gte('movement_date',min).lte('movement_date',max).order('id').range(from,to).abortSignal(controller.signal);
    return {...r,data:r.data as unknown as Movement[]|null};
   },controller.signal);
   const known:string[]=[];
   for(let i=0;i<day.orders.length;i+=75){
    const r=await supabase.from('orders').select('order_number').eq('channel_account_id',shop).eq('channel','shopee').is('deleted_at',null).in('order_number',day.orders.slice(i,i+75).map(o=>o.orderSn)).abortSignal(controller.signal);
    if(r.error)throw Error('Não foi possível verificar os pedidos do Painel.');
    known.push(...(r.data??[]).map(o=>o.order_number));
   }
   const payout={channelAccountId:shop,payoutId:code.trim(),officialSource:'operator_checked_maree_withdrawal',financialAccountId:account,netAmountCents:cents,withdrawalStatus:'completed',withdrawalCreatedOn:start,withdrawalCompletedOn:end};
   const bank=reviewShopeePayoutBankCandidates({payout,expectedChannelAccountId:shop,movements:movements.map(m=>({
    id:m.id,accountId:m.account_id,amountCents:moneyCents(m.value),movementDate:m.movement_date,entryType:m.entry?.type,entryLifecycleStatus:m.entry?.lifecycle_status,entryChannelAccountId:m.entry?.channel_account_id,importSource:m.import_source,importHash:m.import_hash,importExternalId:m.import_external_id,importedAt:m.imported_at
   }))});
   const wallet=reviewShopeeWalletPayoutComposition({payout,expectedChannelAccountId:shop,walletEvidence:{
    channelAccountId:shop,officialSource:'operator_checked_maree_wallet',day:start,completeDay:walletConfirmed,
    transactions:[...day.orders.map(o=>({kind:'order_income',orderSn:o.orderSn,amountCents:o.amountCents,status:'completed',day:start})),{kind:'withdrawal',payoutId:code.trim(),amountCents:-cents,balanceAfterCents:0,status:'completed',day:start}]
   }});
   if(!controller.signal.aborted)setResult({bank,wallet,movements:movements.filter(m=>moneyCents(m.value)===cents),orders:day.orders,totalCents:day.totalCents,known});
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Falha na conferência.');}
  finally{if(!controller.signal.aborted)setLoading(false);}
 };
 const edit=(setter:(v:string)=>void,value:string)=>{invalidate();setVerified(false);setWalletConfirmed(false);setter(value);};
 const bankLabel=(s:string)=>s==='candidate_requires_uniqueness_review'?'Crédito importado candidato (a conferir identidade)':
  s==='ambiguous_candidates'?'Mais de um crédito candidato: não atribuir automaticamente':
  s==='duplicate_candidate_input'?'Identidade bancária duplicada: revisar':'Nenhum crédito importado candidato com identidade suficiente neste intervalo';
 return <details className="rounded border p-3 space-y-3"><summary className="cursor-pointer font-semibold">Conferir saque oficial Shopee</summary>
 <p className="text-sm text-muted-foreground">Cruze um relatório de renda, o detalhe do saque concluído na carteira Maree e os créditos que já existem na conta do Painel. Não cria lançamento, baixa nem repasse. O arquivo é lido somente neste navegador.</p>
 {(!shop||!account)&&<p className="text-sm">Selecione a loja e a conta bancária acima para começar.</p>}
 <ShopeeWalletLookup shop={shop} onUseWithdrawal={v=>{invalidate();setVerified(false);setWalletConfirmed(false);setCode(v.code);setCreated(v.created);setCompleted(v.completed);setAmount(v.amount);setPosting('');}}/>
 <div className="space-y-2">
 <Label htmlFor="shopee-income-file">Excel de rendimentos lançados (Summary / Renda)</Label>
 <Input id="shopee-income-file" type="file" accept=".xlsx" disabled={loading||!shop||!account} onChange={e=>void loadFile(e.target.files?.[0])}/>
 {report&&<p className="text-xs">Vendedor: {report.seller} · {report.bankName} final {report.bankEnding} · {report.from} a {report.to} · {report.orders.length} pedidos.</p>}
 </div>
 <div className="grid gap-2 sm:grid-cols-2">
 <div><Label>Código de saque oficial</Label><Input inputMode="numeric" value={code} disabled={loading} onChange={e=>edit(setCode,e.target.value)}/></div>
 <div><Label>Valor líquido do saque (R$)</Label><Input type="number" min="0.01" step="0.01" value={amount} disabled={loading} onChange={e=>edit(setAmount,e.target.value)}/></div>
 <div><Label>Criação do saque</Label><Input type="date" value={created} disabled={loading} onChange={e=>edit(setCreated,e.target.value)}/></div>
 <div><Label>Conclusão do saque</Label><Input type="date" value={completed} disabled={loading} onChange={e=>edit(setCompleted,e.target.value)}/></div>
 <div><Label>Data bancária alternativa (se fora do intervalo)</Label><Input type="date" value={posting} disabled={loading} onChange={e=>edit(setPosting,e.target.value)}/></div>
 </div>
 <label className="flex gap-2 text-sm"><Checkbox checked={verified} disabled={loading||!report||!shop||!account} onCheckedChange={v=>{invalidate();setVerified(v===true);setWalletConfirmed(false);}}/>Conferi que o relatório e o saque concluído pertencem à loja e à conta bancária selecionadas.</label>
 <label className="flex gap-2 text-sm"><Checkbox checked={walletConfirmed} disabled={loading||!verified} onCheckedChange={v=>{invalidate();setWalletConfirmed(v===true);}}/>No histórico completo da carteira da data de criação, vi apenas as rendas destes pedidos e este único saque concluído, com saldo após saque de R$ 0,00.</label>
 <Button type="button" disabled={loading||!verified||!report||!shop||!account||!code||!amount||!created||!completed} onClick={()=>void inspect()}>{loading?'Conferindo...':'Consultar saque e crédito existente'}</Button>
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 {result&&<div className="rounded border p-3 space-y-2 text-sm" role="status">
 <p><strong>Renda liberada na data:</strong> {formatCurrency(result.totalCents/100)} · {result.orders.length} pedidos.</p>
 <p><strong>Carteira:</strong> {result.wallet.status==='candidate_requires_membership_review'?'Composição compatível, sujeita à revisão do vínculo.':'Composição ainda não demonstrada; confira saldo, ajustes e saques adicionais.'}</p>
 <p><strong>Banco:</strong> {bankLabel(result.bank.status)}. {result.movements.some(m=>m.entry?.channel_account_id&&m.entry.channel_account_id!==shop)&&'Créditos de outra loja foram excluídos dos candidatos.'}</p>
 {result.bank.bankPostingOn&&<p>Postagem: {result.bank.bankPostingOn} · {result.bank.bankDateRelation==='within_withdrawal_window'?'dentro do intervalo criação/conclusão':'fora do intervalo; conferir comprovante'}.</p>}
 {result.movements.map(m=><p className="border-t pt-1" key={m.id}>{m.movement_date} · {formatCurrency(Number(m.value))} · {m.entry?.description||'Origem não identificada'}{m.entry?.channel_account_id&&m.entry.channel_account_id!==shop?' · outra loja vinculada: excluído dos candidatos':''}</p>)}
 <p><strong>Pedidos encontrados no Painel:</strong> {new Set(result.known).size} de {result.orders.length}.</p>
 <div className="max-h-48 overflow-y-auto">{result.orders.map(o=><p key={o.orderSn}>{o.orderSn} · {formatCurrency(o.amountCents/100)} · {receivableOrderNumbers.includes(o.orderSn)?'recebível em aberto':result.known.includes(o.orderSn)?'sem recebível em aberto nesta seleção':'pedido não localizado'}</p>)}</div>
 <p className="text-xs text-muted-foreground">Não há rateio, baixa ou conciliação automática. Coincidência não prova vínculo por referência. Pedidos históricos não são recriados.</p>
 </div>}
 </details>;
}
