import { moneyCents } from './manualMoney.ts';
import type { SalaryFortnight } from './salaryFortnight.ts';

export type SalaryTerm = { contact_id:string; contact_name:string; employee_user_id:string|null; employee_name:string|null; revision:number; mode:'fixed'|'production'; monthly_amount:number|string|null; effective_from:string|null };
export type SalarySource = { id:string; employee_name:string; employee_user_id:string|null; total_value:number|string };
export type SalaryCandidate = { eligibility?:string; source_kind?:'card'|'cash'; legacy_cash?:boolean; id:string; contact_id:string|null; description:string; value:number|string; value_paid:number|string; competence_date:string|null; import_transaction_date:string|null; due_date:string|null; payment_date:string|null; account_id:string|null };
export type SalaryTermSelection = { term:SalaryTerm; state:'effective'|'pending'|'change'|'future' };
/** Select the actual term for the whole civil competence; never activate a pending term. */
export function selectSalaryTerm(rows:SalaryTerm[],period:SalaryFortnight):SalaryTermSelection {
 const ordered=[...rows].sort((a,b)=>b.revision-a.revision);
 if(!ordered.length)throw Error('Sem definição salarial');
 const effective=ordered.filter(t=>t.effective_from!==null && t.effective_from<=period.competenceStart)
   .sort((a,b)=>b.effective_from!.localeCompare(a.effective_from!)||b.revision-a.revision)[0];
 const change=ordered.some(t=>t.effective_from!==null&&t.effective_from>period.competenceStart&&t.effective_from<=period.competenceEnd);
 if(change)return {term:effective||ordered[0],state:'change'};
 if(effective)return {term:effective,state:'effective'};
 const pending=ordered.find(t=>t.effective_from===null);
 return {term:pending||ordered[0],state:pending?'pending':'future'};
}
/** The explicit first-half input and its complement reconcile exactly to monthly cents. */
export function fixedFortnightAmount(monthly:number|string,first:string,period:SalaryFortnight):number|null {
 const month=moneyCents(monthly),a=moneyCents(first);
 if(month===null||month<=0||a===null||a>month)return null;
 return (period.competenceStart.endsWith('-01')?a:month-a)/100;
}
/** Same normalized name grouping as the existing canonical production closing.
 * A mixed or missing source identity is never attributed by name.
 */
export function salarySourceGroups(sources:SalarySource[]){
 const groups=new Map<string,{name:string;ids:Set<string>;missing:boolean;total:number;count:number}>();
 for(const s of sources){
  const key=s.employee_name.trim().toLowerCase();
  const value=Number(s.total_value);
  if(!Number.isFinite(value))throw Error('Valor de produção inválido');
  const g=groups.get(key)||{name:s.employee_name,ids:new Set<string>(),missing:false,total:0,count:0};
  if(s.employee_user_id)g.ids.add(s.employee_user_id);else g.missing=true;
  g.total+=value;g.count++;groups.set(key,g);
 }
 return [...groups.values()].map(g=>({name:g.name,employeeId:!g.missing&&g.ids.size===1?[...g.ids][0]:null,total:g.total,count:g.count}));
}
export function salaryCandidateDates(e:SalaryCandidate,period:SalaryFortnight){
 const fields=[['Uso/importação',e.import_transaction_date],['Competência',e.competence_date],['Vencimento',e.due_date],['Quitação',e.payment_date]] as const;
 return fields.filter(([,d])=>d!==null&&d>=period.sourceStart&&d<=period.sourceEnd).map(([label,d])=>({label,date:d!}));
}
