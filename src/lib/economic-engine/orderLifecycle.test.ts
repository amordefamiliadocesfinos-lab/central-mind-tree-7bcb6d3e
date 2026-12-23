import { buildB1Components } from './b1';
import { buildConfiguredBlockComponents } from './configuration';
import { buildOrderForecastPreview } from './orderForecastPreview';
import { preparationMetrics } from './preparationMetrics';
import type { PreparationObservation } from './preparationEvidence';
import { pendingB7Incident } from './b7';
import { attributedOrderCost, salesCostCoverage, type CostAttribution } from '../financial/commercialEvidence';
import { reconcileGeneralEconomicSnapshot } from './generalReconciliation';
import { reconcileEconomicPrediction } from './reconciliation';

function eq(a:unknown,b:unknown,m:string){if(!Object.is(a,b))throw Error(m+': '+String(a)+' != '+String(b));}
const orderId='order-fixture';
const lines=[{id:'line-1',productId:'product',variantId:null,physicalQuantity:24,physicalUnit:'un'}];
const b1ByLine=[{lineId:'line-1',physicalUnit:'un',components:buildB1Components({
 productId:'product',variantId:null,bomLines:[{id:'mat',componentId:'material',componentVariantId:null,componentName:'Material',qtyPerUnit:1,latestPurchase:{source:'latest_purchase',unitCost:2,sourceId:'purchase'}}],processes:[],lossMode:'unknown'
})}];
const configuration={id:'prep',block:'B3' as const,code:'PREP',name:'Preparação',isZeroConfirmed:false,productId:'product',variantId:null,commercialPresentationId:null};
const material={id:'box',componentProductId:'box',componentVariantId:null,componentName:'Caixa',unit:'un',quantity:1,incidence:'I-V' as const,productCost:{source:'product_cost' as const,unitCost:3}};
const labor={...material,id:'preparation',componentProductId:'labor',componentName:'Preparação por pedido',incidence:'I-P' as const,productCost:{source:'product_cost' as const,unitCost:2}};
const preview=(revision:string,volumes:number|null)=>{
 const result=buildOrderForecastPreview({orderId,orderRevision:revision,lines,b1ByLine,orderComponents:buildConfiguredBlockComponents({configuration,lines:[material,labor],occurrences:{orders:1,volumes,presentations:2}}),pendingBlocks:{B2:'Configuração ausente'}});
 if(!result.ready)throw Error('preview refused');return result;
};
const first=preview('r1',1);
const next=preview('r2',2);
eq(first.snapshot.blocks.B3.amount,5,'one volume plus preparation once');
eq(next.snapshot.blocks.B3.amount,8,'two volumes plus preparation once');
eq(next.snapshot.blocks.B1.knownNetAmount,first.snapshot.blocks.B1.knownNetAmount,'revision changes preparation, not product cost');
eq(first.snapshot.blocks.B3.amount,5,'old forecast immutable');
eq(preview('r2',2).identity.key,next.identity.key,'same revision retry has stable identity');
eq(first.identity.key===next.identity.key,false,'new economic revision has new identity');
eq(preview('r3',null).snapshot.blocks.B3.amount,null,'unknown number of volumes is pending');

const obs:PreparationObservation={id:'ob1',order_id:orderId,revision:1,observed_at:'2026-12-23T10:00:00Z',volume_count:1,preparation_seconds:60,materials:[{block:'B3',product_id:'box',variant_id:null,quantity:1,unit:'un'}],notes:'fixture'};
const corrected={...obs,id:'ob2',revision:2,volume_count:2,preparation_seconds:120,materials:[{...obs.materials[0],quantity:2}]};
const measures=preparationMetrics([{id:orderId,channel:'direto'}],[obs,corrected,corrected]);
eq(measures.total.observed,1,'same order is one observed sample');
eq(measures.total.averageVolumes,2,'latest corrected observation replaces earlier one');
eq(measures.materials[0].quantity,2,'correction and replay do not sum materials');
eq(measures.total.averageMinutes,2,'preparation time not double-counted');

