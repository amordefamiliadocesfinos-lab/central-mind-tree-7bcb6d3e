export type ClosingEntry={id:string;type:string;value:number;value_paid:number;due_date:string;category_id:string|null;is_conciliated:boolean;payment_date:string|null};
export function reviewPeriodEntries(rows:ClosingEntry[],start:string,end:string){
 const seen=new Set<string>();let payable=0,receivable=0,uncategorized=0,unconfirmed=0,overpaid=0;
 for(const e of rows){
  if(seen.has(e.id))throw Error('Obrigação duplicada na leitura.');seen.add(e.id);
  if(e.due_date<start||e.due_date>end)continue;
  if(!['pagar','receber'].includes(e.type)||!Number.isFinite(Number(e.value))||!Number.isFinite(Number(e.value_paid)))throw Error('Obrigação inválida.');
  const remaining=Number(e.value)-Number(e.value_paid);
  if(remaining<0)overpaid++;
  if(remaining>0){if(e.type==='pagar')payable+=remaining;else receivable+=remaining;}
  if(!e.category_id)uncategorized++;
  if(Number(e.value_paid)>0&&!e.is_conciliated)unconfirmed++;
 }
 return {payable,receivable,uncategorized,unconfirmed,overpaid,count:seen.size};
}
