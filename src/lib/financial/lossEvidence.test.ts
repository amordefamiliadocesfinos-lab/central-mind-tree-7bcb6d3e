import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCommercialLosses,summarizeOperationalLosses,summarizeB7Attributions,type LossOrder,type LossReceipt} from './lossEvidence.ts';
import type {CostAttribution} from './commercialEvidence.ts';
const o:LossOrder={id:'o',reference:'PED',channel:'whatsapp',paymentStatus:'pendente',status:'pendente',deletedAt:null,totalValue:'498.29'};
const receipt:LossReceipt={id:'a',order_id:'o',value:'498.29',value_paid:'0',value_supplier_credit:'0',value_historical_settlement:'0',lifecycle_status:'cancelled',cancelled_reason:'Perda comercial por avaria na entrega',cancelled_at:'2026-12-28T22:31:10Z'};
const freight=[{id:'f',order_id:'o',value:'65.79',value_paid:'65.79'}];
test('explicit confirmed no-charge: waived receivable separate from already registered freight and product cost',()=>{
 const r=reviewCommercialLosses([o],[receipt],new Set(),new Set(),freight);
 assert.equal(r.waivedReceivables,49829);assert.equal(r.confirmed,1);assert.equal(r.rows[0].freightValue,6579);assert.equal(r.rows[0].freightPaid,6579);
});
test('cash, credit, linked financial record, active installment, unclear reason or mismatched principal stay pending',()=>{
 for(const r of [
 reviewCommercialLosses([{...o,paymentStatus:'pago'}],[receipt],new Set(),new Set(),[]),
 reviewCommercialLosses([o],[receipt],new Set(),new Set(['a']),[]),
 reviewCommercialLosses([o],[receipt],new Set(['o']),new Set(),[]),
 reviewCommercialLosses([o],[{...receipt,value_supplier_credit:'1'}],new Set(),new Set(),[]),
 reviewCommercialLosses([o],[receipt,{...receipt,id:'active',lifecycle_status:'active',cancelled_reason:null}],new Set(),new Set(),[]),
 reviewCommercialLosses([o],[{...receipt,cancelled_reason:'avaria em investigação'}],new Set(),new Set(),[]),
 reviewCommercialLosses([o],[{...receipt,value:'100'}],new Set(),new Set(),[]),
 reviewCommercialLosses([], [receipt],new Set(),new Set(),[]),
 ]){assert.equal(r.waivedReceivables,null);assert.equal(r.pending,1);}
 assert.throws(()=>reviewCommercialLosses([o],[receipt,receipt],new Set(),new Set(),[]));
});
test('shortage resolution is not loss or economic recovery',()=>{
 const r=summarizeOperationalLosses([{id:'a',incident_type:'stock_shortage',status:'open',area:'separation'},{id:'b',incident_type:'material_shortage',status:'resolved',area:'production'},{id:'c',incident_type:'damage',status:'open',area:'other'}]);
 assert.equal(r.shortages,2);assert.equal(r.shortagesOpen,1);assert.equal(r.shortagesResolved,1);assert.equal(r.damageOrLossNotices,1);
});
test('financial B7 references separate costs and recoveries; validate cross-block, source and order',()=>{
 const a:CostAttribution={id:'a',financial_entry_id:'f',order_id:'o',incident_id:'i',block:'B7',subcategory:'B7.2',effect:'COST',allocated_value:'50',financial_entry:{value:'50',type:'pagar',lifecycle_status:'active'},incident:{id:'i',source_type:'order_separation',source_id:'o'}};
 const b:CostAttribution={...a,id:'b',financial_entry_id:'r',effect:'RECOVERY',allocated_value:'10',financial_entry:{value:'10',type:'receber',lifecycle_status:'active'}};
 const r=summarizeB7Attributions([a,b],[]);assert.equal(r.cost,5000);assert.equal(r.recovery,1000);assert.equal(r.benefit,null);
 assert.equal(summarizeB7Attributions([a,b],['f']).cost,null);
 assert.equal(summarizeB7Attributions([a,{...a,id:'c',block:'B6',subcategory:'B6.1',allocated_value:'0'}],[]).cost,null);
 assert.equal(summarizeB7Attributions([{...a,incident:{id:'i',source_type:'order_separation',source_id:'different'}}],[]).pending,1);
 assert.equal(summarizeB7Attributions([],[]).recovery,null);
});
