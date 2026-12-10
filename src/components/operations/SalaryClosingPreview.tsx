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

type Props={closings:ProductionClosing[]; initialDate:string; onClose:()=>void};
const dateLabel=(v:string)=>v.split('-').reverse().join('/');
export function SalaryClosingPreview({closings,initialDate,onClose}:Props){
 const [date,setDate]=useState(initialDate);
 const [reload,setReload]=useState(0);
 const [data,setData]=useState<{terms:SalaryTerm[];sources:SalarySource[]|null;candidates:SalaryCandidate[]}|null>(null);
 const [error,setError]=useState('');
 const [splits,setSplits]=useState<Record<string,string>>({});
 const period=salaryFortnightForDate(date);
 const matches=closings.filter(c=>c.start_date===period.sourceStart&&c.end_date===period.sourceEnd);
 const closure=matches.length===1?matches[0]:undefined;
 const closureId=closure?.id;
 const periodStart=period.sourceStart,periodEnd=period.sourceEnd;
 useEffect(()=>{
  const controller=new AbortController();const signal=controller.signal;
  setData(null);setError('');setSplits({});
  async function load(){
   try{
    // The existing admin-only RPC is the authority for salary terms.
    const termsResult=await (supabase.rpc as any)('list_financial_salary_terms');
    if(termsResult.error)throw termsResult.error;
    if(!Array.isArray(termsResult.data)||termsResult.data.length===0)throw Error('Definições salariais indisponíveis');
    const terms=termsResult.data as SalaryTerm[];
    const ids=[...new Set(terms.map(t=>t.contact_id))];
    const categories=await supabase.from('financial_categories').select('id').eq('type','pagar').ilike('name','salários');
    if(categories.error||!categories.data?.length)throw Error('Categoria Salários indisponível');
    const dateFields=['competence_date','import_transaction_date','due_date','payment_date'];
    const filter=dateFields.map(k=>'and('+k+'.gte.'+periodStart+','+k+'.lte.'+periodEnd+')').join(',');
    const [sources,candidates]=await Promise.all([
      closureId?readFinancialPages<SalarySource>((from,to)=>(supabase as any).from('production_closing_sources').select('id,employee_name,employee_user_id,total_value',{count:'exact'}).eq('closing_id',closureId).order('id').range(from,to),signal):Promise.resolve(null),
      readFinancialPages<SalaryCandidate>((from,to)=>(supabase as any).from('financial_entries').select('id,contact_id,description,value,value_paid,competence_date,import_transaction_date,due_date,payment_date,account_id',{count:'exact'}).eq('type','pagar').eq('lifecycle_status','active').in('contact_id',ids).in('category_id',categories.data!.map(c=>c.id)).or(filter).order('id').range(from,to),signal),
    ]);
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
 const sourceValid=!!closure&&!!data?.sources?.length&&Math.abs(sourceSum-Number(closure.total_value))<1e-8;
 const stateLabels={effective:'Vigência confirmada',pending:'Vigência não definida',change:'Mudança dentro da quinzena — revisar',future:'Vigência posterior à quinzena'};
 return <Dialog open onOpenChange={v=>{if(!v)onClose();}}>
  <DialogContent className="max-w-2xl max-h-[88dvh] overflow-y-auto">
   <DialogHeader><DialogTitle>Apuração salarial — prévia</DialogTitle><DialogDescription>Consulta integrada ao fechamento de Produção e aos contatos do Financeiro. Não cria obrigação, baixa ou folha paralela.</DialogDescription></DialogHeader>
   <div className="space-y-2">
    <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>setDate(salaryCivilDate())}>Quinzena atual</Button><Button size="sm" variant="outline" onClick={()=>setDate(previousSalaryFortnight(salaryCivilDate()).competenceStart)}>Última encerrada</Button><Button size="sm" variant="ghost" onClick={()=>setReload(n=>n+1)}>Atualizar</Button></div>
    <Label htmlFor="salary-preview-date">Data dentro da quinzena</Label><Input id="salary-preview-date" type="date" value={date} onChange={e=>{if(e.target.value){try{salaryFortnightForDate(e.target.value);setDate(e.target.value);}catch{}}}}/>
    <p className="text-sm">Competência: {dateLabel(period.competenceStart)} a {dateLabel(period.competenceEnd)}.</p>
    <p className="text-xs text-muted-foreground">Apontamentos: {dateLabel(periodStart)} a {dateLabel(periodEnd)}. {periodEnd>=salaryCivilDate()?'Quinzena em curso.':''}</p>
    <p className="text-sm">{matches.length>1?'Mais de um fechamento para a janela: produção não consolidada nesta prévia.':closure?'Fechamento existente: '+closure.status:'Sem fechamento exato para a janela. Produção ainda não apurada — não equivale a zero.'}</p>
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
     <p className="text-sm">Produção identificada no fechamento: {production===null?'Não apurada':formatCurrency(production)}{sourceValid&&unmatched.length>0?' (há fontes não atribuídas; valor identificado, não total definitivo)':''}{term.mode==='fixed'?' — informação operacional, não somada ao fixo.':''}</p>
     {term.mode==='fixed'&&term.monthly_amount!==null&&<div className="space-y-1">
      <p className="text-sm">Valor mensal: {formatCurrency(Number(term.monthly_amount))}</p>
      <Label htmlFor={'first-half-'+id}>Valor da primeira quinzena (R$) — simulação</Label>
      <Input id={'first-half-'+id} inputMode="decimal" value={splits[id]||''} placeholder="Informe o valor acordado" onChange={e=>setSplits(s=>({...s,[id]:e.target.value}))}/>
      <p className="text-sm">Bruto simulado desta quinzena: {fixed===null?'Não definido':formatCurrency(fixed)}. {state!=='effective'?'Vigência pendente de confirmação.':''}</p>
     </div>}
     <details className="text-sm"><summary>Lançamentos salariais existentes para conferência ({related.length})</summary>
      {related.map(e=><div key={e.id} className="border-t py-2 text-xs"><p>{e.description} — {formatCurrency(Number(e.value))} (baixas {formatCurrency(Number(e.value_paid))})</p><p>{salaryCandidateDates(e,period).map(d=>d.label+': '+dateLabel(d.date)).join(' · ')}</p></div>)}
      <p className="text-xs text-muted-foreground">São candidatos por data e contato, não pagamentos imputados. Não são descontados automaticamente.</p>
     </details>
    </section>;
   })}
   {sourceValid&&unmatched.length>0&&<section className="rounded border p-3 text-sm"><strong>Produção sem vínculo salarial inequívoco</strong>{unmatched.map((g,i)=><p key={i}>{g.name}: {formatCurrency(g.total)}</p>)}</section>}
   <p className="text-xs text-muted-foreground">A confirmação de salário fixo e a imputação de despesas existentes exigem integração da liquidação salarial. O fechamento de produção atual permanece disponível, sem alteração de seus valores.</p>
   </>}
   <Button variant="outline" onClick={onClose}>Fechar prévia</Button>
  </DialogContent>
 </Dialog>;
}
