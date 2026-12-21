import { buildB1Components } from './b1';
import { buildOrderForecastPreview } from './orderForecastPreview';
import { normalizeB1ForOrder } from './snapshot';
import { reconcileGeneralEconomicSnapshot } from './generalReconciliation';
import type { EconomicComponent } from './domain';

function equal(a: unknown, b: unknown, label: string) {
  if (!Object.is(a,b)) throw new Error(label + ': ' + String(a) + ' != ' + String(b));
}
const lines = [
  {id:'white-line',productId:'alfajor',variantId:'white',physicalQuantity:72,physicalUnit:'un'},
  {id:'dark-line',productId:'alfajor',variantId:'dark',physicalQuantity:72,physicalUnit:'un'},
];
const rates = [0.20,0.01,0.04,0.05];
const sources = lines.map((l,j)=>({
  lineId:l.id,physicalUnit:l.physicalUnit,
  components:buildB1Components({productId:l.productId,variantId:l.variantId,
    bomLines:[{id:'common-bom',componentId:'material',componentVariantId:null,componentName:'Materia-prima',qtyPerUnit:1,latestPurchase:{source:'latest_purchase',unitCost:[1.10,1.25][j],sourceId:'receipt-'+j}}],
    processes:rates.map((costPerUnit,i)=>({id:'process-row-'+i,processId:'process-'+i,processName:'Processo '+i,costPerUnit,isActive:true})),
    lossMode:'unknown'}),
}));
const known = (block:'B2'|'B3',amount:number,id:string):EconomicComponent => ({
  id,economicKey:id,block,itemName:id,amount,currency:'BRL',unit:'pedido',effect:'COST',
  numericNature:'SIMULATED',costState:'APPLICABLE_WITH_VALUE',knowledgeState:'KNOWN',incidence:'I-P',sourceDomain:'test',
});
const input = {
  orderId:'PED-TESTE',orderRevision:'rev-1',lines,b1ByLine:sources,
  orderComponents:[known('B3',3.7,'setup'),{...known('B3',4,'two-explicit-volumes'),incidence:'I-V' as const}],
  pendingBlocks:{B2:'Kit sem configuração própria'},
};
function ready(result:ReturnType<typeof buildOrderForecastPreview>) {
  if (!result.ready) throw new Error('preview rejected: '+result.reason);
  return result;
}
function reject(result:ReturnType<typeof buildOrderForecastPreview>, reason:string) {
  if (result.ready) throw new Error('unexpected preview');
  equal(result.reason,reason,'reject strategy');
}
const a = ready(buildOrderForecastPreview(input));
const common = a.snapshot.components.filter(x=>x.subcategory==='B1.3');
equal(common.length,4,'shared processes not repeated for each variant');
common.forEach((x,i)=>{
  equal(x.quantity,144,'process quantity equals both covered physical lines');
  equal(x.amount,144*rates[i],'process once per physical unit');
  equal(x.sourceId,'process-row-'+i,'source retained');
});
equal(a.b1Sources.filter(s=>s.sourceId?.startsWith('process-row-')).length,8,'physical line provenance retained');
equal(a.snapshot.blocks.B1.knownNetAmount,212.4,'line materials plus shared processes');
equal(a.snapshot.blocks.B1.amount,null,'loss pending, not zero');
equal(a.snapshot.blocks.B2.amount,null,'kit without configuration not zero');
equal(a.snapshot.blocks.B3.amount,7.7,'whole-order setup and explicit volumes not rescaled');
const rec=reconcileGeneralEconomicSnapshot(a.snapshot,[{block:'B3',amount:4,source:'fixture',complete:false}]);
equal(rec.blocks.B3.delta,null,'partial actual not promoted to a delta');

const same=ready(buildOrderForecastPreview({...input,lines:[...lines].reverse(),b1ByLine:[...sources].reverse()}));
equal(same.identity.key,a.identity.key,'same order, revision and version give same key');
equal(JSON.stringify(same),JSON.stringify(a),'reordering same evidence does not change the preview');
const next=ready(buildOrderForecastPreview({...input,orderRevision:'rev-2'}));
equal(next.identity.key===a.identity.key,false,'new revision distinct');
equal(ready(buildOrderForecastPreview({...input,orderId:'OTHER'})).identity.key===a.identity.key,false,'another order distinct');
reject(buildOrderForecastPreview({...input,orderRevision:''}),'order_identity');
reject(buildOrderForecastPreview({...input,lines:[lines[0],lines[0]]}),'order_lines');
reject(buildOrderForecastPreview({...input,b1ByLine:[sources[0]]}),'b1_coverage');
reject(buildOrderForecastPreview({...input,b1ByLine:[sources[0],{...sources[1],lineId:'unrelated'}]}),'b1_coverage');
reject(buildOrderForecastPreview({...input,b1ByLine:[sources[0],{...sources[1],physicalUnit:'kg'}]}),'b1_grain');
reject(buildOrderForecastPreview({...input,b1ByLine:[sources[0],{...sources[1],components:sources[0].components}]}),'b1_grain');
reject(buildOrderForecastPreview({...input,b1ByLine:[sources[0],{...sources[1],components:normalizeB1ForOrder(sources[1].components,72)}]}),'b1_grain');
reject(buildOrderForecastPreview({...input,b1ByLine:[sources[0],{...sources[1],components:[...sources[1].components,sources[1].components[1]]}]}),'b1_duplicate');
reject(buildOrderForecastPreview({...input,orderComponents:[...input.orderComponents,sources[0].components[0]]}),'b1_grain');
equal(sources[0].components[0].amount,1.1,'input unchanged');
function modified(fn:(c:EconomicComponent)=>EconomicComponent|null){
  return [sources[0],{...sources[1],components:sources[1].components.flatMap(c=>fn(c)??[])}];
}
for(const b1ByLine of [
  modified(c=>c.itemCode==='process-0'?{...c,amount:0.30}:c),
  modified(c=>c.itemCode==='process-0'?{...c,sourceId:'unconfirmed-process-source'}:c),
  modified(c=>c.itemCode==='process-0'?null:c),
]) {
  const result=ready(buildOrderForecastPreview({...input,b1ByLine}));
  equal(result.snapshot.components.find(c=>c.itemCode==='process-0')?.amount,null,'ambiguous or incomplete processes stay pending');
}
const simple=ready(buildOrderForecastPreview({...input,lines:[lines[0]],b1ByLine:[sources[0]],orderComponents:[known('B2',3.08,'four-trays'),known('B3',3.7,'setup')]}));
equal(simple.snapshot.blocks.B1.knownNetAmount,100.8,'single line still uses its physical quantity');
equal(simple.snapshot.blocks.B2.amount,3.08,'B2 explicit order total not rescaled');
console.log('economic-engine/orderForecastPreview.test: OK');
