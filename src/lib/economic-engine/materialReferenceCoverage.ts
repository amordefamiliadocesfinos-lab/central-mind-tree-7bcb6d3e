import {acquisitionReference,type Acquisition} from '../financial/industrialEvidence';
import {catalogCostCandidates,resolveCostReference} from './costReference';

export type MaterialProduct={id:string;name:string;unit:string|null;cost:unknown;is_active:boolean;variation_mode:string;deleted_at?:string|null};
export type MaterialVariant={id:string;product_id:string;variant_name:string;unit:string|null;cost_override:unknown;is_active:boolean};
export type MaterialConfig={id:string;block:'B2'|'B3';code:string};
export type MaterialLine={id:string;configuration_id:string;component_product_id:string;component_variant_id:string|null;component:MaterialProduct|null;component_variant:MaterialVariant|null};
export function materialReferenceCoverage(configurations:readonly MaterialConfig[],lines:readonly MaterialLine[],purchases:Acquisition[],cutoff:string){
 const configs=new Map(configurations.map(c=>[c.id,c]));
 const groups=new Map<string,{line:MaterialLine;blocks:Set<string>;uses:number}>();
 for(const line of lines){
  const config=configs.get(line.configuration_id);
  if(!config)continue;
  const key=line.component_product_id+':'+(line.component_variant_id??'base');
  const group=groups.get(key)??{line,blocks:new Set<string>(),uses:0};
  group.blocks.add(config.block);group.uses++;groups.set(key,group);
 }
 return [...groups].map(([key,{line,blocks,uses}])=>{
  const p=line.component,v=line.component_variant;
  const valid=p?.id===line.component_product_id&&p.is_active&&!p.deleted_at&&
    (line.component_variant_id===null?p.variation_mode==='sem_variacao':p.variation_mode==='variacoes_fisicas'&&v?.id===line.component_variant_id&&v.product_id===p.id&&v.is_active);
  const unit=valid?(v?.unit??p?.unit??null):null;
  const ref=unit?acquisitionReference(purchases,line.component_product_id,line.component_variant_id,unit,cutoff):null;
  const resolved=resolveCostReference({
   latestPurchase:ref?{source:'latest_purchase',unitCost:ref.cost,sourceId:ref.sourceId}:null,
   ...catalogCostCandidates({productId:line.component_product_id,variantId:line.component_variant_id,unit,masterUnit:p?.unit,masterCost:p?.cost,variantCost:v?.cost_override})
  });
  return {key,name:[p?.name??'Material sem identidade',v?.variant_name].filter(Boolean).join(' · '),blocks:[...blocks].sort().join('/'),uses,unit,
    state:resolved.source==='latest_purchase'?'documental' as const:resolved.source==='missing'?'pendente' as const:'estimativa' as const,
    unitCost:resolved.unitCost,sourceId:resolved.sourceId};
 }).sort((a,b)=>a.state.localeCompare(b.state)||a.name.localeCompare(b.name,'pt-BR'));
}
