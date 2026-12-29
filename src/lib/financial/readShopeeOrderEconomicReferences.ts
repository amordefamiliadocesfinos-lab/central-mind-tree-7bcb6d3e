import {supabase} from '@/integrations/supabase/client';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {orderEconomicReference,type RefSources,type RefOrder,type RefEstimate} from '@/lib/economic-engine/shopeeOrderEconomicReference';
import type {ImportedShopeeItem} from '@/lib/economic-engine/shopeeOrderCommercialEvidence';
import type {EconomicRuleCandidate} from '@/lib/economic-engine/rre';
import {readOrderPresentationCosts} from './readOrderPresentationCosts';
import type {ForecastReceipt} from './shopeeReceivablesPanorama';

// Bounded batch loader, once for the visible horizon. Shared economic resolvers
// retain the calculation authority; all sources are read-only.
export async function readShopeeOrderEconomicReferences(receipts:ForecastReceipt[],signal:AbortSignal):Promise<Record<string,RefEstimate>>{
 const db=supabase as any;
 const all=(query:any)=>readFinancialPages<any>((a,b)=>query.order('id').range(a,b).abortSignal(signal),signal);
 const unique=(ids:(string|null|undefined)[])=>Array.from(new Set(ids.filter((s):s is string=>!!s)));
 const byIds=async(ids:string[],query:(chunk:string[])=>any)=>{
  const result:any[]=[];for(let i=0;i<ids.length;i+=50){signal.throwIfAborted();result.push(...await all(query(ids.slice(i,i+50))));}return result;
 };
 const idOrder=new Map(receipts.filter(r=>r.order_id&&r.channel_account_id).map(r=>[r.order_id!,r.channel_account_id!]));
 const orderIds=[...idOrder.keys()],shops=unique(receipts.map(r=>r.channel_account_id));
 if(!orderIds.length)return {};
 const [orders,items,ruleRows]=await Promise.all([
  byIds(orderIds,ids=>db.from('orders').select('id,order_date,channel,channel_account_id,total_value:total_value::text,deleted_at,marketplace_account,operational_destination',{count:'exact'}).in('id',ids)),
  byIds(orderIds,ids=>db.from('order_items').select('id,order_id,product_id,variant_id,quantity,unit_price:unit_price::text,notes,commercial_presentation_id,commercial_group_id,commercial_presentation_name,commercial_unit_label,commercial_quantity,commercial_conversion_factor,physical_unit_label',{count:'exact'}).in('order_id',ids)),
  byIds(shops,ids=>db.from('economic_rule_versions').select('id,engine_version,rule_version,channel_account_id,marketplace_product_mapping_id,effective_from,effective_to,parameters,source_summary',{count:'exact'}).eq('engine_key','shopee-economic-v2').eq('rule_key','structural-regime').eq('marketplace','shopee').eq('status','active').in('channel_account_id',ids))
 ]);
 const productIds=unique(items.map(i=>i.product_id));
 const [products,bom,processes,evidence]=await Promise.all([
  byIds(productIds,ids=>db.from('products').select('id,name,is_manufactured,variation_mode,unit,cost,is_active,deleted_at',{count:'exact'}).in('id',ids)),
  byIds(productIds,ids=>db.from('product_components').select('id,product_id,component_id,variant_id,product_variant_id,qty_per_unit,component:products!product_components_component_id_fkey(id,name,category,unit,cost),component_variant:product_variants!product_components_variant_id_fkey(id,variant_name,unit,cost_override)',{count:'exact'}).in('product_id',ids)),
  byIds(productIds,ids=>db.from('product_processes').select('id,product_id,process_id,cost_per_unit,is_active,process:processes(id,name)',{count:'exact'}).eq('is_active',true).in('product_id',ids)),
  byIds(ruleRows.map(r=>r.id),ids=>db.from('economic_rule_evidence').select('id,rule_version_id,evidence_type,source_ref,observed_from,observed_to,marketplace_product_mapping_id,is_offer_specific',{count:'exact'}).in('rule_version_id',ids))
 ]);
 const materialIds=unique([...productIds,...bom.map(r=>r.component_id)]);
 const [variants,presentations,purchases]=await Promise.all([
  byIds(materialIds,ids=>db.from('product_variants').select('id,product_id,variant_name,unit,cost_override,is_active,attributes',{count:'exact'}).in('product_id',ids)),
  byIds(materialIds,ids=>db.from('purchase_presentations').select('id,product_id,variant_id,conversion_factor,stock_unit_label,purchase_unit_label,is_active',{count:'exact'}).in('product_id',ids)),
  byIds(materialIds,ids=>db.from('purchase_order_items').select('id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,presentation_snapshot,order:purchase_orders!purchase_order_items_purchase_order_id_fkey(status,billing_status,billed_at)',{count:'exact'}).in('product_id',ids))
 ]);
 const rules:EconomicRuleCandidate[]=ruleRows.map(r=>({id:r.id,engineVersion:r.engine_version,ruleVersion:r.rule_version,channelAccountId:r.channel_account_id,offerMappingId:r.marketplace_product_mapping_id,effectiveFrom:r.effective_from,effectiveTo:r.effective_to,parameters:r.parameters,sourceSummary:r.source_summary,evidence:evidence.filter(e=>e.rule_version_id===r.id).map(e=>({id:e.id,sourceRef:e.source_ref,evidenceType:e.evidence_type,observedFrom:e.observed_from,observedTo:e.observed_to,offerMappingId:e.marketplace_product_mapping_id,isOfferSpecific:e.is_offer_specific}))}));
 const sources:RefSources={products,variants,bom,processes,purchases,packCatalog:{variants,presentations},rules,cutoff:new Date().toISOString()};
 const result:Record<string,RefEstimate>={};
 for(const o of orders as RefOrder[]){signal.throwIfAborted();if(o.channel_account_id!==idOrder.get(o.id)||o.channel!=='shopee'||o.deleted_at)continue;
  const selected=(items as ImportedShopeeItem[]).filter(i=>i.order_id===o.id);
  result[o.id]=orderEconomicReference(o,selected,sources);
 }
 // B2/B3 supplemental source is shared with the other sales channels.
 try{
  const supplemental=await readOrderPresentationCosts(orders.filter(o=>!!result[o.id]),items,products,variants,bom,sources.cutoff,signal);
  for(const [id,ref] of Object.entries(supplemental))if(result[id])Object.assign(result[id],ref);
 }catch{signal.throwIfAborted();/* Supplemental coverage unavailable; B1/B5 remain usable. */}
 return result;
}
