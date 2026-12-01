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

export type StockEvidenceRow={id:string;product_id:string;variant_id:string|null;quantity:number|string;location:string|null;product:{name:string;unit:string|null;is_active:boolean;is_manufactured:boolean;deleted_at:string|null}|null;variant:{product_id:string;variant_name:string;unit:string|null;is_active:boolean}|null};
export type ProductionReference={id:string;product_id:string;variant_id:string|null;quantity:number|string;status:string;occurred_at:string};
// References are coverage evidence, never a valuation of remaining stock or a realized B1 cost.
export function stockCostEvidence(stock:StockEvidenceRow[],purchases:Acquisition[],facts:ProductionReference[],cutoff:string){
 const unique=(rows:{id:string}[])=>rows.every(r=>r.id)&&new Set(rows.map(r=>r.id)).size===rows.length;
 if(!unique(stock)||!unique(purchases)||!unique(facts))throw Error('Fonte duplicada ou sem identidade.');
 const at=Date.parse(cutoff);
 if(!Number.isFinite(at))throw Error('Data de consulta inválida.');
 // Normalize time zones before using the existing acquisition reference rule.
 const normalized=purchases.map(p=>({...p,order:p.order&&{...p.order,billed_at:p.order.billed_at&&Number.isFinite(Date.parse(p.order.billed_at))?new Date(p.order.billed_at).toISOString():null}}));
 const eligibleFacts=facts.filter(f=>f.status==='confirmed'&&Number.isFinite(Number(f.quantity))&&Number(f.quantity)>0&&Number.isFinite(Date.parse(f.occurred_at))&&Date.parse(f.occurred_at)<=at);
 const rows=stock.map(row=>{
  if(row.quantity==null||!Number.isFinite(Number(row.quantity)))throw Error('Quantidade de estoque inválida.');
  const unit=row.variant_id?row.variant?.unit??row.product?.unit:row.product?.unit;
  const identityValid=Boolean(row.product&&(!row.variant_id||(row.variant&&row.variant.product_id===row.product_id)));
  const active=Boolean(identityValid&&row.product?.is_active&&!row.product.deleted_at&&(!row.variant_id||row.variant?.is_active));
  const acquisition=identityValid&&unit?acquisitionReference(normalized,row.product_id,row.variant_id,unit,new Date(at).toISOString()):null;
  const production=identityValid?eligibleFacts.filter(f=>f.product_id===row.product_id&&f.variant_id===row.variant_id):[];
  return {...row,unit,identityValid,active,acquisition,productionCount:production.length};
 }).filter(row=>Number(row.quantity)>0);
 return {rows,positive:rows.length,withAcquisition:rows.filter(r=>r.acquisition!==null).length,withProduction:rows.filter(r=>r.productionCount>0).length,withoutReference:rows.filter(r=>!r.acquisition&&!r.productionCount).length,identityOrInactive:rows.filter(r=>!r.identityValid||!r.active).length,negative:stock.filter(r=>Number(r.quantity)<0).length};
}
