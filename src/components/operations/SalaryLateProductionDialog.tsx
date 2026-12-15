import {useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {formatCurrency} from '@/lib/utils';
import {salaryCivilDate} from '@/lib/financial/salaryFortnight';

type Row={employee_user_id:string;name:string;mode:'fixed'|'production';new_production:number;amount:number};
type Plan={source_count:number;production_delta:number;salary_delta:number;rows:Row[];sources:{source_type:string;source_id:string;source_date:string;employee_name:string;process_name_snapshot:string;total_value:number}[]};
type Event={request_id:string;confirmed_at:string;plan:Plan};
const money=(n:number)=>formatCurrency(Number(n));
export function SalaryLateProductionDialog({closingId,close,changed}:{closingId:string;close:()=>void;changed:()=>void}){
 const [due,setDue]=useState(salaryCivilDate()),[request,setRequest]=useState(()=>crypto.randomUUID()),[plan,setPlan]=useState<Plan|null>(null),[history,setHistory]=useState<Event[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 async function run(confirm:boolean){
  if(busy||!due||(confirm&&!plan))return;
  setBusy(true);setMessage('');
  try{
   const {data,error}=await (supabase.rpc as any)('complement_salary_only_closing',{p_closing_id:closingId,p_due_date:due,p_request_id:request,p_expected:confirm?plan:null});
   if(error)throw error;
   if(data.confirmed){setMessage('Complemento confirmado. As obrigações e baixas anteriores foram preservadas.');setHistory(h=>h.some(e=>e.request_id===request)?h:[...h,data.event]);setPlan(null);setRequest(crypto.randomUUID());changed();}
   else {setHistory(data.history||[]);setPlan(data.plan||null);if(data.no_sources)setMessage('Nenhum apontamento novo para esta quinzena.');}
  }catch(e:any){const messages:Record<string,string>={salary_complement_preview_changed:'Os apontamentos mudaram. Consulte novamente antes de confirmar.',salary_complement_term_conflict:'Há conflito com a modalidade remuneratória original. Confira o cadastro.',salary_complement_identity_changed:'O vínculo salarial mudou desde o complemento anterior.',salary_complement_requires_confirmed_salary_only:'Disponível para fechamento originalmente exclusivo de salário, já confirmado.',salary_production_integrity:'A integridade do fechamento precisa ser conferida.'};setMessage(messages[e?.message]||(String(e?.message||'').startsWith('salary_complement_contact_required')?'Há operador com produção sem contato salarial vinculado. Confira o vínculo.':'Não foi possível confirmar. Consulte o histórico e os lançamentos antes de repetir.'));if(e?.message==='salary_complement_preview_changed')setPlan(null);}
  finally{setBusy(false);}
 }
 return <Dialog open onOpenChange={v=>{if(!v&&!busy)close();}}><DialogContent className="max-w-xl max-h-[88dvh] overflow-y-auto">
  <DialogHeader><DialogTitle>Complementar produção tardia</DialogTitle><DialogDescription>Inclua somente apontamentos ainda não consolidados no fechamento original. Salários fixos e pagamentos anteriores não serão repetidos.</DialogDescription></DialogHeader>
  <Label htmlFor="late-due">Vencimento da diferença salarial</Label><Input id="late-due" type="date" value={due} disabled={busy} onChange={e=>{setDue(e.target.value);setPlan(null);setRequest(crypto.randomUUID());}}/>
  <Button variant="outline" disabled={busy||!due} onClick={()=>void run(false)}>Conferir apontamentos</Button>
  {plan&&<div className="space-y-2 rounded border p-3 text-sm"><p>{plan.source_count} apontamento(s) · produção {money(plan.production_delta)}</p>{plan.rows.map(r=><p key={r.employee_user_id}>{r.name}: {money(r.new_production)} de produção · {r.mode==='fixed'?'salário fixo preservado':money(r.amount)+' a acrescentar'}</p>)}<details><summary>Fontes reais</summary>{plan.sources.map(s=><p key={s.source_type+s.source_id}>{s.source_date} · {s.employee_name} · {s.process_name_snapshot} · {money(s.total_value)}</p>)}</details><p><strong>Nova obrigação total: {money(plan.salary_delta)}</strong></p><Button disabled={busy} onClick={()=>{if(window.confirm('Confirmar apenas este complemento, sem efetuar pagamentos?'))void run(true);}}>Confirmar complemento</Button></div>}
  {history.length>0&&<section className="space-y-2 text-sm"><strong>Complementos anteriores</strong>{history.map(e=><p key={e.request_id}>{new Date(e.confirmed_at).toLocaleDateString('pt-BR')} · {e.plan.source_count} apontamento(s) · {money(e.plan.salary_delta)} de diferença salarial</p>)}</section>}
  {message&&<p role="status" className="text-sm">{message}</p>}
  <Button variant="outline" disabled={busy} onClick={close}>Fechar</Button>
 </DialogContent></Dialog>;
}
