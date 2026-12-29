import assert from 'node:assert/strict';
import {orderB2B3Reference} from './shopeeOrderB2B3Reference';
const productId='62cf9f63-be04-4261-ad11-569028dd1125',variantId='v1',presentationId='p1';
const order={id:'o',channel:'shopee',channel_account_id:'shop',marketplace_account:null,operational_destination:'marketplace_logistica'};
const row=(id,q=1,pid=presentationId)=>({id,product_id:productId,variant_id:variantId,quantity:q*6,commercial_presentation_id:pid,commercial_quantity:q,commercial_conversion_factor:6,physical_unit_label:'un'});
const presentation={id:presentationId,product_id:productId,variant_id:variantId,name:'6 unidades',commercial_unit_label:'kit',conversion_factor:6,is_active:true,composition_mode:'single',components:[]};
const b2={id:'b2',block:'B2',code:'B2-MATRIZ-V11-A01',name:'B2',productId,variantId,commercialPresentationId:presentationId,isZeroConfirmed:false};
const b3={id:'b3',block:'B3',code:'B3-MATRIZ-V11-A01',name:'B3',productId,variantId:null,commercialPresentationId:null,isZeroConfirmed:false,notes:'[B3-PARCIAL]'};
const line=(id,incidence,amount)=>({id,componentProductId:id,componentVariantId:null,componentName:id,unit:'un',quantity:1,incidence,latestPurchase:{source:'latest_purchase',unitCost:amount,sourceId:'purchase'}});
const sources={mappings:[],presentations:[presentation],configurations:[b2,b3],lines:{b2:[line('pack','I-A',2)],b3:[line('shipping','I-P',3)]},observations:[],purchases:[],b1Materials:new Set()};
let r=orderB2B3Reference(order,[row('i')],sources);assert.deepEqual(r.b2,{known:2,complete:true,source:'matrix'});assert.deepEqual(r.b3,{known:3,complete:false,source:'matrix'});
r=orderB2B3Reference(order,[row('i',2)],sources);assert.equal(r.b2.known,4);assert.equal(r.b3.known,null);
r=orderB2B3Reference(order,[row('i'),row('j')],sources);assert.equal(r.b2.known,4);assert.equal(r.b3.known,null);
r=orderB2B3Reference(order,[row('i'),row('j',1,'unknown')],sources);assert.equal(r.b2.known,2);assert.equal(r.b2.complete,false);assert.equal(r.b3.known,null);
r=orderB2B3Reference(order,[row('i')],{...sources,b1Materials:new Set(['pack:base'])});assert.equal(r.b2.known,null);
r=orderB2B3Reference(order,[row('i')],{...sources,observations:[{id:'obs',order_id:'o',revision:1,observed_at:'2026-12-28T12:00:00Z',materials:[],volume_count:1,preparation_seconds:5,notes:'observed'}]});assert.equal(r.b3.known,null);
console.log('PASS: B2 by presentation, B3 per order, incomplete costs and no duplications.');

const purchasedProduct='6e757550-a9b6-4644-8164-8c802760e373';
const purchasedVariant='ae7c8013-de6c-4806-9450-abcab2202aa9';
const purchasedPresentation='c53b2af6-a106-4e71-8b2e-d51810b50ac8';
const gelSources={...sources,presentations:[{...presentation,id:purchasedPresentation,product_id:purchasedProduct,variant_id:purchasedVariant,conversion_factor:1,commercial_unit_label:'embalagem'}],configurations:[{...b2,id:'universal',code:'B2-MATRIZ-V11-ROTULO-PORTOGEL',productId:purchasedProduct,variantId:null,commercialPresentationId:null}],lines:{universal:[line('rotulo-universal','I-A',0.01)]}};
r=orderB2B3Reference(order,[{...row('gel'),product_id:purchasedProduct,variant_id:purchasedVariant,commercial_presentation_id:purchasedPresentation,commercial_conversion_factor:1,quantity:1}],gelSources);
assert.deepEqual(r.b2,{known:0.01,complete:true,source:'matrix'});
console.log('PASS: shared family label uses verified CP, no separate Finance settings.');

const paperId='e1c58323-86d6-48d9-9753-0059fc72cf68';
const withPrint={...sources,lines:{...sources.lines,b3:[...sources.lines.b3,{...line(paperId,'I-P',.06),quantity:2}]},printReference:{id:'rate',version:'v1',cents:3,effectiveFrom:'2026-12-29'}};
r=orderB2B3Reference(order,[row('i')],withPrint);
assert.ok(Math.abs(r.b3.known!-3.15)<1e-8);assert.equal(r.b3.source,'matrix');
r=orderB2B3Reference(order,[row('i'),row('j')],withPrint);assert.equal(r.b3.known,null);
r=orderB2B3Reference({...order,operational_destination:'retirada_fabrica'},[row('i')],withPrint);assert.equal(r.b3.known,null);
r=orderB2B3Reference(order,[row('i')],{...withPrint,observations:[{id:'obs',order_id:'o',revision:1,observed_at:'2026-12-29T12:00:00Z',materials:[{block:'B3',product_id:paperId,variant_id:null,quantity:2,unit:'un'}],volume_count:1,preparation_seconds:5,notes:'observed'}]});
assert.equal(r.b3.known,null,'current projected ink must never become an observed material expense');
console.log('PASS: shared print estimate, one per eligible order, no physical observation mutation.');

for(const channel of ['mercado_livre','whatsapp','direto','ecommerce','marketplace']){
 const other={...order,channel,channel_account_id:channel==='mercado_livre'?'shop':null};
 const projected=orderB2B3Reference(other,[row('x')],sources);
 assert.equal(projected.b2.known,2,channel+' reuses canonical presentation');
 assert.equal(orderB2B3Reference(other,[{...row('x'),commercial_presentation_id:null}],sources).b2.known,null,'No name/quantity inference outside Shopee');
}
assert.equal(orderB2B3Reference({...order,channel:'mercado_livre',channel_account_id:null},[row('x')],sources).b2.known,null);
console.log('PASS: canonical presentation-based B2 across order origins, no marketplace without shop identity.');
