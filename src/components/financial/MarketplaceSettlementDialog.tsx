import {useEffect,useState} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Checkbox} from '@/components/ui/checkbox';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {supabase} from '@/integrations/supabase/client';
import {formatCurrency} from '@/lib/utils';
import {format} from 'date-fns';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {remainingCents} from '@/lib/financial/manualMoney';
import {settlementPreview,matchesSettlementAccount,selectedLegacyBalance,shopeeAccountCoverage} from '@/lib/financial/settlementPreview';

interface Props {open:boolean;onOpenChange:(open:boolean)=>void;onChanged?:()=>void;onInspectReceipt?:(initial:{shop:string;date:string;amount:string})=>void;onOpenAccounts?:()=>void}
type Shop={id:string;name:string};
type Entry={id:string;value:string;value_paid:string;channel_account_id:string|null;order:{id:string;order_number:string;customer_name:string;channel:string;status:string;channel_account_id:string|null;deleted_at:string|null}};
export function MarketplaceSettlementDialog({open,onOpenChange,onInspectReceipt,onOpenAccounts}:Props){
 const [shops,setShops]=useState<Shop[]>([]);
 const [accounts,setAccounts]=useState<Shop[]>([]);
 const [entries,setEntries]=useState<Entry[]>([]);
 const [coverage,setCoverage]=useState<ReturnType<typeof shopeeAccountCoverage>|null>(null);
 const [coverageError,setCoverageError]=useState('');
 const [shop,setShop]=useState('');
 const [account,setAccount]=useState('');
 const [selected,setSelected]=useState<string[]>([]);
 const [date,setDate]=useState(format(new Date(),'yyyy-MM-dd'));
 const [gross,setGross]=useState('');
 const [fee,setFee]=useState('');
 const [credit,setCredit]=useState('');
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();setLoading(true);setError('');setEntries([]);setCoverage(null);setCoverageError('');setShops([]);setAccounts([]);setShop('');setAccount('');setSelected([]);setGross('');setFee('');setCredit('');
  Promise.all([
   supabase.from('channel_accounts').select('id,name,platform:digital_platforms!inner(name)').eq('is_active',true).ilike('platform.name','%shopee%').order('name'),
   supabase.from('financial_accounts').select('id,name').eq('is_active',true).eq('type','banco').order('name'),
   readFinancialPages<Entry>(async(from,to)=>{
    const response=await supabase.from('financial_entries').select('id,value:value::text,value_paid:value_paid::text,channel_account_id,order:orders!financial_entries_order_id_fkey!inner(id,order_number,customer_name,channel,status,channel_account_id,deleted_at)',{count:'exact'}).eq('type','receber').eq('lifecycle_status','active').eq('order.channel','shopee').is('order.deleted_at',null).order('id').range(from,to).abortSignal(controller.signal);
    return {...response,data:response.data as unknown as Entry[]|null};
   },controller.signal)
  ]).then(([s,a,e])=>{
   if(controller.signal.aborted)return;
   if(s.error||a.error){setError('Consulta incompleta. Não é possível preparar o repasse.');setEntries([]);}
   else {setShops(s.data||[]);setAccounts(a.data||[]);setEntries(e);}
   setLoading(false);
  }).catch(()=>{if(!controller.signal.aborted){setError('Falha na consulta.');setLoading(false);}});
  return()=>controller.abort();
 },[open]);
 // Separate coverage read: a failure must not disable the existing arithmetic preview.
 useEffect(()=>{
  if(!open||loading||error||!shops.length)return;
  const controller=new AbortController();
  setCoverage(null);setCoverageError('');
  type Order={id:string;channel_account_id:string|null;status:string};
  type Shared={id:string;order_id:string;financial_entry_id:string;entry:{channel_account_id:string|null}};
  Promise.all([
   readFinancialPages<Order>(async(from,to)=>{
    const response=await supabase.from('orders').select('id,channel_account_id,status',{count:'exact'}).eq('channel','shopee').is('deleted_at',null).order('id').range(from,to).abortSignal(controller.signal);
    return {...response,data:response.data as Order[]|null};
   },controller.signal),
   readFinancialPages<Shared>(async(from,to)=>{
    const response=await supabase.from('financial_order_links').select('id,order_id,financial_entry_id,entry:financial_entries!financial_order_links_financial_entry_id_fkey!inner(channel_account_id,type,lifecycle_status),order:orders!financial_order_links_order_id_fkey!inner(channel,deleted_at)',{count:'exact'}).eq('entry.type','receber').eq('entry.lifecycle_status','active').eq('order.channel','shopee').is('order.deleted_at',null).order('id').range(from,to).abortSignal(controller.signal);
    return {...response,data:response.data as unknown as Shared[]|null};
   },controller.signal)
  ]).then(([orders,shared])=>{
   if(controller.signal.aborted)return;
   const links=[...entries.map(e=>({orderId:e.order.id,entryId:e.id,accountId:e.channel_account_id,kind:'direct' as const})),...shared.map(l=>({orderId:l.order_id,entryId:l.financial_entry_id,accountId:l.entry.channel_account_id,kind:'shared' as const}))];
   setCoverage(shopeeAccountCoverage(shops,orders,links));
  }).catch(()=>{if(!controller.signal.aborted)setCoverageError('Cobertura de pedidos indisponível. Consulte novamente; não interprete como ausência de vínculos.');});
  return()=>controller.abort();
 },[open,loading,error,shops,entries]);
 const visible=entries.filter(e=>matchesSettlementAccount(e,shop)&&remainingCents(e.value,e.value_paid)!==0);
 const chosen=visible.filter(e=>selected.includes(e.id));
 const balanceCents=chosen.length?selectedLegacyBalance(chosen):null;
 const balance=balanceCents===null?null:balanceCents/100;
 const preview=gross.trim()&&fee.trim()&&credit.trim()?settlementPreview(gross,fee,credit):null;
 return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
 <DialogHeader><DialogTitle>Preparar repasse Shopee</DialogTitle><DialogDescription>Conferência consultiva de valores observados e conta comercial. Não registra baixa, receita ou conciliação. A gravação depende da validação do contrato financeiro.</DialogDescription></DialogHeader>
 {loading&&<p role="status">Consultando contas e recebíveis...</p>}
 {error&&<p role="alert" className="text-destructive text-sm">{error}</p>}
 <section className="rounded border p-3 space-y-2" aria-label="Cobertura financeira por loja">
 <h3 className="font-semibold">Cobertura financeira por loja Shopee</h3>
 <p className="text-xs text-muted-foreground">Pedidos não excluídos, com cancelados separados. Vínculos com obrigações ativas a receber, inclusive quitadas. Não é cálculo do valor devido pela Shopee nem autorização de lançamento. Identidade financeira ausente não equivale a identidade confirmada.</p>
 {coverageError&&<p role="alert" className="text-sm text-destructive">{coverageError}</p>}
 {!coverage&&!coverageError&&!error&&<p role="status" className="text-sm text-muted-foreground">Consultando cobertura...</p>}
 {coverage&&<><div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Loja','Pedidos','Cancelados','Direto','Só compartilhado','Conflito de loja','Sem vínculo'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{coverage.shops.map(s=><tr key={s.id} className="border-t"><td className="p-1"><button type="button" className="underline text-left" onClick={()=>{setShop(s.id);setSelected([]);setGross('');setFee('');setCredit('');setAccount('');}}>{s.name}</button></td>{[s.total,s.cancelled,s.direct,s.sharedOnly,s.conflict,s.missing].map((n,i)=><td key={i} className="p-1 tabular-nums">{n}</td>)}</tr>)}</tbody></table></div><p className="text-xs">Pedidos sem loja ativa correspondente: {coverage.unmapped}. Cancelados não entram nas demais colunas. Direto tem precedência sobre compartilhado; conflito explícito de loja tem precedência sobre ambos. Ausência de vínculo não prova falta de pagamento ou elegibilidade.</p></>}
 </section>
 <div className="grid gap-3 sm:grid-cols-2">
 <div><Label>Conta comercial Shopee</Label><Select value={shop} disabled={loading||!!error} onValueChange={v=>{setShop(v);setSelected([]);setGross('');setFee('');setCredit('');setAccount('');}}><SelectTrigger><SelectValue placeholder="Selecione a loja"/></SelectTrigger><SelectContent>{shops.map(s=><SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div>
 <div><Label>Conta bancária do crédito</Label><Select value={account} disabled={loading||!!error||!accounts.length} onValueChange={setAccount}><SelectTrigger><SelectValue placeholder="Selecione o banco"/></SelectTrigger><SelectContent>{accounts.map(a=><SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent></Select></div>
 <div><Label>Data do crédito observado</Label><Input type="date" value={date} onChange={e=>setDate(e.target.value)}/></div>
 <div><Label>Bruto informado no repasse</Label><Input type="number" min="0.01" step=".01" value={gross} onChange={e=>setGross(e.target.value)}/></div>
 <div><Label>Deduções líquidas observadas (taxas)</Label><Input type="number" min="0" step=".01" value={fee} onChange={e=>setFee(e.target.value)}/></div>
 <div><Label>Crédito observado no extrato bancário</Label><Input type="number" min="0" step=".01" value={credit} onChange={e=>setCredit(e.target.value)}/></div>
 </div>
 {!loading&&!error&&!accounts.length&&<p role="status" className="text-sm text-muted-foreground">Nenhuma conta bancária ativa cadastrada. Para registrar um crédito bancário, cadastre a conta real. Para conferir um crédito já lançado no Caixa Principal, use Recebimento Shopee. Não utilize cartão como conta de depósito.</p>}
 <div className="rounded border p-3 space-y-2"><strong>Recebíveis da loja selecionada</strong>
 {shop&&!loading&&!error&&!visible.length&&<p className="text-sm text-muted-foreground">Nenhum recebível ativo com vínculo direto e identidade compatível. Não crie outra receita para preencher a lacuna.</p>}
 {visible.map(e=><label key={e.id} className="flex items-center gap-2 border-t py-2"><Checkbox disabled={remainingCents(e.value,e.value_paid)===null} checked={selected.includes(e.id)} onCheckedChange={v=>setSelected(old=>v===true?Array.from(new Set([...old,e.id])):old.filter(id=>id!==e.id))}/><span className="flex-1">{e.order.order_number} · {e.order.customer_name}</span><strong>{remainingCents(e.value,e.value_paid)===null?'Saldo inconsistente':formatCurrency(remainingCents(e.value,e.value_paid)!/100)}</strong></label>)}
 <p className="text-sm">Saldo legado selecionado (não certifica principal D1): {!chosen.length?'Selecione recebíveis':balance===null?'Indisponível — confira a integridade dos recebíveis':formatCurrency(balance)}</p></div>
 {!loading&&!error&&gross.trim()&&fee.trim()&&credit.trim()&&!preview&&<p role="alert" className="text-sm text-destructive">Confira valores em centavos exatos e deduções que não excedam o bruto.</p>}
 {preview&&shop&&date&&<div className="rounded border p-3 space-y-1">{!account&&<p className="text-xs text-muted-foreground">Prévia aritmética sem conta bancária identificada.</p>}<p>Líquido calculado: <strong>{formatCurrency(preview.net)}</strong></p><p>Crédito informado: {formatCurrency(preview.bankCredit)}</p><p>Diferença: {formatCurrency(preview.difference)}</p><p className="text-sm">{preview.matches?'Valores informados coincidem aritmeticamente; isso não comprova conciliação nem autoriza quitação.':'Valores divergentes: confira taxas, subsídios e outros ajustes.'}</p><p className="text-sm">Saldo legado selecionado versus bruto informado: {balance===null?'Indisponível':formatCurrency(balance-preview.gross)}</p></div>}
 <p className="text-sm text-muted-foreground">Se você conhece somente o valor recebido, use a conferência de recebimento. Não informe o líquido no campo bruto nem presuma que a taxa é zero.</p>
 <p className="text-sm text-muted-foreground">Valores previstos pelo Motor Econômico não são evidência bancária. Pedidos sem identidade ou sem obrigação vinculada ficam fora da seleção. As deduções do repasse não são novas despesas de caixa se já estiverem incorporadas ao líquido. Sem rateio comprovado por pedido, o bruto selecionado não é principal liquidado. Não há gravação neste diálogo.</p>
 <div className="flex flex-wrap justify-end gap-2">
 {onOpenAccounts&&!loading&&!error&&!accounts.length&&<Button variant="outline" onClick={onOpenAccounts}>Abrir Caixas e Bancos</Button>}
 {onInspectReceipt&&<Button disabled={loading||!!error||!shop||!date} onClick={()=>onInspectReceipt({shop,date,amount:credit})}>Conferir recebimento já registrado</Button>}
 <Button variant="outline" onClick={()=>onOpenChange(false)}>Fechar</Button>
 </div>
 </DialogContent></Dialog>;
}
