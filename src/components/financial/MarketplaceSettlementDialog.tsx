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
import {settlementPreview,matchesSettlementAccount,selectedLegacyBalance} from '@/lib/financial/settlementPreview';

interface Props {open:boolean;onOpenChange:(open:boolean)=>void;onChanged?:()=>void}
type Shop={id:string;name:string};
type Entry={id:string;value:number;value_paid:number;channel_account_id:string|null;order:{id:string;order_number:string;customer_name:string;channel:string;channel_account_id:string|null;deleted_at:string|null}};
export function MarketplaceSettlementDialog({open,onOpenChange}:Props){
 const [shops,setShops]=useState<Shop[]>([]);
 const [accounts,setAccounts]=useState<Shop[]>([]);
 const [entries,setEntries]=useState<Entry[]>([]);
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
  let cancelled=false;setLoading(true);setError('');
  Promise.all([
   supabase.from('channel_accounts').select('id,name,platform:digital_platforms!inner(name)').eq('is_active',true).ilike('platform.name','%shopee%').order('name'),
   supabase.from('financial_accounts').select('id,name').eq('is_active',true).eq('type','banco').order('name'),
   supabase.from('financial_entries').select('id,value,value_paid,channel_account_id,order:orders!financial_entries_order_id_fkey!inner(id,order_number,customer_name,channel,channel_account_id,deleted_at)',{count:'exact'}).eq('type','receber').eq('lifecycle_status','active').eq('order.channel','shopee').is('order.deleted_at',null).order('id').limit(1000)
  ]).then(([s,a,e])=>{
   if(cancelled)return;
   if(s.error||a.error||e.error||e.count===null||e.count!==(e.data||[]).length){setError('Consulta incompleta. Não é possível preparar o repasse.');setEntries([]);}
   else {setShops(s.data||[]);setAccounts(a.data||[]);setEntries(((e.data||[]) as unknown as Entry[]).filter(x=>Number(x.value_paid)<Number(x.value)));}
   setLoading(false);
  }).catch(()=>{if(!cancelled){setError('Falha na consulta.');setLoading(false);}});
  return()=>{cancelled=true;};
 },[open]);
 const visible=entries.filter(e=>matchesSettlementAccount(e,shop));
 const chosen=visible.filter(e=>selected.includes(e.id));
 const balanceCents=selectedLegacyBalance(chosen);
 const balance=balanceCents===null?null:balanceCents/100;
 const preview=gross.trim()&&fee.trim()&&credit.trim()?settlementPreview(gross,fee,credit):null;
 return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
 <DialogHeader><DialogTitle>Preparar repasse Shopee</DialogTitle><DialogDescription>Conferência consultiva de valores observados e conta comercial. Não registra baixa, receita ou conciliação. A gravação depende da validação do contrato financeiro.</DialogDescription></DialogHeader>
 {loading&&<p role="status">Consultando contas e recebíveis...</p>}
 {error&&<p role="alert" className="text-destructive text-sm">{error}</p>}
 <div className="grid gap-3 sm:grid-cols-2">
 <div><Label>Conta comercial Shopee</Label><Select value={shop} disabled={loading||!!error} onValueChange={v=>{setShop(v);setSelected([]);setGross('');setFee('');setCredit('');setAccount('');}}><SelectTrigger><SelectValue placeholder="Selecione a loja"/></SelectTrigger><SelectContent>{shops.map(s=><SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div>
 <div><Label>Conta bancária do crédito</Label><Select value={account} onValueChange={setAccount}><SelectTrigger><SelectValue placeholder="Selecione o banco"/></SelectTrigger><SelectContent>{accounts.map(a=><SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent></Select></div>
 <div><Label>Data do crédito observado</Label><Input type="date" value={date} onChange={e=>setDate(e.target.value)}/></div>
 <div><Label>Bruto informado no repasse</Label><Input type="number" min="0.01" step=".01" value={gross} onChange={e=>setGross(e.target.value)}/></div>
 <div><Label>Deduções líquidas observadas (taxas)</Label><Input type="number" min="0" step=".01" value={fee} onChange={e=>setFee(e.target.value)}/></div>
 <div><Label>Crédito observado no extrato bancário</Label><Input type="number" min="0" step=".01" value={credit} onChange={e=>setCredit(e.target.value)}/></div>
 </div>
 <div className="rounded border p-3 space-y-2"><strong>Recebíveis da loja selecionada</strong>
 {shop&&!loading&&!error&&!visible.length&&<p className="text-sm text-muted-foreground">Nenhum recebível ativo com vínculo direto e identidade compatível. Não crie outra receita para preencher a lacuna.</p>}
 {visible.map(e=><label key={e.id} className="flex items-center gap-2 border-t py-2"><Checkbox checked={selected.includes(e.id)} onCheckedChange={v=>setSelected(old=>v?[...old,e.id]:old.filter(id=>id!==e.id))}/><span className="flex-1">{e.order.order_number} · {e.order.customer_name}</span><strong>{formatCurrency(Number(e.value)-Number(e.value_paid))}</strong></label>)}
 <p className="text-sm">Saldo legado selecionado (não certifica principal D1): {balance===null?'Indisponível — confira a integridade dos recebíveis':formatCurrency(balance)}</p></div>
 {preview&&shop&&account&&date&&<div className="rounded border p-3 space-y-1"><p>Líquido calculado: <strong>{formatCurrency(preview.net)}</strong></p><p>Crédito informado: {formatCurrency(preview.bankCredit)}</p><p>Diferença: {formatCurrency(preview.difference)}</p><p className="text-sm">{preview.matches?'Valores informados coincidem aritmeticamente; isso não comprova conciliação nem autoriza quitação.':'Valores divergentes: confira taxas, subsídios e outros ajustes.'}</p><p className="text-sm">Saldo legado selecionado versus bruto informado: {balance===null?'Indisponível':formatCurrency(balance-preview.gross)}</p></div>}
 <p className="text-sm text-muted-foreground">Valores previstos pelo Motor Econômico não são evidência bancária. Pedidos sem identidade ou sem obrigação vinculada ficam fora da seleção. As deduções do repasse não são novas despesas de caixa se já estiverem incorporadas ao líquido. Sem rateio comprovado por pedido, o bruto selecionado não é principal liquidado. Não há gravação neste diálogo.</p>
 <Button variant="outline" onClick={()=>onOpenChange(false)}>Fechar</Button>
 </DialogContent></Dialog>;
}
