// Read-only use of the existing B1 engine. Physical quantities and identity
// must be explicit; no per-component revenue assignment or new cost policy.
import {supabase} from '@/integrations/supabase/client';
import {readFinancialPages} from './readFinancialPages';
import {resolveB1Evidence} from '@/lib/economic-engine/b1Evidence';
import {normalizeB1ForOrder} from '@/lib/economic-engine/snapshot';
import {resolveCostReference,catalogCostCandidates} from '@/lib/economic-engine/costReference';
import {acquisitionReference} from './industrialEvidence';
import type {EconomicComponent} from '@/lib/economic-engine/domain';
import {readOrderPresentationCosts,type PresentationReference} from './readOrderPresentationCosts';
export type B1Reference={cents:number|null;complete:boolean;lines:number;covered:number}&Partial<PresentationReference>;
export async function readMultichannelB1(orderIds:string[],signal:AbortSignal):Promise<Record<string,B1Reference>>{
 const db=supabase as any;
 const all=(query:any)=>readFinancialPages<any>((a,b)=>query.order('id').range(a,b).abortSignal(signal),signal);
 const unique=(ids:(string|null|undefined)[])=>[...new Set(ids.filter((id):id is string=>!!id))];
 const byIds=async(ids:string[],query:(ids:string[])=>any)=>{
  const rows:any[]=[];for(let i=0;i<ids.length;i+=50){signal.throwIfAborted();rows.push(...await all(query(ids.slice(i,i+50))));}return rows;
 };
 const [orders,items]=await Promise.all([
  byIds(unique(orderIds),ids=>db.from('orders').select('id,channel,channel_account_id,marketplace_account,operational_destination,deleted_at',{count:'exact'}).in('id',ids).is('deleted_at',null)),
  byIds(unique(orderIds),ids=>db.from('order_items').select('id,order_id,product_id,variant_id,quantity,unit_price,notes,commercial_presentation_id,commercial_group_id,commercial_presentation_name,commercial_unit_label,physical_unit_label,commercial_quantity,commercial_conversion_factor',{count:'exact'}).in('order_id',ids))
 ]);
 const productIds=unique(items.map(i=>i.product_id));
 const [products,bom,processes]=await Promise.all([
  byIds(productIds,ids=>db.from('products').select('id,name,is_manufactured,variation_mode,unit,cost,is_active,deleted_at',{count:'exact'}).in('id',ids)),
  byIds(productIds,ids=>db.from('product_components').select('id,product_id,component_id,variant_id,product_variant_id,qty_per_unit,component:products!product_components_component_id_fkey(id,name,category,unit,cost),component_variant:product_variants!product_components_variant_id_fkey(id,variant_name,unit,cost_override)',{count:'exact'}).in('product_id',ids)),
  byIds(productIds,ids=>db.from('product_processes').select('id,product_id,process_id,cost_per_unit,is_active,process:processes(id,name)',{count:'exact'}).eq('is_active',true).in('product_id',ids))
 ]);
 const materials=unique([...productIds,...bom.map(b=>b.component_id)]);
 const [variants,presentations,purchases]=await Promise.all([
  byIds(materials,ids=>db.from('product_variants').select('id,product_id,variant_name,unit,cost_override,is_active,attributes',{count:'exact'}).in('product_id',ids)),
  byIds(materials,ids=>db.from('purchase_presentations').select('id,product_id,variant_id,conversion_factor,stock_unit_label,purchase_unit_label,is_active',{count:'exact'}).in('product_id',ids)),
  byIds(materials,ids=>db.from('purchase_order_items').select('id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,presentation_snapshot,order:purchase_orders!purchase_order_items_purchase_order_id_fkey(status,billing_status,billed_at)',{count:'exact'}).in('product_id',ids))
 ]);
 const cutoff=new Date().toISOString(),result:Record<string,B1Reference>={};
 const known=(x:EconomicComponent)=>x.knowledgeState==='KNOWN'&&x.amount!==null&&['APPLICABLE_WITH_VALUE','PROVEN_ZERO'].includes(x.costState);
 for(const id of unique(orders.map(o=>o.id))){
  const selected=items.filter(i=>i.order_id===id);let amount=0,covered=0,complete=selected.length>0;
  for(const i of selected){
   const p=products.find(x=>x.id===i.product_id),v=i.variant_id?variants.find(x=>x.id===i.variant_id):null,unit=v?.unit??p?.unit,qty=Number(i.quantity);
   const valid=!!p&&p.is_active&&!p.deleted_at&&!!unit&&i.physical_unit_label===unit&&Number.isFinite(qty)&&qty>0&&
    (i.variant_id?p.variation_mode==='variacoes_fisicas'&&!!v&&v.is_active&&v.product_id===p.id:p.variation_mode==='sem_variacao')&&
    (i.commercial_quantity==null&&i.commercial_conversion_factor==null||Number(i.commercial_quantity)>0&&Number(i.commercial_conversion_factor)>0&&Math.abs(Number(i.commercial_quantity)*Number(i.commercial_conversion_factor)-qty)<0.0000001);
   if(!valid){complete=false;continue;}
   if(p.is_manufactured){
    const b1=resolveB1Evidence({productId:p.id,variantId:i.variant_id,bom:bom.filter(x=>x.product_id===p.id),processes:processes.filter(x=>x.product_id===p.id),purchases,cutoff,lossMode:'unknown',packCatalog:{variants,presentations}});
    const cs=normalizeB1ForOrder(b1.components,qty),k=cs.filter(known);
    if(!k.length||!cs.every(x=>known(x)||x.costState==='NOT_APPLICABLE'))complete=false;
    if(k.length){covered++;amount+=k.reduce((n,x)=>n+(x.amount??0),0);}
   }else{
    const ref=acquisitionReference(purchases,p.id,i.variant_id,unit,cutoff);
    const rc=resolveCostReference({latestPurchase:ref?{source:'latest_purchase',unitCost:ref.cost,sourceId:ref.sourceId}:null,...catalogCostCandidates({productId:p.id,variantId:i.variant_id,unit,masterUnit:p.unit,masterCost:p.cost,variantCost:v?.cost_override})});
    if(rc.unitCost===null||!['latest_purchase','variant_override'].includes(rc.source)){complete=false;continue;}
    covered++;amount+=rc.unitCost*qty;
   }
  }
  const n=Math.round((amount+Number.EPSILON)*100);
  result[id]={cents:covered>0&&Number.isSafeInteger(n)?n:null,complete:complete&&covered===selected.length,lines:selected.length,covered};
 }
 try{
  const supplemental=await readOrderPresentationCosts(orders.filter(o=>!!result[o.id]),items,products,variants,bom,cutoff,signal);
  for(const [id,ref] of Object.entries(supplemental))if(result[id])Object.assign(result[id],ref);
 }catch{signal.throwIfAborted();/* B1 remains available when B2/B3 cannot be read. */}
 return result;
}
