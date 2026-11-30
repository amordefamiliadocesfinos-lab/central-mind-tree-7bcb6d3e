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
import {moneyCents} from '@/lib/financial/manualMoney';

type Shop={id:string;name:string};
type Receipt={id:string;value:string;movement_date:string;account_id:string|null;account:{name:string}|null;entry:{description:string;marketplace_account:string|null;channel_account_id:string|null;lifecycle_status:string}|null};
export function ShopeeReceiptAssistDialog({open,onOpenChange,initial}:{open:boolean;onOpenChange:(v:boolean)=>void;initial?:{shop:string;date:string;amount:string}|null}){
 const [shops,setShops]=useState<Shop[]>([]);
 const [shop,setShop]=useState('');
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
  reset();setShops([]);setShop('');setDate(initial?.date||format(new Date(),'yyyy-MM-dd'));setAmount(initial?.amount||'');setLoading(true);
  supabase.from('channel_accounts').select('id,name,platform:digital_platforms!inner(name)').eq('is_active',true).ilike('platform.name','%shopee%').order('name').then(({data,error})=>{
   if(cancelled)return;
   if(error)setError('Não foi possível carregar as contas comerciais.');
   else {const rows=(data||[]) as Shop[];setShops(rows);if(initial?.shop&&rows.some(s=>s.id===initial.shop))setShop(initial.shop);}
   setLoading(false);
  });
  return()=>{cancelled=true;request.current?.abort();};
 },[open,initial]);
 const reset=()=>{setChecked(false);setMatches([]);setDayReceipts([]);setRecordedAccount('');setChosenIds([]);setUnassigned(null);setLinked(null);setError('');};
 const inspect=async(e:React.FormEvent)=>{
  e.preventDefault();reset();
  const selected=shops.find(s=>s.id===shop);
  const value=moneyCents(amount);
  if(!selected||!date||value===null||value<=0){setError('Informe um crédito positivo em centavos exatos.');return;}
  request.current?.abort();const controller=new AbortController();request.current=controller;
  setLoading(true);
  try{
   const [receipts,unknown,orders]=await Promise.all([
    readFinancialPages<Receipt>(async(from,to)=>{
     const response=await supabase.from('financial_movements').select('id,value:value::text,movement_date,account_id,account:financial_accounts(name),entry:financial_entries!inner(description,marketplace_account,channel_account_id,lifecycle_status,type)',{count:'exact'}).eq('entry.type','receber').eq('movement_date',date).order('id').range(from,to).abortSignal(controller.signal);
     return {...response,data:response.data as unknown as Receipt[]|null};
    },controller.signal),
    supabase.from('financial_entries').select('id,order:orders!financial_entries_order_id_fkey!inner(channel)',{count:'exact',head:true}).eq('lifecycle_status','active').eq('type','receber').in('order.channel',['marketplace','ecommerce','shopee']).is('channel_account_id',null).not('order_id','is',null),
    supabase.from('financial_entries').select('id',{count:'exact',head:true}).eq('lifecycle_status','active').eq('type','receber').eq('channel_account_id',selected.id).not('order_id','is',null)
   ]);
   if(controller.signal.aborted)return;
   if(unknown.error||orders.error||unknown.count===null||orders.count===null)throw new Error('Consulta incompleta. Não é possível confirmar a ausência de duplicidade.');
   // Include exact same-date movements even if source or store is uncertain.
   setMatches(receiptMovementMatches(receipts,date,amount));
   setDayReceipts(receipts);
   setUnassigned(unknown.count);setLinked(orders.count);setChecked(true);
  }catch(err){if(!controller.signal.aborted)setError(err instanceof Error?err.message:'Falha na consulta.');}
  finally{if(!controller.signal.aborted)setLoading(false);}
 };
 const accountOptions=Array.from(new Map(dayReceipts.filter(r=>r.account_id&&r.account).map(r=>[r.account_id!,r.account!.name])).entries());
 const eligible=dayReceipts.filter(r=>recordedAccount&&r.account_id===recordedAccount);
 const chosen=eligible.filter(r=>chosenIds.includes(r.id));
 const comparison=compareReceiptGroup(chosen,date,recordedAccount,shop,amount);
 return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
 <DialogHeader><DialogTitle>Recebimento Shopee — assistência</DialogTitle><DialogDescription>Confira um crédito real antes de registrá-lo. Esta consulta não cria receita, baixa ou conciliação.</DialogDescription></DialogHeader>
 <form onSubmit={inspect} className="space-y-3">
 <div><Label>Conta Shopee</Label><Select disabled={loading} value={shop} onValueChange={v=>{reset();setShop(v);}}><SelectTrigger><SelectValue placeholder="Selecione a loja"/></SelectTrigger><SelectContent>{shops.map(s=><SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div>
 <div className="grid grid-cols-2 gap-2"><div><Label>Data do crédito</Label><Input disabled={loading} type="date" required value={date} onChange={e=>{reset();setDate(e.target.value);}}/></div><div><Label>Valor recebido</Label><Input disabled={loading} type="number" min="0.01" step="0.01" required value={amount} onChange={e=>{reset();setAmount(e.target.value);}}/></div></div>
 <Button type="submit" disabled={loading||!shop||!date||!(Number(amount)>0)}>{loading?'Consultando...':'Conferir recebimento'}</Button>
 </form>
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 {checked&&<div className="space-y-2 border rounded-lg p-3">
 <strong>{matches.length?'Possíveis recebimentos já registrados':'Nenhum movimento individual com coincidência exata de data e valor'}</strong>
 {matches.map(r=><div key={r.id} className="border-t pt-2 text-sm"><p>{r.entry?.description||'Origem não visível'} · {formatCurrency(Number(r.value))}</p><p className="text-muted-foreground">{r.account?.name||'Conta financeira não identificada'} · {r.entry?.channel_account_id===shop?'Loja selecionada':r.entry?.marketplace_account||'Loja diferente ou não identificada'} · {r.entry?.lifecycle_status||'Estado não identificado'}</p></div>)}
 <div className="space-y-2 border-t pt-3">
 <strong>Conferir crédito agrupado</strong>
 <p className="text-xs text-muted-foreground">Selecione a conta em que os movimentos estão registrados e somente os movimentos identificados no comprovante. O sistema não procura combinações nem atribui loja por coincidência de valor.</p>
 <Select value={recordedAccount} onValueChange={v=>{setRecordedAccount(v);setChosenIds([]);}}><SelectTrigger><SelectValue placeholder="Conta dos movimentos registrados"/></SelectTrigger><SelectContent>{accountOptions.map(([id,name])=><SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent></Select>
 {!accountOptions.length&&<p className="text-sm text-muted-foreground">Nenhuma conta identificada nos movimentos desta data.</p>}
 {recordedAccount&&<div className="max-h-56 overflow-y-auto space-y-2">{eligible.map(r=><label key={r.id} className="flex gap-2 items-start border-t pt-2 text-sm"><Checkbox checked={chosenIds.includes(r.id)} onCheckedChange={v=>setChosenIds(old=>v===true?Array.from(new Set([...old,r.id])):old.filter(id=>id!==r.id))}/><span className="flex-1">{r.entry?.description||'Origem não visível'}<span className="block text-xs text-muted-foreground">{r.entry?.channel_account_id===shop?'Loja selecionada':r.entry?.channel_account_id?'Outra loja':'Loja não identificada'}</span></span><strong>{formatCurrency(Number(r.value))}</strong></label>)}</div>}
 {chosenIds.length>0&&(comparison?<div className="rounded border p-2 text-sm space-y-1"><p>Movimentos selecionados: {chosen.length} · {formatCurrency(comparison.total)}</p><p>Crédito informado: {formatCurrency(comparison.credit)}</p><p>Diferença (movimentos menos crédito): {formatCurrency(comparison.difference)}</p><p>{comparison.matches?'Coincidência aritmética do grupo. Não comprova conciliação.':'O grupo selecionado diverge do crédito informado.'}</p><p>Sem identificação de loja: {comparison.unknown} · Outra loja: {comparison.other}.</p><p className="text-xs text-muted-foreground">Mesmo com identidade registrada, confira comprovante, origem e rateio. Não registra quitação, taxa ou receita.</p></div>:<p role="alert" className="text-sm text-destructive">Valores ou vínculos selecionados não permitem uma comparação exata.</p>)}
 </div>
 <p className="text-sm">Obrigações vinculadas à loja: {linked}. Obrigações de marketplace/e-commerce sem ID de loja: {unassigned}. Inclui quitadas e abertas.</p>
 <p className="text-sm text-muted-foreground">A consulta usa movimentos legados por data efetiva, inclusive históricos com obrigação cancelada. Um repasse pode agrupar vários movimentos; a ausência de coincidência individual não comprova que a receita é nova. Não certifica caixa efetivo retificado D1. Confira o extrato e os pedidos correspondentes. Registro e conciliação permanecem separados; nenhuma nova receita será criada nesta assistência.</p>
 </div>}
 <Button variant="outline" onClick={()=>onOpenChange(false)}>Fechar</Button>
 </DialogContent></Dialog>;
}
