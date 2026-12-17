import { acquisitionReference, type Acquisition } from '../financial/industrialEvidence';
import type { EconomicComponent } from './domain';
import { composeEconomicResult } from './composer';

export type PreparationMaterial = {block:'B2'|'B3';product_id:string;variant_id:string|null;quantity:number;unit:string;name?:string;variant_name?:string|null};
export type PreparationObservation = {id:string;order_id:string;revision:number;observed_at:string;volume_count:number|null;preparation_seconds:number|null;materials:PreparationMaterial[];notes:string};

export function preparationEvidence(observation:PreparationObservation,purchases:Acquisition[]){
 const rows:EconomicComponent[]=observation.materials.map((m,index)=>{
  const valid=Number.isFinite(Number(m.quantity))&&Number(m.quantity)>0&&!!m.unit;
  const ref=valid?acquisitionReference(purchases,m.product_id,m.variant_id,m.unit,observation.observed_at):null;
  const estimate=ref?Number(m.quantity)*ref.cost:null;
  const amount=estimate!==null&&Number.isFinite(estimate)?estimate:null;
  return {id:observation.id+':'+index,economicKey:'preparation:'+observation.order_id+':'+m.product_id+':'+(m.variant_id??'base'),block:m.block,itemName:[m.name??m.product_id,m.variant_name].filter(Boolean).join(' · '),amount,currency:'BRL',unit:m.unit,quantity:Number(m.quantity),effect:'COST',numericNature:amount===null?'FUTURE_UNDEFINED':'DERIVED',costState:amount===null?'APPLICABLE_VALUE_PENDING':'APPLICABLE_WITH_VALUE',knowledgeState:amount===null?'UNKNOWN':'KNOWN',incidence:'I-P',sourceDomain:'Operações/Separação',sourceEntity:'order_preparation_observations',sourceId:observation.id,evidenceIds:ref?[ref.sourceId]:[],observedAt:observation.observed_at,notes:'Quantidade declarada; referência de aquisição na data, não custo apropriado de lote.'};
 });
 for(const block of ['B2','B3'] as const)rows.push({id:observation.id+':pending:'+block,economicKey:'preparation-coverage:'+observation.order_id+':'+block,block,itemName:block==='B2'?'Cobertura da apresentação comercial não comprovada':'Cobertura da expedição e apropriação de trabalho pendentes',amount:null,numericNature:'FUTURE_UNDEFINED',costState:'METHODOLOGY_PENDING',knowledgeState:'UNKNOWN',incidence:'I-P',sourceDomain:'Operações/Separação',sourceEntity:'order_preparation_observations',sourceId:observation.id});
 return composeEconomicResult({components:rows});
}
