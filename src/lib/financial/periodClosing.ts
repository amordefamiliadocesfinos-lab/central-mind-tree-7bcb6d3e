import {settledPrincipal} from './supplierCredit.ts';
export type ClosingEntry={id:string;type:string;value:number;value_paid:number;value_supplier_credit?:number|string|null;value_historical_settlement?:number|string|null;due_date:string;category_id:string|null;is_conciliated:boolean;payment_date:string|null;description?:string;notes?:string|null;order_id?:string|null;purchase_order_id?:string|null;contact_id?:string|null;production_origin?:{closing_id:string}|null};
export type ClosingIssue='uncategorized'|'unconfirmed'|'overpaid';
export const closingIssueLabels:Record<ClosingIssue,string>={uncategorized:'Sem categoria',unconfirmed:'Pagamento sem marca de conciliação',overpaid:'Pago acima do valor'};
export function reviewPeriodEntries(rows:ClosingEntry[],start:string,end:string){
 const seen=new Set<string>();let payable=0,receivable=0,uncategorized=0,unconfirmed=0,overpaid=0;
 const findings:{entry:ClosingEntry;issues:ClosingIssue[]}[]=[];
 const logistics:typeof findings=[];
 for(const e of rows){
  if(seen.has(e.id))throw Error('Obrigação duplicada na leitura.');seen.add(e.id);
  if(e.due_date<start||e.due_date>end)continue;
  if(!['pagar','receber'].includes(e.type)||!Number.isFinite(Number(e.value))||!Number.isFinite(Number(e.value_paid)))throw Error('Obrigação inválida.');
  const remaining=Number(e.value)-settledPrincipal(e);
  const issues:ClosingIssue[]=[];
  if(remaining<0){overpaid++;issues.push('overpaid');}
  if(remaining>0){if(e.type==='pagar')payable+=remaining;else receivable+=remaining;}
  if(!e.category_id){uncategorized++;issues.push('uncategorized');}
  if(Number(e.value_paid)>0&&!e.is_conciliated){unconfirmed++;issues.push('unconfirmed');}
  if(issues.length)findings.push({entry:e,issues});
  // Same existing FIN-F17 marker as the order logistics writer. A marker is not proof of a paid cost.
  if(e.notes?.toLowerCase().includes('fin-f17:order-logistics'))logistics.push({entry:e,issues});
 }
 findings.sort((a,b)=>a.entry.due_date.localeCompare(b.entry.due_date)||a.entry.id.localeCompare(b.entry.id));
 logistics.sort((a,b)=>a.entry.due_date.localeCompare(b.entry.due_date)||a.entry.id.localeCompare(b.entry.id));
 return {payable,receivable,uncategorized,unconfirmed,overpaid,count:seen.size,findings,logistics};
}
export function filterClosingFindings(findings:ReturnType<typeof reviewPeriodEntries>['findings'],issue:ClosingIssue|'all'){
 return issue==='all'?findings:findings.filter(f=>f.issues.includes(issue));
}
