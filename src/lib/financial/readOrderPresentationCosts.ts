// Shared read-only B2/B3 batch reader. Canonical presentation scope and
// configuration resolution remain in the existing economic engine.
import {supabase} from '@/integrations/supabase/client';
import {readFinancialPages} from './readFinancialPages';
import {orderB2B3Reference,type B2B3Reference} from '@/lib/economic-engine/shopeeOrderB2B3Reference';
import {singleShopeeOfferKey,partitionEconomicOffers} from '@/lib/economic-engine/channelOfferPresentation';
import {acquisitionReference} from './industrialEvidence';
import {PREPARATION_PRINT_ENGINE,PREPARATION_PRINT_RULE,resolvePrintReference,currentPrintDate} from '@/lib/economic-engine/presentationDefaults';
import {catalogCostCandidates} from '@/lib/economic-engine/costReference';
import type {EconomicConfiguration,EconomicConfigurationLine} from '@/lib/economic-engine/configuration';
import type {SeparationSourceItem} from '@/lib/orders/separationDisplay';
export type PresentationReference={b2b3:B2B3Reference;presentationProductName:string|null};
export async function readOrderPresentationCosts(orders:any[],items:any[],products:any[],variants:any[],bom:any[],cutoff:string,signal:AbortSignal):Promise<Record<string,PresentationReference>>{
 const db=supabase as any;
 const all=(query:any)=>readFinancialPages<any>((a,b)=>query.order('id').range(a,b).abortSignal(signal),signal);
 const unique=(ids:(string|null|undefined)[])=>Array.from(new Set(ids.filter((s):s is string=>!!s)));
 const byIds=async(ids:string[],query:(chunk:string[])=>any)=>{const result:any[]=[];for(let i=0;i<ids.length;i+=50){signal.throwIfAborted();result.push(...await all(query(ids.slice(i,i+50))));}return result;};
 const orderIds=unique(orders.map(o=>o.id)),productIds=unique(items.map(i=>i.product_id));
 const result:Record<string,PresentationReference>={};
  const prepared=items.map(i=>({...i,quantity:Number(i.quantity),product:products.find(p=>p.id===i.product_id),variant:variants.find(v=>v.id===i.variant_id)})) as (SeparationSourceItem&{order_id:string})[];
  const mappingIds=unique(orders.flatMap(o=>(partitionEconomicOffers(prepared.filter(i=>i.order_id===o.id),o.channel)??[]).map(g=>singleShopeeOfferKey(g.items)?.mappingId)));
  const [maps,mapLines,catalog,configRows,observations]=await Promise.all([
   byIds(mappingIds,ids=>db.from('marketplace_product_mappings').select('id,marketplace,marketplace_account,channel_account_id,product_id,variant_id,physical_multiplier',{count:'exact'}).eq('marketplace','shopee').in('id',ids)),
   byIds(mappingIds,ids=>db.from('marketplace_product_mapping_items').select('id,mapping_id,product_id,variant_id,physical_multiplier,position',{count:'exact'}).in('mapping_id',ids)),
   byIds(productIds,ids=>db.from('commercial_presentations').select('id,product_id,variant_id,name,commercial_unit_label,conversion_factor,is_active,composition_mode,components:commercial_presentation_components(product_id,variant_id,quantity)',{count:'exact'}).eq('is_active',true).in('product_id',ids)),
   byIds(productIds,ids=>db.from('economic_cost_configurations').select('id,block,product_id,variant_id,commercial_presentation_id,code,name,is_zero_confirmed,notes',{count:'exact'}).eq('is_active',true).in('block',['B2','B3']).in('product_id',ids)),
   byIds(orderIds,ids=>db.from('order_preparation_observations').select('id,order_id,revision,observed_at,volume_count,preparation_seconds,materials,notes',{count:'exact'}).in('order_id',ids))
  ]);
  const lines=await byIds(configRows.map(c=>c.id),ids=>db.from('economic_cost_configuration_components').select('id,configuration_id,component_product_id,component_variant_id,subcategory,quantity,incidence,component:products!economic_cost_configuration_component_component_product_id_fkey(id,name,unit,cost,is_active,variation_mode),component_variant:product_variants!economic_cost_configuration_component_component_variant_id_fkey(id,variant_name,unit,cost_override,is_active,product_id)',{count:'exact'}).in('configuration_id',ids));
  const additionalIds=unique([...lines.map(l=>l.component_product_id),...observations.flatMap(o=>Array.isArray(o.materials)?o.materials.map((m:any)=>m.product_id):[])]);
  const acquisitionRows=await byIds(additionalIds,ids=>db.from('purchase_order_items').select('id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,presentation_snapshot,order:purchase_orders!purchase_order_items_purchase_order_id_fkey(status,billing_status,billed_at)',{count:'exact'}).in('product_id',ids));
  const configurations:EconomicConfiguration[]=configRows.map(c=>({id:c.id,block:c.block,productId:c.product_id,variantId:c.variant_id,commercialPresentationId:c.commercial_presentation_id,code:c.code,name:c.name,isZeroConfirmed:c.is_zero_confirmed,notes:c.notes}));
  const lineMap:Record<string,EconomicConfigurationLine[]>={};
  for(const l of lines){
   const p=l.component,v=l.component_variant;
   const valid=p?.is_active&&p.id===l.component_product_id&&(l.component_variant_id?p.variation_mode==='variacoes_fisicas'&&v?.is_active&&v.id===l.component_variant_id&&v.product_id===p.id:p.variation_mode==='sem_variacao');
   const unit=valid?v?.unit??p?.unit??null:null;
   const ref=unit?acquisitionReference(acquisitionRows,l.component_product_id,l.component_variant_id,unit,cutoff):null;
   (lineMap[l.configuration_id]??=[]).push({id:l.id,componentProductId:l.component_product_id,componentVariantId:l.component_variant_id,componentName:p?.name??'Componente',componentVariantName:v?.variant_name??null,quantity:Number(l.quantity),incidence:l.incidence,subcategory:l.subcategory,unit,latestPurchase:ref?{source:'latest_purchase',unitCost:ref.cost,sourceId:ref.sourceId}:null,...catalogCostCandidates({productId:l.component_product_id,variantId:l.component_variant_id,unit,masterUnit:p?.unit,masterCost:p?.cost,variantCost:v?.cost_override})});
  }
  // The same current managerial reference as Separation; a failed supplemental
  // policy read leaves ink pending, without erasing physical costs.
  const printPolicies=await all(db.from('economic_rule_versions').select('id,rule_version,effective_from,effective_to,parameters',{count:'exact'}).eq('engine_key',PREPARATION_PRINT_ENGINE).eq('rule_key',PREPARATION_PRINT_RULE).eq('marketplace','all').eq('status','active')).catch(()=>[]);
  signal.throwIfAborted();
  const printReference=resolvePrintReference(printPolicies,currentPrintDate());
  const mappings=maps.map(m=>({...m,components:mapLines.filter(l=>l.mapping_id===m.id)}));
  for(const o of orders){

   const selected=prepared.filter(i=>i.order_id===o.id);
   const identity=(p:string,v:string|null|undefined)=>p+':'+(v??'base');
   const b1Materials=new Set([...selected.map(i=>identity(i.product_id,i.variant_id)),...bom.filter(b=>selected.some(i=>i.product_id===b.product_id&&(b.product_variant_id===null||b.product_variant_id===i.variant_id))).map(b=>identity(b.component_id,b.variant_id))]);
   const b2b3=orderB2B3Reference(o,selected,{mappings,presentations:catalog.map(p=>({...p,components:p.components??[]})),configurations,lines:lineMap,observations,purchases:acquisitionRows,b1Materials,printReference});
   result[o.id]={b2b3,presentationProductName:products.find(p=>p.id===b2b3.singlePresentation?.productId)?.name??null};
  }

 return result;
}
