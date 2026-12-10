import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {formatCurrency} from '@/lib/utils';
import {salaryCivilDate,salaryFortnightForDate,previousSalaryFortnight} from '@/lib/financial/salaryFortnight';
import {selectSalaryTerm,fixedFortnightAmount,salarySourceGroups,salaryCandidateDates,type SalaryTerm,type SalarySource,type SalaryCandidate} from '@/lib/financial/salaryClosingPreview';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import type {ProductionClosing} from '@/hooks/useProductionClosing';

type Props={closings:ProductionClosing[]; initialDate:string; onClose:()=>void; onConfirmed:()=>void};
type Plan={gross:number;attributed:number;remaining:number;rows:{name:string;gross:number;attributed:number;remaining:number}[]};
const dateLabel=(v:string)=>v.split('-').reverse().join('/');
export function SalaryClosingPreview({closings,initialDate,onClose,onConfirmed}:Props){
 const [date,setDate]=useState(initialDate);
 const [reload,setReload]=useState(0);
 const [data,setData]=useState<{terms:SalaryTerm[];sources:SalarySource[]|null;candidates:SalaryCandidate[]}|null>(null);
 const [error,setError]=useState('');
 const [splits,setSplits]=useState<Record<string,string>>({});
 const [selected,setSelected]=useState<string[]>([]);
 const [due,setDue]=useState(salaryCivilDate());
 const [plan,setPlan]=useState<Plan|null>(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const period=salaryFortnightForDate(date);
 const matches=closings.filter(c=>c.start_date===period.sourceStart&&c.end_date===period.sourceEnd);
 const closure=matches.length===1?matches[0]:undefined;
 const closureId=closure?.id;
 const periodStart=period.sourceStart,periodEnd=period.sourceEnd;
 useEffect(()=>{
  const controller=new AbortController();const signal=controller.signal;
  setData(null);setError('');setSplits({});setSelected([]);setPlan(null);setMessage('');
  async function load(){
   try{
    // The existing admin-only RPC is the authority for salary terms.
    const termsResult=await (supabase.rpc as any)('list_financial_salary_terms');
    if(termsResult.error)throw termsResult.error;
    if(!Array.isArray(termsResult.data)||termsResult.data.length===0)throw Error('Definições salariais indisponíveis');
    const terms=termsResult.data as SalaryTerm[];
    const [sources,candidateResult]=await Promise.all([
      closureId?readFinancialPages<SalarySource>((from,to)=>(supabase as any).from('production_closing_sources').select('id,employee_name,employee_user_id,total_value',{count:'exact'}).eq('closing_id',closureId).order('id').range(from,to),signal):Promise.resolve(null),
      (supabase.rpc as any)('list_salary_closing_candidates',{p_start:periodStart,p_end:periodEnd}),
    ]);
    if(candidateResult.error||!Array.isArray(candidateResult.data))throw candidateResult.error||Error('Consulta de elegibilidade indisponível');
    const candidates=candidateResult.data as SalaryCandidate[];
    if(!signal.aborted)setData({terms,sources,candidates});
   }catch(e:any){if(!signal.aborted)setError(e?.code==='42501'?'Apuração salarial disponível somente ao administrador.':'Não foi possível confirmar os dados da apuração. Consulte novamente.');}
  }
  void load();return()=>controller.abort();
 },[periodStart,periodEnd,closureId,reload]);
 const grouped=data?.sources?salarySourceGroups(data.sources):[];
 const contacts=data?[...new Set(data.terms.map(t=>t.contact_id))]:[];
 const resolvedIds=new Set(data?.terms.flatMap(t=>t.employee_user_id?[t.employee_user_id]:[])||[]);
 const unmatched=grouped.filter(g=>!g.employeeId||!resolvedIds.has(g.employeeId));
 const sourceSum=grouped.reduce((a,g)=>a+g.total,0);
 const sourceValid=!!closure&&Array.isArray(data?.sources)&&Math.abs(sourceSum-Number(closure.total_value))<1e-8&&(closure.salary_only?data!.sources!.length===0&&Number(closure.total_value)===0:data!.sources!.length>0);
 async function submit(confirm:boolean){
  if(!closureId||!data||busy||!due)return;
  const first:Record<string,string>={};
  for(const id of contacts){
   const {term,state}=selectSalaryTerm(data.terms.filter(t=>t.contact_id===id),period);
   if(term.mode==='fixed'&&state==='effective'){
    if(fixedFortnightAmount(term.monthly_amount!,splits[id]||'',period)===null){setMessage('Informe a divisão acordada dos salários fixos.');return;}
    first[id]=splits[id].replace(',','.');
   }
  }
  setBusy(true);setMessage('');
  try{
   const {data:result,error}=await (supabase.rpc as any)('integrated_salary_closing',{p_closing_id:closureId,p_due_date:due,p_first:first,p_prior:selected,p_expected:confirm?plan:null});
   if(error)throw error;
   if(result.confirmed){setPlan(null);setMessage('Apuração confirmada. Somente o saldo devido foi lançado.');onConfirmed();onClose();}
   else setPlan(result.plan);
  }catch(e:any){setPlan(null);const errors:Record<string,string>={salary_only_late_production:'Surgiram apontamentos nesta quinzena. Exclua o fechamento salarial em preparação e gere novamente com as fontes.',salary_only_fixed_terms_required:'Nenhum salário fixo vigente para esta quinzena. Confira as definições remuneratórias.',salary_fixed_effective_date_required:'Confirme a vigência dos salários fixos em Financeiro > Contatos > Remuneração.',salary_monthly_split_conflict:'A divisão mensal difere da já confirmada para a outra quinzena.',salary_period_not_complete:'A quinzena ainda não terminou ou o período não é exato.',salary_prior_exceeds_gross:'Os lançamentos selecionados excedem o salário devido.',salary_prior_entry_invalid:'Um lançamento selecionado não é elegível.',salary_prior_already_linked:'O lançamento já está vinculado a um fechamento.',salary_prior_already_allocated:'O lançamento já foi atribuído a outro salário.',salary_card_use_date_invalid:'Confira a data real de utilização do cartão.',salary_cash_payment_unproven:'O pagamento em dinheiro/Pix não tem baixa integral comprovada nesta quinzena.',salary_preview_changed:'Os dados mudaram; gere nova prévia.',salary_source_identity_ambiguous:'Há apontamentos sem identidade inequívoca; revise as fontes.',salary_overlapping_closing:'Há outro fechamento sobreposto.',salary_term_changes_mid_period:'Há alteração de vigência dentro da quinzena; revise a definição.'};setMessage(errors[e?.message]||'Não foi possível confirmar a operação. Atualize e confira o fechamento antes de repetir.');}
  finally{setBusy(false);}
 }
 const priorLabels:Record<string,string>={eligible:'Disponível para atribuição integral',salary_prior_already_linked:'Já vinculado a um fechamento',salary_prior_already_allocated:'Já atribuído a outro salário (integral ou parcialmente)',salary_card_use_date_invalid:'Data de uso fora da quinzena ou não informada',salary_cash_payment_unproven:'Baixa não comprovada integralmente nesta quinzena',salary_prior_entry_invalid:'Lançamento não elegível'};
 const stateLabels={effective:'Vigência confirmada',pending:'Vigência não definida',change:'Mudança dentro da quinzena — revisar',future:'Vigência posterior à quinzena'};
 return <Dialog open onOpenChange={v=>{if(!v&&!busy)onClose();}}>
  <DialogContent className="max-w-2xl max-h-[88dvh] overflow-y-auto">
   <DialogHeader><DialogTitle>Apuração salarial — prévia</DialogTitle><DialogDescription>Apuração integrada ao fechamento existente. Confira os valores e confirme somente o saldo devido.</DialogDescription></DialogHeader>
   <div className="space-y-2">
    <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={()=>setDate(salaryCivilDate())}>Quinzena atual</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>setDate(previousSalaryFortnight(salaryCivilDate()).competenceStart)}>Última encerrada</Button><Button size="sm" variant="ghost" disabled={busy} onClick={()=>setReload(n=>n+1)}>Atualizar</Button></div>
    <Label htmlFor="salary-preview-date">Data dentro da quinzena</Label><Input id="salary-preview-date" type="date" disabled={busy} value={date} onChange={e=>{if(e.target.value){try{salaryFortnightForDate(e.target.value);setDate(e.target.value);}catch{}}}}/>
    <p className="text-sm">Competência: {dateLabel(period.competenceStart)} a {dateLabel(period.competenceEnd)}.</p>
    <p className="text-xs text-muted-foreground">Apontamentos: {dateLabel(periodStart)} a {dateLabel(periodEnd)}. {periodEnd>=salaryCivilDate()?'Quinzena em curso.':''}</p>
    <p className="text-sm">{matches.length>1?'Mais de um fechamento para a janela: produção não consolidada nesta prévia.':closure?(closure.salary_only?'Fechamento exclusivamente salarial: ':'Fechamento existente: ')+closure.status:'Sem fechamento exato para a janela. Produção ainda não apurada — não equivale a zero.'}</p>
   </div>
   {error?<p role="alert" className="text-destructive text-sm">{error}</p>:!data?<p>Consultando definições e lançamentos...</p>:<>
   {closure&&!sourceValid&&<p role="alert" className="text-destructive text-sm">O total das fontes não confere com o fechamento; valores de produção indisponíveis.</p>}
   {contacts.map(id=>{
    const {term,state}=selectSalaryTerm(data.terms.filter(t=>t.contact_id===id),period);
    const own=grouped.filter(g=>g.employeeId&&g.employeeId===term.employee_user_id);
    const production=sourceValid&&term.employee_user_id?own.reduce((n,g)=>n+g.total,0):null;
    const fixed=term.mode==='fixed'&&term.monthly_amount!==null?fixedFortnightAmount(term.monthly_amount,splits[id]||'',period):null;
    const related=data.candidates.filter(e=>e.contact_id===id);
    return <section key={id} className="space-y-2 rounded-lg border p-3">
     <div><strong>{term.employee_name||term.contact_name}</strong><p className="text-xs text-muted-foreground">{term.employee_user_id?'Operador vinculado':'Operador não vinculado'} · {stateLabels[state]}</p></div>
     <p className="text-sm">Modalidade: {term.mode==='fixed'?'Fixa':'Por produção'}{state==='effective'?'':' (a confirmar para o período)'}</p>
     <p className="text-sm">Produção identificada no fechamento: {closure?.salary_only&&sourceValid?'Sem apontamentos':production===null?'Não apurada':formatCurrency(production)}{sourceValid&&unmatched.length>0?' (há fontes não atribuídas; valor identificado, não total definitivo)':''}{term.mode==='fixed'?' — informação operacional, não somada ao fixo.':''}</p>
     {term.mode==='fixed'&&term.monthly_amount!==null&&<div className="space-y-1">
      <p className="text-sm">Valor mensal: {formatCurrency(Number(term.monthly_amount))}</p>
      <Label htmlFor={'first-half-'+id}>Valor da primeira quinzena (R$) — simulação</Label>
      <Input id={'first-half-'+id} inputMode="decimal" value={splits[id]||''} placeholder="Informe o valor acordado" disabled={busy} onChange={e=>{setPlan(null);setSplits(s=>({...s,[id]:e.target.value}));}}/>
      <p className="text-sm">Bruto simulado desta quinzena: {fixed===null?'Não definido':formatCurrency(fixed)}. {state!=='effective'?'Vigência pendente de confirmação.':''}</p>
     </div>}
     <details className="text-sm"><summary>Pagamentos disponíveis ({related.filter(e=>e.eligibility==='eligible').length}) · outros registros ({related.filter(e=>e.eligibility!=='eligible').length})</summary>
      {related.map(e=><div key={e.id} className="border-t py-2 text-xs"><label className="flex gap-2 items-start"><input type="checkbox" disabled={busy||closure?.status!=='aberto'||e.eligibility!=='eligible'} checked={selected.includes(e.id)} onChange={ev=>{setPlan(null);setSelected(s=>ev.target.checked?[...s,e.id]:s.filter(x=>x!==e.id));}}/><span>Atribuir integralmente a esta quinzena</span></label><p>{e.description} — {formatCurrency(Number(e.value))} (baixas {formatCurrency(Number(e.value_paid))})</p><p>{salaryCandidateDates(e,period).map(d=>d.label+': '+dateLabel(d.date)).join(' · ')}</p><p className={e.eligibility==='eligible'?'text-green-700':'text-muted-foreground'}>{priorLabels[e.eligibility||'']||'Disponibilidade não comprovada'}</p>{e.legacy_cash&&<p className="text-amber-700">Caixa legado não conciliado: confira o comprovante antes de atribuir.</p>}</div>)}
      <p className="text-xs text-muted-foreground">Apenas registros disponíveis podem ser selecionados. Confirme se pagaram esta quinzena. Para valores parciais ou de outra quinzena, use Atribuir pagamento após o fechamento. Não gera outra baixa.</p>
     </details>
    </section>;
   })}
   {sourceValid&&unmatched.length>0&&<section className="rounded border p-3 text-sm"><strong>Produção sem vínculo salarial inequívoco</strong>{unmatched.map((g,i)=><p key={i}>{g.name}: {formatCurrency(g.total)}</p>)}</section>}
   <p className="text-xs text-muted-foreground">A confirmação integrada preserva a produção e gera apenas o saldo salarial. Pagamentos por cartão permanecem como dívida da fatura no Financeiro.</p>
   </>}
   {closure?.status==='aberto'&&data&&sourceValid&&<div className="space-y-2 border rounded-lg p-3">
    <Label htmlFor="salary-due">Vencimento do saldo salarial</Label><Input id="salary-due" type="date" disabled={busy} value={due} onChange={e=>{setPlan(null);setDue(e.target.value);}}/>
    <Button disabled={busy||!due} onClick={()=>void submit(false)}>Calcular apuração definitiva</Button>
    {plan&&<div className="space-y-2"><strong>Conferência do Core</strong>{plan.rows.map((row,i)=><p key={i} className="text-sm">{row.name}: devido {formatCurrency(Number(row.gross))} · recebido {formatCurrency(Number(row.attributed))} · saldo {formatCurrency(Number(row.remaining))}</p>)}<p>Saldo total: <strong>{formatCurrency(Number(plan.remaining))}</strong></p><Button disabled={busy} onClick={()=>{if(window.confirm('Confirmar esta apuração e gerar somente o saldo no Financeiro?'))void submit(true);}}>Confirmar → Financeiro</Button></div>}
   </div>}
   {message&&<p role="status" className="text-sm">{message}</p>}
   <Button variant="outline" disabled={busy} onClick={onClose}>Fechar apuração</Button>
  </DialogContent>
 </Dialog>;
}
