import {preparationMetrics} from './preparationMetrics';
import type {PreparationObservation} from './preparationEvidence';
function eq(a:unknown,b:unknown){if(!Object.is(a,b))throw Error(String(a)+' != '+String(b));}
const orders=[{id:'a',channel:'Shopee'},{id:'b',channel:'Shopee'},{id:'c',channel:'Mercado Livre'}];
const base:PreparationObservation={id:'obs',order_id:'a',revision:1,observed_at:'2026-12-17T10:00:00Z',volume_count:1,preparation_seconds:60,materials:[{block:'B3',product_id:'box',variant_id:'v',unit:'un',quantity:1}],notes:'sample'};
const m=preparationMetrics(orders,[base,{...base,id:'v2',revision:2,volume_count:2,preparation_seconds:180,materials:[{...base.materials[0],quantity:2}]},{...base,id:'b',order_id:'b',volume_count:null,preparation_seconds:null,materials:[{...base.materials[0],quantity:3}]},{...base,id:'excluded',order_id:'x'}]);
eq(m.total.orders,3);eq(m.total.observed,2);eq(m.total.timeSamples,1);eq(m.total.averageMinutes,3);eq(m.total.ordersPerMeasuredHour,20);eq(m.total.averageVolumes,2);
eq(m.materials[0].perObservedOrder,2.5);eq(m.materials[0].perPairedVolume,1);eq(m.materials[0].pairedSamples,1);
eq(m.channels.find(x=>x.channel==='Mercado Livre')?.averageMinutes,null);
eq(preparationMetrics(orders,[]).total.ordersPerMeasuredHour,null);
console.log('preparationMetrics OK');

const purchases=[{id:'pc',product_id:'box',variant_id:'v',unit_price:25,conversion_factor:10,stock_unit_label:'un',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-12-16T12:00:00Z'}}];
const valued=preparationMetrics(orders,[base,{...base,id:'b',order_id:'b',materials:[{...base.materials[0],product_id:'unpriced'}]}],purchases);
eq(valued.total.materialSamples,2);eq(valued.total.valuedMaterialSamples,1);eq(valued.total.averageDeclaredMaterialReference,2.5);
eq(preparationMetrics(orders,[base],[]).total.averageDeclaredMaterialReference,null);
