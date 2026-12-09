// Read-only planning. Never a permission, approval or writer payload.
import { invoiceDatesNear } from './cardPurchaseLink.ts';
export type RegularizationLine={hash:string;description:string;date:string;type:'entrada'|'saida';amount:number|null;status:string;dueDate?:string|null;paid?:number|null;paymentDate?:string|null;conciliated?:boolean|null};
export type ExistingObligation={id:string;description:string;value:string|number;account_id:string|null;due_date:string;category_id:string|null;purchase_order_id:string|null;order_id:string|null;import_hash:string|null;import_source:string|null;value_paid:string|number;payment_date:string|null;is_conciliated:boolean|null;lifecycle_status:string;type:string};
const label=(s:string)=>s.trim().toLowerCase();
const cents=(v:string|number)=>{const s=String(v);if(!/^\d+(?:\.\d{1,2})?$/.test(s))return null;const [a,b='']=s.split('.');const n=Number(a)*100+Number(b.padEnd(2,'0'));return Number.isSafeInteger(n)?n:null;};
export function buildCardRegularizationPlan(lines:readonly RegularizationLine[],entries:readonly ExistingObligation[],accountId:string,dueDate:string){
 if(!accountId||!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)||!Number.isFinite(Date.parse(dueDate+'T00:00:00Z'))||new Date(dueDate+'T00:00:00Z').toISOString().slice(0,10)!==dueDate)throw Error('Informe o vencimento confirmado da fatura.');
 const frequencies=new Map<string,number>();for(const l of lines)frequencies.set(l.hash,(frequencies.get(l.hash)||0)+1);
 return lines.filter(l=>l.type==='saida').map(l=>{
  const base={hash:l.hash,description:l.description,sourceDate:l.date,amount:l.amount,confirmedDueDate:dueDate,previousDueDate:l.dueDate??null};
  if(l.amount===null||l.amount<=0||frequencies.get(l.hash)!==1||dueDate<l.date)return {...base,kind:'review' as const,candidates:[] as ExistingObligation[]};
  if(l.status==='found'){
   const change=l.dueDate!==dueDate;
   return {...base,kind:change?(l.paid===0&&!l.paymentDate&&l.conciliated!==true?'date' as const:'review' as const):'matched' as const,candidates:[] as ExistingObligation[]};
  }
  if(l.status!=='not_found')return {...base,kind:'review' as const,candidates:[] as ExistingObligation[]};
  // Only show unsettled candidates on this card, or unassigned purchase obligations.
  // Amount alone never proves a link, nor authorizes a write.
  const candidates=entries.filter(e=>e.type==='pagar'&&e.lifecycle_status==='active'&&(e.due_date===dueDate||!!e.purchase_order_id&&invoiceDatesNear(e.due_date,dueDate))&&cents(e.value)===l.amount&&cents(e.value_paid)===0&&!e.payment_date&&e.is_conciliated!==true&&e.order_id===null&&e.import_hash===null&&e.import_source===null&&(e.account_id===accountId||(e.account_id===null&&!!e.purchase_order_id)));
  const manual=candidates.filter(e=>e.account_id===accountId&&e.purchase_order_id===null&&label(e.description)===label(l.description)&&e.category_id!==null);
  // Other same-amount entries remain visible. Never auto-select among them.
  const kind=manual.length===1&&candidates.length===1?'manual_candidate' as const:candidates.length?'review' as const:'unmatched' as const;
  return {...base,kind,candidates};
 });
}
