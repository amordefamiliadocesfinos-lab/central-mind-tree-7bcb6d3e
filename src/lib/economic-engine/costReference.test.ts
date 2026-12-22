import { catalogCostCandidates, resolveCostReference, type ReferenceCandidates } from './costReference';
import { resolveB1Cost, buildB1Components } from './b1';
import { resolveConfiguredComponentCost, buildConfiguredBlockComponents } from './configuration';
import { composeEconomicResult } from './composer';

function eq(actual:unknown,expected:unknown,label:string) {
 if(!Object.is(actual,expected))throw new Error(label+': '+String(actual)+' !== '+String(expected));
}
const master={productId:'p',variantId:'v',unit:'g',masterUnit:'g',masterCost:2,variantCost:3};
const purchase={source:'latest_purchase' as const,unitCost:4,sourceId:'purchase',occurredAt:'2026-12-01'};
const cases:Array<{input:ReferenceCandidates,expected:string,value:number|null,id?:string}>=[
 {input:{...catalogCostCandidates(master),latestPurchase:purchase},expected:'latest_purchase',value:4,id:'purchase'},
 {input:catalogCostCandidates(master),expected:'variant_override',value:3,id:'v'},
 {input:catalogCostCandidates({...master,variantCost:null}),expected:'product_cost',value:2,id:'p'},
 {input:catalogCostCandidates({...master,unit:'cx',variantCost:null}),expected:'missing',value:null},
 {input:catalogCostCandidates({...master,unit:null}),expected:'missing',value:null},
 {input:catalogCostCandidates({...master,masterCost:0,variantCost:0}),expected:'missing',value:null},
 {input:{...catalogCostCandidates(master),latestPurchase:{...purchase,unitCost:Infinity}},expected:'variant_override',value:3,id:'v'},
];
for(const test of cases)for(const resolve of [resolveCostReference,resolveB1Cost,resolveConfiguredComponentCost]){
 const result=resolve(test.input);eq(result.source,test.expected,'fonte');eq(result.unitCost,test.value,'custo');
 if(test.id)eq(result.sourceId,test.id,'origem');
}
const candidates=catalogCostCandidates({...master,variantCost:null});
const b1=buildB1Components({productId:'out',variantId:null,bomLines:[{id:'x',componentId:'p',componentVariantId:'v',componentName:'Componente',unit:'g',qtyPerUnit:1,...candidates}],processes:[],lossMode:'not-applicable'});
eq(b1[0].amount,null,'histórico cadastral B1 não se torna custo atual');
const b2=buildConfiguredBlockComponents({configuration:{id:'cfg',block:'B2',code:'B2',name:'Apresentação',isZeroConfirmed:false,productId:'out',variantId:null,commercialPresentationId:null},lines:[{id:'x',componentProductId:'p',componentVariantId:'v',componentName:'Componente',unit:'g',quantity:1,incidence:'I-A',...candidates}],occurrences:{presentations:2}});
eq(composeEconomicResult({components:b2}).blocks.B2.amount,4,'B2 conserva sua incidência e referência corrente');
console.log('costReference: OK');
