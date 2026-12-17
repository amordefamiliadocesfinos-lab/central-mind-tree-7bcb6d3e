import { buildB1Components } from './b1';
import { buildGeneralEconomicSnapshot, normalizeB1ForOrder } from './snapshot';
import type { EconomicComponent } from './domain';
function equal(a:unknown,b:unknown,label:string){if(!Object.is(a,b))throw Error(label+': '+String(a)+' != '+String(b));}
const b1=buildB1Components({ productId:'alfajor',variantId:'white',bomLines:[{id:'ingredient',componentId:'chocolate',componentVariantId:null,componentName:'Material',qtyPerUnit:1,latestPurchase:{source:'latest_purchase',unitCost:1.1,sourceId:'purchase'}}],processes:[],lossMode:'provisional-zero-open'});
const known = (block:'B2'|'B3'|'B5',amount:number):EconomicComponent=>({id:block,economicKey:block,block,itemName:block,amount,currency:'BRL',unit:'pedido',effect:'COST',numericNature:'SIMULATED',costState:'APPLICABLE_WITH_VALUE',knowledgeState:'KNOWN',incidence:'I-P',sourceDomain:'test'});
for(const [presentation,q] of [[18,1],[36,1],[72,1],[18,2],[36,3]]){
 const physical=presentation*q;
 const scaled=normalizeB1ForOrder(b1,physical);
 const snapshot=buildGeneralEconomicSnapshot({components:[...scaled,known('B2',0.6*(physical/18)),known('B3',2.5),known('B5',12)]});
 equal(snapshot.schemaVersion,'2.3.0','version');
 equal(snapshot.blocks.B1.knownNetAmount,Math.round(physical*1.1*1000000)/1000000,'B1 order total');
 equal(snapshot.blocks.B1.amount,null,'loss remains open');
 equal(snapshot.blocks.B2.knownNetAmount,Math.round(0.6*(physical/18)*1000000)/1000000,'commercial incidence unchanged');
 equal(snapshot.blocks.B3.knownNetAmount,2.5,'shipping box once');
 equal(snapshot.blocks.B5.knownNetAmount,12,'channel total unchanged');
 equal(scaled[0].sourceId,'purchase','origin preserved');
 equal(scaled[0].quantity,b1[0].quantity,'source quantity preserved');
 equal(scaled[0].conversionFactor,physical,'explicit scaling');
 equal(b1[0].amount,1.1,'source not mutated');
 equal(normalizeB1ForOrder(scaled,physical)[0].amount,null,'double scaling not counted');
}
equal(normalizeB1ForOrder(b1,NaN)[0].knowledgeState,'UNKNOWN','invalid volume not zero');
const duplicate=buildGeneralEconomicSnapshot({components:[...normalizeB1ForOrder(b1,18),...normalizeB1ForOrder(b1,18)]});
equal(duplicate.blocks.B1.completeness,'BLOCKED','same resource twice blocked');
console.log('economic-engine/snapshotGrain.test: OK');
