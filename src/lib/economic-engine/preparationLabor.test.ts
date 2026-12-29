import {test} from 'node:test';
import assert from 'node:assert/strict';
import {laborReference,validLaborPolicy,type LaborObservation} from './preparationLabor.ts';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const salary=[{id,name:'Operações',cents:300000}];
const obs=(orderId:string,seconds:number|null):LaborObservation=>({id:'obs-'+orderId,orderId,reference:orderId,channel:'direto',observedAt:'2026-12-29T12:00:00Z',seconds});
test('salary-derived hourly reference, actual measured seconds, only once per order',()=>{
 const r=laborReference({mode:'salary',contactId:id,monthlyMinutes:200*60},salary,[obs('A',300),obs('B',600),obs('C',null)]);
 assert.equal(r.rateCents,1500);assert.deepEqual(r.rows.map(x=>x.cents),[125,250,null]);assert.equal(r.subtotal,375);assert.equal(r.measured,2);assert.equal(r.valued,2);
});
test('no policy, zero time, missing salary and conflicting salary remain unknown',()=>{
 for(const p of [null,{mode:'unset'} as const,{mode:'salary',contactId:id,monthlyMinutes:12000} as const]){
  const r=laborReference(p,[],[obs('A',300),obs('B',0)]);assert.equal(r.subtotal,null);assert.equal(r.measured,1);
 }
 assert.equal(laborReference({mode:'salary',contactId:id,monthlyMinutes:12000},[...salary,...salary],[obs('A',300)]).subtotal,null);
});
test('service rate independent of salary and no inference of operator',()=>{
 const r=laborReference({mode:'service',hourlyCents:2400},salary,[obs('A',300),obs('B',-1)]);
 assert.equal(r.subtotal,200);assert.equal(r.salary,null);assert.equal(r.rows[1].cents,null);
});
test('capacity exceeded shown as review, never an extra salary or allocation',()=>{
 const r=laborReference({mode:'salary',contactId:id,monthlyMinutes:60},salary,[obs('A',7200)]);
 assert.equal(r.aboveCapacity,true);assert.equal(r.subtotal,600000);
 assert.throws(()=>laborReference(null,[],[obs('A',300),obs('A',300)]),/duplicadas/);
 assert.equal(validLaborPolicy({mode:'salary',contactId:id,monthlyMinutes:0}),false);
});
