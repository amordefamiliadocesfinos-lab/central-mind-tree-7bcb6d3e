import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import {useEffect,useRef,useState} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import {supabase} from '@/integrations/supabase/client';
import type {FinancialEntry} from '@/hooks/useFinancial';
import {formatCurrency} from '@/lib/utils';
import {format} from 'date-fns';
import {toast} from 'sonner';

export function canRecognizeHistoricalPurchase(e:FinancialEntry){
 return e.type==='pagar'&&!!e.purchase_order_id&&!e.account_id&&e.lifecycle_status==='active'&&e.due_date<=format(new Date(),'yyyy-MM-dd')&&Number(e.value_paid)===0&&Number(e.value_supplier_credit??0)===0&&Number(e.value_historical_settlement??0)===0&&!e.payment_date&&!e.is_conciliated;
}
type Candidate={id:string;description:string;value:number;payment_date:string|null};
export function HistoricalPurchaseSettlementDialog({entry,onClose,onApplied}:{entry:FinancialEntry;onClose:()=>void;onApplied:()=>void}){
 const reverse=Number(entry.value_historical_settlement??0)>0;
 const marketplace=reverse&&entry.type==='receber';
 const [candidates,setCandidates]=useState<Candidate[]>([]),[choice,setChoice]=useState(''),[reason,setReason]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(!reverse),[saving,setSaving]=useState(false);
 const busy=useRef(false);
 useEffect(()=>{if(reverse)return;let live=true;
  (async()=>{try{
   if(!entry.contact_id){if(live)setLoading(false);return;}
   const {data,error}=await scopeBusinessQuery(supabase.from('financial_entries').select('id,description,value,payment_date,value_paid')).eq('contact_id',entry.contact_id).eq('type','pagar').eq('lifecycle_status','active').is('purchase_order_id',null).is('order_id',null).gte('value',entry.value).lte('value',Math.round((Number(entry.value)+.02)*100)/100).order('due_date',{ascending:false}).limit(100);
   if(error)throw error;if(live)setCandidates((data??[]).filter(e=>Number(e.value_paid)===Number(e.value)));
  }catch{if(live)setError('Não foi possível consultar os pagamentos existentes.');}finally{if(live)setLoading(false);}
  })();return()=>{live=false;};
 },[entry.id,entry.contact_id,entry.value,reverse]);
 const submit=async()=>{if(busy.current||!reason.trim()||(!reverse&&!choice))return;busy.current=true;setSaving(true);setError('');
  try{const {data,error}=await (supabase as any).rpc(reverse?(marketplace?'reverse_historical_marketplace_settlement':'reverse_historical_purchase_settlement'):'register_historical_purchase_settlement',reverse?{p_entry_id:entry.id,p_reason:reason.trim()}:{p_entry_id:entry.id,p_source_entry_id:choice==='declared'?null:choice,p_reason:reason.trim()});
   if(error)throw Error(error.message);if(data?.entry_id!==entry.id||Number(data?.historical)!==(reverse?0:Number(entry.value))||Number(data?.remaining)!==(reverse?Number(entry.value):0))throw Error('Resultado não confirmado. Atualize o lançamento antes de repetir.');
   toast.success(reverse?'Regularização revertida, sem movimento de caixa.':'Quitação histórica registrada, sem nova saída.');onApplied();onClose();
  }catch(e){setError(e instanceof Error?e.message:'Regularização não confirmada.');}finally{busy.current=false;setSaving(false);}
 };
 const selected=candidates.find(c=>c.id===choice);
 return <Dialog open onOpenChange={v=>{if(!v&&!busy.current)onClose();}}><DialogContent className="max-w-md"><DialogHeader><DialogTitle>{marketplace?'Reverter quitação histórica do marketplace':reverse?'Reverter quitação histórica':'Regularizar quitação histórica'}</DialogTitle></DialogHeader>
 <p className="font-medium">{entry.description}</p><p>Valor: {formatCurrency(entry.value)}</p>
 <p className="text-sm text-muted-foreground">{reverse?(marketplace?'O recebível líquido voltará a ficar em aberto. Nenhuma entrada bancária será revertida; a identificação comercial e o valor corrigido serão preservados.':'A obrigação voltará a ficar em aberto. Nenhum pagamento será revertido no banco.'):'Use apenas para compra já quitada. O pagamento original, o saldo bancário e a conciliação permanecem inalterados.'}</p>
 {!reverse&&<div className="space-y-2"><Label htmlFor="historical-source">Origem da quitação</Label><select id="historical-source" className="w-full rounded border bg-background p-2" disabled={loading||saving} value={choice} onChange={e=>setChoice(e.target.value)}><option value="">Selecione</option>{candidates.map(c=><option key={c.id} value={c.id}>{c.description} · {formatCurrency(c.value)} · {c.payment_date??'data não registrada'}</option>)}<option value="declared">Quitação confirmada pelo proprietário, sem pagamento individual identificado</option></select>{selected&&<p className="text-xs">Pagamento original: {formatCurrency(selected.value)} · diferença documental: {formatCurrency(Number(selected.value)-Number(entry.value))}</p>}{choice==='declared'&&<p className="text-xs">Quitação declarada, não conciliada. Não atribui conta nem data bancária.</p>}</div>}
 <div><Label htmlFor="historical-reason">Motivo e evidência</Label><Textarea id="historical-reason" disabled={saving} value={reason} onChange={e=>setReason(e.target.value)} maxLength={2000}/></div>
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 <Button disabled={loading||saving||!reason.trim()||(!reverse&&!choice)} onClick={submit}>{saving?'Registrando…':reverse?'Reverter regularização':'Confirmar sem nova saída'}</Button></DialogContent></Dialog>;
}
