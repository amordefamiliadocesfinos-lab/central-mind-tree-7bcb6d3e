import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import {useState,useEffect,useRef} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {Input} from '@/components/ui/input';
import {Checkbox} from '@/components/ui/checkbox';
import {Label} from '@/components/ui/label';
import {supabase} from '@/integrations/supabase/client';
import {formatCurrency} from '@/lib/utils';
import {format} from 'date-fns';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {receiptMovementMatches,compareReceiptGroup} from '@/lib/financial/settlementPreview';
import {manualReceiptInput,manualReceiptId,manualReceiptDuplicates,receiptIdentityConflict} from '@/lib/financial/manualShopeeReceipt';
import {postDirectCash} from '@/lib/financial/directCashPosting';

type Shop={id:string;name:string;platform_id:string};
type CashAccount={id:string;name:string;type:string};
type Receipt={id:string;value:string;movement_date:string;account_id:string|null;account:{name:string}|null;entry:{description:string;marketplace_account:string|null;channel_account_id:string|null;lifecycle_status:string}|null};
export function ShopeeReceiptAssistDialog({open,onOpenChange,initial,onChanged}:{open:boolean;onOpenChange:(v:boolean)=>void;initial?:{shop:string;date:string;amount:string}|null;onChanged?:()=>void}){
 const [shops,setShops]=useState<Shop[]>([]);
 const [shop,setShop]=useState('');
 const [cashAccounts,setCashAccounts]=useState<CashAccount[]>([]);
 const [cashAccount,setCashAccount]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [posting,setPosting]=useState(false);
 const [review,setReview]=useState(false);
 const [saved,setSaved]=useState<{entryId:string;movementId:string}|null>(null);
 const [pendingMatches,setPendingMatches]=useState<{id:string;description:string}[]>([]);
 const busy=useRef(false);
 const [date,setDate]=useState(format(new Date(),'yyyy-MM-dd'));
 const [amount,setAmount]=useState('');
 const [matches,setMatches]=useState<Receipt[]>([]);
 const [dayReceipts,setDayReceipts]=useState<Receipt[]>([]);
 const [recordedAccount,setRecordedAccount]=useState('');
 const [chosenIds,setChosenIds]=useState<string[]>([]);
 const [unassigned,setUnassigned]=useState<number|null>(null);
 const [linked,setLinked]=useState<number|null>(null);
 const [loading,setLoading]=useState(false);
 const [checked,setChecked]=useState(false);
 const [error,setError]=useState('');
 const request=useRef<AbortController|null>(null);
 useEffect(()=>{
  if(!open)return;
  let cancelled=false;
  reset();setShops([]);setShop('');setCashAccounts([]);setCashAccount('');setSaved(null);setReview(false);setDate(initial?.date||format(new Date(),'yyyy-MM-dd'));setAmount(initial?.amount||'');setLoading(true);
  Promise.all([
   supabase.from('channel_accounts').select('id,name,platform_id,platform:digital_platforms!inner(name)').eq('is_active',true).ilike('platform.name','%shopee%').order('name'),
   scopeBusinessQuery(supabase.from('financial_accounts').select('id,name,type')).eq('is_active',true).in('type',['caixa','banco']).order('name'),
  ]).then(([stores,accounts])=>{
   if(cancelled)return;
   if(stores.error||accounts.error){setError('Não foi possível carregar lojas e contas financeiras.');}
   else {const rows=(stores.data||[]) as Shop[];setShops(rows);setCashAccounts(accounts.data||[]);if(initial?.shop&&rows.some(s=>s.id===initial.shop))setShop(initial.shop);}
   setLoading(false);
  },()=>{if(!cancelled){setError('Não foi possível carregar lojas e contas financeiras.');setLoading(false);}});
  return()=>{cancelled=true;request.current?.abort();};
 },[open,initial]);
 const reset=()=>{setConfirmed(false);setPendingMatches([]);setChecked(false);setMatches([]);setDayReceipts([]);setRecordedAccount('');setChosenIds([]);setUnassigned(null);setLinked(null);setError('');};
 const loadReceipts=(day:string,signal?:AbortSignal)=>readFinancialPages<Receipt>(async(from,to)=>{
   let query=scopeBusinessQuery(supabase.from('financial_movements').select('id,value:value::text,movement_date,account_id,account:financial_accounts!financial_movements_account_id_fkey(name),entry:financial_entries!financial_movements_entry_id_fkey!inner(description,marketplace_account,channel_account_id,lifecycle_status,type)',{count:'exact'})).eq('entry.type','receber').eq('movement_date',day).order('id').range(from,to);
   if(signal)query=query.abortSignal(signal);
   const response=await query;return {...response,data:response.data as unknown as Receipt[]|null};
 },signal);
 const loadPending=async(selectedShop:string,day:string,value:number)=>{
   const rows=await readFinancialPages<{id:string;description:string;channel_account_id:string|null;marketplace_account:string|null;sales_channel:string|null}>(async(from,to)=>{
    const response=await scopeBusinessQuery(supabase.from('financial_entries').select('id,description,channel_account_id,marketplace_account,sales_channel',{count:'exact'})).eq('type','receber').eq('due_date',day).eq('value',value).is('order_id',null).order('id').range(from,to);
    return response;
   });
   return rows.filter(row=>(row.sales_channel==='shopee'||row.channel_account_id===selectedShop||Boolean(row.marketplace_account))&&receiptIdentityConflict(row,selectedShop));
 };
 const inspect=async(e:React.FormEvent)=>{
  e.preventDefault();if(busy.current||loading||review||saved)return;reset();
  const selected=shops.find(s=>s.id===shop);
  let value:number;
  try{value=manualReceiptInput({shopId:selected?.id||'',date,amount,accountId:cashAccount||'consulta'}).cents;}
  catch(e){setError(e instanceof Error?e.message:'Dados inválidos para consulta.');return;}
  if(!selected)return;
  request.current?.abort();const controller=new AbortController();request.current=controller;
  setLoading(true);
  try{
   const [receipts,unknown,orders,pending]=await Promise.all([
    loadReceipts(date,controller.signal),
    scopeBusinessQuery(supabase.from('financial_entries').select('id,order:orders!financial_entries_order_id_fkey!inner(channel)',{count:'exact',head:true})).eq('lifecycle_status','active').eq('type','receber').in('order.channel',['marketplace','ecommerce','shopee']).is('channel_account_id',null).not('order_id','is',null),
    scopeBusinessQuery(supabase.from('financial_entries').select('id',{count:'exact',head:true})).eq('lifecycle_status','active').eq('type','receber').eq('channel_account_id',selected.id).not('order_id','is',null),
    loadPending(selected.id,date,value/100)
   ]);
   if(controller.signal.aborted)return;
   if(unknown.error||orders.error||unknown.count===null||orders.count===null)throw new Error('Consulta incompleta. Não é possível confirmar a ausência de duplicidade.');
   // Include exact same-date movements even if source or store is uncertain.
   setMatches(receiptMovementMatches(receipts,date,amount));
   setDayReceipts(receipts);setPendingMatches(pending);
   setUnassigned(unknown.count);setLinked(orders.count);setChecked(true);
  }catch(err){if(!controller.signal.aborted)setError(err instanceof Error?err.message:'Falha na consulta.');}
  finally{if(!controller.signal.aborted)setLoading(false);}
 };
 const input={shopId:shop,date,amount,accountId:cashAccount};
 const duplicateMatches=checked?manualReceiptDuplicates(dayReceipts,{...input,accountId:cashAccount||'consulta'}):[];
 const register=async()=>{
  if(!mayPost||busy.current)return;
  busy.current=true;setPosting(true);setError('');
  let writeStarted=false;
  try{
   const v=manualReceiptInput(input);
   const id=await manualReceiptId(input);
   // Refresh identities and the complete same-day duplicate check immediately before writing.
   const [store,account,category,existing,receipts,pending,session]=await Promise.all([
    supabase.from('channel_accounts').select('id,name,platform_id,platform:digital_platforms!inner(name)').eq('id',shop).eq('is_active',true).ilike('platform.name','%shopee%').maybeSingle(),
    scopeBusinessQuery(supabase.from('financial_accounts').select('id,type,is_active')).eq('id',cashAccount).eq('is_active',true).in('type',['caixa','banco']).maybeSingle(),
    scopeBusinessQuery(supabase.from('financial_categories').select('id')).eq('type','receber').eq('is_active',true).ilike('name','Vendas').limit(2),
    scopeBusinessQuery(supabase.from('financial_entries').select('id')).eq('id',id).maybeSingle(),
    loadReceipts(date),loadPending(shop,date,v.value),supabase.auth.getUser(),
   ]);
   if(session.error||!session.data.user)throw Error('Sessão inválida. Entre novamente para registrar o recebimento.');
   if(store.error||!store.data||account.error||!account.data||category.error||category.data?.length!==1||existing.error)throw Error('Não foi possível confirmar loja, conta financeira e categoria Vendas. Confira os cadastros.');
   if(existing.data||pending.length||manualReceiptDuplicates(receipts,input).length){setChecked(false);setConfirmed(false);throw Error('Já existe um registro compatível ou pendente. Confira os lançamentos antes de repetir.');}
   writeStarted=true;
   const receipt=await postDirectCash({
    id,type:'receber',description:'RECEBIDO '+store.data.name,value:v.value,
    due_date:date,original_due_date:date,issue_date:date,competence_date:date,account_id:account.data.id,category_id:category.data[0].id,
    sales_channel:'shopee',marketplace_account:store.data.name,channel_account_id:store.data.id,platform_id:store.data.platform_id,
    notes:'Recebimento líquido Shopee informado manualmente. Sem composição de repasse, rateio ou conciliação comprovada.',
   },date);
   setSaved(receipt);setConfirmed(false);setChecked(false);
  }catch(e){if(writeStarted){setReview(true);setChecked(false);}setError((e instanceof Error?e.message:'Falha ao confirmar recebimento.')+(writeStarted?' Confira o lançamento e o extrato antes de repetir.':' Nenhuma gravação iniciada.'));}
  finally{busy.current=false;setPosting(false);if(writeStarted)onChanged?.();}
 };
 const accountOptions=Array.from(new Map(dayReceipts.filter(r=>r.account_id&&r.account).map(r=>[r.account_id!,r.account!.name])).entries());
 const eligible=dayReceipts.filter(r=>recordedAccount&&r.account_id===recordedAccount);
 const chosen=eligible.filter(r=>chosenIds.includes(r.id));
 const comparison=compareReceiptGroup(chosen,date,recordedAccount,shop,amount);
 const groupConflict=Boolean(comparison?.matches);
 const mayPost=checked&&!!cashAccount&&confirmed&&!duplicateMatches.length&&!pendingMatches.length&&!groupConflict&&!loading&&!posting&&!review&&!saved;
 return <Dialog open={open} onOpenChange={v=>{if(!busy.current)onOpenChange(v);}}><DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
 <DialogHeader><DialogTitle>Recebimento Shopee</DialogTitle><DialogDescription>Registre o valor líquido recebido na loja correta, ou confira um lançamento existente. Não é necessário informar bruto, taxas ou pedidos.</DialogDescription></DialogHeader>
 <form onSubmit={inspect} className="space-y-3">
 <div><Label>Conta Shopee</Label><Select disabled={loading||posting||review||!!saved} value={shop} onValueChange={v=>{if(!shops.some(s=>s.id===v))return;reset();setShop(v);}}><SelectTrigger><SelectValue placeholder="Selecione a loja"/></SelectTrigger><SelectContent>{shops.map(s=><SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div>
 <div className="grid grid-cols-2 gap-2"><div><Label>Data do crédito</Label><Input disabled={loading||posting||review||!!saved} type="date" required value={date} onChange={e=>{reset();setDate(e.target.value);}}/></div><div><Label>Valor recebido</Label><Input disabled={loading||posting||review||!!saved} type="number" min="0.01" step="0.01" required value={amount} onChange={e=>{reset();setAmount(e.target.value);}}/></div></div>
 <div><Label>Conta financeira do crédito</Label><Select disabled={loading||posting||review||!!saved} value={cashAccount} onValueChange={v=>{setCashAccount(v);setConfirmed(false);}}><SelectTrigger><SelectValue placeholder="Selecione caixa ou banco"/></SelectTrigger><SelectContent>{cashAccounts.map(a=><SelectItem key={a.id} value={a.id}>{a.name} · {a.type==='caixa'?'Caixa':'Banco'}</SelectItem>)}</SelectContent></Select>
 {!loading&&!cashAccounts.length&&<p className="text-xs text-muted-foreground">Cadastre uma conta de caixa ou banco ativa antes de registrar. A consulta continua disponível.</p>}</div>
 <Button type="submit" disabled={loading||posting||review||!!saved||!shop||!date||!(Number(amount)>0)}>{loading?'Consultando...':'Conferir recebimento'}</Button>
 </form>
 {saved&&<div role="status" className="rounded-lg border p-3 space-y-1"><strong>Recebimento registrado e baixado.</strong><p>Valor líquido: {formatCurrency(Number(amount))} · {date}</p><p>Sem conciliação automática e sem vínculo a pedidos. Consulte o extrato.</p><p className="text-xs break-all">Referência: {saved.entryId}</p></div>}
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 {checked&&<div className="space-y-2 border rounded-lg p-3">
 <strong>{matches.length?'Possíveis recebimentos já registrados':'Nenhum movimento individual com coincidência exata de data e valor'}</strong>
 {matches.map(r=><div key={r.id} className="border-t pt-2 text-sm"><p>{r.entry?.description||'Origem não visível'} · {formatCurrency(Number(r.value))}</p><p className="text-muted-foreground">{r.account?.name||'Conta financeira não identificada'} · {r.entry?.channel_account_id===shop?'Loja selecionada':r.entry?.marketplace_account||'Loja diferente ou não identificada'} · {r.entry?.lifecycle_status||'Estado não identificado'}</p></div>)}
 <div className="space-y-2 border-t pt-3">
 <strong>Conferir crédito agrupado</strong>
 <p className="text-xs text-muted-foreground">Selecione a conta em que os movimentos estão registrados e somente os movimentos identificados no comprovante. O sistema não procura combinações nem atribui loja por coincidência de valor.</p>
 <Select disabled={posting||review||!!saved} value={recordedAccount} onValueChange={v=>{setRecordedAccount(v);setChosenIds([]);setConfirmed(false);}}><SelectTrigger><SelectValue placeholder="Conta dos movimentos registrados"/></SelectTrigger><SelectContent>{accountOptions.map(([id,name])=><SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent></Select>
 {!accountOptions.length&&<p className="text-sm text-muted-foreground">Nenhuma conta identificada nos movimentos desta data.</p>}
 {recordedAccount&&<div className="max-h-56 overflow-y-auto space-y-2">{eligible.map(r=><label key={r.id} className="flex gap-2 items-start border-t pt-2 text-sm"><Checkbox disabled={posting||review||!!saved} checked={chosenIds.includes(r.id)} onCheckedChange={v=>{setConfirmed(false);setChosenIds(old=>v===true?Array.from(new Set([...old,r.id])):old.filter(id=>id!==r.id));}}/><span className="flex-1">{r.entry?.description||'Origem não visível'}<span className="block text-xs text-muted-foreground">{r.entry?.channel_account_id===shop?'Loja selecionada':r.entry?.channel_account_id?'Outra loja':'Loja não identificada'}</span></span><strong>{formatCurrency(Number(r.value))}</strong></label>)}</div>}
 {chosenIds.length>0&&(comparison?<div className="rounded border p-2 text-sm space-y-1"><p>Movimentos selecionados: {chosen.length} · {formatCurrency(comparison.total)}</p><p>Crédito informado: {formatCurrency(comparison.credit)}</p><p>Diferença (movimentos menos crédito): {formatCurrency(comparison.difference)}</p><p>{comparison.matches?'Coincidência aritmética do grupo. Não comprova conciliação.':'O grupo selecionado diverge do crédito informado.'}</p><p>Sem identificação de loja: {comparison.unknown} · Outra loja: {comparison.other}.</p><p className="text-xs text-muted-foreground">Mesmo com identidade registrada, confira comprovante, origem e rateio. Não registra quitação, taxa ou receita.</p></div>:<p role="alert" className="text-sm text-destructive">Valores ou vínculos selecionados não permitem uma comparação exata.</p>)}
 </div>
 <p className="text-sm">Obrigações vinculadas à loja: {linked}. Obrigações de marketplace/e-commerce sem ID de loja: {unassigned}. Inclui quitadas e abertas.</p>
 <p className="text-sm text-muted-foreground">A consulta usa movimentos legados por data efetiva, inclusive históricos com obrigação cancelada. Um repasse pode agrupar vários movimentos; a ausência de coincidência individual não comprova que a receita é nova. Não certifica caixa efetivo retificado D1. Confira o extrato e os pedidos correspondentes. Registro e conciliação permanecem separados. A conferência não grava nada; somente a confirmação explícita inicia um registro.</p>
 {pendingMatches.length>0&&<div className="border-t pt-2 text-sm"><strong>Lançamentos existentes com valor e data compatíveis:</strong>{pendingMatches.map(r=><p key={r.id}>{r.description}</p>)}</div>}
 {(duplicateMatches.length>0||pendingMatches.length>0||groupConflict)?<p role="alert" className="text-sm text-destructive">Existe recebimento compatível, grupo coincidente ou lançamento pendente. Não registre novamente. Confira a origem e o extrato.</p>:<div className="space-y-2 border-t pt-3">
 <label className="flex items-start gap-2 text-sm"><Checkbox disabled={!cashAccount||posting||review} checked={confirmed} onCheckedChange={v=>setConfirmed(v===true)}/><span>Conferi o comprovante e os movimentos existentes. Este é um crédito novo, ainda não registrado, e entrou na conta financeira selecionada.</span></label>
 <Button type="button" disabled={!mayPost} onClick={register}>{posting?'Registrando...':'Registrar recebimento'}</Button>
 <p className="text-xs text-muted-foreground">Cria uma entrada e um movimento de caixa, com baixa na data informada. Não cria pedido, taxa ou repasse detalhado, nem marca conciliação.</p></div>}
 </div>}
 <Button variant="outline" disabled={posting} onClick={()=>onOpenChange(false)}>Fechar</Button>
 </DialogContent></Dialog>;
}
