import {acquisitionReference,massPackReference,type Acquisition,type MassVariant,type ConsumptionCostLine,type IntermediateBatchEvidence} from '../financial/industrialEvidence';
import {catalogCostCandidates,resolveCostReference} from './costReference';
import {recipeReadiness,normalizedRecipeQuantity,type LitreConversion,type RecipeItemEvidence} from './recipeReadiness';

export type BatchCostItem=RecipeItemEvidence & {
 component?: (NonNullable<RecipeItemEvidence['component']>&{cost:number|string|null;is_manufactured:boolean;is_intermediate:boolean;deleted_at?:string|null})|null;
 variant?: (NonNullable<RecipeItemEvidence['variant']>&{cost_override:number|string|null})|null;
};
type ProjectionLine={id:string;label:string;qty:number;unit:string;source:'purchase'|'mass_purchase'|'variant_estimate'|'product_estimate'|'missing';unitCost:number|null;amount:number|null;sourceIds:string[]; conversion?:LitreConversion; recipeQty?:number; recipeUnit?:string};
/** Scenario of standard recipe quantities only. Never a production fact, stock valuation,
 * realized cost or output yield. The current catalog is explicitly only an estimate. */
export function batchCostProjection(items:BatchCostItem[],purchases:Acquisition[],variants:MassVariant[],cutoff:string){
 const readiness=recipeReadiness(items);
 const valid=readiness.ready&&Number.isFinite(Date.parse(cutoff))&&new Set(purchases.map(p=>p.id)).size===purchases.length;
 const lines:ProjectionLine[]=valid?items.filter(i=>Number(i.qty)>0).map(i=>{
  const normalized=normalizedRecipeQuantity(i)!;
  const basis={id:i.id,label:i.component_label,qty:normalized.qty,unit:normalized.unit,...(normalized.conversion?{conversion:normalized.conversion,recipeQty:Number(i.qty),recipeUnit:i.unit!}:{})};
  const missing:ProjectionLine={...basis,source:'missing',unitCost:null,amount:null,sourceIds:[]};
  // A manufactured intermediate needs its own cost/yield evidence, not a purchased-material proxy.
  if(!i.component||i.component.deleted_at||i.component.is_manufactured||i.component.is_intermediate)return missing;
  const direct=acquisitionReference(purchases,i.component_product_id!,i.component_variant_id,basis.unit,cutoff);
  const mass=massPackReference(purchases,variants,i.component_product_id!,i.component_variant_id,basis.unit,cutoff);
  const useMass=mass&&(!direct||Date.parse(mass.billedAt)>Date.parse(purchases.find(p=>p.id===direct.sourceId)?.order?.billed_at??''));
  const ref=useMass?mass:direct;
  const resolved=resolveCostReference({
   latestPurchase:ref?{source:'latest_purchase',unitCost:ref.cost,sourceId:ref.sourceId}:null,
   ...catalogCostCandidates({productId:i.component_product_id!,variantId:i.component_variant_id,unit:basis.unit,masterUnit:i.component.unit,masterCost:i.component.cost,variantCost:i.variant?.cost_override})
  });
  if(resolved.unitCost===null)return missing;
  const amount=basis.qty*resolved.unitCost;
  if(!Number.isFinite(amount)||amount<=0)return missing;
  const source=resolved.source==='latest_purchase'?(useMass?'mass_purchase':'purchase'):resolved.source==='variant_override'?'variant_estimate':resolved.source==='product_cost'?'product_estimate':'missing';
  return {...basis,source,unitCost:resolved.unitCost,amount,sourceIds:useMass?mass.sourceIds:resolved.sourceId?[resolved.sourceId]:[]};
 }):[];
 const known=lines.filter(l=>l.amount!==null);
 const documented=known.filter(l=>l.source==='purchase'||l.source==='mass_purchase');
 const estimates=known.filter(l=>l.source==='product_estimate'||l.source==='variant_estimate');
 const subtotal=(rows:ProjectionLine[])=>rows.length?rows.reduce((n,l)=>n+l.amount!,0):null;
 const complete=valid&&lines.length>0&&known.length===lines.length;
 return {readiness,valid,lines,documentedCount:documented.length,estimateCount:estimates.length,documentedSubtotal:subtotal(documented),estimateSubtotal:subtotal(estimates),projectedTotal:complete?subtotal(known):null,missingCount:valid?lines.length-known.length:readiness.positiveLines,complete};
}

export type AppliedCostCatalogLine=ConsumptionCostLine & {
 component: (NonNullable<ConsumptionCostLine['component']>&{id:string;unit:string|null;cost:number|string|null;is_active:boolean;deleted_at:string|null})|null;
 variant: (NonNullable<ConsumptionCostLine['variant']>&{id:string;unit:string|null;cost_override:number|string|null;is_active:boolean})|null;
};
/** Current catalog estimate for an already confirmed batch, separate from acquisition evidence.
 * A pending, mismatched or internally manufactured component never becomes an estimate here. */
export function batchAppliedCostProjection(batch:IntermediateBatchEvidence, catalog:AppliedCostCatalogLine[]){
 const costs=batch.costs;
 if(batch.status!=='confirmed'||!batch.batch_recipe_id||batch.output_unit_snapshot!=='g'||!Number.isFinite(Number(batch.quantity))||Number(batch.quantity)<=0||!costs?.lines.length||costs.pending||costs.lines.some(l=>l.kind!=='material'||!l.validApplied)||new Set(catalog.map(c=>c.id)).size!==catalog.length)return null;
 const estimates:ProjectionLine[]= [];
 for(const line of costs.lines){
  if(line.estimate!==null)continue;
  const c=catalog.find(c=>c.id===line.id);
  if(!c?.component||c.component.id!==line.component_id||!c.component.is_active||c.component.deleted_at||c.component.is_manufactured||c.component.is_intermediate||c.component_id!==line.component_id||c.variant_id!==line.variant_id||c.unit_snapshot!==line.unit_snapshot||!line.unit_snapshot)continue;
  if(line.variant_id&&(!c.variant?.is_active||c.variant.id!==line.variant_id||c.variant.product_id!==line.component_id||c.variant.unit!==line.unit_snapshot))continue;
  if(!line.variant_id&&c.component.unit!==line.unit_snapshot)continue;
  const ref=resolveCostReference(catalogCostCandidates({productId:line.component_id,variantId:line.variant_id,unit:line.unit_snapshot,masterUnit:c.component.unit,masterCost:c.component.cost,variantCost:c.variant?.cost_override}));
  if(ref.unitCost===null)continue;
  const qty=Number(line.quantity_applied),amount=qty*ref.unitCost;
  if(!Number.isFinite(amount)||amount<=0)continue;
  estimates.push({id:line.id,label:c.component.name,qty,unit:line.unit_snapshot,source:ref.source==='variant_override'?'variant_estimate':'product_estimate',unitCost:ref.unitCost,amount,sourceIds:ref.sourceId?[ref.sourceId]:[]});
 }
 if(!estimates.length)return null;
 const estimateSubtotal=estimates.reduce((n,l)=>n+l.amount!,0),documentedSubtotal=costs.material.referenceAmount;
 const missingCount=costs.unvalued-estimates.length;
 const total=missingCount===0?(documentedSubtotal??0)+estimateSubtotal:null;
 return {estimates,estimateSubtotal,documentedSubtotal,missingCount,projectedTotal:total,perGram:total===null?null:total/Number(batch.quantity)};
}

