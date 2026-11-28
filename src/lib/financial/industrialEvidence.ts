export type Acquisition={id:string;product_id:string;variant_id:string|null;unit_price:number;conversion_factor:number;stock_unit_label:string;order:{status:string;billing_status:string;billed_at:string|null}|null};
export function acquisitionReference(rows:Acquisition[],component:string,variant:string|null,unit:string,cutoff:string){
 const eligible=rows.filter(r=>r.product_id===component&&r.variant_id===variant&&r.stock_unit_label===unit&&r.order?.status==='recebido'&&r.order.billing_status==='invoiced'&&r.order.billed_at&&r.order.billed_at<=cutoff&&Number(r.unit_price)>0&&Number(r.conversion_factor)>0&&Number.isFinite(Number(r.unit_price)/Number(r.conversion_factor)));
 eligible.sort((a,b)=>b.order!.billed_at!.localeCompare(a.order!.billed_at!));
 if(!eligible.length)return null;
 const first=eligible[0];const cost=Number(first.unit_price)/Number(first.conversion_factor);
 if(eligible.some(r=>r.order!.billed_at===first.order!.billed_at&&Number(r.unit_price)/Number(r.conversion_factor)!==cost))return null;
 return {cost,sourceId:first.id};
}
export function productionEvidence(fact:{quantity:number;status:string},consumptions:{id:string;quantity_consumed:number;quantity_applied:number|null;adjustment_status:string}[],processes:{id:string;total_value:number}[]){
 if(fact.status!=='confirmed'||!Number.isFinite(Number(fact.quantity))||Number(fact.quantity)<=0)return null;
 const unique=(rows:{id:string}[])=>new Set(rows.map(r=>r.id)).size===rows.length;
 if(!unique(consumptions)||!unique(processes))throw Error('Fonte duplicada.');
 const labor=processes.length&&processes.every(r=>r.total_value!=null&&Number.isFinite(Number(r.total_value))&&Number(r.total_value)>=0)?processes.reduce((s,r)=>s+Number(r.total_value),0):null;
 return {labor,laborPerUnit:labor===null?null:labor/Number(fact.quantity),pending:consumptions.filter(r=>r.adjustment_status!=='applied'||r.quantity_applied==null).length,consumptions:consumptions.length};
}
