import test from 'node:test';import assert from 'node:assert/strict';import {logisticsEvidence,attributedFee,attributedFinancialCost,salesCostCoverage} from './commercialEvidence.ts';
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
