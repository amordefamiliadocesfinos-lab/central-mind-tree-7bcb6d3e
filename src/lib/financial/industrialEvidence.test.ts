import test from 'node:test';import assert from 'node:assert/strict';import {acquisitionReference,productionEvidence,stockCostEvidence} from './industrialEvidence.ts';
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
