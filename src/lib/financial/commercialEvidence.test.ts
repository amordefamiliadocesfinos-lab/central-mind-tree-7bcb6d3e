import test from 'node:test';import assert from 'node:assert/strict';import {logisticsEvidence,attributedFee,attributedFinancialCost,salesCostCoverage,attributedOrderCost,reviewCostAttributions,type CostAttribution} from './commercialEvidence.ts';
test('partial payment does not reduce incurred freight',()=>assert.deepEqual(logisticsEvidence([{id:'x',value:100,value_paid:25}]),{cost:100,paid:25,ids:['x']}));
test('fee requires matching account and excludes multiple settlements',()=>{const l={gross_value:100,net_value:80,fee_value:20};const s={...l,channel_account_id:'a',status:'conciliado'};assert.equal(attributedFee(l,s,1,'a',false),20);assert.equal(attributedFee(l,s,1,'b',false),null);assert.equal(attributedFee(l,s,1,'a',true),null);});
test('B6 excludes fiscal, inactive and duplicated logistics',()=>{const r={id:'a',block:'B6',subcategory:'B6.1',effect:'COST',allocated_value:5,financial_entry_id:'e',financial_entry:{value:10,type:'pagar',lifecycle_status:'active'}};assert.equal(attributedFinancialCost([r],[])?.amount,5);assert.equal(attributedFinancialCost([r],['e']),null);assert.equal(attributedFinancialCost([{...r,subcategory:'B6.4'}],[]),null);});
test('sales coverage retains unknown costs and does not sum links as fees',()=>{
 const orders=[{id:'a',order_number:'A',channel:'whatsapp',status:'pendente',deleted_at:null},{id:'b',order_number:'B',channel:'whatsapp',status:'enviado',deleted_at:null},{id:'c',order_number:'C',channel:'direto',status:'pendente',deleted_at:null},{id:'d',order_number:'D',channel:'whatsapp',status:'cancelado',deleted_at:null}];
 const freight=[{id:'f',order_id:'a',value:100,value_paid:25,is_conciliated:false},{id:'bad',order_id:'b',value:10,value_paid:20,is_conciliated:false},{id:'excluded',order_id:'d',value:20,value_paid:20,is_conciliated:true}];
 const r=salesCostCoverage(orders,freight,[{id:'s',order_id:'a'}],[{id:'x',order_id:'b'}]);
 assert.equal(r.rows.length,3);assert.equal(r.excludedFreight,1);
 assert.deepEqual(r.channels.find(g=>g.channel==='whatsapp'),{channel:'whatsapp',orders:2,withFreight:1,invalidFreight:1,registeredFreight:100,paidFreight:25,withSettlement:1,withFinancial:1});
 assert.equal(r.channels.find(g=>g.channel==='direto')?.registeredFreight,null);
 assert.equal(r.rows.find(g=>g.order.id==='a')?.unconfirmed,1);
 assert.throws(()=>salesCostCoverage(orders,[freight[0],freight[0]],[],[]));
});

const separationAttribution: CostAttribution = {
 id:'a1',order_id:'p1',block:'B7',subcategory:'B7.1',effect:'COST',allocated_value:'5.35',
 financial_entry_id:'e1',financial_entry:{value:'10.00',type:'pagar',lifecycle_status:'active'},
 incident_id:'i1',incident:{id:'i1',source_type:'order_separation',source_id:'p1'},
};

test('B7 includes an explicit cost only for an incident from the same order',()=>{
 assert.deepEqual(attributedOrderCost([separationAttribution],[],'p1','B7'),{amount:5.35,ids:['a1']});
 const wrongOrder={...separationAttribution,incident:{id:'i1',source_type:'order_separation',source_id:'p2'}};
 assert.equal(reviewCostAttributions([wrongOrder],[])[0].eligible,false);
 assert.equal(attributedOrderCost([wrongOrder],[],'p1','B7'),null);
});

test('B7 keeps unproven links pending, not zero',()=>{
 const cases: CostAttribution[] = [
  {...separationAttribution,incident:null},
  {...separationAttribution,incident:{id:'other',source_type:'order_separation',source_id:'p1'}},
  {...separationAttribution,incident:{id:'i1',source_type:'order_separation',source_id:null}},
  {...separationAttribution,incident:{id:'i1',source_type:'production_fact_consumption',source_id:'p1'}},
  {...separationAttribution,incident:{id:'i1',source_type:null,source_id:'p1'}},
  {...separationAttribution,order_id:null},
 ];
 for(const row of cases) {
  assert.equal(reviewCostAttributions([row],[])[0].eligible,false,JSON.stringify(row));
  assert.equal(attributedOrderCost([row],[],'p1','B7'),null);
 }
 assert.equal(attributedOrderCost([],[],'p1','B7'),null);
});

test('B7 does not declare a partial subtotal when another linked cost is unproven',()=>{
 const unknown={...separationAttribution,id:'a2',financial_entry_id:'e2',incident:null};
 assert.equal(attributedOrderCost([separationAttribution,unknown],[],'p1','B7'),null);
});

test('preserve B6 without an incident, B7 recovery and the existing shared financial guards',()=>{
 const b6={...separationAttribution,block:'B6',subcategory:'B6.1',incident_id:null,incident:null};
 assert.deepEqual(attributedOrderCost([b6],[],'p1','B6'),{amount:5.35,ids:['a1']});
 assert.equal(attributedOrderCost([b6],['e1'],'p1','B6'),null);
 const recovery={...separationAttribution,effect:'RECOVERY',financial_entry:{value:'10.00',type:'receber',lifecycle_status:'active'}};
 assert.equal(attributedOrderCost([recovery],[],'p1','B7')?.amount,-5.35);
 assert.equal(attributedOrderCost([separationAttribution,{...b6,id:'a2',allocated_value:'1.00'}],[],'p1','B7'),null);
 assert.equal(attributedOrderCost([separationAttribution,{...separationAttribution,id:'a2',order_id:'p2',incident_id:'i2',incident:{id:'i2',source_type:'order_separation',source_id:'p2'},allocated_value:'4.66'}],[],'p1','B7'),null);
});
