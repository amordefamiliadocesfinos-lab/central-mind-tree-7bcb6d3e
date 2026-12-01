import test from 'node:test';import assert from 'node:assert/strict';import {structuralCandidates,incidentEvidence,incidentReview,structuralAbsorptionScenario} from './structuralEvidence.ts';
test('structural candidates exclude direct and already attributed costs',()=>{const r={id:'a',value:100,value_paid:40,category:{name:'Software'},order_id:null,purchase_order_id:null,notes:null};assert.equal(structuralCandidates([r,{...r,id:'b',order_id:'o'},{...r,id:'c'}],new Set(['c']))[0].due,100);});
test('resolved incident without attribution remains economically unmeasured',()=>assert.equal(incidentEvidence([{id:'a',status:'resolved',incident_type:'stock_shortage'}],[]).withoutAttribution,1));
test('structural absorption is hypothetical and rejects absent or invalid bases',()=>{
 assert.deepEqual(structuralAbsorptionScenario(100,1000),{ratio:0.1,perHundred:10});
 assert.equal(structuralAbsorptionScenario(100,0),null);
 assert.equal(structuralAbsorptionScenario(100,NaN),null);
 assert.equal(structuralAbsorptionScenario(-100,1000),null);
 assert.equal(structuralAbsorptionScenario(100,-10),null);
});
test('incident review preserves quantities and origin without treating resolution as recovery',()=>{
 const a={id:'a',status:'resolved',incident_type:'material_shortage',area:'production',title:'Falta',source_type:'production_fact_consumption',source_id:'f',source_item_id:'c',unit:'g',expected_quantity:10,applied_quantity:10,pending_quantity:0,created_at:'2026-11-01',product:{name:'Material'},variant:null};
 const b={...a,id:'b',status:'open',unit:'un',pending_quantity:2,applied_quantity:8};
 const r=incidentReview([a,b],[{id:'x',incident_id:'b'}]);
 assert.equal(r.open,1);assert.equal(r.resolved,1);assert.equal(r.withoutAttribution,1);
 assert.equal(r.rows[0].attributionCount,0);assert.equal(r.rows[1].attributionCount,1);
 assert.equal(r.rows[0].source_item_id,'c');assert.equal(r.rows[1].unit,'un');assert.equal(r.rows[1].pending_quantity,2);
 assert.throws(()=>incidentReview([a,a],[]));
 assert.throws(()=>incidentReview([a],[{id:'x',incident_id:'a'},{id:'x',incident_id:'a'}]));
});