// Reexpedition is an independent operational occurrence, not a second sale or
// automatic replay of B1–B4. Only the same-order evidenced attribution counts.
const incident=pendingB7Incident({id:'i-reship',incidentType:'reship',title:'Reenvio'});
eq(incident.subcategory,'B7.3','reship classified in existing B7');
eq(incident.amount,null,'incident by itself does not prove expense');
const allocation:CostAttribution={id:'a-reship',financial_entry_id:'f-reship',order_id:orderId,incident_id:'i-reship',block:'B7',subcategory:'B7.3',effect:'COST',allocated_value:'12.00',financial_entry:{value:'12.00',type:'pagar',lifecycle_status:'active'},incident:{id:'i-reship',source_type:'order_separation',source_id:orderId}};
eq(attributedOrderCost([],[],orderId,'B7'),null,'no cost inferred');
eq(attributedOrderCost([allocation],[],orderId,'B7')?.amount,12,'independent attributed reship cost');
eq(attributedOrderCost([allocation],['f-reship'],orderId,'B7'),null,'same freight already B4 not counted again B7');
eq(attributedOrderCost([{...allocation,incident:{...allocation.incident!,source_id:'other-order'}}],[],orderId,'B7'),null,'another order not accepted');
const recovery={...allocation,id:'a-recovery',financial_entry_id:'f-recovery',effect:'RECOVERY',allocated_value:'5.00',financial_entry:{value:'5.00',type:'receber',lifecycle_status:'active'}};
eq(attributedOrderCost([allocation,recovery],[],orderId,'B7')?.amount,7,'distinct recovery offsets cost once');
eq(salesCostCoverage([{id:orderId,order_number:'TEST',channel:'direto',status:'cancelado',deleted_at:null}],[{id:'f',order_id:orderId,value:12,value_paid:5,is_conciliated:false}],[],[]).rows.length,0,'cancelled order excluded from active coverage, no posting');

// Partial reconciliation must never select one of several unaggregated observations
// and mark the whole block as validated. Full attribution remains a separate proof.
const partial=reconcileGeneralEconomicSnapshot(next.snapshot,[{block:'B3',amount:6,source:'observed-materials',complete:false,sourceIds:['ob2']}]);
eq(partial.blocks.B3.observedAmount,6,'observed material subtotal preserved');
eq(partial.blocks.B3.delta,null,'partial observation cannot become a full delta');
eq(partial.blocks.B3.status,'partial','partial preparation');
const combined=reconcileGeneralEconomicSnapshot(next.snapshot,[{block:'B3',amount:8,source:'complete-order-evidence',complete:true,sourceIds:['ob2']}]);
eq(combined.blocks.B3.delta,0,'one explicit complete order aggregate can be compared');
const duplicates=[{block:'B3' as const,amount:6,source:'first-expedition',complete:false,sourceIds:['ob1']},{block:'B3' as const,amount:8,source:'new-expedition',complete:true,sourceIds:['ob2']}];
for(const evidence of [duplicates,[...duplicates].reverse()]){
 const r=reconcileGeneralEconomicSnapshot(next.snapshot,evidence);
 eq(r.blocks.B3.delta,null,'conflicting block observations cannot yield full delta');
 eq(r.blocks.B3.observedAmount,null,'do not pick a block subtotal by array order');
 eq(r.blocks.B3.status,'inconclusive','unaggregated evidence remains inconclusive');
}
const financial={predictedRepasse:90,orderGross:100,settlementOrderGross:100,settlementOrderFee:10,settlementOrderNet:90,settlementGross:300,settlementFee:30,settlementNet:270,settlementOrderCount:3,financialGrossRealized:null,financialCashObserved:40,financialConciliated:false,financialAttributionComplete:false};
const incomplete=reconcileEconomicPrediction(financial);
eq(incomplete.status,'partial','partial cash does not close order reconciliation');
eq(incomplete.financialCashObserved,40,'partial cash visible');
eq(incomplete.financialNet,null,'partial payment not full net');
const full=reconcileEconomicPrediction({...financial,financialCashObserved:90,financialConciliated:true,financialAttributionComplete:true,financialNetEvidence:{amount:90,movementIds:['movement-1','movement-2']}});
eq(full.status,'reconciled','explicit proven allocation and distinct movements reconcile');
eq(full.observedVsFinancialDelta,0,'commercial and financial net align');
eq(reconcileEconomicPrediction({...financial,financialConciliated:true,financialAttributionComplete:true,financialNetEvidence:{amount:90,movementIds:['movement-1','movement-1']}}).financialNet,null,'one movement cannot reconcile twice');
console.log('orderLifecycle: volume, revision/replay, reexpedition, cancellation and partial reconciliation OK');
