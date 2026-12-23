import test from 'node:test';import assert from 'node:assert/strict';import {acquisitionReference,massPackReference,productionEvidence,stockCostEvidence,consumptionCostEvidence,industrialCostGaps,intermediateProductionCandidates,batchMaterialReference,downstreamIntermediateReference} from './industrialEvidence.ts';
test('only received invoiced same unit and identity before cutoff',()=>{const r={id:'a',product_id:'p',variant_id:null,unit_price:100,conversion_factor:1000,stock_unit_label:'g',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-11-01'}};assert.equal(acquisitionReference([r],'p',null,'g','2026-11-02')?.cost,.1);assert.equal(acquisitionReference([r],'p',null,'kg','2026-11-02'),null);assert.equal(acquisitionReference([r],'p',null,'g','2026-10-30'),null);});
test('process cost counted once and pending consumption visible',()=>{const r=productionEvidence({quantity:10,status:'confirmed'},[{id:'c',quantity_consumed:20,quantity_applied:null,adjustment_status:'pending'}],[{id:'p',total_value:3}]);assert.equal(r?.laborPerUnit,.3);assert.equal(r?.pending,1);assert.equal(productionEvidence({quantity:10,status:'reversed'},[],[]),null);});
test('stock coverage uses exact variant and unit, temporal cutoff and independent sources',()=>{
 const product={name:'Material',unit:'g',is_active:true,is_manufactured:false,deleted_at:null};
 const a={id:'a',product_id:'p',variant_id:null,quantity:'20',location:'A',product,variant:null};
 const b={...a,id:'b',variant_id:'v',variant:{product_id:'p',variant_name:'V',unit:'kg',is_active:true}};
 const c={...a,id:'c',quantity:'0'};
 const d={...a,id:'d',quantity:'-1'};
 const purchase={id:'buy',product_id:'p',variant_id:null,unit_price:100,conversion_factor:1000,stock_unit_label:'g',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-11-01T10:00:00-03:00'}};
 const facts=[{id:'f',product_id:'p',variant_id:'v',quantity:5,status:'confirmed',occurred_at:'2026-11-02T10:00:00Z'},{id:'rev',product_id:'p',variant_id:null,quantity:3,status:'reversed',occurred_at:'2026-11-02T10:00:00Z'}];
 const r=stockCostEvidence([a,b,c,d],[purchase],facts,'2026-11-03T00:00:00Z');
 assert.equal(r.positive,2);assert.equal(r.negative,1);
 assert.equal(r.withAcquisition,1);assert.equal(r.withProduction,1);assert.equal(r.withoutReference,0);
 assert.equal(r.rows[0].acquisition?.cost,0.1);assert.equal(r.rows[1].acquisition,null);
 assert.equal(r.rows[1].productionCount,1);assert.equal(r.rows[0].productionCount,0);
 const early=stockCostEvidence([a,b],[purchase],facts,'2026-11-01T12:00:00Z');
 assert.equal(early.withoutReference,2);
});
test('stock evidence distinguishes inactive and invalid identities and never assigns proxy valuation',()=>{
 const p={name:'P',unit:'un',is_active:false,is_manufactured:true,deleted_at:null};
 const a={id:'a',product_id:'p',variant_id:null,quantity:1,location:null,product:p,variant:null};
 const bad={...a,id:'b',variant_id:'v',variant:{product_id:'other',variant_name:'Wrong',unit:'un',is_active:true}};
 const r=stockCostEvidence([a,bad],[],[],'2026-11-03T00:00:00Z');
 assert.equal(r.identityOrInactive,2);assert.equal(r.withoutReference,2);
 assert.equal(r.rows[1].identityValid,false);
 assert.equal('valuation' in r,false);
 assert.throws(()=>stockCostEvidence([a,a],[],[],'2026-11-03T00:00:00Z'));
});

test('manufacture evidence values applied material and packaging separately without inferring lot costs',()=>{
 const fact={quantity:10,status:'confirmed',occurred_at:'2026-11-03T10:00:00Z'};
 const base={id:'m',component_id:'p',variant_id:null,quantity_consumed:20,quantity_applied:20,adjustment_status:'applied',unit_snapshot:'g',component:{name:'Material',category:'MATÉRIA PRIMA',is_manufactured:false,is_intermediate:false},variant:null};
 const purchase={id:'buy',product_id:'p',variant_id:null,unit_price:100,conversion_factor:1000,stock_unit_label:'g',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-11-01T10:00:00-03:00'}};
 const packaging={...base,id:'pack',component_id:'e',unit_snapshot:'un',quantity_consumed:10,quantity_applied:10,component:{...base.component,name:'Caixa',category:'Embalagens'}};
 const internal={...base,id:'internal',component:{...base.component,is_intermediate:true}};
 const pending={...base,id:'pending',adjustment_status:'pending',quantity_applied:0};
 const future={...purchase,id:'later',unit_price:200,order:{...purchase.order,billed_at:'2026-11-04T00:00:00Z'}};
 const r=consumptionCostEvidence(fact,[base,packaging,internal,pending],[purchase,future]);
 assert.deepEqual(r?.material,{lines:2,covered:1,referenceAmount:2});
 assert.deepEqual(r?.packaging,{lines:1,covered:0,referenceAmount:null});
 assert.equal(r?.lines[0].reference?.sourceId,'buy');assert.equal(r?.lines[2].reason,'internal_cost_pending');
 assert.equal(r?.pending,1);assert.equal(r?.unvalued,3);
 assert.equal(consumptionCostEvidence({...fact,status:'reversed'},[base],[purchase]),null);
});
test('divergence, wrong variant, unmatched unit, conflicting latest references fail closed',()=>{
 const fact={quantity:10,status:'confirmed',occurred_at:'2026-11-03T00:00:00Z'};
 const base={id:'m',component_id:'p',variant_id:null,quantity_consumed:20,quantity_applied:20,adjustment_status:'applied',unit_snapshot:'g',component:{name:'Material',category:'MATÉRIA PRIMA',is_manufactured:false,is_intermediate:false},variant:null};
 const purchase={id:'buy',product_id:'p',variant_id:null,unit_price:100,conversion_factor:1000,stock_unit_label:'g',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-11-01T00:00:00Z'}};
 const rows=[{...base,id:'d',quantity_applied:19},{...base,id:'v',variant_id:'v',variant:{product_id:'other',variant_name:'wrong'}},{...base,id:'u',unit_snapshot:'kg'},base];
 const r=consumptionCostEvidence(fact,rows,[purchase,{...purchase,id:'conflict',unit_price:110}]);
 assert.equal(r?.material.referenceAmount,null);assert.equal(r?.unvalued,4);
 assert.equal(r?.lines[0].reason,'pending_or_inconsistent');assert.equal(r?.lines[1].reason,'identity');
 assert.throws(()=>consumptionCostEvidence(fact,[base,base],[purchase]));
});

test('acquisition chronology respects offsets and rejects equal-instant conflicts',()=>{
 const base={id:'a',product_id:'p',variant_id:null,unit_price:100,conversion_factor:1000,stock_unit_label:'g',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-11-01T10:00:00-03:00'}};
 const later={...base,id:'b',unit_price:200,order:{...base.order,billed_at:'2026-11-01T12:00:00Z'}};
 assert.equal(acquisitionReference([base,later],'p',null,'g','2026-11-01T12:30:00Z')?.sourceId,'b');
 assert.equal(acquisitionReference([base,later],'p',null,'g','2026-11-01T13:00:00Z')?.sourceId,'a');
 const same={...later,order:{...later.order,billed_at:'2026-11-01T13:00:00Z'}};
 assert.equal(acquisitionReference([base,same],'p',null,'g','2026-11-01T14:00:00Z'),null);
 assert.equal(acquisitionReference([base],'p',null,'g','invalid'),null);
});

test('exclusive patrimonial evidence lanes prioritize invalid identity and count each position once',()=>{
 const product={name:'Material',unit:'g',is_active:true,is_manufactured:false,deleted_at:null};
 const a={id:'a',product_id:'p',variant_id:null,quantity:20,location:'A',product,variant:null};
 const purchase={id:'buy',product_id:'p',variant_id:null,unit_price:100,conversion_factor:1000,stock_unit_label:'g',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-11-01'}};
 const facts=[{id:'f',product_id:'p',variant_id:null,quantity:5,status:'confirmed',occurred_at:'2026-11-02'}];
 const r=stockCostEvidence([a,{...a,id:'b',product:{...product,is_active:false}},{...a,id:'c',product_id:'q'}],[purchase],facts,'2026-11-03');
 assert.deepEqual(r.coverageCounts.map(x=>[x.key,x.count]),[['identity_review',1],['both',1],['purchase',0],['production',0],['missing',1]]);
 assert.equal(r.coverageCounts.reduce((n,x)=>n+x.count,0),r.positive);
});
test('industrial gaps group exact identity/unit/reason and keep affected facts without valuing losses',()=>{
 const f={quantity:10,status:'confirmed',occurred_at:'2026-11-03'};
 const c={id:'a',component_id:'p',variant_id:null,quantity_consumed:20,quantity_applied:20,adjustment_status:'applied',unit_snapshot:'g',component:{name:'Material',category:'MATÉRIA PRIMA',is_manufactured:false,is_intermediate:false},variant:null};
 const a=consumptionCostEvidence(f,[c,{...c,id:'b',unit_snapshot:'kg'},{...c,id:'c',adjustment_status:'pending'}],[]);
 const b=consumptionCostEvidence(f,[{...c,id:'d'}],[]);
 const r=industrialCostGaps([{id:'f1',costs:a},{id:'f2',costs:b}]);
 assert.equal(r.length,3);assert.equal(r[0].lines,2);assert.equal(r[0].factCount,2);assert.deepEqual(r[0].factIds,['f1','f2']);assert.equal(r[0].unit,'g');
 assert.throws(()=>industrialCostGaps([{id:'f1',costs:a},{id:'f1',costs:b}]));
});

test('intermediate candidates require prior confirmed exact identity and compatible catalog unit; never infer lot cost',()=>{
 const fact={id:'consumer',product_id:'finished',variant_id:null,quantity:5,status:'confirmed',occurred_at:'2026-11-03T10:00:00Z',product:{unit:'un'},variant:null};
 const line={id:'c',component_id:'filling',variant_id:'v',quantity_consumed:20,quantity_applied:20,adjustment_status:'applied',unit_snapshot:'g',component:{name:'Recheio',category:null,is_manufactured:true,is_intermediate:true},variant:{product_id:'filling',variant_name:'V'}};
 const prior={...fact,id:'prior',product_id:'filling',variant_id:'v',occurred_at:'2026-11-03T08:00:00Z',product:{unit:'kg'},variant:{product_id:'filling',unit:'g'}};
 assert.deepEqual(intermediateProductionCandidates(fact,line,[prior,{...prior,id:'future',occurred_at:fact.occurred_at},{...prior,id:'wrong',variant_id:'other'},{...prior,id:'reversed',status:'reversed'}]),{state:'prior_candidate',ids:['prior']});
 assert.equal(intermediateProductionCandidates(fact,line,[{...prior,variant:{product_id:'filling',unit:'kg'}}]).state,'unit_review');
 assert.equal(intermediateProductionCandidates(fact,line,[]).state,'no_prior_fact');
 assert.equal(intermediateProductionCandidates(fact,{...line,unit_snapshot:null},[prior]).state,'identity_review');
});

test('declared approximate conversion never becomes direct acquisition reference', () => {
 const order={status:'recebido',billing_status:'invoiced',billed_at:'2026-12-18'};
 const approximate={id:'box-to-un',product_id:'biscuit',variant_id:'loose',unit_price:144.56,conversion_factor:880,stock_unit_label:'un',presentation_snapshot:{is_approximate:true},order};
 const exact={...approximate,id:'exact-un',unit_price:0.18,conversion_factor:1,presentation_snapshot:{is_approximate:false},order:{...order,billed_at:'2026-12-17'}};
 const pending={...exact,id:'pending',order:{...order,billing_status:'pending'}};
 const rows=[approximate,pending];
 const cutoff='2026-12-19';
 assert.equal(acquisitionReference(rows,'biscuit','loose','un',cutoff),null);
 assert.deepEqual(acquisitionReference([...rows,exact],'biscuit','loose','un',cutoff),{cost:0.18,sourceId:'exact-un'});
 const sealed={...exact,id:'sealed',variant_id:'sealed',stock_unit_label:'cx',unit_price:144.56};
 assert.equal(acquisitionReference([sealed],'biscuit','loose','un',cutoff),null);
 assert.equal(acquisitionReference([sealed],'biscuit','sealed','cx',cutoff)?.cost,144.56);
});
test('consumo flexível de três marcas apura referência ponderada pelas identidades aplicadas, não pela receita padrão',()=>{
 const fact={quantity:10,status:'confirmed',occurred_at:'2026-12-23T12:00:00Z'};
 const quantities=[40,80,40], prices=[.02,.03,.04];
 const lines=quantities.map((quantity,i)=>({id:'c'+i,component_id:'brand'+i,variant_id:null,quantity_consumed:quantity,quantity_applied:quantity,adjustment_status:'applied',unit_snapshot:'g',component:{name:'Marca '+i,category:'MATÉRIA PRIMA',is_manufactured:false,is_intermediate:false},variant:null}));
 const purchases=prices.map((price,i)=>({id:'p'+i,product_id:'brand'+i,variant_id:null,unit_price:price*1000,conversion_factor:1000,stock_unit_label:'g',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-12-22T00:00:00Z'}}));
 const r=consumptionCostEvidence(fact,lines,purchases);
 assert.equal(r?.material.lines,3);assert.equal(r?.material.covered,3);assert.ok(Math.abs(r!.material.referenceAmount!-4.8)<1e-10);
 assert.ok(Math.abs(r!.material.referenceAmount!/fact.quantity-.48)<1e-10);
 assert.notEqual(r?.material.referenceAmount,160*.02);
 const missing=consumptionCostEvidence(fact,lines,purchases.slice(0,2));assert.equal(missing?.unvalued,1);assert.equal(missing?.material.covered,2);
});

test('actual intermediate yield and mixed brand cost provide separate reference per gram and downstream consultation',()=>{
 const material={name:'Leite',category:'MATÉRIA PRIMA',is_manufactured:false,is_intermediate:false};
 const batch={id:'batch',quantity:900,product_id:'recheio',variant_id:null,status:'confirmed',occurred_at:'2026-12-23T12:00:00Z',batch_recipe_id:'recipe',output_unit_snapshot:'g',product:{unit:'g'},variant:null};
 const applied=[{id:'a',component_id:'brand-a',variant_id:null,quantity_consumed:400,quantity_applied:400,adjustment_status:'applied',unit_snapshot:'g',component:material,variant:null},{id:'b',component_id:'brand-b',variant_id:null,quantity_consumed:600,quantity_applied:600,adjustment_status:'applied',unit_snapshot:'g',component:material,variant:null}];
 const purchases=applied.map((c,i)=>({id:'p'+i,product_id:c.component_id,variant_id:null,unit_price:i?30:20,conversion_factor:1000,stock_unit_label:'g',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-12-22T12:00:00Z'}}));
 const full={...batch,costs:consumptionCostEvidence(batch,applied,purchases)};
 const ref=batchMaterialReference(full);assert.equal(ref?.ingredientReferenceAmount,26);assert.equal(ref?.outputGrams,900);assert.ok(Math.abs(ref!.referencePerGram-26/900)<1e-12);
 const trufa={id:'trufa',product_id:'trufa',variant_id:null,quantity:10,status:'confirmed',occurred_at:'2026-12-23T13:00:00Z',product:{unit:'un'},variant:null};
 const line={id:'r',component_id:'recheio',variant_id:null,quantity_consumed:160,quantity_applied:160,adjustment_status:'applied',unit_snapshot:'g',component:{name:'Recheio',category:'INTERMEDIÁRIO PRODUTIVO',is_manufactured:true,is_intermediate:true},variant:null};
 assert.ok(Math.abs(downstreamIntermediateReference(trufa,line,[full])!.referenceAmount-160*26/900)<1e-12);
 const estimated={...full,material_selection_snapshot:[{recipe_qty:6,recipe_unit:'L',qty_per_batch:8280,unit_conversion:{grams_per_litre:1380,status:'estimated'}}]};
 assert.equal(batchMaterialReference(estimated)?.estimatedQuantity,true);
 assert.equal(downstreamIntermediateReference(trufa,line,[estimated])?.estimatedQuantity,true);
 assert.equal(batchMaterialReference({...estimated,material_selection_snapshot:[{unit_conversion:{status:'measured'}}]})?.estimatedQuantity,false);
 assert.equal(consumptionCostEvidence(trufa,[line],purchases)?.material.referenceAmount,null);
 assert.equal(downstreamIntermediateReference(trufa,{...line,quantity_applied:100},[full]),null);
 assert.equal(downstreamIntermediateReference(trufa,line,[{...full,output_unit_snapshot:null}]),null);
 const incomplete={...full,id:'newer',occurred_at:'2026-12-23T12:30:00Z',costs:consumptionCostEvidence(batch,applied,purchases.slice(0,1))};
 assert.equal(batchMaterialReference(incomplete),null);assert.equal(downstreamIntermediateReference(trufa,line,[full,incomplete]),null);
 assert.equal(downstreamIntermediateReference(trufa,line,[full,{...full,id:'same-instant'}]),null);
 assert.equal(downstreamIntermediateReference(trufa,line,[{...full,occurred_at:'2026-12-23T14:00:00Z'}]),null);
});

test('mass packaging conversion uses latest fully received commercial quantities and nominal content, not arbitrary pack price',()=>{
 const variants=[
  {id:'bulk',product_id:'pg',unit:'g',is_active:true,attributes:{controle:'gramas',uso:'producao'}},
  ...([['1kg',1000],['3kg',3000],['10kg',10000]] as const).map(([id,grams])=>({id,product_id:'pg',unit:'un',is_active:true,attributes:{conteudo_g:grams,uso:'venda_producao'}})),
 ];
 const base={product_id:'pg',stock_unit_label:'un',presentation_snapshot:{is_approximate:false}};
 const entries=[['a','1kg',2,12,186.48],['b','3kg',1,4,173.52],['c','10kg',10,1,138.96]] as const;
 const receipt={id:'r',status:'confirmed',confirmed_at:'2026-11-26T20:39:07Z',items:entries.map(([id,,qty])=>({id:'ri-'+id,purchase_order_item_id:id,received_purchase_qty:qty}))};
 const rows=entries.map(([id,variant_id,ordered_purchase_qty,conversion_factor,unit_price])=>({...base,id,variant_id,ordered_purchase_qty,conversion_factor,unit_price,order:{id:'purchase',status:'recebido',billing_status:'invoiced',billed_at:'2026-11-26T20:38:52Z',conversion_receipts:[receipt]}}));
 const lookup=(r=rows,v=variants,cutoff='2026-12-23')=>massPackReference(r,v,'pg','bulk','g',cutoff);
 const result=lookup()!;
 assert.equal(result.grams,136000);
 assert.ok(Math.abs(result.amount-1936.08)<1e-8);
 assert.ok(Math.abs(result.cost-1936.08/136000)<1e-10);
 assert.deepEqual(result.sourceIds,['a','b','c']);
 assert.equal(lookup(rows,variants,'2026-11-26T20:39:00Z'),null);
 assert.equal(lookup(rows,variants.filter(v=>v.id!=='bulk')),null);
 assert.equal(lookup(rows,[...variants,{...variants[0],id:'ambiguous'}]),null);
 assert.equal(lookup(rows.map(r=>({...r,presentation_snapshot:{is_approximate:true}}))),null);
 assert.equal(lookup(rows.map(r=>({...r,order:{...r.order,status:'cancelado'}}))),null);
 assert.equal(lookup(rows.map(r=>({...r,order:{...r.order,conversion_receipts:[]}}))),null);
 assert.equal(lookup([...rows,rows[0]]),null);
 assert.equal(lookup(rows.map(r=>({...r,order:{...r.order,id:r.id}}))),null);
 const fact={quantity:1000,status:'confirmed',occurred_at:'2026-12-23'};
 const line={id:'x',component_id:'pg',variant_id:'bulk',quantity_consumed:1000,quantity_applied:1000,adjustment_status:'applied',unit_snapshot:'g',component:{name:'PG',category:'MATÉRIA PRIMA',is_manufactured:false,is_intermediate:false},variant:{product_id:'pg',variant_name:'bulk'}};
 const cost=consumptionCostEvidence(fact,[line],rows,variants)!;
 assert.ok(Math.abs(cost.material.referenceAmount!-1000*result.cost)<1e-10);
 assert.equal(cost.lines[0].massReference?.grams,136000);
 assert.equal(consumptionCostEvidence(fact,[{...line,adjustment_status:'pending'}],rows,variants)?.material.referenceAmount,null);
 assert.equal(acquisitionReference(rows,'pg','bulk','g','2026-12-23'),null);
});

