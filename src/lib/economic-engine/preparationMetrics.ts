import {preparationEvidence,type PreparationObservation} from './preparationEvidence';
import type {Acquisition} from '../financial/industrialEvidence';
export type PreparationMetricOrder={id:string;channel:string};
const measured=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
export function preparationMetrics(orders:readonly PreparationMetricOrder[],observations:readonly PreparationObservation[],purchases:Acquisition[]=[]){
 const scope=new Map(orders.map(o=>[o.id,o.channel||'Não informado']));
 const latest=new Map<string,PreparationObservation>();
 for(const o of observations)if(scope.has(o.order_id)&&(!latest.has(o.order_id)||latest.get(o.order_id)!.revision<o.revision))latest.set(o.order_id,o);
 const summarize=(ids:string[])=>{
  const obs=ids.flatMap(id=>latest.has(id)?[latest.get(id)!]:[]);
  const time=obs.filter(o=>measured(o.preparation_seconds));
  const volumes=obs.filter(o=>measured(o.volume_count));
  const seconds=time.reduce((sum,o)=>sum+o.preparation_seconds!,0);
  const volumeTotal=volumes.reduce((sum,o)=>sum+o.volume_count!,0);
  const materialSamples=obs.filter(o=>o.materials.length>0);
  const costs=materialSamples.flatMap(o=>{
   const r=preparationEvidence(o,purchases), known=r.blocks.B2.countedComponentIds.length+r.blocks.B3.countedComponentIds.length;
   return known===o.materials.length?[r.blocks.B2.knownNetAmount+r.blocks.B3.knownNetAmount]:[];
  });
  return {materialSamples:materialSamples.length,valuedMaterialSamples:costs.length,averageDeclaredMaterialReference:costs.length?costs.reduce((a,b)=>a+b,0)/costs.length:null,orders:ids.length,observed:obs.length,timeSamples:time.length,volumeSamples:volumes.length,
   averageMinutes:time.length?seconds/time.length/60:null,ordersPerMeasuredHour:seconds>0?time.length*3600/seconds:null,averageVolumes:volumes.length?volumeTotal/volumes.length:null};
 };
 const materials=new Map<string,{label:string;unit:string;block:string;samples:number;quantity:number;pairedQuantity:number;pairedVolumes:number;pairedSamples:number}>();
 for(const o of latest.values()){
  const seen=new Set<string>();
  for(const m of o.materials){
   const key=JSON.stringify([m.block,m.product_id,m.variant_id,m.unit]);
   if(seen.has(key)||!measured(Number(m.quantity))||!m.unit)continue;
   seen.add(key);
   const r=materials.get(key)??{label:[m.name??m.product_id,m.variant_name].filter(Boolean).join(' · '),unit:m.unit,block:m.block,samples:0,quantity:0,pairedQuantity:0,pairedVolumes:0,pairedSamples:0};
   r.samples++;r.quantity+=Number(m.quantity);
   if(measured(o.volume_count)){r.pairedQuantity+=Number(m.quantity);r.pairedVolumes+=o.volume_count;r.pairedSamples++;}
   materials.set(key,r);
  }
 }
 return {total:summarize([...scope.keys()]),channels:[...new Set(scope.values())].sort().map(channel=>({channel,...summarize([...scope].filter(([,v])=>v===channel).map(([id])=>id))})),materials:[...materials].map(([key,r])=>({key,...r,perObservedOrder:r.quantity/r.samples,perPairedVolume:r.pairedVolumes>0?r.pairedQuantity/r.pairedVolumes:null}))};
}
