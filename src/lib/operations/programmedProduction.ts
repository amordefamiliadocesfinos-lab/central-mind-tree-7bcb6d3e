import { physicalIdentityKey } from './operationalDemand';

export type ProductionOrderRow = {
  product_id: string | null;
  variant_id: string | null;
  target_quantity: number | null;
  status: string;
  items?: Array<{ product_id: string; variant_id: string | null; planned_quantity: number | null }>;
  facts?: Array<{ product_id: string; variant_id: string | null; quantity: number | null; status: string }>;
};

/** Same per-OP remaining rule used by MRP: only confirmed physical facts reduce planned quantity.
 * Group repeated item identities before subtracting facts, never subtract a fact twice.
 * Caller selects only the official production_facts flow.
 */
export function remainingProgrammedProduction(row:ProductionOrderRow):Record<string,number>{
  if(!row.product_id||!['aberto','producao'].includes(row.status))return {};
  const items=row.items?.length?row.items:[{product_id:row.product_id,variant_id:row.variant_id,planned_quantity:row.target_quantity}];
  const planned:Record<string,number>={};
  const realized:Record<string,number>={};
  for(const item of items){
    const key=physicalIdentityKey(item.product_id,item.variant_id);
    planned[key]=(planned[key]||0)+Number(item.planned_quantity||0);
  }
  for(const fact of row.facts||[]){
    if(fact.status!=='confirmed')continue;
    const key=physicalIdentityKey(fact.product_id,fact.variant_id);
    realized[key]=(realized[key]||0)+Number(fact.quantity||0);
  }
  return Object.fromEntries(Object.entries(planned).map(([key,quantity])=>[key,Math.max(0,quantity-(realized[key]||0))]));
}
export function sumProgrammedProduction(rows:ProductionOrderRow[]):Record<string,number>{
  const totals:Record<string,number>={};
  for(const row of rows)for(const [key,remaining] of Object.entries(remainingProgrammedProduction(row)))totals[key]=(totals[key]||0)+remaining;
  return totals;
}

export type ProductionPlanningOrder=ProductionOrderRow & {id:string;physical_flow_mode:string;scheduled_date:string|null};
export type ProductionPlanSnapshot={orders:ProductionPlanningOrder[];componentCount:number;readAt:string};
export type ProductionPlanObservation={kind:'unknown';reason:string}|{
  kind:'observed';programmed:number;scheduled:number;overdue:number;undated:number;scheduledDates:string[];componentCount:number;readAt:string;
};
const positive=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0;
/** Observational projection; dates are OP schedule dates, not promised completion.
 * Only finished-piece identity, no ATP, capacity or material reservation calculation.
 */
export function observeProductionPlan(productId:string,variantId:string|null,snapshot:ProductionPlanSnapshot,today:string):ProductionPlanObservation{
  const unknown=(reason:string):ProductionPlanObservation=>({kind:'unknown',reason});
  if(!Array.isArray(snapshot.orders)||!Number.isSafeInteger(snapshot.componentCount)||snapshot.componentCount<0)return unknown('Leitura de produção incompleta.');
  if(new Set(snapshot.orders.map(o=>o.id)).size!==snapshot.orders.length)return unknown('OP duplicada na leitura.');
  const key=physicalIdentityKey(productId,variantId);
  const same=(x:{product_id:string|null;variant_id:string|null})=>x.product_id===productId&&x.variant_id===variantId;
  let scheduled=0,overdue=0,undated=0;
  const dates=new Set<string>();
  for(const row of snapshot.orders){
    if(!['aberto','producao'].includes(row.status))continue;
    const items=row.items?.length?row.items:[{product_id:row.product_id,variant_id:row.variant_id,planned_quantity:row.target_quantity}];
    if(!items.some(same)&&!(row.facts||[]).some(same))continue;
    if(row.physical_flow_mode!=='production_facts'||!row.product_id||!Array.isArray(row.items)||!Array.isArray(row.facts))return unknown('OP relevante sem fluxo factual reconciliado.');
    if(!items.some(same)||items.filter(same).some(i=>!positive(i.planned_quantity))||row.facts.filter(same).some(f=>!positive(f.quantity)||!['confirmed','reversed'].includes(f.status)))return unknown('Quantidade ou identidade da OP não reconciliada.');
    const remaining=remainingProgrammedProduction(row)[key]??0;
    if(!Number.isSafeInteger(remaining)||remaining<0)return unknown('Saldo de produção inválido.');
    if(!remaining)continue;
    if(row.scheduled_date===null)undated+=remaining;
    else if(!/^\d{4}-\d{2}-\d{2}$/.test(row.scheduled_date))return unknown('Data de programação inválida.');
    else if(row.scheduled_date<today)overdue+=remaining;
    else{scheduled+=remaining;dates.add(row.scheduled_date);}
  }
  const programmed=scheduled+overdue+undated;
  if(!Number.isSafeInteger(programmed))return unknown('Quantidade programada fora do contrato físico.');
  return {kind:'observed',programmed,scheduled,overdue,undated,scheduledDates:[...dates].sort(),componentCount:snapshot.componentCount,readAt:snapshot.readAt};
}
