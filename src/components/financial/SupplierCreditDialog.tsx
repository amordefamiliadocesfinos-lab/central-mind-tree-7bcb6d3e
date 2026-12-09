import {useEffect,useRef,useState} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import {supabase} from '@/integrations/supabase/client';
import type {FinancialEntry} from '@/hooks/useFinancial';
import {remainingPrincipal,supplierCredit} from '@/lib/financial/supplierCredit';
import {formatCurrency} from '@/lib/utils';
import {format} from 'date-fns';
import {toast} from 'sonner';

type ReturnEvent={id:string;units:number;physical_evidence_reference:string};
export function SupplierCreditDialog({entry,onClose,onApplied}:{entry:FinancialEntry;onClose:()=>void;onApplied:()=>void}){
 const [events,setEvents]=useState<ReturnEvent[]>([]);
 const [selected,setSelected]=useState('');
 const [date,setDate]=useState(format(new Date(),'yyyy-MM-dd'));
 const [evidence,setEvidence]=useState('');
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [saving,setSaving]=useState(false);
 const busy=useRef(false);
 const remaining=remainingPrincipal(entry);
 useEffect(()=>{let live=true;
 (async()=>{
  const {data,error}=await (supabase as any).from('p2_four_sealed_events').select('id,units,physical_evidence_reference').eq('reference_type','supplier_return').eq('operation','dispatch').eq('reference_id',entry.purchase_order_id).order('created_at',{ascending:false});
  if(!live)return;
  if(error){setError('Não foi possível consultar as devoluções.');setLoading(false);return;}
  setEvents(data??[]);setLoading(false);
  if(data?.length===1)setSelected(data[0].id);
 })().catch(()=>{if(live){setError('Não foi possível consultar as devoluções.');setLoading(false);}});
 return()=>{live=false;};
 },[entry.purchase_order_id]);
 const selectedEvent=events.find(e=>e.id===selected);
 const submit=async()=>{
  if(busy.current||!selectedEvent||remaining<=0||!date||!evidence.trim())return;
  busy.current=true;setSaving(true);setError('');
  try{
   const {data,error}=await (supabase as any).rpc('register_supplier_credit',{p_entry_id:entry.id,p_source_event_id:selected,p_value:remaining,p_effective_date:date,p_evidence:evidence.trim()});
   if(error)throw Error(error.message);
   if(data?.entry_id!==entry.id||Number(data?.remaining)!==0||Number(data?.credit)!==remaining)throw Error('Resultado não confirmado. Atualize o lançamento antes de repetir.');
   toast.success('Obrigação liquidada por crédito, sem movimentação de caixa.');onApplied();onClose();
  }catch(e){setError(e instanceof Error?e.message:'Compensação não confirmada.');}
  finally{busy.current=false;setSaving(false);}
 };
 return <Dialog open onOpenChange={v=>{if(!v&&!busy.current)onClose();}}>
 <DialogContent className="max-w-md"><DialogHeader><DialogTitle>Compensação de crédito do fornecedor</DialogTitle></DialogHeader>
 <p className="font-medium">{entry.description}</p>
 <div className="rounded-md border p-3 space-y-1 text-sm"><p>Valor original: {formatCurrency(entry.value)}</p><p>Pagamento efetivo: {formatCurrency(entry.value_paid)}</p><p>Crédito anterior: {formatCurrency(supplierCredit(entry))}</p><p className="font-semibold">Crédito a aplicar: {formatCurrency(remaining)}</p><p>Saldo após compensação: {formatCurrency(0)}</p></div>
 <p className="text-xs text-muted-foreground">Use somente quando o crédito confirmado liquida todo o saldo. Nenhuma movimentação bancária será criada.</p>
 {loading?<p>Consultando devoluções…</p>:events.length===0?<p>Nenhuma devolução vinculada à compra localizada.</p>:<div className="space-y-2"><Label htmlFor="supplier-credit-event">Devolução registrada</Label><select id="supplier-credit-event" className="w-full rounded border bg-background p-2" value={selected} disabled={saving} onChange={e=>setSelected(e.target.value)}><option value="">Selecione</option>{events.map(e=><option key={e.id} value={e.id}>{e.units} unidades · {e.id.slice(0,8)}</option>)}</select>{selectedEvent&&<p className="text-xs text-muted-foreground">{selectedEvent.physical_evidence_reference}</p>}</div>}
 <div><Label htmlFor="supplier-credit-date">Data da compensação</Label><Input id="supplier-credit-date" type="date" value={date} onChange={e=>setDate(e.target.value)} disabled={saving}/></div>
 <div><Label htmlFor="supplier-credit-evidence">Evidência do crédito confirmado</Label><Textarea id="supplier-credit-evidence" value={evidence} onChange={e=>setEvidence(e.target.value)} disabled={saving} placeholder="Referência do fornecedor e confirmação do valor"/></div>
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 <Button disabled={loading||saving||!selectedEvent||!date||!evidence.trim()||remaining<=0} onClick={submit}>{saving?'Registrando…':'Confirmar compensação sem caixa'}</Button>
 </DialogContent></Dialog>;
}
