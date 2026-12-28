// Monthly management reference; never ledger postings or realized margin.
export const B8_SALARY_CATEGORY='968a3ee4-1f8e-46ca-8313-edebdfaf2021';
export type StructuralPolicy={categoryIds:string[];driver:'commercial_revenue'};
export type StructuralCategory={id:string;name:string;is_active:boolean};
export type MonthlyExpense={id:string;category_id:string|null;value:unknown;competence_date:string|null;due_date:string|null;order_id:string|null;purchase_order_id:string|null;external_freight_purchase_order_id:string|null;notes:string|null};
export type SalaryLink={id:string;financial_entry_id:string;salary_attributed_value:unknown};
export type RevenueOrder={id:string;reference:string;channel:string;account:string;revenueCents:number|null;source:string};
export const structuralReservedNames=['fornecedores','transporte','deslocamento para expedição','impostos'];
export function isStructuralOption(category:StructuralCategory){return category.is_active&&!structuralReservedNames.includes(category.name.trim().toLocaleLowerCase('pt-BR'));}
export function validateStructuralPolicy(value:unknown):value is StructuralPolicy{
 if(!value||typeof value!=='object')return false;
 const p=value as StructuralPolicy;
 return p.driver==='commercial_revenue'&&Array.isArray(p.categoryIds)&&p.categoryIds.length>0&&p.categoryIds.length<=120&&new Set(p.categoryIds).size===p.categoryIds.length&&p.categoryIds.every(v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v));
}
export function moneyCents(v:unknown):number|null{
 if(typeof v!=='number'&&typeof v!=='string')return null;
 const m=/^(\d+)(?:\.(\d+))?$/.exec(String(v).trim());
 if(!m)return null;
 const f=m[2]??'';
 if(f.slice(2).replace(/0/g,''))return null;
 const cents=BigInt(m[1])*100n+BigInt((f+'00').slice(0,2));
 return cents<=BigInt(Number.MAX_SAFE_INTEGER)?Number(cents):null;
}
const sum=(values:number[])=>{const n=values.reduce((a,b)=>a+b,0);if(!Number.isSafeInteger(n))throw Error('Subtotal fora do limite seguro.');return n;};
const unique=(rows:readonly {id:string}[])=>{if(rows.some(r=>!r.id)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Origem duplicada ou ausente.');};
export function structuralExpensePool(expenses:MonthlyExpense[],categories:StructuralCategory[],policy:StructuralPolicy,links:Set<string>,salaryLinks:SalaryLink[],period:{start:string;end:string}){
 unique(expenses);unique(categories);unique(salaryLinks);
 if(!validateStructuralPolicy(policy))throw Error('Política estrutural inválida.');
 const categoryById=new Map(categories.map(c=>[c.id,c]));
 const salaryByEntry=new Map<string,SalaryLink[]>();
 for(const l of salaryLinks){const a=salaryByEntry.get(l.financial_entry_id)??[];a.push(l);salaryByEntry.set(l.financial_entry_id,a);}
 const rows=expenses.map(e=>{
  const category=e.category_id?categoryById.get(e.category_id):null;
  const name=category?.name??'Sem categoria';
  const selected=!!e.category_id&&policy.categoryIds.includes(e.category_id);
  const salary=e.category_id===B8_SALARY_CATEGORY;
  const compet=e.competence_date!==null&&e.competence_date>=period.start&&e.competence_date<period.end;
  const missingCompetence=e.competence_date===null&&e.due_date!==null&&e.due_date>=period.start&&e.due_date<period.end;
  const cents=moneyCents(e.value);
  const salaryFacts=salaryByEntry.get(e.id)??[];
  const amounts=salaryFacts.map(f=>moneyCents(f.salary_attributed_value));
  const attributed=amounts.every(v=>v!==null)?sum(amounts as number[]):null;
  const direct=!!(e.order_id||e.purchase_order_id||e.external_freight_purchase_order_id||links.has(e.id)||/FIN-F17:order-logistics|FIN-E3:transfer:/i.test(e.notes??''));
  let status:'eligible'|'missing_competence'|'already_attributed'|'salary_review'|'outside'|'invalid'='outside';
  if((selected||salary)&&(compet||missingCompetence)){
   if(cents===null||!category)status='invalid';
   else if(direct)status='already_attributed';
   else if(salaryFacts.length)status=attributed===null||attributed>cents?'invalid':'already_attributed';
   else if(missingCompetence)status='missing_competence';
   else if(salary&&!selected)status='salary_review';
   else if(selected&&!structuralReservedNames.includes(category.name.trim().toLocaleLowerCase('pt-BR')))status='eligible';
   else if(selected)status='invalid';
  }
  return {id:e.id,categoryId:e.category_id,name,cents,competence:e.competence_date,status,salary,hasSalaryLink:salaryFacts.length>0,attributed:salaryFacts.length?attributed:0};
 });
 const eligible=rows.filter(e=>e.status==='eligible');
 const invalid=rows.some(e=>e.status==='invalid')||policy.categoryIds.some(id=>!categoryById.has(id));
 const total=eligible.length&&!invalid?sum(eligible.map(x=>x.cents!)):null;
 const missing=rows.filter(e=>e.status==='missing_competence');
 return {rows,total,eligible:eligible.length,missingCompetence:sum(missing.map(x=>x.cents??0)),missingCount:missing.length,invalid,
  salaryAlreadyAttributed:sum(rows.filter(r=>r.salary&&r.competence!==null&&r.competence>=period.start&&r.competence<period.end&&r.status==='already_attributed').map(r=>r.attributed??0)),
  salaryAwaitingReview:sum(rows.filter(r=>r.salary&&r.competence!==null&&r.competence>=period.start&&r.competence<period.end&&(r.status==='salary_review'||(r.status==='already_attributed'&&r.hasSalaryLink))).map(r=>Math.max(0,(r.cents??0)-(r.attributed??0))))};
}
// Exact cent distribution by largest remainder; known orders must never absorb the
// shares of orders without a comparable revenue source.
export function allocateMonthlyStructure(totalCents:number|null,orders:RevenueOrder[]){
 unique(orders);
 const valid=orders.every(o=>o.revenueCents===null||(Number.isSafeInteger(o.revenueCents)&&o.revenueCents>0));
 if(!valid)throw Error('Receita comercial inválida.');
 const known=orders.filter(o=>o.revenueCents!==null);
 const denominator=sum(known.map(o=>o.revenueCents!));
 const complete=orders.length>0&&known.length===orders.length&&denominator>0;
 const allocations=new Map<string,number>();
 if(totalCents!==null&&Number.isSafeInteger(totalCents)&&totalCents>=0&&complete){
  const d=BigInt(denominator),pool=BigInt(totalCents);
  const calculated=known.map(o=>{const n=pool*BigInt(o.revenueCents!);return {id:o.id,cents:Number(n/d),rest:n%d};}).sort((a,b)=>a.rest===b.rest?a.id.localeCompare(b.id):a.rest>b.rest?-1:1);
  const residual=totalCents-sum(calculated.map(x=>x.cents));calculated.forEach((r,i)=>allocations.set(r.id,r.cents+(i<residual?1:0)));
 }
 const rows=orders.map(o=>({...o,amountCents:allocations.get(o.id)??null}));
 const allocated=allocations.size?sum([...allocations.values()]):null;
 return {rows,knownCount:known.length,pendingCount:orders.length-known.length,knownRevenue:known.length?denominator:null,complete,allocated,pending:totalCents===null?null:totalCents-(allocated??0)};
}
export function directRevenue(order:{total_value:unknown;shipping_amount?:unknown;discount_amount?:unknown;sale_origin:string|null},items:{quantity:unknown;commercial_quantity:unknown;unit_price:unknown}[]){
 if(order.sale_origin!=='crm_inbox'||!items.length)return null;
 const total=moneyCents(order.total_value),shipping=moneyCents(order.shipping_amount),discount=moneyCents(order.discount_amount);
 if(total===null||shipping===null||discount===null||total<=shipping)return null;
 // Verified writer create_unified_sale uses commercial_quantity preferentially.
 let merchandise=0;
 for(const item of items){if(item.quantity===null||item.unit_price===null)return null;const qty=Number(item.commercial_quantity??item.quantity),price=Number(item.unit_price);if(!Number.isFinite(qty)||qty<=0||!Number.isFinite(price)||price<0)return null;merchandise+=qty*price;}
 const gross=Math.round(merchandise*100);
 if(!Number.isSafeInteger(gross)||gross<=0||gross-discount+shipping!==total)return null;
 return total-shipping;
}

// Reuse FIN's explicit loss marker, not unpaid status as a proxy for no sale.
export function classifyStructuralLoss(paymentStatus:string|null,receivables:{lifecycle_status:string;cancelled_reason:string|null;value_paid:unknown}[],hasLinkedFinancial:boolean){
 const loss=receivables.filter(r=>r.lifecycle_status==='cancelled'&&/avaria/i.test(r.cancelled_reason??''));
 if(!loss.length)return 'normal';
 if(paymentStatus==='pago'||paymentStatus==='parcial'||hasLinkedFinancial||receivables.some(r=>r.lifecycle_status==='active')||loss.some(r=>moneyCents(r.value_paid)!==0))return 'pending';
 return 'no_charge';
}

export type SalaryCostReference={closing_id:string;competence_start:string;contact_id:string|null;name:string;mode:string;gross:unknown;settled_source:unknown;process_reference:unknown;source_count:number;conflict:boolean};
export type SalaryTerm={contact_id:string;contact_name:string;revision:number;mode:string;monthly_amount:unknown;effective_from:string|null};
// Operational process values are management references, not extra payroll.
// Allocate at most the fixed remuneration; absent measurement use the structure provisionally.
export function salaryCostReference(facts:SalaryCostReference[],terms:SalaryTerm[],period:{start:string;end:string}){
 const keys=facts.map(f=>f.closing_id+'|'+f.contact_id);
 if(new Set(keys).size!==keys.length)throw Error('Folha com origem duplicada.');
 const rows=facts.map(f=>{
  const gross=moneyCents(f.gross),linked=moneyCents(f.settled_source),reference=moneyCents(f.process_reference);
  const valid=!f.conflict&&!!f.contact_id&&f.competence_start>=period.start&&f.competence_start<period.end&&gross!==null&&linked===gross&&reference!==null&&Number.isSafeInteger(f.source_count)&&f.source_count>=0&&['fixed','production'].includes(f.mode);
  const operational=valid&&f.mode==='fixed'?Math.min(gross!,reference!):null;
  const structure=operational!==null?gross!-operational:null;
  return {...f,grossCents:gross,referenceCents:reference,operational,structure,valid,excess:valid&&f.mode==='fixed'?Math.max(0,reference!-gross!):0};
 });
 const active=new Map<string,SalaryTerm[]>();
 for(const t of terms){if(t.effective_from&&t.effective_from<period.end){const a=active.get(t.contact_id)??[];a.push(t);active.set(t.contact_id,a);}}
 const forecast=[...active.values()].flatMap(list=>{
  const ordered=list.sort((a,b)=>(b.effective_from??'').localeCompare(a.effective_from??'')||b.revision-a.revision);
  const atStart=ordered.find(t=>t.effective_from!<=period.start),last=ordered[0];
  if(atStart?.mode!=='fixed'&&last.mode!=='fixed')return [];
  const consistent=atStart?.mode==='fixed'&&last.mode==='fixed'&&atStart.monthly_amount!==null&&moneyCents(atStart.monthly_amount)===moneyCents(last.monthly_amount)&&!ordered.some(t=>t.effective_from!>period.start&&(t.mode!=='fixed'||moneyCents(t.monthly_amount)!==moneyCents(atStart.monthly_amount)));
  return [{id:last.contact_id,name:last.contact_name,cents:consistent?moneyCents(last.monthly_amount):null}];
 });
 const fixed=rows.filter(r=>r.mode==='fixed'),validFixed=fixed.filter(r=>r.valid);
 return {rows,forecast,forecastTotal:forecast.length&&forecast.every(f=>f.cents!==null)?sum(forecast.map(f=>f.cents!)):null,
  confirmedFixed:sum(validFixed.map(r=>r.grossCents!)),operational:sum(validFixed.map(r=>r.operational!)),structure:sum(validFixed.map(r=>r.structure!)),
  production:sum(rows.filter(r=>r.valid&&r.mode==='production').map(r=>r.grossCents!)),
  excess:sum(validFixed.map(r=>r.excess)),pending:rows.filter(r=>!r.valid).length,hasFixed:validFixed.length>0};
}
export function includeSalaryInStructure(pool:ReturnType<typeof structuralExpensePool>, salary:ReturnType<typeof salaryCostReference>){
 const total=pool.invalid||salary.pending?null:pool.total!==null||salary.hasFixed?sum([pool.total??0,salary.structure]):null;
 return {...pool,total,nonPayrollTotal:pool.total,salary};
}
