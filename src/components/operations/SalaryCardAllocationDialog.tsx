import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import {formatCurrency} from '@/lib/utils';
import {moneyCents} from '@/lib/financial/manualMoney';

type SourceKind='card'|'bank'|'cash'|'mixed';
const sourceLabel=(kind:SourceKind|undefined)=>kind==='bank'?'Banco / Pix':kind==='cash'?'Dinheiro':kind==='mixed'?'Banco e dinheiro':'Cartão';
type Candidate={source_kind?:SourceKind;legacy_cash?:boolean;id:string;description:string;value:number;value_paid:number;available:number;use_date:string;due_date:string};
type Allocation={source_kind?:SourceKind;id:string;description:string;amount:number;use_date:string;reason:string;reversed_at:string|null;reversal_reason:string|null;source_status:string};
type Data={card_attributed?:number;advance_attributed?:number;gross:number;principal:number;paid:number;remaining:number;candidates:Candidate[];history:Allocation[]};
const fmt=(v:number)=>formatCurrency(Number(v));
const day=(v:string)=>v.split('-').reverse().join('/');
export function SalaryCardAllocationDialog({target,close,changed}:{target:string;close:()=>void;changed:()=>void}){
 const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [source,setSource]=useState<Candidate|null>(null),[amount,setAmount]=useState(''),[reason,setReason]=useState(''),[requestId,setRequestId]=useState('');
 const [reverse,setReverse]=useState<Allocation|null>(null);
 async function load(){
  setLoading(true);setError('');
  try{const {data,error}=await (supabase.rpc as any)('list_salary_card_allocations',{p_target:target});if(error)throw error;setData(data as Data);}
  catch(e:any){setData(null);setError(e?.code==='42501'?'Somente o administrador pode atribuir pagamentos salariais.':'Não foi possível consultar a atribuição. Atualize antes de repetir.');}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[target]);
 const cents=moneyCents(amount);
 const valid=!!source&&!!data&&cents!==null&&cents>0&&cents<=Math.round(Math.min(Number(data.remaining),Number(source.available))*100)&&!!reason.trim();
 async function submit(){
  if(busy||(!reverse&&!valid)||!reason.trim())return;
  if(!window.confirm(reverse?'Desvincular o pagamento e restaurar o saldo salarial, sem estorno de caixa?':'Atribuir este pagamento existente ao salário, sem criar baixa ou quitar fatura?'))return;
  setBusy(true);setError('');
  try{
   const {error}=reverse?await (supabase.rpc as any)('reverse_salary_card_allocation',{p_id:reverse.id,p_reason:reason}):await (supabase.rpc as any)('apply_salary_card_allocation',{p_id:requestId,p_target:target,p_source:source!.id,p_amount:cents!/100,p_reason:reason});
   if(error)throw error;
   setSource(null);setReverse(null);setReason('');setAmount('');setRequestId('');await load();changed();
  }catch(e:any){setError(e?.message==='salary_allocation_exceeds_balance'?'O valor supera o saldo da despesa ou do salário. Atualize a consulta.':'Não foi possível confirmar a operação. Consulte os vínculos antes de repetir.');}
  finally{setBusy(false);}
 }
 return <Dialog open onOpenChange={v=>{if(!v&&!busy)close();}}><DialogContent className="max-w-xl max-h-[88dvh] overflow-y-auto">
  <DialogHeader><DialogTitle>Pagamentos e adiantamentos salariais</DialogTitle><DialogDescription>Aproveite cartão, Pix ou dinheiro já registrados, integral ou parcialmente, sem criar outra movimentação.</DialogDescription></DialogHeader>
  {loading?<p>Consultando...</p>:data&&<>
   <div className="rounded border p-3 text-sm space-y-1"><p>Salário original: <strong>{fmt(data.gross)}</strong></p><p>Pagamentos bancários / espécie: {fmt(data.paid)}</p><p>Cartão atribuído: {fmt(Number(data.card_attributed??(Number(data.gross)-Number(data.principal))))}</p><p>Adiantamentos atribuídos: {fmt(Number(data.advance_attributed??0))}</p><p>Saldo salarial: <strong>{fmt(data.remaining)}</strong></p></div>
   <h3 className="font-semibold text-sm">Pagamentos disponíveis do mesmo contato</h3>
   {data.candidates.length===0&&<p className="text-sm text-muted-foreground">Nenhuma despesa elegível encontrada.</p>}
   {data.candidates.map(c=><div key={c.id} className="rounded border p-2 text-sm flex justify-between gap-2"><div><strong>{c.description}</strong><p>{sourceLabel(c.source_kind)} · {day(c.use_date)} · disponível {fmt(c.available)}</p>{(!c.source_kind||c.source_kind==='card')&&<p className="text-xs text-muted-foreground">Fatura: {c.due_date?day(c.due_date):'sem data'}</p>}{c.legacy_cash&&<p className="text-xs text-amber-700">Caixa legado não conciliado: confira o comprovante antes de atribuir.</p>}</div><Button size="sm" variant="outline" disabled={busy||Number(data.remaining)<=0} onClick={()=>{setReverse(null);setSource(c);setAmount(String(Math.min(Number(c.available),Number(data.remaining))));setReason('');setRequestId(crypto.randomUUID());}}>Atribuir</Button></div>)}
   <h3 className="font-semibold text-sm">Histórico de atribuições</h3>
   {data.history.map(a=><div key={a.id} className="rounded border p-2 text-sm"><p><strong>{a.description}</strong> · {fmt(a.amount)} · {sourceLabel(a.source_kind)} · {day(a.use_date)}</p><p>{a.reason}</p>{a.reversed_at?<p className="text-muted-foreground">Desvinculado: {a.reversal_reason}</p>:<><p>{a.source_status!=='active'?'Despesa cancelada — revisar':'Atribuição ativa'}</p><Button size="sm" variant="outline" disabled={busy} onClick={()=>{setSource(null);setReverse(a);setReason('');}}>Corrigir / desvincular</Button></>}</div>)}
   {(source||reverse)&&<div className="rounded border p-3 space-y-2"><strong>{reverse?'Desvincular '+reverse.description:'Atribuir '+source?.description}</strong>{source&&<><Label htmlFor="salary-card-amount">Valor a atribuir (R$)</Label><Input id="salary-card-amount" value={amount} inputMode="decimal" disabled={busy} onChange={e=>setAmount(e.target.value)}/></>}<Label htmlFor="salary-card-reason">Justificativa (identifique a quinzena de destino)</Label><Textarea id="salary-card-reason" value={reason} disabled={busy} onChange={e=>setReason(e.target.value)} placeholder="Pagamento salarial da quinzena selecionada; explique se a data do pagamento for de outra competência."/><Button disabled={busy||(!reverse&&!valid)||!reason.trim()} onClick={()=>void submit()}>{busy?'Registrando...':reverse?'Confirmar desvinculação':'Confirmar atribuição'}</Button></div>}
  </>}
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  <div className="flex gap-2"><Button variant="outline" disabled={busy||loading} onClick={()=>void load()}>Atualizar</Button><Button variant="outline" disabled={busy} onClick={close}>Fechar</Button></div>
 </DialogContent></Dialog>;
}
